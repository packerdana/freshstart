import assert from 'node:assert/strict';

import { calculatePerRouteModelPrediction } from '../src/services/perRouteModelService.js';
import { getDayType } from '../src/utils/holidays.js';

/**
 * Synthetic weather-factor tests (Dec 17, 2026 fix).
 *
 * The bug: weather needed 20 tagged days IN THE POOL, but the December
 * pool is December-only, so weather could not switch on until late
 * December, and the UI showed nothing at all when it was off.
 *
 * Synthetic truth used here: street time = pool base (360 min outside
 * December, 430 in December — peak season is slower before weather)
 * + exactly 10 minutes per inch of two-day snow (yesterday + the day).
 * Mail is identical every day, so any weather slope the model finds is
 * weather, and a correct fit must recover ~10 min/in WITHOUT mistaking
 * December's higher base for a snow effect.
 */

function ymd(dt) {
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

function shift(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + days));
}

// Normal weekdays at least 3 calendar days apart, so each history day's
// prior day is its own (no shared prior-day weather between test days).
function spacedNormalDays(start, end) {
  const out = [];
  let last = null;
  for (let d = new Date(`${start}T12:00:00`); ymd(d) <= end; d.setDate(d.getDate() + 1)) {
    const date = ymd(d);
    if (getDayType(date) !== 'normal') continue;
    if (last && date < shift(last, 3)) continue;
    out.push(date);
    last = date;
  }
  return out;
}

const SNOW_CYCLE = [0, 0, 1, 2, 0, 3, 1, 0, 2, 0];
const weatherDay = (snowfallIn) => ({
  snowfallIn, precipIn: 0, tempMinF: 25, tempMaxF: 35, windMaxMph: 10,
});

function buildRoute({ tagLimit = Infinity } = {}) {
  const nonDecember = spacedNormalDays('2026-01-05', '2026-11-30').slice(0, 40);
  const december = spacedNormalDays('2026-12-01', '2026-12-16');
  const decemberSnow = [0, 1, 0, 1, 0, 1];
  const history = [];
  const historyWeather = {};
  let tagged = 0;

  const addDay = (date, base, effectiveSnow) => {
    history.push({
      date,
      streetTime: base + 10 * effectiveSnow,
      dps: 2000, parcels: 100, sprs: 50, hasBoxholder: false,
    });
    if (tagged < tagLimit) {
      // Half the snow the day before, half the day itself.
      historyWeather[shift(date, -1)] = weatherDay(effectiveSnow / 2);
      historyWeather[date] = weatherDay(effectiveSnow / 2);
      tagged += 1;
    }
  };

  nonDecember.forEach((date, i) => addDay(date, 360, SNOW_CYCLE[i % SNOW_CYCLE.length]));
  december.forEach((date, i) => addDay(date, 430, decemberSnow[i % decemberSnow.length]));
  return { history, historyWeather, decemberCount: december.length };
}

const todayMail = { dps: 2000, parcels: 100, sprs: 50, hasBoxholder: false };
const TARGET = '2026-12-17'; // Thursday, normal day

// (a) December pool well under 20, full history over 20: weather turns on,
//     and December's higher peak base is not mistaken for snow.
{
  const { history, historyWeather, decemberCount } = buildRoute();
  assert.ok(decemberCount < 20, `December pool should be small, got ${decemberCount}`);
  const p = calculatePerRouteModelPrediction(todayMail, history, TARGET, {
    historyWeather,
    todayWeather: weatherDay(0),
    yesterdayWeather: weatherDay(2), // snowed yesterday / overnight, none today
  });
  assert.equal(p.poolInfo.usingDecember, true);
  assert.equal(p.weatherInfo.used, true, `weather should be used, status=${p.weatherInfo.status}`);
  assert.ok(p.weatherInfo.taggedDays >= 20);
  assert.equal(p.weatherInfo.poolTaggedDays, decemberCount);
  assert.ok(
    Math.abs(p.weatherInfo.slopes.snowfallPerIn - 10) < 0.5,
    `snow slope should recover the true 10 min/in, got ${p.weatherInfo.slopes.snowfallPerIn}`
  );

  // (b) Overnight snow counts: 2 in already on the road, 0 falling today,
  //     must add time vs a dry morning, by ~10 min per inch.
  const dry = calculatePerRouteModelPrediction(todayMail, history, TARGET, {
    historyWeather,
    todayWeather: weatherDay(0),
    yesterdayWeather: weatherDay(0),
  });
  assert.ok(p.weatherInfo.adjustment > 0, `overnight snow should add time, got ${p.weatherInfo.adjustment}`);
  assert.equal(p.weatherInfo.adjustment - dry.weatherInfo.adjustment, 20);
  const line = p.modelBreakdown.find((l) => l.key === 'weather');
  assert.ok(line, 'weather line must be in the breakdown table');
  assert.match(line.label, /yesterday \+ today snow 2 in/);
  assert.equal(line.minutes, p.weatherInfo.adjustment);
  console.log(
    `OK: December pool ${decemberCount} days, ${p.weatherInfo.taggedDays} tagged in full history, ` +
    `slope ${p.weatherInfo.slopes.snowfallPerIn.toFixed(1)} min/in, overnight snow ${p.weatherInfo.adjustment} min`
  );
}

// (c) Not enough tagged days: weather still shows a plain +0 status line.
{
  const { history, historyWeather } = buildRoute({ tagLimit: 10 });
  const p = calculatePerRouteModelPrediction(todayMail, history, TARGET, {
    historyWeather,
    todayWeather: weatherDay(0),
    yesterdayWeather: weatherDay(2),
  });
  assert.equal(p.weatherInfo.used, false);
  assert.equal(p.weatherInfo.status, 'not-enough-history');
  assert.equal(p.weatherInfo.taggedDays, 10);
  const line = p.modelBreakdown.find((l) => l.key === 'weather');
  assert.ok(line, 'weather line must show even when weather is not counted');
  assert.equal(line.minutes, 0);
  assert.match(line.label, /not enough weather-tagged days yet, 10 of 20/);
  console.log('OK: not-enough-data still shows a weather status line at +0');
}

// (d) No weather loaded at all: visible unavailable line, estimate unchanged.
{
  const { history } = buildRoute();
  const p = calculatePerRouteModelPrediction(todayMail, history, TARGET, null);
  assert.equal(p.weatherInfo.status, 'unavailable');
  const line = p.modelBreakdown.find((l) => l.key === 'weather');
  assert.match(line.label, /today's weather unavailable/);
  assert.equal(line.minutes, 0);
  console.log('OK: unavailable weather shows a line instead of silence');
}

// (e) A history day whose prior day is unknown is not weather-usable:
//     missing snow is never treated as zero snow.
{
  const { history, historyWeather } = buildRoute();
  const noPriors = Object.fromEntries(
    Object.entries(historyWeather).filter(([date]) => history.some((h) => h.date === date))
  );
  const p = calculatePerRouteModelPrediction(todayMail, history, TARGET, {
    historyWeather: noPriors,
    todayWeather: weatherDay(0),
    yesterdayWeather: weatherDay(2),
  });
  assert.equal(p.weatherInfo.taggedDays, 0);
  assert.equal(p.weatherInfo.used, false);
  console.log('OK: days without prior-day weather are excluded, not zero-filled');
}

console.log('All weather-factor tests passed');
