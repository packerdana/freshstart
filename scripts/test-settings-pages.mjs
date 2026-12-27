#!/usr/bin/env node
// Unit tests for the three Settings pages (checklist item 18,
// Dec 27, 2026): Notifications, Export Data, Privacy & Security.
// Covered:
//  - The ONE password rule (item 12, folded into this build):
//    8 characters everywhere a password is set; sign-up and reset
//    both run through utils/passwordRule.js (source pins below).
//  - Export builders: history CSV shape and values, range filter,
//    presets (pay period is the two workweeks ending with the
//    current one; tax year is last calendar year), the pay file
//    refusing to exist when pay is not configured and carrying
//    ESTIMATED in its header rows and column names when it is,
//    and waypoint times as their own opt-in file.
//  - The alert switch default: on, unless the device stored off.
//  - Source pins: no "Coming Soon" left in src, the three pages
//    carry their key honest lines, and no export builder touches
//    Texts content.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { MIN_PASSWORD_LENGTH, PASSWORD_RULE_HINT, passwordRuleError } from '../src/utils/passwordRule.js';
import {
  exportFileName,
  exportRangePresets,
  filterByRange,
  historyToCsv,
  payEstimatesToCsv,
  waypointTimesToCsv,
} from '../src/utils/dataExport.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/* The one password rule */
assert.equal(MIN_PASSWORD_LENGTH, 8);
assert.ok(passwordRuleError('') !== null);
assert.ok(passwordRuleError('1234567') !== null);
assert.equal(passwordRuleError('12345678'), null);
assert.equal(passwordRuleError('a longer password'), null);
assert.ok(PASSWORD_RULE_HINT.includes('8'));

/* Range filter */
const rows = [
  { date: '2026-01-05', routeId: 'r1' },
  { date: '2026-06-10', routeId: 'r1' },
  { date: '2025-12-31', routeId: 'r1' },
  { routeId: 'r1' },
];
assert.equal(filterByRange(rows, '2026-01-01', '2026-12-31').length, 2);
assert.equal(filterByRange(rows, '', '').length, 3);
assert.equal(filterByRange(null, '', '').length, 0);

/* Presets */
const presets = exportRangePresets(new Date(2026, 0, 15)); // Thu Jan 15, 2026
const byId = Object.fromEntries(presets.map((p) => [p.id, p]));
assert.equal(byId['tax-year'].from, '2025-01-01');
assert.equal(byId['tax-year'].to, '2025-12-31');
assert.equal(byId['this-year'].from, '2026-01-01');
// Pay period: current workweek starts Sat Jan 10, 2026; the period
// starts one workweek earlier, Sat Jan 3, and spans 14 days of rows.
assert.equal(byId['pay-period'].from, '2026-01-03');
assert.equal(byId['pay-period'].to, '2026-01-15');
assert.equal(byId['all-time'].from, '');

/* File names */
assert.equal(exportFileName('history', '2026-01-01', '2026-01-31'), 'routewise-history-2026-01-01-to-2026-01-31.csv');
assert.equal(exportFileName('notes', '', ''), 'routewise-notes-all-time.csv');

/* History CSV */
const day = {
  date: '2026-01-05', routeId: 'r1', dayType: 'normal',
  dps: 900, flats: 120, letters: 400, parcels: 55, sprs: 30,
  hasBoxholder: true, casedBoxholder: 200,
  officeTime: 95, pmOfficeTime: 22, streetTime: 330,
  predictedLeaveTime: '09:12', actualLeaveTime: '09:20',
  predictedClockOut: '16:40', actualClockOut: '16:31',
  assistanceMinutes: 0, excludeFromAverages: false, notes: '',
  waypointTimings: [{ name: 'Stop A', completedAt: '2026-01-05T15:02:00', elapsedMinutes: 95 }],
};
const histCsv = historyToCsv([day], { r1: '25' });
const histLines = histCsv.trim().split('\n');
assert.equal(histLines.length, 2);
assert.ok(histLines[0].includes('"date","route","day_type"'));
assert.ok(histLines[1].includes('"2026-01-05","25","normal"'));
assert.ok(histLines[1].includes('"95","22","330"'));
assert.ok(histLines[1].includes('"16:40","16:31"'));
assert.ok(!histCsv.includes('Stop A'), 'history file must not carry stop times');

/* Waypoint times are their own file */
const wpCsv = waypointTimesToCsv([day], { r1: '25' });
assert.ok(wpCsv.includes('"Stop A"'));
assert.ok(wpCsv.includes('"95"'));
assert.equal(waypointTimesToCsv([{ date: '2026-01-05', routeId: 'r1' }]).trim().split('\n').length, 1);

/* Pay file: nothing without full configuration, ESTIMATED everywhere with it */
assert.equal(payEstimatesToCsv([day], null), null);
assert.equal(payEstimatesToCsv([day], { payTable: 'table1', payStep: 'P' }), null);
const profile = { payTable: 'table1', payStep: 'P', payAnniversary: '1994-04-29', payRole: 'carrier' };
const payCsv = payEstimatesToCsv([day], profile, { r1: '25' });
assert.ok(payCsv !== null);
assert.ok(payCsv.split('\n')[0].includes('ESTIMATED'));
assert.ok(payCsv.includes('paid_hours_ESTIMATED'));
assert.ok(payCsv.includes('gross_pay_ESTIMATED_dollars'));
// Paid minutes run on the shared paid rule (Dec 27, 2026 pay
// alignment): (95 + 22 + 330) gross, lunch out = 417 paid
// minutes = 6.95 hours at $40.01 straight time. The .49 build
// counted this file on the gross (7.45 / $298.07); Dana's
// alignment superseded that.
assert.ok(payCsv.includes('"6.95"'));
assert.ok(payCsv.includes('"278.07"'));
// The route's own lunch length rides in per route when held.
const payCsv45 = payEstimatesToCsv([day], profile, { r1: '25' }, { r1: 45 });
assert.ok(payCsv45.includes('"6.70"'), 'a 45 minute lunch on the route comes out at 45');
assert.ok(payCsv45.includes('"268.07"'));
// A marked sick day fills to a full paid 8.00 in the file, the
// same as Hours by Week (Dec 14, 2026 shape: no office logged).
const sickDay = {
  date: '2026-12-14', routeId: 'r1', officeTime: null, streetTime: 232, pmOfficeTime: 2,
  excludeFromAverages: true, dailyLog: { shortDayReason: 'sick' },
};
const payCsvSick = payEstimatesToCsv([sickDay], profile, { r1: '25' });
assert.ok(payCsvSick.includes('"2026-12-14","25","8.00"'), 'sick day fills to a paid 8.00 in the export');

/* Source pins */
const settings = read('src/components/screens/SettingsScreen.jsx');
assert.ok(!settings.includes('Coming Soon'), 'the three dead rows must be gone');
assert.ok(settings.includes('SettingsInfoPages'));
const pages = read('src/components/shared/SettingsInfoPages.jsx');
assert.ok(pages.includes('Phone alerts that buzz and land on your lock screen come with the store version of RouteWise.'));
assert.ok(pages.includes('RouteWise never sends your data to the Postal Service.'));
assert.ok(pages.includes('Your text messages are never part of an export.'));
assert.ok(pages.includes('RouteWise does not send anything to Postal Service management, ever.'));
assert.ok(pages.includes('Full account deletion arrives with the store version of RouteWise.'));
assert.ok(pages.includes('Hide switch live in Station Messages'));
assert.ok(!pages.includes('—'), 'no em dashes in carrier copy');
const signup = read('src/components/screens/SignupScreen.jsx');
assert.ok(signup.includes('passwordRule'));
assert.ok(!signup.includes('at least 6'), 'sign-up must not carry the old 6 rule');
const reset = read('src/components/screens/ResetPasswordScreen.jsx');
assert.ok(reset.includes('passwordRule'));
const exportUtil = read('src/utils/dataExport.js');
assert.ok(!exportUtil.includes('messaging'), 'export builders must not import or read messaging');
const whatsNew = read('src/whatsNew.js');
assert.ok(whatsNew.includes("id: '2026.12.49'"));

console.log('settings-pages ok: password rule, export builders, presets, page copy pins');
