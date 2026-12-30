#!/usr/bin/env node
// Unit tests for the "My route changed" flow (checklist item 52,
// team proposal Dec 27, 2026; Dana approved the team's
// recommendation the same day).
//
// The shape: one stamp, street_reset_date on the route record,
// the first day on the changed route. Every STREET consumer
// reads only days on or after it: the street fit level, the
// flag costs learned inside the fit, the December pool (which
// re-earns its 4 days from post-change days), the cold-start
// running mean, the similar-days and segment sampling, the
// segment-flag priors, and the Stats street figures. Cold start
// (2026.12.39) applies to street after the change: evaluated
// stand-in, running mean with the low-confidence badge, model
// at 10 clean post-change days.
//
// NO office consumer reads the stamp: the office pace factor,
// the office pairs, and the boxholder math behave exactly as
// they did before the stamp existed, and every paid-hours path
// keeps the whole history. The stamp is deliberately NOT
// exclude_from_averages (the office pair selector keys off
// that flag). Old days are archived in place, labeled "before
// the change" where Stats shows them.
//
// predictionService cannot be imported in Node (its module
// chain uses extensionless imports Vite resolves), so its side
// is pinned from source, the established pattern; the model,
// the matching, and the pure helpers are pinned behaviorally.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  normalizeStreetResetDate,
  isBeforeRouteChange,
  daysOnOrAfterRouteChange,
  formatRouteChangeDate,
  parseRouteChangeStops,
  validateRouteChange,
} from '../src/utils/routeChange.js';
import {
  calculatePerRouteModelPrediction,
  getRouteImpactSummary,
  MIN_DECEMBER_DAYS,
} from '../src/services/perRouteModelService.js';
import { rankSimilarDays } from '../src/services/similarWaypointService.js';
import { bestPerformanceDay } from '../src/utils/routeStats.js';
import { officePaceFromHistory } from '../src/utils/departPrediction.js';
import { casedBoxholderPieces } from '../src/utils/casedBoxholder.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function ymdUTC(ms) {
  const dt = new Date(ms);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}
function shift(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ymdUTC(Date.UTC(y, m - 1, d) + days * 86400000);
}
function dayRange(startStr, count, fields) {
  const rows = [];
  for (let i = 0; i < count; i++) rows.push({ date: shift(startStr, i), ...fields });
  return rows;
}

const MAIL = { dps: 2000, parcels: 100, sprs: 50, hasBoxholder: false };

// ── The pure helpers ─────────────────────────────────────────────
{
  assert.equal(normalizeStreetResetDate('2026-12-20'), '2026-12-20');
  assert.equal(normalizeStreetResetDate('2026-12-20T05:00:00Z'), '2026-12-20', 'a timestamp carrying a day reads as that day');
  assert.equal(normalizeStreetResetDate(null), null);
  assert.equal(normalizeStreetResetDate(undefined), null);
  assert.equal(normalizeStreetResetDate(''), null);
  assert.equal(normalizeStreetResetDate('not a date'), null);
  assert.equal(normalizeStreetResetDate('2026-13-01'), null, 'month 13 is not a day');
  assert.equal(normalizeStreetResetDate('2026-12-32'), null, 'day 32 is not a day');

  assert.equal(isBeforeRouteChange('2026-12-19', '2026-12-20'), true, 'the day before the stamp is before');
  assert.equal(isBeforeRouteChange('2026-12-20', '2026-12-20'), false, 'the stamp day itself counts: it is the first day on the changed route');
  assert.equal(isBeforeRouteChange('2026-12-21', '2026-12-20'), false);
  assert.equal(isBeforeRouteChange('2026-12-19', null), false, 'no stamp, nothing is before');
  assert.equal(isBeforeRouteChange('2026-12-19', ''), false);
  assert.equal(isBeforeRouteChange(null, '2026-12-20'), false, 'a day with no date is never swept out');

  const days = [{ date: '2026-12-19' }, { date: '2026-12-20' }, { date: '2026-12-21' }];
  assert.deepEqual(
    daysOnOrAfterRouteChange(days, '2026-12-20').map((d) => d.date),
    ['2026-12-20', '2026-12-21'],
    'the filter keeps the stamp day and everything after'
  );
  assert.equal(daysOnOrAfterRouteChange(days, null), days, 'no stamp returns the list untouched');
  assert.deepEqual(daysOnOrAfterRouteChange(null, '2026-12-20'), []);

  assert.equal(formatRouteChangeDate('2026-12-20'), 'December 20, 2026');
  assert.equal(formatRouteChangeDate('2027-01-05'), 'January 5, 2027');
  assert.equal(formatRouteChangeDate(null), '');

  assert.deepEqual(parseRouteChangeStops('450'), { stops: 450, error: null });
  assert.deepEqual(parseRouteChangeStops(' 612 '), { stops: 612, error: null });
  assert.ok(parseRouteChangeStops('').error, 'blank is not a count');
  assert.ok(parseRouteChangeStops('0').error, 'zero stops is the not-counted answer, not a count');
  assert.ok(parseRouteChangeStops('-3').error);
  assert.ok(parseRouteChangeStops('abc').error);
  assert.ok(parseRouteChangeStops('12.5').error, 'a stop count is a whole number');

  assert.deepEqual(
    validateRouteChange({ dateStr: '2026-12-20', stopsText: '450', notCounted: false }),
    { streetResetDate: '2026-12-20', stops: 450, error: null }
  );
  assert.deepEqual(
    validateRouteChange({ dateStr: '2026-12-20', stopsText: '', notCounted: true }),
    { streetResetDate: '2026-12-20', stops: null, error: null },
    'not counted clears the count, so boxholders price off footage, not the old territory'
  );
  assert.ok(validateRouteChange({ dateStr: '', stopsText: '450', notCounted: false }).error, 'no date, no save');
  assert.ok(validateRouteChange({ dateStr: '2026-12-20', stopsText: '', notCounted: false }).error, 'no count and no honest answer, no save');
  console.log('OK: stamp helpers (normalize, before, filter, format, stops, form)');
}

// ── The street fit level honors the stamp ────────────────────────
{
  const STAMP = '2026-06-06';
  const TARGET = '2026-06-16';
  const history = [
    ...dayRange('2026-06-01', 5, { streetTime: 600, ...MAIL }),
    ...dayRange('2026-06-06', 10, { streetTime: 400, ...MAIL }),
  ];

  const stamped = calculatePerRouteModelPrediction(MAIL, history, TARGET, null, { streetResetDate: STAMP });
  assert.ok(stamped, 'the model runs on the post-change days');
  assert.equal(stamped.matchesUsed, 10, 'the fit pool is the 10 post-change days, not all 15');
  assert.ok(
    Math.abs(stamped.streetTime - 400) <= 30,
    `the stamped prediction is the changed route's level (~400), got ${stamped.streetTime}`
  );

  const unstamped = calculatePerRouteModelPrediction(MAIL, history, TARGET);
  assert.equal(unstamped.matchesUsed, 15, 'without a stamp the whole history still fits, as before');
  assert.ok(
    unstamped.streetTime > stamped.streetTime + 25,
    `the unstamped prediction is dragged up by the old territory (${unstamped.streetTime} vs ${stamped.streetTime})`
  );
  console.log('OK: street fit level reads post-change days only');
}

// ── The cold-start gate counts post-change days ──────────────────
{
  const STAMP = '2026-06-21';
  const TARGET = '2026-07-01';
  const pre = dayRange('2026-06-01', 20, { streetTime: 600, ...MAIL });

  const ninePost = [...pre, ...dayRange('2026-06-22', 9, { streetTime: 400, ...MAIL })];
  assert.equal(
    calculatePerRouteModelPrediction(MAIL, ninePost, TARGET, null, { streetResetDate: STAMP }),
    null,
    'a long pre-change history does not buy the model back: 9 clean post-change days is still cold start'
  );

  const tenPost = [...pre, ...dayRange('2026-06-21', 10, { streetTime: 400, ...MAIL })];
  const pred = calculatePerRouteModelPrediction(MAIL, tenPost, TARGET, null, { streetResetDate: STAMP });
  assert.ok(pred, 'the model takes over at 10 clean post-change days, the 2026.12.39 bar');
  assert.equal(pred.matchesUsed, 10);

  const thin = getRouteImpactSummary(ninePost, [], { streetResetDate: STAMP });
  assert.equal(thin.insufficient, true, 'Stats impact reports learning after a change');
  assert.equal(thin.cleanDays, 9, 'Stats counts post-change clean days');
  assert.equal(thin.streetResetDate, STAMP, 'the summary echoes the stamp so Stats can label it');

  const ready = getRouteImpactSummary(tenPost, [], { streetResetDate: STAMP });
  assert.equal(ready.insufficient, false);
  assert.equal(ready.cleanDays, 10);
  assert.equal(ready.streetResetDate, STAMP);

  const whole = getRouteImpactSummary(tenPost, []);
  assert.equal(whole.cleanDays, 30, 'without a stamp the summary still counts the whole history');
  assert.equal(whole.streetResetDate, null);
  console.log('OK: cold-start gate and Stats impact count post-change days');
}

// ── The December pool re-earns its 4 days ────────────────────────
{
  // Exclusion: December days from before the change neither count
  // toward the pool nor pull its level.
  const TARGET = '2026-12-20';
  const mixed = [
    ...dayRange('2026-11-16', 10, { streetTime: 400, ...MAIL }),
    ...dayRange('2026-12-01', 9, { streetTime: 700, ...MAIL }),
    ...dayRange('2026-12-10', 10, { streetTime: 420, ...MAIL }),
  ];
  const stamped = calculatePerRouteModelPrediction(MAIL, mixed, TARGET, null, { streetResetDate: '2026-12-10' });
  assert.ok(stamped, 'the model runs on the 10 post-change days');
  assert.equal(stamped.poolInfo.decemberDays, 10, 'only the post-change December days count toward the pool');
  assert.equal(stamped.poolInfo.usingDecember, true);
  assert.equal(stamped.matchesUsed, 10, 'the December fit runs on the post-change days alone');
  assert.ok(
    Math.abs(stamped.streetTime - 420) <= 30,
    `the December prediction is the changed route's level (~420), got ${stamped.streetTime}`
  );
  const unstamped = calculatePerRouteModelPrediction(MAIL, mixed, TARGET);
  assert.equal(unstamped.poolInfo.decemberDays, 19, 'without a stamp all 19 December days count, as before');
  assert.ok(
    unstamped.streetTime > stamped.streetTime + 25,
    `the unstamped December prediction is dragged toward the old territory (${unstamped.streetTime} vs ${stamped.streetTime})`
  );

  // The boundary itself: a route changed in the fall re-earns its
  // December pool at exactly 4 post-change December days, and runs
  // on the labeled fallback at 3.
  const STAMP = '2026-10-01';
  const DTARGET = '2026-12-10';
  const base = [
    ...dayRange('2026-09-01', 20, { streetTime: 700, ...MAIL }),
    ...dayRange('2026-10-05', 20, { streetTime: 400, ...MAIL }),
  ];
  const three = [...base, ...dayRange('2026-12-01', 3, { streetTime: 420, ...MAIL })];
  const notYet = calculatePerRouteModelPrediction(MAIL, three, DTARGET, null, { streetResetDate: STAMP });
  assert.ok(notYet, 'the model still runs, on the fallback pool');
  assert.equal(notYet.poolInfo.decemberDays, 3, 'three post-change December days are three');
  assert.equal(notYet.poolInfo.usingDecember, false, 'the pool is not earned yet');
  assert.equal(notYet.poolInfo.decemberFallback, true, 'the fallback is labeled, as always');
  assert.equal(notYet.matchesUsed, 20, 'the fallback pool is the post-change previous-months days');

  const four = [...base, ...dayRange('2026-12-01', 4, { streetTime: 420, ...MAIL })];
  const earned = calculatePerRouteModelPrediction(MAIL, four, DTARGET, null, { streetResetDate: STAMP });
  assert.ok(earned, 'the model runs');
  assert.equal(earned.poolInfo.decemberDays, 4, 'four post-change December days count toward the pool');
  assert.equal(earned.poolInfo.usingDecember, true, 'four post-change December days earn the December pool');
  assert.equal(earned.matchesUsed, 4, 'the December fit runs on those 4 days alone');
  assert.ok(
    Math.abs(earned.streetTime - 420) <= 30,
    `the earned December prediction is the changed route's December level (~420), got ${earned.streetTime}`
  );
  assert.equal(MIN_DECEMBER_DAYS, 4, 'the December minimum itself is unchanged');
  console.log('OK: December pool re-earns its 4 days from post-change days');
}

// ── Flag costs relearn from post-change days ─────────────────────
{
  const STAMP = '2026-06-11';
  const TARGET = '2026-06-21';
  const FLAG = { id: 'flag-advo', name: 'ADVO' };
  const flagged = (street) => ({ streetTime: street, ...MAIL, dayFlags: [FLAG.id] });
  const plain = (street) => ({ streetTime: street, ...MAIL, dayFlags: [] });

  const pre = [];
  for (let i = 0; i < 10; i++) {
    pre.push({ date: shift('2026-06-01', i), ...(i < 6 ? flagged(440) : plain(400)) });
  }
  const post = [];
  for (let i = 0; i < 10; i++) {
    post.push({ date: shift('2026-06-11', i), ...(i < 3 ? flagged(440) : plain(400)) });
  }
  const history = [...pre, ...post];
  const mail = { ...MAIL, flagDefs: [FLAG] };

  const stamped = calculatePerRouteModelPrediction(mail, history, TARGET, null, { streetResetDate: STAMP });
  const stampedFlag = stamped.flagInfo.find((f) => f.id === FLAG.id);
  assert.equal(stampedFlag.days, 3, 'flag learning counts post-change flagged days only');
  assert.equal(stampedFlag.learned, false, 'three post-change days have not earned a flag cost, however many came before');

  const unstamped = calculatePerRouteModelPrediction(mail, history, TARGET);
  const unstampedFlag = unstamped.flagInfo.find((f) => f.id === FLAG.id);
  assert.equal(unstampedFlag.days, 9, 'without a stamp all flagged days count, as before');
  assert.equal(unstampedFlag.learned, true, 'nine flagged days with a real cost learn it, as before');
  console.log('OK: flag-cost learning restarts at the stamp');
}

// ── Similar-days sampling never crosses the stamp ────────────────
{
  const STAMP = '2026-06-11';
  const TARGET = '2026-06-21';
  const history = [
    ...dayRange('2026-06-01', 10, { streetTime: 600, ...MAIL }),
    ...dayRange('2026-06-11', 10, { streetTime: 400, ...MAIL }),
  ];

  const ranked = rankSimilarDays({ todayMail: MAIL, history, targetDateStr: TARGET, streetResetDate: STAMP });
  assert.ok(ranked && ranked.ranked.length > 0, 'post-change days still rank');
  assert.ok(
    ranked.ranked.every((d) => d.date >= STAMP),
    'every similar day is on or after the change'
  );

  const widened = rankSimilarDays({
    todayMail: MAIL, history, targetDateStr: TARGET, streetResetDate: STAMP, forceWiden: true,
  });
  assert.ok(
    widened.ranked.every((d) => d.date >= STAMP),
    'a widened search widens within the post-change days, never across the stamp'
  );

  const unstamped = rankSimilarDays({ todayMail: MAIL, history, targetDateStr: TARGET });
  assert.ok(
    unstamped.ranked.some((d) => d.date < STAMP),
    'without a stamp the old days still rank, as before'
  );
  console.log('OK: similar-days and segment sampling stop at the stamp');
}

// ── Stats street figures: Best Performance ───────────────────────
{
  const days = [
    { date: '2026-12-01', streetTime: 300 },
    { date: '2026-12-15', streetTime: 350 },
    { date: '2026-12-16', streetTime: 380 },
  ];
  assert.equal(
    bestPerformanceDay(days, { streetResetDate: '2026-12-10' }).date,
    '2026-12-15',
    'the best day on the old territory cannot be Best Performance on the changed route'
  );
  assert.equal(
    bestPerformanceDay(days).date,
    '2026-12-01',
    'without a stamp the fastest day overall still wins, as before'
  );
  assert.equal(
    bestPerformanceDay(days.slice(0, 1), { streetResetDate: '2026-12-10' }),
    null,
    'a route whose only fast days predate the change has no Best Performance yet'
  );
  console.log('OK: Best Performance skips pre-change days when stamped');
}

// ── Office consumers do not see the stamp ────────────────────────
{
  // The office pace factor: fitted from the route's usable office
  // pairs over its WHOLE history. Days on both sides of a stamp
  // count, because casing pace is the carrier's, not the
  // territory's. The function takes no stamp at all.
  const spanning = [
    ...dayRange('2026-06-01', 4, { officeTime: 60, predictedOfficeTime: 50 }),
    ...dayRange('2026-06-11', 4, { officeTime: 60, predictedOfficeTime: 50 }),
  ];
  const pace = officePaceFromHistory(spanning);
  assert.equal(pace.daysUsed, 8, 'office pace counts days from both sides of a route change');
  assert.ok(Math.abs(pace.factor - 1.2) < 1e-9, 'the pace factor is the whole-history ratio, unchanged');

  // Boxholder credit: one piece per stop on file, footage when
  // there is no count. The helper takes no stamp; the flow's
  // re-asked count is what changes the answer, exactly as the
  // proposal specifies.
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 500, flatsPerFoot: 115, lettersPerFoot: 227 }),
    { flatsPieces: 500, lettersPieces: 0, pieces: 500, source: 'stops' },
    'stops on file price the boxholder, as before'
  );
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: null, casedBoxholderFeet: 2, flatsPerFoot: 115, lettersPerFoot: 227 }),
    { flatsPieces: 230, lettersPieces: 0, pieces: 230, source: 'footage' },
    'no count on file prices by footage, as before'
  );

  // Source pins: the office modules carry no trace of the stamp,
  // and the prediction path still feeds them the raw history.
  for (const rel of ['../src/utils/departPrediction.js', '../src/utils/casedBoxholder.js', '../src/utils/paidCrossings.js']) {
    const src = read(rel);
    assert.ok(!src.includes('streetResetDate') && !src.includes('street_reset_date'), `${rel} never reads the stamp`);
  }
  const pred = read('../src/services/predictionService.js');
  assert.ok(pred.includes('officePaceFromHistory(history)'), 'the office pace still fits on the full history');
  assert.ok(pred.includes('typicalPmOfficeMinutes(history)'), 'the PM office estimate still reads the full history');

  // The paid paths in routeStats never read the stamp either: the
  // only stamp reference in the file is inside bestPerformanceDay.
  const stats = read('../src/utils/routeStats.js');
  const paid = stats.slice(stats.indexOf('export function paidMinutesOfDay'), stats.indexOf('export function bestPerformanceDay'));
  assert.ok(!paid.includes('streetResetDate'), 'paid-hours paths keep the whole history');
  console.log('OK: office pace, office pairs, boxholder math, and pay paths are stamp-blind');
}

// ── Wiring: every street consumer is connected ───────────────────
{
  const pred = read('../src/services/predictionService.js');
  assert.ok(pred.includes('calculatePerRouteModelPrediction(') && pred.includes('streetResetDate: routeConfig?.streetResetDate ?? null'),
    'the morning model receives the stamp from the route config');
  assert.ok(pred.includes('daysOnOrAfterRouteChange('), 'the cold-start mean stops at the stamp');
  assert.ok(pred.includes('selectDecemberPool(historyToUse, toDateString())'),
    'the cold-start pool is still selected on the fallback days, as pinned by test-cold-start');
  assert.ok(pred.includes('calculateSimplePrediction(decemberPool.daysUsed)'),
    'the cold-start mean still runs over the pool days');

  const model = read('../src/services/perRouteModelService.js');
  assert.ok(model.includes('daysOnOrAfterRouteChange('), 'the model filters its cleaned days at the stamp');
  assert.ok(model.includes("opts.streetResetDate ?? null"), 'the model and the impact summary take the stamp as an option');

  const sim = read('../src/services/similarWaypointService.js');
  assert.ok(sim.includes('cleanDaysForMatching(history, targetDateStr, streetResetDate = null)')
    || sim.includes('streetResetDate = null'), 'matching cleans with the stamp');
  assert.ok(sim.includes('isBeforeRouteChange(d.date, streetResetDate)'), 'matching drops pre-change days');
  assert.ok(sim.includes('selectDecemberPool(clean, targetDateStr)'), 'the shared December selection is untouched');

  const wp = read('../src/services/waypointPredictionService.js');
  assert.ok(wp.includes('streetResetDate'), 'waypoint prediction passes the stamp into the ranking');

  const toss = read('../src/services/segmentTossService.js');
  assert.ok(toss.includes('selectDecemberPool(priors, date)'), 'flagging still selects priors through the shared pool');
  assert.ok(toss.includes('isBeforeRouteChange(d.date, streetResetDate)'), 'flagging priors stop at the stamp');

  const waypointsScreen = read('../src/components/screens/WaypointsScreen.jsx');
  assert.ok(waypointsScreen.includes('streetResetDate: routeConfig?.streetResetDate ?? null'),
    'the Street screen passes its route config stamp to the chain');

  const today = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(today.includes('getCurrentRouteConfig()?.streetResetDate ?? null'),
    'the End of Day segment review passes the current route stamp');

  const store = read('../src/stores/routeStore.js');
  assert.ok(store.includes('streetResetDate: route.street_reset_date ?? null'), 'the store maps the stamp off the route row');
  assert.ok(store.includes('applyRouteChange'), 'the store carries the flow action');
  assert.ok(store.includes('streetResetDate: null'), 'the no-route fallback config carries no stamp');

  const settings = read('../src/components/screens/SettingsScreen.jsx');
  assert.ok(settings.includes('My route changed'), 'Settings offers the flow on the route card');
  assert.ok(settings.includes('<RouteChangedDialog'), 'Settings renders the one shared dialog');
  assert.ok(settings.includes('street learning counts from that day'), 'a stamped route says so on its card');

  // Build 2 of item 102 (2026.12.101) moved the impact summary and
  // the stats summary call sites off the History tab onto the
  // per-route Stats panel; the stamp pins follow the calls there.
  const panelScreen = read('../src/components/screens/RouteStatsScreen.jsx');
  assert.ok(panelScreen.includes('getRouteImpactSummary(') && panelScreen.includes('streetResetDate: route?.streetResetDate ?? null'),
    'the panel passes the stamp to the impact summary');
  // Build .100 (checklist item 102) moved the stats summary into
  // utils/routePanelStats.js, shared with the per-route Stats
  // panel; the Best Performance stamp pin follows the call there,
  // and the panel is pinned feeding its route's stamp into the summary.
  const panelStats = read('../src/utils/routePanelStats.js');
  assert.ok(panelStats.includes('bestPerformanceDay(safeHistory, { streetResetDate })'),
    'the shared stats summary passes the stamp to Best Performance');
  assert.ok(panelScreen.includes('computeRouteStatsSummary(rows, {'),
    'the panel passes the stamp into the shared summary');
  // Item 56 (.63) retired the Stats day cards (Day History, Daily
  // Volume Log), so Stats no longer renders day cards to label; the
  // History pin below is the surviving label check.
  const statsScreen = read('../src/components/screens/StatsScreen.jsx');
  assert.ok(!statsScreen.includes('Before the change'), 'Stats no longer labels pre-change days (item 56); History does');

  const historyScreen = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
  assert.ok(historyScreen.includes('street_reset_date'), 'History reads the stamp off the route row');
  assert.ok(historyScreen.includes('Before the change'), 'History labels pre-change days');
  console.log('OK: stamp wiring reaches every street consumer');
}

// ── The write itself: stamp and stops, nothing else ──────────────
{
  const svc = read('../src/services/routeChangeService.js');
  assert.ok(svc.includes('street_reset_date: stamp'), 'the write stamps the date');
  assert.ok(svc.includes('stops: parsedStops'), 'the write saves the re-asked count');
  assert.ok(!svc.includes('exclude_from_averages') && !svc.includes('excludeFromAverages'),
    'the stamp is not the averages exclusion: no day is ever marked');
  assert.ok(!svc.includes('waypoints') && !svc.includes('route_history'),
    'the write touches the route record only: old days and old stops are archived in place');

  const util = read('../src/utils/routeChange.js');
  // The util's header names the exclusion once, on purpose: it is
  // the documented reason the stamp is a different mechanism. What
  // must never happen is the code reading or writing the flag.
  assert.ok(!util.includes('excludeFromAverages'),
    'the rules module never reads or writes the exclusion flag');
  assert.ok(util.includes('deliberately NOT'),
    'the header states the stamp is not the exclusion, so nobody "simplifies" it into one');
  assert.ok(!util.includes('—') && !svc.includes('—'), 'carrier copy carries no em dashes');

  const dialog = read('../src/components/shared/RouteChangedDialog.jsx');
  for (const copy of [
    'My route changed',
    'First day on the changed route',
    'Total stops on the changed route',
    'I have not counted my stops yet',
    'Save the change',
    'Update my stop list',
    'Your office numbers did not move',
  ]) {
    assert.ok(dialog.includes(copy) || read('../src/utils/routeChange.js').includes(copy), `the flow says: ${copy}`);
  }
  assert.ok(!dialog.includes('—'), 'dialog copy carries no em dashes');
  console.log('OK: the write is stamp plus stops, verified, nothing else');
}

// ── The migration record and the What's New entry ────────────────
{
  const migration = read('../supabase/migrations/20261227000000_add_street_reset_date_to_routes.sql');
  assert.ok(
    migration.includes('ADD COLUMN IF NOT EXISTS street_reset_date date'),
    'the repo records the exact statement applied by hand in the dashboard'
  );

  const whatsNew = read('../src/whatsNew.js');
  const entry = whatsNew.slice(whatsNew.indexOf("id: '2026.12.46'"), whatsNew.indexOf("id: '2026.12.45'"));
  assert.ok(entry.includes('My route changed'), 'What\'s New 2026.12.46 names the flow');
  assert.ok(entry.includes('before the change'), 'What\'s New 2026.12.46 states the archiving');
  assert.ok(!entry.includes('—'), 'What\'s New copy carries no em dashes');
  console.log('OK: migration recorded; What\'s New 2026.12.46 present');
}

console.log('test-route-change: all assertions passed');
