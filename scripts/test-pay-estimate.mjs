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
//  - Day minutes come from the app's recorded totals (722 + 744 +
//    street, normalized street preferred), and the week is the
//    Saturday-to-Friday service week.
//  - Assistance received is not paid time (Dana, Dec 23, 2026):
//    the recorded street total on a help day includes the helper's
//    minutes, so the plain logged assistance minutes come off the
//    street figure before pay is figured, 1:1, never the 1.15x
//    route-demand factor from utils/assistance.js.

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
  paidStreetMinutes,
  dayPaidMinutes,
  estimateDayForProfile,
  estimateWeekSoFar,
} from '../src/utils/payEstimate.js';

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
assert.equal(dayPaidMinutes({ officeTime: 100, pmOfficeTime: 20, streetTime: 400 }), 520,
  '722 + 744 + 721');
assert.equal(dayPaidMinutes({ officeTime: 100, pmOfficeTime: 20, streetTime: 400, streetTimeNormalized: 380 }), 500,
  'normalized street wins, like the service week total');
assert.equal(dayPaidMinutes({}), 0);
assert.equal(dayPaidMinutes(null), 0);

// --- Assistance received is not paid time (Dana, Dec 23, 2026) ---
// Dana's real Monday, Dec 21, 2026 (route_history row, verified):
// office 60, PM office 1, street 658, assistance 60. The 658 is
// the route's whole street day, his own 598 plus the helper's 60,
// so pay counts 659 minutes, not 719. Plain minutes, 1:1.
assert.equal(paidStreetMinutes(658, 60), 598, 'help day: street net of assistance');
assert.equal(paidStreetMinutes(658, 0), 658, 'no assistance: street untouched');
assert.equal(paidStreetMinutes(658), 658, 'assistance not logged: street untouched');
assert.equal(paidStreetMinutes(30, 60), 0, 'assistance past the street total floors at 0');
const danaMonday = { date: '2026-12-21', officeTime: 60, pmOfficeTime: 1, streetTime: 658, assistanceMinutes: 60 };
assert.equal(dayPaidMinutes(danaMonday), 659, 'Dana Monday: 60 + 1 + (658 - 60)');
assert.equal(dayPaidMinutes({ ...danaMonday, assistanceMinutes: 0 }), 719,
  'the same day with assistance 0 still counts the full 719');
assert.equal(dayPaidMinutes({ officeTime: 60, pmOfficeTime: 1, streetTime: 658, assistance_minutes: 60 }), 659,
  'assistance_minutes (raw row spelling) is read too');
// Dec 21, 2026 is inside the December exclusion period, so the
// split is 8 straight and everything past 8 up to 12 at 1.5x.
assert.equal(estimateDayForProfile(full, dayPaidMinutes(danaMonday), '2026-12-21').gross, 499.12,
  'Dana Monday at Step P, December split: 320.08 + 179 minutes at 1.5x');
assert.equal(estimateDayForProfile(full, 719, '2026-12-21').gross, 559.14,
  'the un-subtracted 719 minutes would pay for the helper hour too');
// The week total runs history days through the same rule.
const mondayWeek = estimateWeekSoFar(full, '2026-12-23', 0, [danaMonday]);
assert.equal(mondayWeek.weekGross, 499.12, 'week total: Monday counted net of assistance');
assert.equal(mondayWeek.daysCounted, 1, 'week total: only Monday recorded so far');

// --- Week so far: Saturday Dec 19 to Friday Dec 25, 2026 ---
// Today is Wednesday Dec 23 (480 minutes). Saturday and Monday are
// in the same week; Friday Dec 18 belongs to the week before and
// Saturday Dec 26 starts the next one. Today's own history row is
// passed too, with junk minutes, and must not double count.
const entries = [
  { date: '2026-12-19', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // Sat, 480 min
  { date: '2026-12-21', officeTime: 90, pmOfficeTime: 30, streetTime: 480 },  // Mon, 600 min
  { date: '2026-12-23', officeTime: 9999, pmOfficeTime: 0, streetTime: 0 },   // today, excluded
  { date: '2026-12-18', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // last week, excluded
  { date: '2026-12-26', officeTime: 60, pmOfficeTime: 0, streetTime: 420 },   // next week, excluded
];
const week = estimateWeekSoFar(full, '2026-12-23', 480, entries);
assert.equal(week.today.gross, 320.08, 'today: 8 straight hours at Step P');
assert.equal(week.weekGross, 1080.27, 'week: 320.08 + 320.08 + 440.11');
assert.equal(week.daysCounted, 3, 'today plus the two other recorded days this week');
assert.equal(estimateWeekSoFar(full, '2026-12-23', 480, []).weekGross, 320.08,
  'no other days recorded: the week is today');

// --- Money formatting ---
assert.equal(formatMoney(320.08), '$320.08');
assert.equal(formatMoney(1080.27), '$1,080.27');
assert.equal(formatMoney(0), '$0.00');
assert.equal(formatMoney(null), '');

console.log('test-pay-estimate: all assertions passed');
