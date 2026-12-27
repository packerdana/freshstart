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
const statsScreen = read('src/components/screens/StatsScreen.jsx');
assert.ok(statsScreen.includes('grossDayMinutes'),
  'StatsScreen imports grossDayMinutes');
assert.equal(
  (statsScreen.match(/grossMinutes: grossDayMinutes\(/g) || []).length, 1,
  'the one remaining StatsScreen lunchDeduction site (the average-day composition) floor-tests grossDayMinutes; the Day History site retired with its card (item 56)');
assert.ok(statsScreen.includes("'736': Number(offRouteMap?.[d.date]?.minutes || 0) || 0"),
  'the average-day composition feeds recorded helping (736) into the gross');
assert.ok(!statsScreen.includes('grossMinutes: grossDayMinutes(codes)'),
  'the Day History detail is gone from StatsScreen (item 56); its floor test retired with the card');
assert.ok(!statsScreen.includes('grossMinutes: m722 + m721 + m744'),
  'the own-route-only gross never returned');
assert.ok(!statsScreen.includes('+ (Number(d.pmOfficeTime ?? d.pm_office_time ?? 0) || 0),\n      lunchMinutes: routeLunch'),
  'the own-route-only gross is gone from the average-day composition');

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
assert.ok(statsScreen.includes('typicalPmOfficeMinutes(days)'),
  'the average-day block reads typicalPmOfficeMinutes');
assert.ok(statsScreen.includes('typicalPmOfficeMinutes } from \'../../utils/paidCrossings\''),
  'StatsScreen imports typicalPmOfficeMinutes from paidCrossings');
assert.ok(!statsScreen.includes('P85 cap'), 'the old P85 cap label is gone');
assert.ok(!statsScreen.includes('min(avg 744'), 'the old min(avg, P85) footnote is gone');
assert.ok(!statsScreen.includes('Math.ceil(0.85 * sorted.length)'),
  'the inline P85 computation is gone from StatsScreen');
assert.ok(statsScreen.includes('P85 cushion'), 'P85 is labeled as the cushion');
assert.ok(statsScreen.includes('pm744Used: pmTypical.used'),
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

console.log('test-stats-followups: all assertions passed');
