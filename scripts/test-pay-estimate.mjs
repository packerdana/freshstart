#!/usr/bin/env node
// Unit tests for the pay estimator (Dana, Dec 23, 2026).
//
// Covered:
//  - Rate lookup against the NALC pay chart effective March 7,
//    2026: Table 1 runs A to P (no AA rate), Table 2 runs B to P
//    (AA and A eliminated July 12, 2025), both top out at Step P
//    $40.01, and the Carrier Technician 2.1% uplift lands on the
//    chart's own printed technician numbers.
//  - CCA Table 3 rates, both TE columns.
//  - The Article 8 daily split: 8 straight, 8 to 10 at time and a
//    half, 10 to 12 at double, past 12 at two and a half times,
//    and the day/week gross math.
//  - The December penalty exclusion (Dana, Dec 23, 2026): inside
//    the four service weeks starting with the week containing
//    December 1 (2026: Nov 28 to Dec 25), there is no double time
//    at all, hours 8 to 12 pay time and a half, and past 12 still
//    pays two and a half times (Articles 8.4.C and 8.4.G).
//  - Dana's configuration ruling: table, step, AND anniversary
//    date, or there is no estimate at all. Table and step without
//    the anniversary date returns null everywhere.
//  - Day minutes come from the app's recorded totals under the
//    ONE shared paid rule (routeStats.paidHoursMinutesOfDay),
//    since Dana's pay alignment (Dec 27, 2026: "Every one should
//    agree"): lunch out under the one lunch rule, a day marked
//    annual or sick filled to a full paid 480, LWOP and left
//    early at the hours worked. The week is the
//    Saturday-to-Friday service week.
//  - Assistance received (Dana's Dec 27, 2026 alignment
//    supersedes his Dec 23, 2026 back-out): the recorded street
//    figure is the carrier's own street session clock, so the
//    helper's parallel minutes were never inside it and nothing
//    comes off it. Raw street counts in full, here exactly as in
//    the Stats hours cards; the help-adjusted
//    streetTimeNormalized figure is a modeling number and is
//    never read for pay.
//  - The Paycheck totals (.67, checklist item 57): pay periods
//    are 14 days, Saturday through the second Friday, anchored
//    on Saturday Dec 12, 2026 (the start of USPS pay period
//    01-2027, derived in payEstimate.js from Dana's holiday-
//    shifted Dec 31, 2026 payday). The current period so far,
//    the previous period, and the calendar year to date sum the
//    same dayPaidMinutes + estimateDayPay path as everything
//    else, so a day prices identically on every surface.

import assert from 'node:assert/strict';

import {
  PAY_CHART_EFFECTIVE,
  hourlyRateFor,
  isPayConfigured,
  paySummaryLabel,
  payStepOptions,
  formatMoney,
  decemberExclusionRange,
  isDecemberExclusionDay,
  splitDayHours,
  estimateDayPay,
  estimateWeekPay,
  dayPaidMinutes,
  estimateDayForProfile,
  estimateWeekSoFar,
  PAY_PERIOD_ANCHOR,
  payPeriodFor,
  estimatePaycheckTotals,
  splitNsDayHours,
  splitHolidayWorkedHours,
  estimateManualDayPay,
  estimateEntryDayPay,
} from '../src/utils/payEstimate.js';
import { paidHoursMinutesOfDay, paidMinutesOfDay } from '../src/utils/routeStats.js';
import {
  manualDayOf,
  isManualDay,
  dayHasRealData,
  dayHasLoggedTimes,
  manualDayPaidMinutesFor,
  nsGuaranteeApplies,
} from '../src/utils/manualDay.js';
import { payEstimatesToCsv } from '../src/utils/dataExport.js';

assert.equal(PAY_CHART_EFFECTIVE, 'March 7, 2026');

// --- Rate lookup: Table 1 vs Table 2 ---
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'A' }), 32.91, 'Table 1 Step A');
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'P' }), 40.01, 'Table 1 Step P tops the table');
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'AA' }), null, 'Table 1 has no AA rate on the chart');
assert.equal(hourlyRateFor({ payTable: 'table2', payStep: 'B' }), 25.25, 'Table 2 starts at Step B');
assert.equal(hourlyRateFor({ payTable: 'table2', payStep: 'P' }), 40.01, 'Table 2 tops out at the same Step P');
assert.equal(hourlyRateFor({ payTable: 'table2', payStep: 'A' }), null, 'Table 2 Step A was eliminated in 2025');
assert.equal(hourlyRateFor({ payTable: 'table2', payStep: 'AA' }), null, 'Table 2 Step AA was eliminated in 2025');
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'Z' }), null, 'unknown step has no rate');
assert.equal(hourlyRateFor({ payTable: 'nope', payStep: 'P' }), null, 'unknown table has no rate');
assert.equal(hourlyRateFor({}), null, 'nothing set, no rate');
assert.equal(hourlyRateFor(null), null);

// Step pickers follow the chart: Table 1 A..P, Table 2 B..P.
assert.equal(payStepOptions('table1').length, 16, 'Table 1 offers A through P');
assert.equal(payStepOptions('table1')[0][0], 'A');
assert.equal(payStepOptions('table2').length, 15, 'Table 2 offers B through P');
assert.equal(payStepOptions('table2')[0][0], 'B');
assert.deepEqual(payStepOptions('nope'), []);

// --- Carrier Technician uplift: +2.1%, matching the printed rows ---
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'P', payRole: 'technician' }), 40.85,
  'technician Step P: 40.01 x 1.021 = 40.85, the chart row');
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'A', payRole: 'technician' }), 33.60,
  'technician Step A: 32.91 x 1.021 = 33.60, the chart row');
assert.equal(hourlyRateFor({ payTable: 'table1', payStep: 'P', payRole: 'carrier' }), 40.01,
  'plain carrier role gets no uplift');

// --- CCA Table 3 ---
assert.equal(hourlyRateFor({ payTable: 'cca', payStep: 'BB' }), 21.21, 'CCA BB, no TE service');
assert.equal(hourlyRateFor({ payTable: 'cca', payStep: 'AA' }), 21.71, 'CCA AA, no TE service');
assert.equal(hourlyRateFor({ payTable: 'cca', payStep: 'BBTE' }), 22.88, 'CCA BB, with TE service');
assert.equal(hourlyRateFor({ payTable: 'cca', payStep: 'AATE' }), 23.38, 'CCA AA, with TE service');
assert.equal(hourlyRateFor({ payTable: 'cca', payStep: 'BB', payRole: 'technician' }), 21.66,
  'CCA technician BB: 21.21 x 1.021 = 21.66, the chart row');

// --- Dana's configuration ruling: table + step + anniversary ---
const full = { payTable: 'table1', payStep: 'P', payRole: 'carrier', payAnniversary: '1994-04-29' };
assert.equal(isPayConfigured(full), true, 'all three answers present: configured');
assert.equal(isPayConfigured({ ...full, payAnniversary: '' }), false,
  'table and step without the anniversary date: NOT configured');
assert.equal(isPayConfigured({ ...full, payStep: '' }), false, 'no step: not configured');
assert.equal(isPayConfigured({ ...full, payTable: '' }), false, 'no table: not configured');
assert.equal(isPayConfigured({ payTable: 'table2', payStep: 'A', payAnniversary: '2020-01-01' }), false,
  'a step the table does not have is not configured');
assert.equal(isPayConfigured(null), false);
assert.equal(isPayConfigured({}), false);

// The ruling at the estimate level: table and step set, no
// anniversary date, and every estimate comes back null.
const noAnniversary = { payTable: 'table1', payStep: 'P', payRole: 'carrier', payAnniversary: '' };
assert.equal(estimateDayForProfile(noAnniversary, 600), null,
  'no anniversary date: day estimate is null');
assert.equal(estimateWeekSoFar(noAnniversary, '2026-12-23', 600, []), null,
  'no anniversary date: week estimate is null');
assert.equal(estimateDayForProfile({}, 600), null, 'no pay setup at all: null');
assert.equal(estimateDayForProfile(null, 600), null);

// Labels.
assert.equal(paySummaryLabel(full), 'Table 1, Step P');
assert.equal(paySummaryLabel({ ...full, payRole: 'technician' }), 'Table 1, Step P, Carrier Technician');
assert.equal(paySummaryLabel({ payTable: 'cca', payStep: 'BBTE', payAnniversary: '2026-01-05' }), 'CCA Table 3, BB, with TE service');
assert.equal(paySummaryLabel(noAnniversary), '', 'no label until fully configured');

// --- The daily split, normal day ---
assert.deepEqual(splitDayHours(7), { straight: 7, overtime: 0, penalty: 0, excess: 0 }, 'short day is all straight');
assert.deepEqual(splitDayHours(8), { straight: 8, overtime: 0, penalty: 0, excess: 0 }, 'eight hours is all straight');
assert.deepEqual(splitDayHours(9.5), { straight: 8, overtime: 1.5, penalty: 0, excess: 0 }, 'past 8 is overtime');
assert.deepEqual(splitDayHours(10), { straight: 8, overtime: 2, penalty: 0, excess: 0 }, 'ten hours tops the overtime band');
assert.deepEqual(splitDayHours(12), { straight: 8, overtime: 2, penalty: 2, excess: 0 }, 'past 10 is penalty, up to 12');
assert.deepEqual(splitDayHours(13), { straight: 8, overtime: 2, penalty: 2, excess: 1 }, 'past 12 is the 2.5x band');
assert.deepEqual(splitDayHours(0), { straight: 0, overtime: 0, penalty: 0, excess: 0 });
assert.deepEqual(splitDayHours(-3), { straight: 0, overtime: 0, penalty: 0, excess: 0 }, 'negative hours read as no hours');

// --- The December exclusion period, 2026 ---
// Four consecutive service weeks starting with the service week
// containing December 1, 2026: Sat Nov 28 through Fri Dec 25.
assert.deepEqual(decemberExclusionRange(2026), { startKey: '2026-11-28', endKey: '2026-12-25' },
  '2026 exclusion period: Nov 28 to Dec 25');
assert.equal(isDecemberExclusionDay('2026-11-27'), false, 'Nov 27, 2026 is the day before the period');
assert.equal(isDecemberExclusionDay('2026-11-28'), true, 'Nov 28, 2026 opens the period');
assert.equal(isDecemberExclusionDay('2026-12-25'), true, 'Dec 25, 2026 closes the period');
assert.equal(isDecemberExclusionDay('2026-12-26'), false, 'Dec 26, 2026 is back to normal');
assert.equal(isDecemberExclusionDay('2026-06-17'), false, 'a June day is nowhere near the period');
assert.equal(isDecemberExclusionDay(''), false, 'no date reads as a normal day');
assert.equal(isDecemberExclusionDay(undefined), false, 'a missing date reads as a normal day');

// Inside the period there is no 2x band: 8 to 12 is all overtime,
// and past 12 still pays the 2.5x band.
assert.deepEqual(splitDayHours(11, '2026-12-15'), { straight: 8, overtime: 3, penalty: 0, excess: 0 },
  'December 11-hour day: no penalty band');
assert.deepEqual(splitDayHours(13, '2026-12-15'), { straight: 8, overtime: 4, penalty: 0, excess: 1 },
  'December 13-hour day: 8 straight, 4 overtime, 1 at 2.5x, no 2x hours');

// --- Day gross at Step P Table 1 ($40.01) ---
assert.equal(estimateDayPay(8, 40.01).gross, 320.08, 'straight-only day: 8 x 40.01');
assert.equal(estimateDayPay(10, 40.01).gross, 440.11, 'overtime day: 320.08 + 2 x 60.015');
assert.equal(estimateDayPay(12, 40.01).gross, 600.15, 'penalty day: 440.11 + 2 x 80.02');
assert.equal(estimateDayPay(8, null), null, 'no rate, no estimate');
assert.equal(estimateDayPay(8, 0), null, 'a zero rate is no rate');
assert.equal(estimateDayForProfile(full, 480).gross, 320.08, 'profile day: 480 minutes at Step P');
assert.equal(estimateDayForProfile(full, 720).gross, 600.15, 'profile day: 720 minutes reaches penalty');

// A non-December 13-hour day: 8 at 1x, 2 at 1.5x, 2 at 2x, 1 at 2.5x.
const june13 = estimateDayPay(13, 40.01, '2026-06-17');
assert.deepEqual(
  { straight: june13.straight, overtime: june13.overtime, penalty: june13.penalty, excess: june13.excess },
  { straight: 8, overtime: 2, penalty: 2, excess: 1 },
  'June 13-hour day bands: 8, 2, 2, 1',
);
assert.equal(june13.gross, 700.18, 'June 13-hour day: 320.08 + 120.03 + 160.04 + 100.025');

// A December-exclusion 13-hour day (Dec 15, 2026): 8 at 1x, 4 at
// 1.5x, no 2x hours at all, 1 at 2.5x.
const dec13 = estimateDayPay(13, 40.01, '2026-12-15');
assert.deepEqual(
  { straight: dec13.straight, overtime: dec13.overtime, penalty: dec13.penalty, excess: dec13.excess },
  { straight: 8, overtime: 4, penalty: 0, excess: 1 },
  'December 13-hour day bands: 8, 4, 0, 1',
);
assert.equal(dec13.gross, 660.17, 'December 13-hour day: 320.08 + 240.06 + 100.025, no double time');

// The same 13 hours through the profile path, dated in December.
assert.equal(estimateDayForProfile(full, 780, '2026-12-15').gross, 660.17,
  'profile day: 780 December minutes split by the December rule');

// A week straddling the boundary splits each day by its own date:
// Friday Nov 27 pays the normal split, Saturday Nov 28 the
// December split, for the same 13 hours.
assert.equal(
  estimateWeekPay([{ hours: 13, dateKey: '2026-11-27' }, { hours: 13, dateKey: '2026-11-28' }], 40.01),
  1360.35,
  'straddle week: 700.18 (Nov 27) + 660.17 (Nov 28)',
);

// --- Week gross is the sum of the daily splits ---
assert.equal(estimateWeekPay([8, 10, 12], 40.01), 1360.34, 'three days summed day by day');
assert.equal(estimateWeekPay([], 40.01), 0, 'an empty week is zero, not null');
assert.equal(estimateWeekPay([8], null), null, 'no rate, no week');

// --- Day minutes from the app's recorded totals ---
// Under the shared paid rule: 722 + 744 + raw 721, lunch out
// (gross 520 is over the six-hour floor, so the 30 comes out).
assert.equal(dayPaidMinutes({ officeTime: 100, pmOfficeTime: 20, streetTime: 400 }), 490,
  '722 + 744 + 721, lunch out');
assert.equal(dayPaidMinutes({ officeTime: 100, pmOfficeTime: 20, streetTime: 400, streetTimeNormalized: 480 }), 490,
  'the help-adjusted normalized figure is never read for pay');
assert.equal(dayPaidMinutes({}), 0);
assert.equal(dayPaidMinutes(null), 0);

// --- Assistance received: raw street counts in full (Dec 27, 2026) ---
// Dana's real Monday, Dec 21, 2026 (route_history row, verified):
// office 60, PM office 1, street 658, assistance 60. The Dec 23,
// 2026 estimator backed the helper's 60 out of the street figure
// and counted 659; that reading was wrong (the 658 is Dana's own
// street session clock, and the helper's minutes ran in parallel,
// never inside it), and Dana's Dec 27, 2026 alignment rules it
// superseded: the day counts here exactly as the Stats hours
// cards count it, 719 gross with lunch out = 689.
const danaMonday = { date: '2026-12-21', officeTime: 60, pmOfficeTime: 1, streetTime: 658, assistanceMinutes: 60 };
assert.equal(dayPaidMinutes(danaMonday), 689, 'Dana Monday: 719 gross, lunch out, no assistance back-out');
assert.equal(dayPaidMinutes(danaMonday), paidHoursMinutesOfDay(danaMonday),
  'the estimator and the Stats paid rule are the same computation');
assert.equal(dayPaidMinutes({ ...danaMonday, assistanceMinutes: 0 }), 689,
  'the assistance figure changes nothing: it was never in the street clock');
assert.equal(dayPaidMinutes({ officeTime: 60, pmOfficeTime: 1, streetTime: 658, assistance_minutes: 60 }), 689,
  'the raw row spelling counts the same');
// Dec 21, 2026 is inside the December exclusion period, so the
// split is 8 straight and everything past 8 up to 12 at 1.5x.
assert.equal(estimateDayForProfile(full, dayPaidMinutes(danaMonday), '2026-12-21').gross, 529.13,
  'Dana Monday at Step P, December split: 320.08 + 209 minutes at 1.5x');
// The week total runs history days through the same rule.
const mondayWeek = estimateWeekSoFar(full, '2026-12-23', 0, [danaMonday]);
assert.equal(mondayWeek.weekGross, 529.13, 'week total: Monday counted on the shared rule');
assert.equal(mondayWeek.daysCounted, 1, 'week total: only Monday recorded so far');

// --- Dana's real December days, the alignment acceptance pins ---
// The history-shaped rows exactly as routeHistoryService maps
// them (verified against his route 25 rows, Dec 27, 2026).
// Thu Dec 3, 2026: sick, gross 435 (75 + 358 + 2). Lunch comes
// out of the net first (405), then the leave fills the day to a
// full paid 480, here exactly as on the hours cards.
const dec3Sick = {
  date: '2026-12-03', officeTime: 75, streetTime: 358, pmOfficeTime: 2,
  streetTimeNormalized: null, assistanceMinutes: 80, auxiliaryAssistance: true,
  excludeFromAverages: true, dailyLog: { shortDayReason: 'sick' },
};
assert.equal(dayPaidMinutes(dec3Sick), 480, 'Dec 3 sick day counts a full paid 480');
assert.equal(dayPaidMinutes(dec3Sick), paidHoursMinutesOfDay(dec3Sick), 'Dec 3: agreement with Stats');
// Mon Dec 14, 2026: sick, gross 234 (street 232 + PM 2), and no
// office time was ever logged that day. At or under the six-hour
// floor no lunch comes out, and the fill still lands: 480.
const dec14Sick = {
  date: '2026-12-14', officeTime: null, streetTime: 232, pmOfficeTime: 2,
  streetTimeNormalized: null, assistanceMinutes: 270, auxiliaryAssistance: true,
  excludeFromAverages: true, dailyLog: { shortDayReason: 'sick' },
};
assert.equal(dayPaidMinutes(dec14Sick), 480, 'Dec 14 sick day counts a full paid 480, office never logged');
assert.equal(dayPaidMinutes(dec14Sick), paidHoursMinutesOfDay(dec14Sick), 'Dec 14: agreement with Stats');
// Tue Dec 22, 2026: a full unmarked day, gross 595 (70 + 523 +
// 2), lunch out once: 565.
const dec22Full = {
  date: '2026-12-22', officeTime: 70, streetTime: 523, pmOfficeTime: 2,
  streetTimeNormalized: null, assistanceMinutes: 0, auxiliaryAssistance: false,
  excludeFromAverages: false, dailyLog: { notes: '' },
};
assert.equal(dayPaidMinutes(dec22Full), 565, 'Dec 22 full day: 595 gross, lunch out, 565');
// The No lunch taken mark cancels the deduction on the same day.
assert.equal(dayPaidMinutes({ ...dec22Full, dailyLog: { noLunch: true } }), 595,
  'No lunch taken: no deduction, the full 595 counts');
// LWOP and left early get no fill: the Dec 3 shape under an LWOP
// mark counts its net worked minutes (435 gross, lunch out, 405),
// and the Dec 14 shape under LWOP counts its 234 as worked.
assert.equal(dayPaidMinutes({ ...dec3Sick, dailyLog: { shortDayReason: 'lwop' } }), 405,
  'LWOP: lunch out, no fill');
assert.equal(dayPaidMinutes({ ...dec14Sick, dailyLog: { shortDayReason: 'lwop' } }), 234,
  'LWOP on the short day: worked minutes only');
assert.equal(dayPaidMinutes({ ...dec3Sick, dailyLog: { shortDayReason: 'left_early' }, excludeFromAverages: false }), 405,
  'left early: lunch out, no fill');

// --- Week so far: Saturday Dec 19 to Friday Dec 25, 2026 ---
// Today is Wednesday Dec 23 (480 minutes). Saturday and Monday are
// in the same week; Friday Dec 18 belongs to the week before and
// Saturday Dec 26 starts the next one. Today's own history row is
// passed too, with junk minutes, and must not double count.
const entries = [
  { date: '2026-12-19', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // Sat, 480 gross, 450 paid
  { date: '2026-12-21', officeTime: 90, pmOfficeTime: 30, streetTime: 480 },  // Mon, 600 gross, 570 paid
  { date: '2026-12-23', officeTime: 9999, pmOfficeTime: 0, streetTime: 0 },   // today, excluded
  { date: '2026-12-18', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // last week, excluded
  { date: '2026-12-26', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // next week, excluded
];
const week = estimateWeekSoFar(full, '2026-12-23', 480, entries);
assert.equal(week.today.gross, 320.08, 'today: 8 straight hours at Step P');
assert.equal(week.weekGross, 1030.26, 'week: 320.08 (today) + 300.08 (Sat 450) + 410.10 (Mon 570, December split)');
assert.equal(week.daysCounted, 3, 'today plus the two other recorded days this week');
assert.equal(estimateWeekSoFar(full, '2026-12-23', 480, []).weekGross, 320.08,
  'no other days recorded: the week is today');

// --- Pay periods: 14 days from the Dec 12, 2026 anchor ---
assert.equal(PAY_PERIOD_ANCHOR, '2026-12-12', 'the anchor is Saturday Dec 12, 2026, start of USPS pay period 01-2027');
assert.deepEqual(payPeriodFor('2026-12-12'), { index: 0, startKey: '2026-12-12', endKey: '2026-12-25' },
  'the anchor day opens its own period');
assert.deepEqual(payPeriodFor('2026-12-25'), { index: 0, startKey: '2026-12-12', endKey: '2026-12-25' },
  'Dec 25, 2026 is the last day of the anchor period');
assert.deepEqual(payPeriodFor('2026-12-26'), { index: 1, startKey: '2026-12-26', endKey: '2027-01-08' },
  'Dec 26, 2026 starts the next period');
assert.deepEqual(payPeriodFor('2026-12-27'), { index: 1, startKey: '2026-12-26', endKey: '2027-01-08' },
  'the period containing Dec 27, 2026 runs Dec 26 to Jan 8 (the phone-check range)');
assert.deepEqual(payPeriodFor('2027-01-08'), { index: 1, startKey: '2026-12-26', endKey: '2027-01-08' },
  'Jan 8, 2027 is that period\'s second Friday');
assert.deepEqual(payPeriodFor('2027-01-09'), { index: 2, startKey: '2027-01-09', endKey: '2027-01-22' },
  'Jan 9, 2027 opens the following period');
assert.deepEqual(payPeriodFor('2026-12-11'), { index: -1, startKey: '2026-11-28', endKey: '2026-12-11' },
  'a pre-anchor date lands in the period before the anchor');
assert.deepEqual(payPeriodFor('2026-01-03'), { index: -25, startKey: '2025-12-27', endKey: '2026-01-09' },
  'deep pre-anchor dates still land on a Saturday-to-second-Friday period');
assert.equal(payPeriodFor(''), null, 'no date, no period');
assert.equal(payPeriodFor('not-a-date'), null, 'an unparseable date, no period');
assert.equal(payPeriodFor(undefined), null, 'a missing date, no period');

// --- Paycheck totals: current period, previous period, YTD ---
// Fixtures mirror the CONVERTED history shape (camelCase fields,
// dailyLog object), the way getRouteHistory hands rows to Stats.
// An 8-paid-hour day at Step P is $320.08 under any split.
const prevPeriodDay = { date: '2026-12-24', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} }; // 510 gross, 480 paid
const currentPeriodDay = { date: '2026-12-26', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} }; // 480 paid
const juneDay = { date: '2026-06-17', officeTime: 90, streetTime: 480, pmOfficeTime: 30, dailyLog: {} }; // 600 gross, 570 paid = 9.5h, $410.10
const lastYearDay = { date: '2025-12-30', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} }; // 480 paid, wrong year and no live period
const futureDay = { date: '2026-12-28', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} }; // after todayKey: never counts
const zeroDay = { date: '2026-12-26', officeTime: 0, streetTime: 0, pmOfficeTime: 0, dailyLog: {} }; // nothing paid: skipped
const totals = estimatePaycheckTotals(
  full,
  [prevPeriodDay, currentPeriodDay, juneDay, lastYearDay, futureDay, zeroDay],
  '2026-12-27',
);
assert.equal(totals.rate, 40.01, 'totals price at the profile rate');
assert.equal(totals.summaryLabel, 'Table 1, Step P');
assert.deepEqual(
  { startKey: totals.current.startKey, endKey: totals.current.endKey, gross: totals.current.gross, paidMinutes: totals.current.paidMinutes, daysCounted: totals.current.daysCounted },
  { startKey: '2026-12-26', endKey: '2027-01-08', gross: 320.08, paidMinutes: 480, daysCounted: 1 },
  'current period: only the Dec 26 day, the future and zero days excluded',
);
assert.deepEqual(
  { startKey: totals.previous.startKey, endKey: totals.previous.endKey, gross: totals.previous.gross, paidMinutes: totals.previous.paidMinutes, daysCounted: totals.previous.daysCounted },
  { startKey: '2026-12-12', endKey: '2026-12-25', gross: 320.08, paidMinutes: 480, daysCounted: 1 },
  'previous period: the Dec 24 day in the anchor period',
);
assert.deepEqual(
  { year: totals.yearToDate.year, gross: totals.yearToDate.gross, paidMinutes: totals.yearToDate.paidMinutes, daysCounted: totals.yearToDate.daysCounted },
  { year: 2026, gross: 1050.26, paidMinutes: 1530, daysCounted: 3 },
  'year to date: the June day plus both period days; the 2025 day is not in it',
);
// Agreement with the EOD card: Dana's Dec 21 Monday prices in the
// totals exactly as estimateDayForProfile prices it for the card.
const mondayTotals = estimatePaycheckTotals(full, [danaMonday], '2026-12-23');
assert.equal(mondayTotals.current.gross, 529.13, 'Dec 21 Monday in the totals at the December split');
assert.equal(mondayTotals.current.gross,
  estimateDayForProfile(full, dayPaidMinutes(danaMonday), '2026-12-21').gross,
  'the totals and the EOD card price the same day the same way');
assert.equal(mondayTotals.current.daysCounted, 1);
// A leave-filled day prices in the totals at its filled 480,
// here in year-to-date (Dec 3 sits in a period before both live
// periods, so the period buckets stay zero).
const sickTotals = estimatePaycheckTotals(full, [dec3Sick], '2026-12-27');
assert.equal(sickTotals.yearToDate.gross, 320.08, 'the Dec 3 sick day counts its filled 480 in year to date');
assert.equal(sickTotals.yearToDate.paidMinutes, 480);
assert.equal(sickTotals.current.daysCounted, 0, 'Dec 3 is in neither live period');
assert.equal(sickTotals.previous.daysCounted, 0, 'Dec 3 is in neither live period');
// Year to date sums only the current calendar year, even when
// the current pay period straddles the boundary.
const boundary = estimatePaycheckTotals(full, [
  { date: '2026-12-30', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} },
  { date: '2027-01-04', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} },
], '2027-01-05');
assert.equal(boundary.current.gross, 640.16, 'both straddle days are in the Dec 26 to Jan 8 period');
assert.equal(boundary.current.daysCounted, 2);
assert.deepEqual(
  { year: boundary.yearToDate.year, gross: boundary.yearToDate.gross, daysCounted: boundary.yearToDate.daysCounted },
  { year: 2027, gross: 320.08, daysCounted: 1 },
  'year to date 2027 counts only the January day, not the December one in the same period',
);
// No configuration, no totals (the card does not render, exactly
// as the EOD card behaves); an empty history is zeros, not null.
assert.equal(estimatePaycheckTotals(noAnniversary, [currentPeriodDay], '2026-12-27'), null,
  'no anniversary date: paycheck totals are null');
assert.equal(estimatePaycheckTotals(null, [currentPeriodDay], '2026-12-27'), null, 'no profile: null');
const emptyTotals = estimatePaycheckTotals(full, [], '2026-12-27');
assert.equal(emptyTotals.current.gross, 0, 'empty history: zero current period');
assert.equal(emptyTotals.current.startKey, '2026-12-26', 'empty history still names the period');
assert.equal(emptyTotals.yearToDate.daysCounted, 0, 'empty history: zero year to date');

// --- Missed days added by hand (checklist item 60, .68) ---
// Fixtures mirror the CONVERTED history shape: camelCase fields
// and the stamp riding dailyLog.manualDay, the way
// getRouteHistory hands rows to Stats. Rate is Step P, $40.01.
// The pricing rules are the carrier pay research (ELM 434,
// Articles 8 and 11): NS days are all overtime with the Article
// 8.8.B floor of 8 paid hours (Dana's ruling), a worked holiday
// assembles as 8 leave hours plus worked hours at 1x (double at
// 8 worked, not time and a half), and Christmas worked hours pay
// 1.5x total.
const handDay = (date, kind, hours) => ({
  date,
  dailyLog: { manualDay: { kind, hours, addedAt: '2026-12-27T18:00:00.000Z' } },
});

// The stamp reader and the guards.
assert.deepEqual(manualDayOf(handDay('2026-10-15', 'worked', 8)).kind, 'worked');
assert.equal(manualDayOf({ dailyLog: {} }), null, 'no stamp, no hand day');
assert.equal(manualDayOf({ daily_log: { manualDay: { kind: 'ns', hours: 6 } } }).hours, 6,
  'the raw row spelling reads too');
assert.equal(manualDayOf(handDay('2026-10-15', 'bogus', 8)), null, 'an unknown kind is no stamp');
assert.equal(isManualDay(handDay('2026-10-15', 'worked', 8)), true);
assert.equal(isManualDay({ ...handDay('2026-10-15', 'worked', 8), streetTime: 300 }), false,
  'the stamp gives way the moment the row carries logged times');
assert.equal(dayHasLoggedTimes({ officeTime: 0, streetTime: 0, pmOfficeTime: 0 }), false);
assert.equal(dayHasRealData(handDay('2026-10-15', 'worked', 8)), false,
  'a bare hand entry carries no real app data');
assert.equal(dayHasRealData({ streetTime: 100 }), true, 'logged times are real data');
assert.equal(dayHasRealData({ dps: 500 }), true, 'entered volumes are real data');
assert.equal(dayHasRealData(null), false);

// Paid minutes by kind (the stamp's own figure).
assert.equal(manualDayPaidMinutesFor('worked', 8), 480);
assert.equal(manualDayPaidMinutesFor('worked', 0), null, 'a worked day with no hours cannot count');
assert.equal(manualDayPaidMinutesFor('annual', 0), 480, 'leave fill from zero');
assert.equal(manualDayPaidMinutesFor('annual', 5), 480, 'leave fill from partial hours');
assert.equal(manualDayPaidMinutesFor('sick', 0), 480);
assert.equal(manualDayPaidMinutesFor('ns', 6), 480, 'the NS floor: 6 entered counts 8 paid');
assert.equal(manualDayPaidMinutesFor('ns', 10), 600);
assert.equal(manualDayPaidMinutesFor('holiday_off', 0), 480);
assert.equal(manualDayPaidMinutesFor('holiday_worked', 8), 960, '8 leave hours plus 8 worked');
assert.equal(nsGuaranteeApplies('ns', 6), true);
assert.equal(nsGuaranteeApplies('ns', 8), false);
assert.equal(nsGuaranteeApplies('worked', 6), false);

// Worked and training: the ordinary daily split on entered hours.
assert.deepEqual(
  (() => { const p = estimateEntryDayPay(handDay('2026-10-15', 'worked', 8), 40.01); return { minutes: p.minutes, gross: p.gross }; })(),
  { minutes: 480, gross: 320.08 },
  'worked 8 hours: 480 paid at straight time',
);
assert.deepEqual(
  (() => { const p = estimateEntryDayPay(handDay('2026-10-15', 'worked', 10), 40.01); return { minutes: p.minutes, gross: p.gross }; })(),
  { minutes: 600, gross: 440.11 },
  'worked 10 hours: 8 at 1x plus 2 at 1.5x',
);
assert.equal(estimateEntryDayPay(handDay('2026-10-15', 'training', 8), 40.01).gross, 320.08,
  'training prices at the ordinary split');

// Leave kinds: the fill to a full paid day, from 0 and from
// partial hours, priced at the ordinary split on the filled 480.
assert.equal(estimateEntryDayPay(handDay('2026-10-15', 'annual', 0), 40.01).gross, 320.08,
  'annual leave, whole day: a full paid 480');
assert.equal(estimateEntryDayPay(handDay('2026-10-15', 'annual', 5), 40.01).minutes, 480,
  'annual leave, 5 worked: filled to 480');
assert.equal(estimateEntryDayPay(handDay('2026-10-15', 'sick', 0), 40.01).gross, 320.08,
  'sick leave, whole day: a full paid 480');

// NS days: every hour is overtime; the floor pays 8 at 1.5x.
assert.deepEqual(splitNsDayHours(13, '2026-10-17'),
  { straight: 0, overtime: 8, penalty: 4, excess: 1 },
  'NS split: first 8 at 1.5x, 8 to 12 at 2x, past 12 at 2.5x');
assert.deepEqual(splitNsDayHours(10, '2026-12-05'),
  { straight: 0, overtime: 10, penalty: 0, excess: 0 },
  'NS split inside the December exclusion: past 8 stays at 1.5x');
const ns6 = estimateEntryDayPay(handDay('2026-10-17', 'ns', 6), 40.01);
assert.equal(ns6.minutes, 480, 'NS 6 entered: 8 paid (the guarantee)');
assert.equal(ns6.gross, 480.12, 'NS 6 entered: 8 hours at 1.5x');
const ns10 = estimateEntryDayPay(handDay('2026-10-17', 'ns', 10), 40.01);
assert.equal(ns10.minutes, 600);
assert.equal(ns10.gross, 640.16, 'NS 10 outside December: 8 at 1.5x plus 2 at 2x');
const ns10Dec = estimateEntryDayPay(handDay('2026-12-05', 'ns', 10), 40.01);
assert.equal(ns10Dec.gross, 600.15, 'NS 10 inside the December exclusion: past 8 at 1.5x');
assert.equal(estimateManualDayPay('ns', 13, 40.01, '2026-10-17').gross, 900.23,
  'NS 13: 8 at 1.5x, 4 at 2x, 1 at 2.5x');

// Holidays: off pays 8 at 1x; worked assembles leave plus worked.
assert.equal(estimateEntryDayPay(handDay('2026-11-26', 'holiday_off', 0), 40.01).gross, 320.08,
  'holiday off: 8 hours of holiday leave pay at 1x');
assert.deepEqual(splitHolidayWorkedHours(8, '2026-11-26'),
  { straight: 16, overtime: 0, penalty: 0, excess: 0 },
  'a worked holiday at 8 hours is 16 straight hours assembled, not time and a half');
const hw8 = estimateEntryDayPay(handDay('2026-11-26', 'holiday_worked', 8), 40.01);
assert.equal(hw8.minutes, 960, 'holiday worked 8: 16 paid hours');
assert.equal(hw8.gross, 640.16, 'holiday worked 8: double pay at straight rates');
const hw10 = estimateEntryDayPay(handDay('2026-11-26', 'holiday_worked', 10), 40.01);
assert.equal(hw10.minutes, 1080);
assert.equal(hw10.gross, 760.19, 'holiday worked 10: leave 8 plus 8 at 1x plus 2 at 1.5x');
const xmas = estimateEntryDayPay(handDay('2026-12-25', 'holiday_worked', 8), 40.01);
assert.equal(xmas.minutes, 960);
assert.equal(xmas.gross, 800.20, 'Christmas worked 8: leave 8 at 1x plus worked 8 at 1.5x total');

// The shared paid path reads the stamp; the worked path refuses
// it (pay only, no learning).
const nsFixture = handDay('2026-10-17', 'ns', 6);
assert.equal(dayPaidMinutes(nsFixture), 480, 'dayPaidMinutes counts the hand day at its paid figure');
assert.equal(paidHoursMinutesOfDay(nsFixture), 480, 'the Stats paid rule agrees');
assert.equal(paidMinutesOfDay(nsFixture), null, 'paidMinutesOfDay refuses a hand day: no worked minutes to learn from');
assert.equal(estimateEntryDayPay({ date: '2026-10-15', officeTime: 60, streetTime: 420, pmOfficeTime: 30, dailyLog: {} }, 40.01).gross, 320.08,
  'a logged day still prices through estimateDayPay, unchanged');

// One price everywhere: the Paycheck totals, the week figure,
// and the pay export all price the same hand day the same way.
const nsTotals = estimatePaycheckTotals(full, [handDay('2026-12-26', 'ns', 6)], '2026-12-27');
assert.equal(nsTotals.current.gross, 480.12, 'Paycheck totals: the NS hand day at the guarantee price');
assert.equal(nsTotals.current.paidMinutes, 480);
assert.equal(nsTotals.current.daysCounted, 1);
const nsWeek = estimateWeekSoFar(full, '2026-10-21', 0, [handDay('2026-10-17', 'ns', 6)]);
assert.equal(nsWeek.weekGross, 480.12, 'the week figure prices the hand day identically');
assert.equal(nsWeek.daysCounted, 1);
const nsCsv = payEstimatesToCsv([handDay('2026-12-26', 'ns', 6)], full, {}, {});
const nsRow = String(nsCsv).split('\n').find((l) => l.includes('2026-12-26'));
assert.ok(nsRow, 'the pay export carries the hand day');
assert.ok(nsRow.includes('8.00') && nsRow.includes('480.12'),
  'the pay export agrees with the Paycheck totals on the same hand day');

// --- Money formatting ---
assert.equal(formatMoney(320.08), '$320.08');
assert.equal(formatMoney(1080.27), '$1,080.27');
assert.equal(formatMoney(0), '$0.00');
assert.equal(formatMoney(null), '');

console.log('test-pay-estimate: all assertions passed');
