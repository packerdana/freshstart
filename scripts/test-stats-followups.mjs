#!/usr/bin/env node
// Unit tests for the four small follow-ups (Dana approved all four
// Dec 27, 2026; What's New 2026.12.52). Each makes a leftover corner
// follow a rule Dana already set:
//
// 1. Item 3 follow-up (.30): the two StatsScreen lunchDeduction
//    call sites still floor-tested an own-route gross. Both ran
//    the floor test on grossDayMinutes, the whole worked day,
//    helping included: the average-day composition builds it from
//    the day's fields under their codes with the day's recorded
//    helping minutes (736) fed from the off-route map, and the Day
//    History detail ran it over the day's full code map, the same
//    gross History stores for the day. SUPERSEDED IN PART by item
//    56 (.63): the Day History card is retired from Stats, so one
//    site remains (the average-day composition); the Timeline's
//    own totals come from the history service, whose gross is
//    pinned in test-gross-minutes.mjs.
// 2. Item 6 follow-up (.33): the 3996 card (overEightByWeekday)
//    now reads the paid path (usablePaidDays /
//    paidHoursMinutesOfDay), the same one the workweek totals use,
//    so a marked annual or sick day counts its filled paid 480 and
//    LWOP / left-early days count worked minutes. The fill still
//    reaches no average: usableDays is untouched (also pinned in
//    test-short-day-pay.mjs section (g)).
// 3. Rec 3 follow-up (.38): StatsScreen's average-day 744 block no
//    longer caps its own average at its own inline P85. It reads
//    typicalPmOfficeMinutes (the one place the rule lives): the
//    composition builds on the median, and P85 is labeled as the
//    cushion the safe headline adds.
// 4. Rec 7 follow-up (.42): the weekly tester accuracy script
//    (routewise-team/tester-accuracy.mjs, outside this repo) grades
//    the frozen morning capture where one exists for the day and
//    tags every graded day 'capture' or 'saved'. Pinned by source
//    below; verified live against the database Dec 27, 2026 (10
//    capture days re-graded, all 10 differing from the saved
//    prediction they replaced).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { grossDayMinutes, lunchDeduction } from '../src/utils/dayMarks.js';
import { overEightByWeekday, usableDays } from '../src/utils/routeStats.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

assert.ok(RELEASES.some((r) => r.id === '2026.12.52'), 'What\'s New carries the 2026.12.52 release');

// --- 1. StatsScreen lunch sites run on the unified gross ---------
// Build .100 (checklist item 102) moved the average-day composition
// out of StatsScreen into utils/routePanelStats.js, shared with the
// per-route Stats panel. Build 2 (2026.12.101) moved the call site
// itself: the History tab no longer runs the composition at all,
// and the panel runs it on the route it is opened for. The pins
// below follow the composition to its one remaining home.
const statsScreen = read('src/components/screens/StatsScreen.jsx');
const panelScreen = read('src/components/screens/RouteStatsScreen.jsx');
const panelStats = read('src/utils/routePanelStats.js');
assert.ok(panelScreen.includes('computeAverageTimes, computeAverageOvertime, routeDayDonutSlices } from \'../../utils/routePanelStats\''),
  'the panel imports the shared composition from routePanelStats');
assert.ok(panelScreen.includes('computeAverageTimes(rows, {'),
  'the panel runs the shared composition on its route rows');
assert.ok(!statsScreen.includes('computeAverageTimes'),
  'the History tab no longer runs the composition (Build 2)');
assert.ok(panelStats.includes('grossDayMinutes'), 'routePanelStats imports grossDayMinutes');
assert.equal(
  (panelStats.match(/grossMinutes: grossDayMinutes\(/g) || []).length, 1,
  'the one remaining lunchDeduction site (the average-day composition) floor-tests grossDayMinutes; the Day History site retired with its card (item 56)');
assert.ok(panelStats.includes("'736': Number(offRouteMap?.[d.date]?.minutes || 0) || 0"),
  'the average-day composition feeds recorded helping (736) into the gross');
assert.ok(!statsScreen.includes('grossMinutes: grossDayMinutes(codes)'),
  'the Day History detail is gone from StatsScreen (item 56); its floor test retired with the card');
assert.ok(!panelStats.includes('grossMinutes: grossDayMinutes(codes)'),
  'the Day History floor test did not move into the shared composition');
assert.ok(!statsScreen.includes('grossMinutes: m722 + m721 + m744'),
  'the own-route-only gross never returned');
assert.ok(!panelStats.includes('grossMinutes: m722 + m721 + m744'),
  'the own-route-only gross is not in the shared composition');
assert.ok(!statsScreen.includes('+ (Number(d.pmOfficeTime ?? d.pm_office_time ?? 0) || 0),\n      lunchMinutes: routeLunch'),
  'the own-route-only gross is gone from the average-day composition');
assert.ok(!panelStats.includes('+ (Number(d.pmOfficeTime ?? d.pm_office_time ?? 0) || 0),\n      lunchMinutes: routeLunch'),
  'the own-route-only gross is gone from the shared composition');

// The behavior the wiring buys: 350 own minutes plus 60 helping is
// a 410-minute worked day, over the six-hour floor, so lunch comes
// out; the same day without helping keeps its lunch.
{
  const gross = grossDayMinutes({ '722': 60, '721': 280, '744': 10, '736': 60 });
  assert.equal(gross, 410);
  assert.equal(lunchDeduction({ grossMinutes: gross, lunchMinutes: 30, noLunch: false }), 30,
    'helping pushes the day over the floor and lunch comes out');
  assert.equal(
    lunchDeduction({ grossMinutes: grossDayMinutes({ '722': 60, '721': 280, '744': 10 }), lunchMinutes: 30, noLunch: false }),
    0, 'own-route minutes alone stay under the floor');
  // Break rows never count toward the floor.
  assert.equal(grossDayMinutes({ '722': 60, '721': 280, '744': 10, 'BRK_LUNCH': 30 }), 350);
}
console.log('item 1 (StatsScreen lunch gross) ok');

// --- 2. The 3996 card reads the paid path -------------------------
// Mon Dec 14, 2026 short days (60 office + 100 street + 0 PM = 160
// gross, under the floor, net worked 160), one per mark.
const today = new Date(2026, 11, 17, 12);
const shortDay = (mark) => ({
  date: '2026-12-14',
  officeTime: 60, streetTime: 100, pmOfficeTime: 0,
  dailyLog: mark ? { shortDayReason: mark } : {},
  excludeFromAverages: mark === 'annual_leave' || mark === 'sick' || mark === 'lwop',
  exclusion_reason: mark || null,
});
{
  const annual = overEightByWeekday([shortDay('annual_leave')], today);
  assert.equal(annual.rows.length, 1, 'the 3996 card counts the annual day');
  assert.equal(annual.rows[0].avgPaidMinutes, 480, 'annual fills to a paid 480 on the card');
  assert.equal(annual.rows[0].overDays, 0, 'a filled day is never a day over eight');

  const lwop = overEightByWeekday([shortDay('lwop')], today);
  assert.equal(lwop.rows.length, 1, 'the 3996 card counts the LWOP day');
  assert.equal(lwop.rows[0].avgPaidMinutes, 160, 'LWOP counts worked minutes only');

  const leftEarly = overEightByWeekday([shortDay('left_early')], today);
  assert.equal(leftEarly.rows[0].avgPaidMinutes, 160, 'left early counts worked minutes only');

  // The shared path still never sees a marked day: no average
  // anywhere is built on the fill.
  assert.equal(usableDays([shortDay('annual_leave')], today).length, 0,
    'usableDays still leaves the marked day out');
}
console.log('item 2 (3996 card paid path) ok');

// --- 3. The average-day 744 block follows .38 ----------------------
// The block moved with the composition into routePanelStats.js in
// build .100; the pins follow it, and the P85 cushion label stays
// pinned where the card renders it, on the per-route Stats panel
// since Build 2 (2026.12.101).
assert.ok(panelStats.includes('typicalPmOfficeMinutes(days)'),
  'the average-day block reads typicalPmOfficeMinutes');
assert.ok(panelStats.includes('typicalPmOfficeMinutes } from \'./paidCrossings.js\''),
  'routePanelStats imports typicalPmOfficeMinutes from paidCrossings');
assert.ok(!statsScreen.includes('P85 cap'), 'the old P85 cap label is gone');
assert.ok(!panelStats.includes('P85 cap'), 'the old P85 cap label is not in the shared composition');
assert.ok(!statsScreen.includes('min(avg 744'), 'the old min(avg, P85) footnote is gone');
assert.ok(!panelStats.includes('min(avg 744'), 'the old min(avg, P85) footnote is not in the shared composition');
assert.ok(!statsScreen.includes('Math.ceil(0.85 * sorted.length)'),
  'the inline P85 computation is gone from StatsScreen');
assert.ok(!panelStats.includes('Math.ceil(0.85 * sorted.length)'),
  'the inline P85 computation is not in the shared composition');
assert.ok(panelScreen.includes('P85 cushion'), 'P85 is labeled as the cushion');
assert.ok(panelStats.includes('pm744Used: pmTypical.used'),
  'the composition builds on the median (typicalPmOfficeMinutes used)');
console.log('item 3 (average-day 744 median) ok');

// --- 4. The accuracy script grades the morning capture ------------
{
  const script = readFileSync(join(root, '..', 'routewise-team', 'tester-accuracy.mjs'), 'utf8');
  assert.ok(script.includes('morningPrediction'), 'the script reads the morning capture');
  assert.ok(script.includes('daily_log'), 'the script fetches daily_log');
  assert.ok(script.includes("'capture'") && script.includes("'saved'"),
    'every graded day is tagged capture or saved');
  assert.ok(script.includes('captureDays') && script.includes('savedDays'),
    'each route reports its capture and saved day counts');
}
console.log('item 4 (accuracy report capture grading) ok');

// --- 5. Item 58 (.64): records respect exclusions + Packages record --
// Dana found his Parcels record (333, Nov 18, 2026) sitting on a day
// he had already excluded from averages, whose saved split was the
// combined scanner total in the parcels box. Two rulings, Dec 27,
// 2026: a day marked off holds no record, and the card gains a
// Packages record (parcels + SPRs combined; parcels are the
// bigger-than-a-shoebox pieces, SPRs the small ones).
{
  const { calculateRecordDays, formatRecordValue } = await import('../src/services/recordStatsService.js');

  // The Dana-shaped fixture: the excluded Nov 18 day must not hold
  // the parcels record; Dec 21 holds packages, parcels, and SPRs;
  // Oct 13 keeps DPS. (Shapes from his real route 25 data, verified
  // Dec 27, 2026; fixtures, not live data.)
  const danaShape = [
    { date: '2026-10-13', dps: 2945, letters: 0.5, flats: 1, parcels: 50, spurs: 40 },
    { date: '2026-11-18', dps: 1175, letters: 0.25, flats: 1.25, parcels: 333, spurs: 0, exclude_from_averages: true },
    { date: '2026-12-21', dps: 1718, letters: 0.35, flats: 1.5, parcels: 146, spurs: 186 },
  ];
  const rec = calculateRecordDays(danaShape);
  assert.equal(rec.parcels.value, 146, 'the excluded 333 day holds no parcels record');
  assert.equal(rec.parcels.date, '2026-12-21', 'parcels record date is the December day');
  assert.equal(rec.spurs.value, 186, 'SPRs record value');
  assert.equal(rec.spurs.date, '2026-12-21', 'SPRs record date');
  assert.equal(rec.packages.value, 332, 'packages record is parcels + SPRs combined');
  assert.equal(rec.packages.date, '2026-12-21', 'packages record date');
  assert.equal(rec.dps.value, 2945, 'DPS record value');
  assert.equal(rec.dps.date, '2026-10-13', 'DPS record date');

  // An excluded day holding the max in EVERY category (camelCase
  // spelling, as converted history rows carry it) yields every
  // record to the non-excluded day.
  const camelExcluded = [
    { date: '2026-12-01', dps: 9999, letters: 9, flats: 9, parcels: 900, spurs: 900, excludeFromAverages: true },
    { date: '2026-12-02', dps: 100, letters: 1, flats: 1, parcels: 10, spurs: 10 },
  ];
  const rec2 = calculateRecordDays(camelExcluded);
  for (const k of ['dps', 'letters', 'flats', 'parcels', 'spurs', 'packages']) {
    assert.equal(rec2[k].date, '2026-12-02', `excluded day holds no ${k} record (camelCase flag)`);
  }
  assert.equal(rec2.packages.value, 20, 'packages sums the surviving day only');

  // The packages winner need not be the parcels or SPRs winner:
  // the date tracks the day with the biggest combined total.
  const splitWinners = [
    { date: '2026-12-03', dps: 0, letters: 0, flats: 0, parcels: 100, spurs: 0 },
    { date: '2026-12-04', dps: 0, letters: 0, flats: 0, parcels: 0, spurs: 100 },
    { date: '2026-12-05', dps: 0, letters: 0, flats: 0, parcels: 60, spurs: 60 },
  ];
  const rec3 = calculateRecordDays(splitWinners);
  assert.equal(rec3.packages.value, 120, 'packages is the max daily sum');
  assert.equal(rec3.packages.date, '2026-12-05', 'packages date tracks the combined winner');
  assert.equal(rec3.parcels.date, '2026-12-03', 'parcels winner is its own day');
  assert.equal(rec3.spurs.date, '2026-12-04', 'SPRs winner is its own day');

  // Every day excluded means no records at all.
  assert.equal(
    calculateRecordDays([{ date: '2026-12-06', dps: 500, parcels: 50, spurs: 50, exclude_from_averages: true }]),
    null,
    'all days excluded returns null');

  // The Packages line formats as pieces, like parcels.
  assert.equal(formatRecordValue(332, 'packages'), '332 pieces', 'packages formats as pieces');

  // Source pins: the service checks both flag spellings (the
  // predictionService / routeStats precedent), and the card renders
  // the Packages line ahead of the Parcels line.
  const recordService = read('src/services/recordStatsService.js');
  assert.ok(recordService.includes('day.exclude_from_averages || day.excludeFromAverages'),
    'calculateRecordDays skips excluded days under both flag spellings');
  const pkgIdx = panelScreen.indexOf('recordDays.packages');
  const parcelsIdx = panelScreen.indexOf('recordDays.parcels');
  assert.ok(pkgIdx > -1, 'the Record Day card renders the Packages line');
  assert.ok(pkgIdx < parcelsIdx, 'the Packages line sits before the Parcels line');
  assert.ok(panelScreen.includes("formatRecordValue(recordDays.packages.value, 'packages')"),
    'the Packages line formats through the packages category');

  // What's New 2026.12.64 pinned, no em dashes.
  assert.ok(RELEASES.some((r) => r.id === '2026.12.64'), 'What\'s New carries the 2026.12.64 release');
  const whatsNewSrc = read('src/whatsNew.js');
  const entry64 = whatsNewSrc.slice(whatsNewSrc.indexOf("id: '2026.12.64'"), whatsNewSrc.indexOf("id: '2026.12.63'"));
  assert.ok(!entry64.includes('—'), 'What\'s New 2026.12.64 has no em dashes');
}
console.log('item 58 (records respect exclusions + packages record) ok');

// --- 6. Item 58 follow-up (.65): SPRs ride the converted shape -----
// Dana checked .64 on his phone and found Packages and Parcels
// identical and no SPRs line at all. Root cause: the history the
// Stats screen actually receives has been through
// convertHistoryFieldNames, which maps the database column `spurs`
// to `sprs`. The section 5 fixtures used the raw `spurs` spelling,
// so they passed while every real converted day read day.spurs as
// undefined: the SPRs record stayed 0 (line never renders) and the
// packages sum lost its SPR half. These fixtures mirror the REAL
// converted shape (sprs, no spurs key).
{
  const { calculateRecordDays, formatRecordValue } = await import('../src/services/recordStatsService.js');

  // The Dana acceptance shape, converted spelling: Dec 21 holds all
  // three package records; the excluded Nov 18 day holds nothing.
  const convertedShape = [
    { date: '2026-10-13', dps: 2945, letters: 0.5, flats: 1, parcels: 50, sprs: 40 },
    { date: '2026-11-18', dps: 1175, letters: 0.25, flats: 1.25, parcels: 333, sprs: 0, exclude_from_averages: true },
    { date: '2026-12-21', dps: 1718, letters: 0.35, flats: 1.5, parcels: 146, sprs: 186 },
  ];
  for (const day of convertedShape) {
    assert.ok(!('spurs' in day), 'fixture mirrors the converted shape: no spurs key');
  }
  const rec = calculateRecordDays(convertedShape);
  assert.equal(rec.packages.value, 332, 'converted shape: packages counts SPRs (146 + 186)');
  assert.equal(rec.packages.date, '2026-12-21', 'converted shape: packages date');
  assert.equal(rec.parcels.value, 146, 'converted shape: parcels record');
  assert.equal(rec.parcels.date, '2026-12-21', 'converted shape: parcels date');
  assert.equal(rec.spurs.value, 186, 'converted shape: SPRs record reads day.sprs');
  assert.equal(rec.spurs.date, '2026-12-21', 'converted shape: SPRs date');
  assert.equal(rec.dps.value, 2945, 'converted shape: DPS record untouched');
  assert.equal(rec.dps.date, '2026-10-13', 'converted shape: DPS date');

  // An excluded day under the converted spelling holds nothing,
  // even with the biggest SPR count in the list.
  const convertedExcluded = [
    { date: '2026-11-18', dps: 0, letters: 0, flats: 0, parcels: 333, sprs: 500, exclude_from_averages: true },
    { date: '2026-12-21', dps: 0, letters: 0, flats: 0, parcels: 146, sprs: 186 },
  ];
  const recX = calculateRecordDays(convertedExcluded);
  assert.equal(recX.spurs.value, 186, 'excluded converted day holds no SPRs record');
  assert.equal(recX.packages.value, 332, 'excluded converted day holds no packages record');
  assert.equal(recX.parcels.value, 146, 'excluded converted day holds no parcels record');

  // The raw spelling still works through the same dual check
  // (section 5 pins it in depth; this is the direct branch pin).
  const rawShape = [
    { date: '2026-12-21', dps: 0, letters: 0, flats: 0, parcels: 146, spurs: 186 },
  ];
  const recR = calculateRecordDays(rawShape);
  assert.equal(recR.spurs.value, 186, 'raw shape: SPRs record reads day.spurs');
  assert.equal(recR.packages.value, 332, 'raw shape: packages counts SPRs');

  // SPRs format as pieces, like everything else on the card (the
  // old 'routes' wording was a leftover hidden by the missing line).
  assert.equal(formatRecordValue(186, 'spurs'), '186 pieces', 'SPRs format as pieces, not routes');

  // Source pin: the SPR count resolves both spellings.
  const recordService = read('src/services/recordStatsService.js');
  assert.ok(recordService.includes('day.sprs ?? day.spurs ?? 0'),
    'calculateRecordDays resolves SPRs under both spellings');

  // What's New 2026.12.65 pinned, no em dashes.
  assert.ok(RELEASES.some((r) => r.id === '2026.12.65'), 'What\'s New carries the 2026.12.65 release');
  const whatsNewSrc = read('src/whatsNew.js');
  const entry65 = whatsNewSrc.slice(whatsNewSrc.indexOf("id: '2026.12.65'"), whatsNewSrc.indexOf("id: '2026.12.64'"));
  assert.ok(!entry65.includes('—'), 'What\'s New 2026.12.65 has no em dashes');
}
console.log('item 58 follow-up (SPRs converted-shape fix) ok');

// --- 7. The Paycheck section in Stats (item 57, .67) -------------
// Dana went looking for a paycheck view in Stats and found none:
// Stats carried Hours by Week in hours only, and pay dollars lived
// on the EOD Estimated Pay card and the Settings pay export. The
// Paycheck card sits next to Hours by Week (which is untouched
// below: its heading and its own fine print still stand) and sums
// the shared paid rule through payEstimate's paycheck totals.
// Source pins here; the period math itself is pinned in
// test-pay-estimate.mjs.
{
  assert.ok(statsScreen.includes('estimatePaycheckTotals'),
    'StatsScreen sums the Paycheck card through estimatePaycheckTotals');
  assert.ok(statsScreen.includes('>Paycheck</h3>'),
    'the card is titled Paycheck, Dana\'s word');
  assert.ok(statsScreen.includes('This pay period so far:'),
    'the card shows the current pay period');
  assert.ok(statsScreen.includes('Last pay period:'),
    'the card shows the previous pay period');
  assert.ok(statsScreen.includes('Year to date ('),
    'the card shows the year to date');
  assert.ok(statsScreen.includes('RouteWise pay figures are ESTIMATED.'),
    'the estimate labeling matches the pay export\'s strength');
  assert.ok(statsScreen.includes('before\n            taxes and deductions; these are not official Postal Service pay figures')
    || statsScreen.includes('before taxes and deductions'),
    'the card says before taxes and deductions');
  assert.ok(statsScreen.includes('not official Postal Service pay figures'),
    'the card says the figures are not official Postal Service pay figures');
  assert.ok(statsScreen.includes('check them against your pay stub'),
    'the card invites checking the printed period dates against a pay stub');
  // Hours by Week stays as it was: heading and rows intact.
  assert.ok(statsScreen.includes('Hours by week'),
    'Hours by Week is still on Stats, untouched');
  // The deep history fetch reaches January 1 for the year to
  // date (at most one row per day), never fewer than 200 rows.
  assert.ok(statsScreen.includes('daysSinceJan1'),
    'the Stats history fetch sizes itself to reach January 1');

  // What's New 2026.12.67 pinned, no em dashes.
  assert.ok(RELEASES.some((r) => r.id === '2026.12.67'), 'What\'s New carries the 2026.12.67 release');
  const whatsNewSrc67 = read('src/whatsNew.js');
  const entry67 = whatsNewSrc67.slice(whatsNewSrc67.indexOf("id: '2026.12.67'"), whatsNewSrc67.indexOf("id: '2026.12.66'"));
  assert.ok(!entry67.includes('—'), 'What\'s New 2026.12.67 has no em dashes');
  assert.ok(entry67.includes('Paycheck'), 'What\'s New 2026.12.67 names the Paycheck section');
}
console.log('item 57 (Paycheck section in Stats) ok');

// ------------------------------------------------------------------
// Item 60 (.68): Add a missed day. A day the app was never
// opened on can be added by hand from the Paycheck section: a
// real history row, stamped in its daily_log, priced by kind
// through the one pay path (the per-kind figures are pinned in
// test-pay-estimate.mjs), labeled Added by hand in the Timeline,
// editable and deletable through Fix This Day, and pay-only: it
// reaches no model pool, no average, and no record.
import { calculateRecordDays } from '../src/services/recordStatsService.js';
import { calculateRouteAverages } from '../src/services/routeAveragesService.js';
import { cleanHistoryForModel } from '../src/services/perRouteModelService.js';
{
  const statsScreen = read('src/components/screens/StatsScreen.jsx');
  assert.ok(statsScreen.includes('Add a missed day'),
    'the Paycheck card carries the Add a missed day entry point');
  assert.ok(statsScreen.includes("from '../shared/AddMissedDay'"),
    'Stats renders the shared AddMissedDay form');
  assert.ok(statsScreen.includes('A day you add by hand with the button above is counted'),
    'the Paycheck fine print discloses that hand-added days are counted');

  const addForm = read('src/components/shared/AddMissedDay.jsx');
  assert.ok(addForm.includes('No lunch comes out of a day added by hand'),
    'the entry copy says entered hours are paid hours, no lunch out');
  assert.ok(addForm.includes('Day-off guarantee'),
    'the entry form shows the NS guarantee before saving');

  const timeline = read('src/components/screens/StreetTimeHistoryScreen.jsx');
  assert.ok(timeline.includes("'Added by hand'"),
    'the Timeline labels a hand day Added by hand');

  const editor = read('src/components/shared/FixDayEditor.jsx');
  assert.ok(editor.includes('saveManualDay') && editor.includes('deleteManualDay'),
    'Fix This Day edits and deletes a hand entry through the same service');
  assert.ok(editor.includes('Added by hand'),
    'Fix This Day opens a hand day in its own panel');

  // Pay only, no learning: the three learning pools gate on the
  // stamp, pinned by behavior, not just by source.
  const handWithVolumes = {
    date: '2026-10-15', dps: 99999, letters: 999, flats: 99, parcels: 999, sprs: 999,
    dailyLog: { manualDay: { kind: 'worked', hours: 8 } },
  };
  assert.equal(calculateRecordDays([handWithVolumes]), null,
    'a hand day alone sets no records at all (the function returns null)');
  const mixedRecords = calculateRecordDays([
    handWithVolumes,
    { date: '2026-10-14', dps: 100, letters: 10, flats: 1, parcels: 5, sprs: 5 },
  ]);
  assert.equal(mixedRecords.dps.value, 100,
    'next to a real day, the records are the real day\'s, not the hand day\'s typed volumes');
  assert.deepEqual(calculateRouteAverages([handWithVolumes]), {},
    'a hand day moves no route average');
  const normalDay = {
    date: '2026-10-14', streetTime: 400, officeTime: 60, dps: 1000, parcels: 50, sprs: 20,
  };
  assert.deepEqual(
    cleanHistoryForModel([handWithVolumes, normalDay]).map((d) => d.date),
    ['2026-10-14'],
    'a hand day never reaches the model pool',
  );

  // What's New 2026.12.68 pinned, no em dashes.
  assert.ok(RELEASES.some((r) => r.id === '2026.12.68'), 'What\'s New carries the 2026.12.68 release');
  const whatsNewSrc68 = read('src/whatsNew.js');
  const entry68 = whatsNewSrc68.slice(whatsNewSrc68.indexOf("id: '2026.12.68'"), whatsNewSrc68.indexOf("id: '2026.12.67'"));
  assert.ok(!entry68.includes('—'), 'What\'s New 2026.12.68 has no em dashes');
  assert.ok(entry68.includes('Add a missed day'), 'What\'s New 2026.12.68 names Add a missed day');
}
console.log('item 60 (Add a missed day) ok');

console.log('test-stats-followups: all assertions passed');
