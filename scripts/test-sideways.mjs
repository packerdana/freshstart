import assert from 'node:assert/strict';

import {
  isSidewaysDay,
  isSidewaysActive,
  withSideways,
  isSidewaysAnchor,
  isOutOfOrderMark,
} from '../src/utils/sideways.js';
import { helpAdjustedStreetMinutes } from '../src/utils/assistance.js';
import { officeResidualsFromHistory, officePaceFromHistory } from '../src/utils/departPrediction.js';
import { dayPaidMinutes } from '../src/utils/payEstimate.js';
import { paidMinutesOfDay } from '../src/utils/routeStats.js';

/**
 * Sideways mode (board meeting Dec 23, 2026, Dana): a day the route
 * could not run in order counts like any worked day, but its street
 * and segment times teach nothing. Office time is the exception
 * (Dana's ruling, Dec 23, 2026): DPS is not cased mail, so the
 * office morning on a sideways day is normal and counts. The marker
 * rides dailyLog; these tests pin the marker contract, the street
 * learning exclusions at every pure pool builder, the office
 * inclusion, the "day still counts" side (pay and paid-hours stats
 * never read the marker), and the out-of-order offer trigger.
 *
 * The segment exclusion itself lives in waypointHistoryService's
 * date filter, which reads the same isSidewaysDay predicate on the
 * route_history row's daily_log; the predicate is pinned here on
 * both field spellings.
 */

// --- Marker contract ------------------------------------------------
assert.equal(isSidewaysDay({ dailyLog: { sideways: true } }), true);
assert.equal(isSidewaysDay({ daily_log: { sideways: true } }), true);
assert.equal(isSidewaysDay({ dailyLog: { sideways: false } }), false);
assert.equal(isSidewaysDay({ dailyLog: {} }), false);
assert.equal(isSidewaysDay({ dailyLog: null }), false);
assert.equal(isSidewaysDay({}), false);
assert.equal(isSidewaysDay(null), false);
assert.equal(isSidewaysDay(undefined), false);
// Only the sticky marker counts, not the live toggle: a day still
// being run with the mode on is not yet a saved sideways day, and a
// day whose mode was turned back off still carries the marker.
assert.equal(isSidewaysDay({ dailyLog: { sidewaysActive: true } }), false);
assert.equal(isSidewaysDay({ dailyLog: { sideways: true, sidewaysActive: false } }), true);

// --- Toggle transitions ----------------------------------------------
const morning = { lateMail: false, notes: '' };
const turnedOn = withSideways(morning, true, '2026-12-23T15:00:00.000Z');
assert.equal(turnedOn.sideways, true);
assert.equal(turnedOn.sidewaysActive, true);
assert.equal(turnedOn.sidewaysAt, '2026-12-23T15:00:00.000Z');
assert.equal(turnedOn.lateMail, false); // the rest of the log rides along
assert.equal(isSidewaysActive({ dailyLog: turnedOn }), true);

const turnedOff = withSideways(turnedOn, false);
assert.equal(turnedOff.sidewaysActive, false);
assert.equal(turnedOff.sideways, true); // sticky: the day stays marked
assert.equal(turnedOff.sidewaysAt, '2026-12-23T15:00:00.000Z');
assert.equal(isSidewaysActive({ dailyLog: turnedOff }), false);
assert.equal(isSidewaysDay({ dailyLog: turnedOff }), true);

const backOn = withSideways(turnedOff, true, '2026-12-23T18:30:00.000Z');
assert.equal(backOn.sidewaysActive, true);
assert.equal(backOn.sidewaysAt, '2026-12-23T15:00:00.000Z'); // first stamp kept
assert.equal(isSidewaysActive(null), false);
assert.equal(isSidewaysActive({}), false);

// --- Anchors ----------------------------------------------------------
assert.equal(isSidewaysAnchor({ sequence_number: 0 }), true);
assert.equal(isSidewaysAnchor({ sequence_number: 99 }), true);
assert.equal(isSidewaysAnchor({ sequence_number: '99' }), true);
assert.equal(isSidewaysAnchor({ sequence_number: 1 }), false);
assert.equal(isSidewaysAnchor({ sequence_number: 98 }), false);
assert.equal(isSidewaysAnchor({ sequence_number: 12 }), false);
assert.equal(isSidewaysAnchor(null), false);

// --- Learning exclusion: street pool ----------------------------------
// Ten plain days at 400 street minutes set the reference median; the
// sideways day at 500 must come out null and must not move the pool.
const plainDay = (date, street) => ({ date, streetTime: street });
const sidewaysDay = (date, street) => ({ date, streetTime: street, dailyLog: { sideways: true } });
const pool = [];
for (let i = 1; i <= 10; i++) pool.push(plainDay(`2026-12-${String(i).padStart(2, '0')}`, 400));
pool.push(sidewaysDay('2026-12-11', 500));
const adjusted = helpAdjustedStreetMinutes(pool);
assert.equal(adjusted[10], null); // sideways day teaches no street time
assert.equal(adjusted[0], 400); // plain days untouched
assert.ok(adjusted.slice(0, 10).every((v) => v === 400));

// --- Office pools: a sideways day COUNTS (Dana's ruling) ---------------
// DPS is not cased mail, it arrives sequenced in trays, so a split or
// late DPS day leaves the office morning normal. The sideways day's
// office pair feeds the residuals and the pace factor like any other
// day; only the street exclusions above keep it out.
const officeDay = (date, actual, predicted, extra = {}) => ({
  date, officeTime: actual, predictedOfficeTime: predicted, ...extra,
});
const officeHistory = [
  officeDay('2026-12-01', 80, 90),
  officeDay('2026-12-02', 70, 90, { dailyLog: { sideways: true } }),
  officeDay('2026-12-03', 100, 90),
];
assert.deepEqual(officeResidualsFromHistory(officeHistory), [-10, -20, 10]);
const pace = officePaceFromHistory([
  ...Array.from({ length: 5 }, (_, i) => officeDay(`2026-12-0${i + 1}`, 90, 100)),
  officeDay('2026-12-06', 80, 100, { dailyLog: { sideways: true } }),
]);
assert.equal(pace.daysUsed, 6); // the sideways day is a full sixth pair
assert.ok(Math.abs(pace.factor - 530 / 600) < 1e-9);

// --- The day still counts: pay and paid-hours stats --------------------
// A sideways day is a worked day. Pay never reads the marker, and
// neither do the paid-hours stats (routeStats only drops days the
// carrier marked excluded).
const workedSideways = {
  date: '2026-12-21',
  officeTime: 60,
  pmOfficeTime: 1,
  streetTime: 658,
  assistanceMinutes: 0,
  dailyLog: { sideways: true },
};
// Since the Dec 27, 2026 pay alignment, dayPaidMinutes runs the
// same shared computation as paidMinutesOfDay: 719 gross with
// lunch out = 689, identical on both paths.
assert.equal(dayPaidMinutes(workedSideways), 689);
assert.equal(paidMinutesOfDay(workedSideways), 60 + 658 + 1 - 30);
assert.equal(paidMinutesOfDay({ ...workedSideways, excludeFromAverages: true }), null);

// --- Out-of-order offer trigger ----------------------------------------
const stops = (defs) => defs.map(([id, seq, status]) => ({ id, sequence_number: seq, status }));
const route = stops([
  ['leave', 0, 'completed'],
  ['s1', 1, 'pending'],
  ['s2', 2, 'pending'],
  ['s3', 3, 'pending'],
  ['back', 99, 'pending'],
]);
// In order: marking the next waiting stop is not disorder.
assert.equal(isOutOfOrderMark(route, 's1'), false);
// Skipping ahead while an earlier stop waits: disorder.
assert.equal(isOutOfOrderMark(route, 's2'), true);
assert.equal(isOutOfOrderMark(route, 's3'), true);
// Coming back to the office is the day ending, never the trigger.
assert.equal(isOutOfOrderMark(route, 'back'), false);
// Undoing a completed stop is not a mark.
assert.equal(isOutOfOrderMark(route, 'leave'), false);
// Leave still pending does not cry wolf: it is tapped late all the time.
const leaveLate = stops([
  ['leave', 0, 'pending'],
  ['s1', 1, 'pending'],
  ['s2', 2, 'pending'],
  ['back', 99, 'pending'],
]);
assert.equal(isOutOfOrderMark(leaveLate, 's1'), false);
assert.equal(isOutOfOrderMark(leaveLate, 's2'), true);
// A skipped (gave-away) stop in between is a plan, not disorder.
const gaveAway = stops([
  ['leave', 0, 'completed'],
  ['s1', 1, 'skipped'],
  ['s2', 2, 'pending'],
  ['back', 99, 'pending'],
]);
assert.equal(isOutOfOrderMark(gaveAway, 's2'), false);
assert.equal(isOutOfOrderMark(route, 'missing-id'), false);
assert.equal(isOutOfOrderMark([], 's1'), false);
assert.equal(isOutOfOrderMark(null, 's1'), false);

console.log('sideways ok');
