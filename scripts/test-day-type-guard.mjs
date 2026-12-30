#!/usr/bin/env node
// Unit tests for the day-type minimum-days guard (Dana, Dec 28, 2026;
// prediction-miss analysis of the same day, checklist item 68).
//
// The miss: Dana's Dec 28, 2026 street prediction carried a +84-minute
// Monday line fitted from a December pool of 15 clean days holding
// exactly ONE Monday — Dec 21, the heaviest day of the season (street
// 727). Shrinkage blends by TOTAL pool size, so a 1-day Monday spoke
// at nearly full fitted strength. The guard (MIN_DAY_TYPE_DAYS = 3):
// a day type with fewer than 3 raw days in the fit pool resolves to
// its POOLED weight instead of the route's fitted/shrunk value; at 3
// or more, fitting and shrinkage run exactly as before. Judged per
// fit, like the flag gate judges per pool: the December fit and the
// previous-months fit are counted separately.
//
// Covered:
//  - Monday count 1 and 2 -> pooled weight, exactly.
//  - Monday count exactly 3 -> the fitted/shrunk route value.
//  - Saturday and day-after-holiday guarded the same way.
//  - Per-term independence inside one fit.
//  - Per-fit judgment end to end: a December Monday prices off the
//    pooled Monday (December pool has 1 Monday) while a November
//    Monday in the same history prices off the fitted Monday
//    (previous-months pool has 4).
//  - Dana's Dec 28 as a fixture: pooled Monday -> day-type line +23,
//    street point ~529 (pre-fix 590, actual 514).
//  - Flag behavior unchanged (the full flag suite is
//    test-day-flags.mjs; one threshold pin here so this file states
//    the guard did not move the flag gate).
//
// Build .77 (Dana, Dec 28, 2026, later the same evening; checklist
// item 69): one scoped exception. Christmas is December's only
// federal holiday, so a December pool gains at most one
// day-after-holiday day per year; at a minimum of 3 the fitted
// day-after-Christmas weight would first price in a carrier's fourth
// December. In the December fit only, that term's minimum is 2
// (MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS). Covered below:
//  - December fit, DAH count 2 -> fitted/shrunk; count 1 -> pooled.
//  - December fit, Monday count 2 -> still pooled (exception is
//    day-after-holiday only).
//  - Previous-months fit, DAH count 2 -> still pooled (the existing
//    DAH pins above run on non-December pools and state exactly
//    this; count 3 -> fitted, also above).
//  - End to end: a December history spanning three Decembers with
//    the day after Christmas logged in two of them prices the
//    day-after-holiday term off the route's own fitted weight;
//    dropping one of those days returns it to the pooled weight.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  calculatePerRouteModelPrediction,
  cleanHistoryForModel,
  fitRouteModel,
  selectDecemberPool,
  MIN_DAY_TYPE_DAYS,
  MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS,
  POOLED_WEIGHTS,
} from '../src/services/perRouteModelService.js';
import { RELEASES } from '../src/whatsNew.js';

const here = dirname(fileURLToPath(import.meta.url));

// ── Clean-day factory for fit-level pins ─────────────────────────────
// Constant mail, so the volume terms drop out of the fit (no variance)
// and the day-type dummies are the whole story.
function fitDay(date, dayType, streetTime, extra = {}) {
  return {
    date,
    dayType,
    streetTime,
    dps: 1000,
    pieces: 70,
    parcels: 50,
    sprs: 20,
    hasBoxholder: false,
    boxholderCount: 0,
    dayFlags: [],
    ...extra,
  };
}
const normals = (count, street = 500) =>
  Array.from({ length: count }, (_, i) => fitDay(`2026-11-${String(2 + i).padStart(2, '0')}`, 'normal', street));
const typed = (type, count, street) =>
  Array.from({ length: count }, (_, i) => fitDay(`2026-10-${String(5 + i).padStart(2, '0')}`, type, street));

// ── The constant ─────────────────────────────────────────────────────
assert.equal(MIN_DAY_TYPE_DAYS, 3, 'the team minimum Dana approved is 3 days');

// ── Monday: 1 or 2 days in the pool -> pooled, exactly ───────────────
for (const count of [1, 2]) {
  const fit = fitRouteModel([...normals(12 - count), ...typed('monday', count, 700)]);
  assert.equal(
    fit.weights.mondayMin,
    POOLED_WEIGHTS.mondayMin,
    `Monday count ${count}: the fitted +200 must not speak; pooled ${POOLED_WEIGHTS.mondayMin} applies`
  );
}

// ── Monday: exactly 3 -> fitted, shrunk as before ────────────────────
// Truth +60 on 3 of 12 days: fitted 60, w = 12/42, shrunk =
// (12/42)*60 + (30/42)*24.9 = 34.93.
{
  const fit = fitRouteModel([...normals(9), ...typed('monday', 3, 560)]);
  assert.notEqual(fit.weights.mondayMin, POOLED_WEIGHTS.mondayMin, 'count 3 uses the route value');
  assert.ok(
    Math.abs(fit.weights.mondayMin - 34.93) < 1.0,
    `count 3 shrinks the fitted 60 as before: got ${fit.weights.mondayMin}, want ~34.93`
  );
}

// ── Saturday: same guard ─────────────────────────────────────────────
{
  const one = fitRouteModel([...normals(11), ...typed('saturday', 1, 580)]);
  assert.equal(one.weights.saturdayMin, POOLED_WEIGHTS.saturdayMin, 'Saturday count 1 -> pooled');
  const three = fitRouteModel([...normals(9), ...typed('saturday', 3, 580)]);
  // fitted 80, w = 12/42: (12/42)*80 + (30/42)*(-2) = 21.43
  assert.ok(
    Math.abs(three.weights.saturdayMin - 21.43) < 1.0,
    `Saturday count 3 uses fitted/shrunk: got ${three.weights.saturdayMin}, want ~21.43`
  );
}

// ── Day after a holiday: same guard ──────────────────────────────────
{
  const two = fitRouteModel([...normals(10), ...typed('day-after-holiday', 2, 600)]);
  assert.equal(two.weights.dayAfterHolidayMin, POOLED_WEIGHTS.dayAfterHolidayMin, 'DAH count 2 -> pooled');
  const three = fitRouteModel([...normals(9), ...typed('day-after-holiday', 3, 600)]);
  // fitted 100, w = 12/42: (12/42)*100 + (30/42)*42.9 = 59.21
  assert.ok(
    Math.abs(three.weights.dayAfterHolidayMin - 59.21) < 1.5,
    `DAH count 3 uses fitted/shrunk: got ${three.weights.dayAfterHolidayMin}, want ~59.21`
  );
}

// ── Per-term independence: one fit, Monday guarded, Saturday free ────
{
  const fit = fitRouteModel([...normals(9), ...typed('monday', 1, 700), ...typed('saturday', 3, 580)]);
  assert.equal(fit.weights.mondayMin, POOLED_WEIGHTS.mondayMin, 'Monday count 1 in a mixed fit -> pooled');
  // fitted Saturday 80, w = 13/43: (13/43)*80 + (30/43)*(-2) = 22.79
  assert.ok(
    Math.abs(fit.weights.saturdayMin - 22.79) < 1.5,
    `Saturday count 3 in the same fit uses its fitted value: got ${fit.weights.saturdayMin}, want ~22.79`
  );
}

// ── Dana's Dec 28, 2026 as a fixture ─────────────────────────────────
// December pool shaped like his: 15 days, ONE Monday — Dec 21 with
// his real numbers (street 727, DPS 1,718, 332 pieces). The other
// days' street is built from a mild volume formula so the fit is
// well-conditioned; Dec 21 carries +216 the formula cannot explain,
// which is exactly what the Monday dummy absorbed before the guard.
const mk = (date, dps, parcels, sprs, box, extra = 0) => ({
  date,
  dps,
  parcels,
  sprs,
  hasBoxholder: box,
  streetTime: Math.round(444 + 0.028 * dps + 0.05 * (parcels + sprs) + (box ? 30 : 0) + extra),
});
const decemberHistory = [
  mk('2026-12-01', 1200, 65, 85, false),
  mk('2026-12-02', 1300, 80, 95, true),
  mk('2026-12-03', 1150, 60, 80, false),
  mk('2026-12-04', 1300, 75, 100, false),
  mk('2026-12-05', 1250, 70, 90, false),
  mk('2026-12-08', 1350, 85, 95, false),
  mk('2026-12-09', 1180, 65, 90, true),
  mk('2026-12-10', 1290, 72, 96, false),
  mk('2026-12-11', 1280, 80, 100, true),
  mk('2026-12-12', 1220, 62, 86, false),
  mk('2026-12-15', 1330, 82, 93, false),
  mk('2026-12-16', 1260, 74, 98, true),
  mk('2026-12-17', 1190, 64, 88, false),
  mk('2026-12-18', 1310, 78, 102, false),
  mk('2026-12-21', 1718, 146, 186, false, 216),
];
{
  const clean = cleanHistoryForModel(decemberHistory);
  const pool = selectDecemberPool(clean, '2026-12-28');
  assert.equal(pool.usingDecember, true, 'fixture uses the December pool');
  const mondays = pool.daysUsed.filter((d) => d.dayType === 'monday').length;
  assert.equal(mondays, 1, 'fixture December pool holds exactly one Monday');

  const pred = calculatePerRouteModelPrediction(
    { dps: 1001, parcels: 100, sprs: 133, hasBoxholder: false },
    decemberHistory,
    '2026-12-28'
  );
  assert.equal(
    pred.modelWeights.mondayMin,
    POOLED_WEIGHTS.mondayMin,
    'the December Monday term resolves to the pooled weight'
  );
  const dayTypeLine = pred.modelBreakdown.find((l) => l.key === 'dayType');
  assert.ok(
    Math.abs(dayTypeLine.minutes - 23) <= 1,
    `day-type line ~+23 with the guard: got ${dayTypeLine.minutes}`
  );
  assert.ok(
    Math.abs(pred.streetTime - 529) <= 3,
    `street point ~529 with the guard (pre-fix 590, actual 514): got ${pred.streetTime}`
  );

  // Contrast: give that Monday two heavy partners (count 3) and the
  // fitted Monday speaks again — this is the number the guard held back.
  const threeMondays = [
    ...decemberHistory,
    mk('2026-12-07', 1718, 146, 186, false, 216),
    mk('2026-12-14', 1718, 146, 186, false, 216),
  ];
  const pred3 = calculatePerRouteModelPrediction(
    { dps: 1001, parcels: 100, sprs: 133, hasBoxholder: false },
    threeMondays,
    '2026-12-28'
  );
  assert.ok(
    pred3.modelWeights.mondayMin > 60,
    `count 3 lets the fitted Monday speak: got ${pred3.modelWeights.mondayMin}`
  );
}

// ── Judged separately per fit, end to end ────────────────────────────
// Previous-months pool: 18 days, FOUR Mondays at +60 — its fitted
// Monday is earned. The December pool above has one Monday. A
// November Monday prediction must use the fitted Monday; a December
// Monday prediction in the SAME history must use the pooled one.
{
  const prev = [];
  const prevDates = [
    '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09',
    '2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16',
    '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23',
    '2026-11-02', '2026-11-03', '2026-11-04',
  ];
  prevDates.forEach((date, i) => {
    const dps = 1150 + ((i * 37) % 250);
    const parcels = 60 + ((i * 13) % 30);
    const sprs = 80 + ((i * 7) % 25);
    prev.push(mk(date, dps, parcels, sprs, false));
  });
  // Mondays Oct 5, 12, 19 and Nov 2 run +60 (the mk formula has no
  // Monday term, so add it to those four days' street directly).
  for (const row of prev) {
    if (['2026-10-05', '2026-10-12', '2026-10-19', '2026-11-02'].includes(row.date)) {
      row.streetTime += 60;
    }
  }
  const history = [...prev, ...decemberHistory];
  const clean = cleanHistoryForModel(history);
  const pools = selectDecemberPool(clean, '2026-11-23');
  const prevMondays = pools.previousMonthsDays.filter((d) => d.dayType === 'monday').length;
  assert.equal(prevMondays, 4, 'fixture previous-months pool holds 4 Mondays');

  const todayMail = { dps: 1200, parcels: 70, sprs: 95, hasBoxholder: false };
  const novPred = calculatePerRouteModelPrediction(todayMail, history, '2026-11-23');
  assert.notEqual(
    novPred.modelWeights.mondayMin,
    POOLED_WEIGHTS.mondayMin,
    'November Monday: previous-months fit uses its own fitted Monday'
  );
  assert.ok(
    novPred.modelWeights.mondayMin > 33,
    `November fitted Monday ~38 (fitted 60, w = 18/48): got ${novPred.modelWeights.mondayMin}`
  );
  const decPred = calculatePerRouteModelPrediction(todayMail, history, '2026-12-28');
  assert.equal(
    decPred.modelWeights.mondayMin,
    POOLED_WEIGHTS.mondayMin,
    'December Monday in the same history: December fit judged on its own pool -> pooled'
  );
}

// ── The .77 December exception ───────────────────────────────────────
// December-dated fixtures: fitRouteModel reads the pool itself to
// tell a December fit from a previous-months fit (the same per-day
// December test selectDecemberPool applies).
const decNormals = (count, street = 500) =>
  Array.from({ length: count }, (_, i) => fitDay(`2026-12-${String(1 + i).padStart(2, '0')}`, 'normal', street));
const decTyped = (type, count, street) =>
  Array.from({ length: count }, (_, i) => fitDay(`2026-12-${String(15 + i).padStart(2, '0')}`, type, street));

assert.equal(MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS, 2, "Dana's lowered December DAH minimum is 2 days");

{
  // DAH count 2 in a December pool -> fitted/shrunk (same numbers as
  // the count-3 pin above: fitted 100, w = 12/42 -> ~59.21).
  const two = fitRouteModel([...decNormals(10), ...decTyped('day-after-holiday', 2, 600)]);
  assert.notEqual(
    two.weights.dayAfterHolidayMin,
    POOLED_WEIGHTS.dayAfterHolidayMin,
    'December DAH count 2 uses the route value under the exception'
  );
  assert.ok(
    Math.abs(two.weights.dayAfterHolidayMin - 59.21) < 1.5,
    `December DAH count 2 shrinks the fitted 100 as usual: got ${two.weights.dayAfterHolidayMin}, want ~59.21`
  );
  // DAH count 1 in a December pool -> pooled, exactly.
  const one = fitRouteModel([...decNormals(11), ...decTyped('day-after-holiday', 1, 600)]);
  assert.equal(
    one.weights.dayAfterHolidayMin,
    POOLED_WEIGHTS.dayAfterHolidayMin,
    'December DAH count 1 -> pooled (one December logged is not enough)'
  );
  // Monday count 2 in a December pool -> still pooled: the exception
  // belongs to the day-after-holiday term only.
  const mon = fitRouteModel([...decNormals(10), ...decTyped('monday', 2, 700)]);
  assert.equal(
    mon.weights.mondayMin,
    POOLED_WEIGHTS.mondayMin,
    'December Monday count 2 -> pooled (Monday keeps the minimum of 3)'
  );
  // Saturday count 2 in a December pool -> still pooled, same reason.
  const sat = fitRouteModel([...decNormals(10), ...decTyped('saturday', 2, 580)]);
  assert.equal(
    sat.weights.saturdayMin,
    POOLED_WEIGHTS.saturdayMin,
    'December Saturday count 2 -> pooled (Saturday keeps the minimum of 3)'
  );
}

// ── The .77 exception end to end: two Decembers logged ───────────────
// December history spanning three Decembers (the pool spans years),
// with the day after Christmas logged in two of them, each running
// +100 the volume formula cannot explain. A Dec 26, 2026 prediction
// must price the day-after-holiday term off the route's own fitted
// weight; drop one logged day after Christmas and the same
// prediction falls back to the pooled weight.
{
  const dahHistory = [
    mk('2024-12-02', 1200, 65, 85, false),
    mk('2024-12-03', 1300, 80, 95, false),
    mk('2024-12-04', 1150, 60, 80, false),
    mk('2024-12-26', 1250, 70, 90, false, 100),
    mk('2025-12-01', 1220, 62, 86, false),
    mk('2025-12-02', 1330, 82, 93, false),
    mk('2025-12-03', 1190, 64, 88, false),
    mk('2025-12-26', 1280, 80, 100, false, 100),
    mk('2026-12-01', 1200, 65, 85, false),
    mk('2026-12-02', 1300, 80, 95, false),
    mk('2026-12-03', 1150, 60, 80, false),
    mk('2026-12-04', 1300, 75, 100, false),
  ];
  const pool = selectDecemberPool(cleanHistoryForModel(dahHistory), '2026-12-26');
  const dahCount = pool.daysUsed.filter((d) => d.dayType === 'day-after-holiday').length;
  assert.equal(dahCount, 2, 'fixture December pool holds two day-after-Christmas days across years');

  const todayMail = { dps: 1200, parcels: 70, sprs: 95, hasBoxholder: false };
  const pred = calculatePerRouteModelPrediction(todayMail, dahHistory, '2026-12-26');
  assert.notEqual(
    pred.modelWeights.dayAfterHolidayMin,
    POOLED_WEIGHTS.dayAfterHolidayMin,
    'two Decembers logged: the December fit uses its own fitted day-after-holiday weight'
  );
  assert.ok(
    pred.modelWeights.dayAfterHolidayMin > POOLED_WEIGHTS.dayAfterHolidayMin,
    `fitted DAH sits above the pooled ${POOLED_WEIGHTS.dayAfterHolidayMin}: got ${pred.modelWeights.dayAfterHolidayMin}`
  );

  const oneDecember = dahHistory.filter((d) => d.date !== '2024-12-26');
  const predOne = calculatePerRouteModelPrediction(todayMail, oneDecember, '2026-12-26');
  assert.equal(
    predOne.modelWeights.dayAfterHolidayMin,
    POOLED_WEIGHTS.dayAfterHolidayMin,
    'one December logged: the December fit still takes the pooled day-after-holiday weight'
  );
}

// ── Flag gate unmoved ────────────────────────────────────────────────
{
  const defs = [{ id: 'fx', name: 'FX' }];
  const withFlag = (flaggedCount) => {
    const days = normals(16);
    for (let i = 0; i < flaggedCount; i++) {
      days[i] = { ...days[i], streetTime: 540, dayFlags: ['fx'] };
    }
    return fitRouteModel(days, defs);
  };
  assert.equal(withFlag(4).flags[0].learned, false, 'flag at 4 days still learning (gate is 5)');
  const five = withFlag(5).flags[0];
  assert.equal(five.learned, true, 'flag at 5 days learned');
  assert.ok(Math.abs(five.minutes - 40) < 2, `flag cost still fitted as-is: got ${five.minutes}, want ~40`);
}

// ── Source pins ──────────────────────────────────────────────────────
{
  const src = readFileSync(join(here, '../src/services/perRouteModelService.js'), 'utf8');
  assert.ok(src.includes('export const MIN_DAY_TYPE_DAYS = 3'), 'guard constant exported at 3');
  assert.ok(
    src.includes('export const MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS = 2'),
    'December DAH exception constant exported at 2'
  );
  assert.ok(src.includes("countType('monday')"), 'Monday term resolves through the guard');
  assert.ok(src.includes("countType('saturday')"), 'Saturday term resolves through the guard');
  assert.ok(src.includes("countType('day-after-holiday')"), 'DAH term resolves through the guard');
  assert.equal(RELEASES[0].id, '2026.12.106', "What's New entry for the current build is on top");
}

console.log(
  'day-type-guard ok: MIN_DAY_TYPE_DAYS =', MIN_DAY_TYPE_DAYS,
  '| MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS =', MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS
);
