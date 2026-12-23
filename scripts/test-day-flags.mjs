#!/usr/bin/env node
// Unit tests for day flags (Dana, Dec 22, 2026): carrier-named day
// markers whose street cost the per-route model learns like the
// boxholder — flagged vs unflagged days, everything else in the fit.
//
// Covered, per the build order:
//  - Threshold: no cost quoted or applied before 5 flagged days;
//    at exactly 5 the flag is learned.
//  - Averaging: the fitted cost is the flagged days' average leftover.
//  - Weekday independence: the learned cost folds into any weekday's
//    number by the same amount (the newspaper can land Mon or Thu).
//  - ADVO over boxholder: an ADVO flag checked on boxholder days learns
//    only the leftover above the boxholder's own cost — no double count.
//  - Pure helpers: name/weekday normalization and the 4-flag cap.

import assert from 'node:assert/strict';

import {
  calculatePerRouteModelPrediction,
  cleanHistoryForModel,
  fitRouteModel,
  getRouteImpactSummary,
  MIN_FLAG_DAYS,
} from '../src/services/perRouteModelService.js';
import {
  MAX_DAY_FLAGS_PER_ROUTE,
  activeDayFlags,
  canAddDayFlag,
  isUsuallyOn,
  normalizeDayFlag,
  normalizeDayFlags,
  weekdayOfDateStr,
} from '../src/utils/dayFlags.js';
import { getDayType } from '../src/utils/holidays.js';

function ymd(dt) {
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

const FLAG_ADVO = 'flag-advo';
const FLAG_NEWS = 'flag-news';
const FLAG_RARE = 'flag-rare';
const DEFS = [
  { id: FLAG_ADVO, name: 'ADVO' },
  { id: FLAG_NEWS, name: 'Newspaper' },
];

// Synthetic route, Feb–Apr 2026, Sundays skipped. Truth:
//   street = 400 + 30 on a boxholder day + 25 on an ADVO day (ADVO
//   days are a SUBSET of boxholder days — the leftover question)
//   + 18 on a Newspaper day (any weekday, boxholder or not).
// Mail volume is constant, so volume terms drop out of the fit and the
// dummy coefficients are the whole story.
function makeDays({ count = 48, noiseAmp = 0 } = {}) {
  const days = [];
  let d = new Date(2026, 1, 2); // Mon Feb 2, 2026
  let i = 0;
  while (days.length < count) {
    if (d.getDay() !== 0) {
      const box = i % 2 === 0;
      const advo = box && i % 4 === 0;
      const news = i % 5 === 3;
      const noise = noiseAmp ? [0, 3, -2, 5, -5, 1, -1][i % 7] : 0;
      days.push({
        date: ymd(d),
        dps: 1000,
        parcels: 50,
        sprs: 20,
        streetTime: 400 + (box ? 30 : 0) + (advo ? 25 : 0) + (news ? 18 : 0) + noise,
        hasBoxholder: box,
        dayFlags: [...(advo ? [FLAG_ADVO] : []), ...(news ? [FLAG_NEWS] : [])],
      });
      i++;
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return days;
}

// ── cleanHistory carries the marks ────────────────────────────────────
{
  const clean = cleanHistoryForModel(makeDays({ count: 20 }));
  assert.equal(clean.length, 20);
  assert.ok(clean.some((d) => d.dayFlags.includes(FLAG_ADVO)), 'flag marks survive cleaning');
  const bare = cleanHistoryForModel([{ date: '2026-03-02', streetTime: 400 }]);
  assert.deepEqual(bare[0].dayFlags, [], 'a day with no marks cleans to an empty list');
}

// ── ADVO leftover + averaging (exact fit, no noise) ───────────────────
{
  const clean = cleanHistoryForModel(makeDays());
  const fit = fitRouteModel(clean, DEFS);
  const advo = fit.flags.find((f) => f.id === FLAG_ADVO);
  const news = fit.flags.find((f) => f.id === FLAG_NEWS);
  assert.equal(advo.learned, true, 'ADVO learned');
  assert.equal(news.learned, true, 'Newspaper learned');
  assert.ok(Math.abs(advo.minutes - 25) < 1,
    `ADVO learns only the leftover above boxholder: got ${advo.minutes}, want ~25`);
  assert.ok(Math.abs(news.minutes - 18) < 1,
    `Newspaper cost recovered: got ${news.minutes}, want ~18`);
  assert.ok(Math.abs(fit.weights.boxholderMin - 30) < 2,
    `boxholder keeps its own cost (shrunk toward pooled): got ${fit.weights.boxholderMin}, want ~30`);
}

// ── Averaging under noise ─────────────────────────────────────────────
{
  const clean = cleanHistoryForModel(makeDays({ noiseAmp: 1 }));
  const fit = fitRouteModel(clean, DEFS);
  const advo = fit.flags.find((f) => f.id === FLAG_ADVO);
  assert.ok(Math.abs(advo.minutes - 25) <= 4,
    `noisy ADVO average lands near truth: got ${advo.minutes}, want ~25`);
}

// Plain history for the threshold tests: street = 400 + 30 boxholder,
// nothing else, so a rare flag's +40 has nowhere to hide. Rare days are
// picked on NORMAL weekdays (not Mondays/Saturdays/holiday-adjacent),
// spaced out — clustering them on one day type would let that day
// type's dummy absorb part of the cost, which is the model working as
// designed, not a flag bug.
function makePlainDays(rareCount) {
  const days = makeDays({ count: 30 }).map((d) => ({
    ...d,
    streetTime: 400 + (d.hasBoxholder ? 30 : 0),
    dayFlags: [],
  }));
  let picked = 0;
  for (let i = 0; i < days.length && picked < rareCount; i++) {
    if (days[i].hasBoxholder) continue;
    if (getDayType(days[i].date) !== 'normal') continue;
    if (picked > 0 && i - makePlainDays._last < 3) continue;
    days[i] = { ...days[i], streetTime: days[i].streetTime + 40, dayFlags: [FLAG_RARE] };
    makePlainDays._last = i;
    picked++;
  }
  assert.equal(picked, rareCount, 'test setup picked its rare days');
  return days;
}

// ── Threshold: 4 flagged days is still learning, and changes nothing ──
{
  const days = makePlainDays(4);
  const defs = [{ id: FLAG_RARE, name: 'Rare extra' }];
  const fit = fitRouteModel(cleanHistoryForModel(days), defs);
  const rare = fit.flags.find((f) => f.id === FLAG_RARE);
  assert.equal(rare.days, 4);
  assert.equal(rare.learned, false, 'no cost before 5 flagged days');
  assert.equal(rare.minutes, null, 'no number is invented while learning');

  const mail = { dps: 1000, parcels: 50, sprs: 20, hasBoxholder: false, flagDefs: defs };
  const withFlag = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_RARE] }, days, '2026-03-03');
  const without = calculatePerRouteModelPrediction({ ...mail, dayFlags: [] }, days, '2026-03-03');
  assert.equal(withFlag.streetTime, without.streetTime,
    'checking a still-learning flag does not move the morning number');
  const info = withFlag.flagInfo.find((f) => f.id === FLAG_RARE);
  assert.equal(info.learned, false);
  assert.equal(info.days, 4, 'still-learning count is reported honestly');
  assert.equal(info.minDays, MIN_FLAG_DAYS);
  assert.equal(info.costMinutes, null);
  assert.ok(!withFlag.modelBreakdown.some((l) => l.key === `flag:${FLAG_RARE}`),
    'no breakdown line for a flag with no learned cost');
}

// ── Threshold boundary: exactly 5 flagged days is learned ─────────────
{
  const days = makePlainDays(5);
  const fit = fitRouteModel(cleanHistoryForModel(days), [{ id: FLAG_RARE, name: 'Rare extra' }]);
  const rare = fit.flags.find((f) => f.id === FLAG_RARE);
  assert.equal(rare.days, 5);
  assert.equal(rare.learned, true, 'learned at exactly 5 flagged days');
  assert.ok(Math.abs(rare.minutes - 40) < 2, `boundary cost recovered: got ${rare.minutes}, want ~40`);
}

// ── Weekday independence + fold-in ────────────────────────────────────
{
  const days = makeDays();
  const mail = { dps: 1000, parcels: 50, sprs: 20, hasBoxholder: true, flagDefs: DEFS };
  const diffOn = (date) => {
    const on = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_ADVO] }, days, date);
    const off = calculatePerRouteModelPrediction({ ...mail, dayFlags: [] }, days, date);
    return on.streetTime - off.streetTime;
  };
  const tue = diffOn('2026-03-03');
  const thu = diffOn('2026-03-05');
  assert.equal(tue, thu, `same fold-in on different weekdays (Tue ${tue}, Thu ${thu})`);
  assert.ok(Math.abs(tue - 25) <= 1, `fold-in equals the learned cost: got ${tue}, want ~25`);

  const pred = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_ADVO] }, days, '2026-03-03');
  const info = pred.flagInfo.find((f) => f.id === FLAG_ADVO);
  assert.equal(info.learned, true);
  assert.equal(info.costMinutes, 25);
  assert.equal(info.checkedToday, true);
  assert.ok(pred.modelBreakdown.some((l) => l.key === `flag:${FLAG_ADVO}`),
    'learned flag appears in the morning breakdown');
}

// ── Stats rows ────────────────────────────────────────────────────────
{
  const summary = getRouteImpactSummary(makeDays(), DEFS);
  assert.equal(summary.insufficient, false);
  const advoLine = summary.lines.find((l) => l.key === `flag:${FLAG_ADVO}`);
  assert.ok(advoLine, 'Stats has an ADVO row');
  assert.match(advoLine.text, /ADVO days \(\d+ logged\): \+25 min average street time/);

  const learningDays = makeDays({ count: 30 }).map((d) => ({ ...d, dayFlags: [] }));
  [2, 10].forEach((idx) => {
    learningDays[idx] = { ...learningDays[idx], dayFlags: [FLAG_RARE] };
  });
  const learning = getRouteImpactSummary(learningDays, [{ id: FLAG_RARE, name: 'Rare extra' }]);
  const line = learning.lines.find((l) => l.key === `flag:${FLAG_RARE}`);
  assert.match(line.text, /still learning \(2 of 5 days logged\)/);
}

// ── Pure helpers: normalization, cap, weekday hint ────────────────────
{
  const f = normalizeDayFlag({ id: 'x', name: '  Newspaper  ', usual_weekday: 4 });
  assert.equal(f.name, 'Newspaper', 'name trimmed');
  assert.equal(f.usualWeekday, 4, 'snake_case weekday read');
  assert.equal(normalizeDayFlag({ id: 'x', name: 'A', usualWeekday: 9 }).usualWeekday, null,
    'out-of-range weekday dropped, never guessed');
  assert.equal(normalizeDayFlag({ id: 'x', name: '   ' }), null, 'blank name is not a flag');
  assert.equal(normalizeDayFlag({ name: 'No id' }), null, 'a flag needs its id — history follows it');
  assert.equal(normalizeDayFlag({ id: 'x', name: 'N'.repeat(40) }).name.length, 25, 'name capped at one row');

  const four = normalizeDayFlags([1, 2, 3, 4].map((n) => ({ id: `f${n}`, name: `Flag ${n}`, created_at: `2026-01-0${n}` })));
  assert.equal(activeDayFlags(four).length, 4);
  assert.equal(canAddDayFlag(four), false, 'cap is 4 active flags per route');
  const oneArchived = four.map((fl, i) => (i === 0 ? { ...fl, archived: true } : fl));
  assert.equal(canAddDayFlag(oneArchived), true, 'an archived flag frees its slot');
  assert.equal(MAX_DAY_FLAGS_PER_ROUTE, 4);

  assert.equal(weekdayOfDateStr('2026-03-05'), 4, 'Mar 5, 2026 is a Thursday');
  assert.equal(isUsuallyOn({ usualWeekday: 4 }, '2026-03-05'), true, 'hint fires on the usual weekday');
  assert.equal(isUsuallyOn({ usualWeekday: 4 }, '2026-03-03'), false, 'hint stays off other days');
  assert.equal(isUsuallyOn({ usualWeekday: null }, '2026-03-05'), false, 'no usual day, no hint');
}

console.log('test-day-flags: all assertions passed');
