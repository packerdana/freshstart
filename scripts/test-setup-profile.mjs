#!/usr/bin/env node
// Unit tests for the first-login setup profile helpers
// (src/utils/setupProfile.js), with focus on the rotating-NSD roll,
// which must match the pattern Dana described: the NSD moves one day
// later each week; a Friday NSD makes a Friday-Sunday long weekend and
// the next NSD lands the Monday after a full Monday-Saturday week.

import assert from 'node:assert/strict';

import {
  blankSetupProfile,
  blankSetupRoute,
  isSetupComplete,
  numVal,
  fmtNum,
  minsLabel,
  timeLabel,
  dateLabel,
  evalLabel,
  evalToDecimalHours,
  logLabel,
  lunchLabel,
  nsdLabel,
  rotatingNsds,
  parseISODate,
  setupTypeToRouteType,
} from '../src/utils/setupProfile.js';

const iso = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
};

// --- rotating NSD roll -------------------------------------------------
// Anchor: Wednesday Dec 23, 2026 (Dana's actual NSD that week).
let roll = rotatingNsds('2026-12-23', 4).map(iso);
assert.deepEqual(roll, ['2026-12-23', '2026-12-31', '2027-01-08', '2027-01-09'],
  'Wed anchor rolls +8 into Thu, then Fri, then Sat the next day (long weekend)');

// The long weekend: Fri anchor -> Fri, then Sat (Fri-Sun off), then the
// next NSD is the Monday after a full Mon-Sat week (+9 from Saturday).
roll = rotatingNsds('2027-01-08', 4).map(iso);
assert.deepEqual(roll, ['2027-01-08', '2027-01-09', '2027-01-18', '2027-01-26'],
  'Fri anchor: Fri, Sat (long weekend), then Mon +9, then Tue');

// Saturday anchor (second half of the long weekend) -> Monday +9.
roll = rotatingNsds('2027-01-09', 3).map(iso);
assert.deepEqual(roll, ['2027-01-09', '2027-01-18', '2027-01-26'],
  'Sat anchor rolls to Mon +9');

// Monday anchor after the long weekend -> Tuesday +8.
roll = rotatingNsds('2027-01-18', 2).map(iso);
assert.deepEqual(roll, ['2027-01-18', '2027-01-26'], 'Mon anchor rolls +8 to Tue');

// Sunday anchor cannot roll (Sunday is already off): empty list, and
// the setup shows its "pick a different day" note instead.
assert.deepEqual(rotatingNsds('2026-12-27', 4), [], 'Sunday anchor returns no roll');
assert.deepEqual(rotatingNsds('', 4), [], 'empty anchor returns no roll');
assert.deepEqual(rotatingNsds('not-a-date', 4), [], 'bad anchor returns no roll');

const parsed = parseISODate('2026-12-23');
assert.equal(parsed.getDay(), 3, 'parseISODate keeps the local calendar day');
assert.equal(parseISODate(''), null, 'parseISODate rejects empty input');
assert.equal(parseISODate('12/23/2026'), null, 'parseISODate rejects non-ISO input');
// Note: like the mockup it was ported from, parseISODate relies on the
// date input control to keep month/day in range; it does not clamp
// out-of-range components itself.

// --- profile shape ------------------------------------------------------
const blank = blankSetupProfile();
assert.equal(isSetupComplete(blank), false, 'blank profile is not complete');
assert.equal(isSetupComplete({ ...blank, completedAt: '2026-12-22T00:00:00.000Z' }), true,
  'completedAt marks the profile complete');
assert.equal(isSetupComplete(null), false, 'null profile is not complete');
assert.equal(isSetupComplete(undefined), false, 'undefined profile is not complete');

const route = blankSetupRoute();
assert.equal(route.baseUnknown, false, 'draft starts with base unknown off');
assert.equal(route.number, '', 'draft starts with no route number');

// --- labels and numbers ---------------------------------------------------
assert.equal(numVal(''), null, 'blank number reads as null, not zero');
assert.equal(numVal('642'), 642);
assert.equal(numVal('abc'), null);
assert.equal(numVal('0'), null, 'zero reads as not provided');
assert.equal(fmtNum(642), '642');
assert.equal(minsLabel(642 / 18), '36 min');
assert.equal(minsLabel(642 / 8), '1 hr 20 min');
assert.equal(minsLabel(0), '0 min');
assert.equal(timeLabel('07:30'), '7:30 AM');
assert.equal(timeLabel('13:05'), '1:05 PM');
assert.equal(timeLabel(''), '');
assert.equal(dateLabel('2026-12-05'), 'Sat, Dec 5, 2026');
assert.equal(dateLabel(''), '');
assert.equal(evalLabel('1', '50'), '1 hr 50 min');
assert.equal(evalLabel('', ''), '');
assert.equal(evalToDecimalHours('1', '50'), 1.8333);
assert.equal(evalToDecimalHours('', ''), null, 'blank evaluated time stays null');
assert.equal(logLabel({ logMode: 'neither' }), "I don't want to enter my breaks and lunch");
assert.equal(logLabel({ logMode: 'both' }), 'Logging lunch and breaks');
assert.equal(logLabel({ logMode: '' }), '');
assert.equal(lunchLabel({ lunch: 'none' }), 'No lunch');
assert.equal(lunchLabel({ lunch: 'varies' }), 'It varies');
assert.equal(nsdLabel({ nsdType: 'Rotating', nsdNext: '2026-12-23' }),
  'Rotating, next Wed, Dec 23, 2026');
assert.equal(nsdLabel({ nsdType: 'Fixed', nsdDay: 'Wed' }), 'Fixed, Wed');
assert.equal(nsdLabel({ nsdType: '' }), '');
assert.equal(setupTypeToRouteType('Mounted'), 'mounted');
assert.equal(setupTypeToRouteType('Walking'), 'walking');
assert.equal(setupTypeToRouteType('CBU'), 'cbu');
assert.equal(setupTypeToRouteType('Mix'), 'mixed');
assert.equal(setupTypeToRouteType(''), 'mounted', 'no type chosen defaults to mounted, like Create Route');

console.log('test-setup-profile: all assertions passed');
