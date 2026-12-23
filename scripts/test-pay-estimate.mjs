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
//    half, past 10 at double, and the day/week gross math.
//  - Dana's configuration ruling: table, step, AND anniversary
//    date, or there is no estimate at all. Table and step without
//    the anniversary date returns null everywhere.
//  - Day minutes come from the app's recorded totals (722 + 744 +
//    street, normalized street preferred), and the week is the
//    Saturday-to-Friday service week.

import assert from 'node:assert/strict';

import {
  PAY_CHART_EFFECTIVE,
  hourlyRateFor,
  isPayConfigured,
  paySummaryLabel,
  payStepOptions,
  formatMoney,
  splitDayHours,
  estimateDayPay,
  estimateWeekPay,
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

// --- The daily split ---
assert.deepEqual(splitDayHours(7), { straight: 7, overtime: 0, penalty: 0 }, 'short day is all straight');
assert.deepEqual(splitDayHours(8), { straight: 8, overtime: 0, penalty: 0 }, 'eight hours is all straight');
assert.deepEqual(splitDayHours(9.5), { straight: 8, overtime: 1.5, penalty: 0 }, 'past 8 is overtime');
assert.deepEqual(splitDayHours(10), { straight: 8, overtime: 2, penalty: 0 }, 'ten hours tops the overtime band');
assert.deepEqual(splitDayHours(12), { straight: 8, overtime: 2, penalty: 2 }, 'past 10 is penalty');
assert.deepEqual(splitDayHours(0), { straight: 0, overtime: 0, penalty: 0 });
assert.deepEqual(splitDayHours(-3), { straight: 0, overtime: 0, penalty: 0 }, 'negative hours read as no hours');

// --- Day gross at Step P Table 1 ($40.01) ---
assert.equal(estimateDayPay(8, 40.01).gross, 320.08, 'straight-only day: 8 x 40.01');
assert.equal(estimateDayPay(10, 40.01).gross, 440.11, 'overtime day: 320.08 + 2 x 60.015');
assert.equal(estimateDayPay(12, 40.01).gross, 600.15, 'penalty day: 440.11 + 2 x 80.02');
assert.equal(estimateDayPay(8, null), null, 'no rate, no estimate');
assert.equal(estimateDayPay(8, 0), null, 'a zero rate is no rate');
assert.equal(estimateDayForProfile(full, 480).gross, 320.08, 'profile day: 480 minutes at Step P');
assert.equal(estimateDayForProfile(full, 720).gross, 600.15, 'profile day: 720 minutes reaches penalty');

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
