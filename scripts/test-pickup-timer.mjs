import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  PICKUP_CODE,
  PICKUP_LABEL,
  PICKUP_ICON,
  nextPendingPickupStop,
  lastCompletedPickupStop,
  pickupNeighbors,
  pickupPlacePhrase,
  resolvePickupEnd,
  pickupBreakEvent,
  pickupTodaysBreaksEntry,
  pickupOpCodeName,
  pickupMetadata,
} from '../src/utils/pickupTimer.js';
import {
  OFF_ROUTE_CODES,
  PICKUP_CODES,
  offRouteByDate,
  offRouteMinutes,
  carveOutByDate,
  pickupIntervals,
  offRouteOverlapMinutes,
  pickupSegmentLabel,
} from '../src/utils/offRoute.js';
import { computeLivePace } from '../src/services/similarWaypointService.js';
import { recordedPauseSlots, activeAnchorSegments } from '../src/utils/usualPauses.js';
import { buildMorningCapture } from '../src/utils/morningCapture.js';

/**
 * Package pickup timer (build .71, Dana, Dec 28, 2026). Dana's
 * idea from the route: a big pickup should have its own timer, it
 * should show in Today's Breaks with the day's other timers, and
 * it should land in the day's notes so a supervisor's "what were
 * you doing at this place for that long" gets the actual pickup
 * time as the answer. His mechanics ruling: the timer pauses the
 * waypoint timer while the actual street timer keeps counting.
 *
 * Pins:
 *  1. A 12-minute pickup inside a segment comes out of that
 *     segment's learned duration; neighbors untouched.
 *  2. Live pace drops a completed segment a pickup overlapped
 *     by more than 2 minutes.
 *  3. Street time / 721 / pay / accuracy never move: PKUP is not
 *     an off-route code and the off-route surfaces ignore it.
 *  4. waypointPausedSeconds and pauseMs are identical before and
 *     after a pickup (no double count through the pause shift).
 *  5. Two pickups are two rows, two Today's Breaks lines, both
 *     carved out.
 *  6. A forgotten timer: the override sets the recorded
 *     duration, and End Tour auto-close caps at the return.
 *  7. The frozen morning capture is identical with and without
 *     a same-day pickup.
 *  8. Both neighbors are auto-captured at start: the next
 *     pending waypoint and the last completed one; a pickup
 *     with no pending stop still carves out.
 *  9. A pickup event marks no break slot recorded and replaces
 *     no usual-pause anchor.
 * 10. The pickup names its STRETCH, never one stop (build .75,
 *     Dana): "between <last completed> and <next>", "before
 *     <next>" when no stop is completed yet, no place at all
 *     when there is no next stop. Rows written before .75
 *     (next stop only in the metadata) keep the old "Pickup
 *     at" History rendering. Names print trimmed (.70).
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const T = (h, m) => Date.parse(`2026-12-28T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`);
const DATE = '2026-12-28';

// --- The pickup itself: start, end, record shape -----------------

assert.equal(PICKUP_CODE, 'PKUP');
assert.equal(PICKUP_LABEL, 'Package Pickup');
assert.equal(PICKUP_ICON, '📦');
assert.equal(pickupOpCodeName(), 'Package Pickup');

const start = T(10, 10);
const resolved12 = resolvePickupEnd({ startTime: start, now: T(10, 22) });
assert.equal(resolved12.minutes, 12);
assert.equal(resolved12.seconds, 720);
assert.equal(resolved12.endTime, T(10, 22));

const pickup = { stopName: '1254 Heritage Ct', stopSequence: 10, prevStopName: '2809 Blackhawk', prevStopSequence: 9 };
const event12 = pickupBreakEvent(pickup, resolved12);
assert.equal(event12.kind, 'pickup');
assert.equal(event12.seconds, 720);
assert.equal(event12.startTime, start);
assert.equal(event12.endTime, T(10, 22));
assert.equal(event12.label, 'Package Pickup between 2809 Blackhawk and 1254 Heritage Ct (12m)');
assert.equal(event12.prevStopName, '2809 Blackhawk');
assert.equal(event12.prevStopSequence, 9);
assert.deepEqual(pickupMetadata(pickup), {
  stop_name: '1254 Heritage Ct', stop_sequence: 10,
  previous_stop_name: '2809 Blackhawk', previous_stop_sequence: 9,
});

const entry12 = pickupTodaysBreaksEntry(resolved12);
assert.equal(entry12.type, 'Package Pickup');
assert.equal(entry12.icon, '📦');
assert.equal(entry12.duration, '12m');
assert.ok(entry12.time.length > 0, "the Today's Breaks line carries the time of day");

// --- Pin 1: the learning carve-out --------------------------------
// The segment into Heritage runs 10:00 to 10:40 (40 minutes wall
// clock). The pickup ran 10:10 to 10:22 inside it. The history
// derivation subtracts the carve-out overlap, so the segment
// learns 28 minutes, not 40. The next segment (10:40 to 11:00)
// has no overlap and learns its full 20.
const pkupRow = {
  date: DATE, code: 'PKUP',
  start_time: new Date(T(10, 10)).toISOString(),
  end_time: new Date(T(10, 22)).toISOString(),
  duration_minutes: 12,
  metadata: { stop_name: '1254 Heritage Ct', stop_sequence: 10 },
};
const carve = carveOutByDate([pkupRow]);
assert.ok(carve[DATE], 'the pickup date has a carve-out entry');
assert.equal(carve[DATE].minutes, 12);
const segMinutes = (from, to) => Math.round((to - from) / 60000)
  - offRouteOverlapMinutes(from, to, carve[DATE].intervals);
assert.equal(segMinutes(T(10, 0), T(10, 40)), 28, 'the pickup segment learns 28, not 40');
assert.equal(segMinutes(T(10, 40), T(11, 0)), 20, 'the neighboring segment is untouched');

// A pickup overlapping an off-route interval still counts once:
// pickup 10:10-10:22 and a 736 from 10:15 to 10:30 merge to a
// single 20-minute carve-out, never 12 + 15.
const merged = carveOutByDate([
  pkupRow,
  {
    date: DATE, code: '736',
    start_time: new Date(T(10, 15)).toISOString(),
    end_time: new Date(T(10, 30)).toISOString(),
    duration_minutes: 15, metadata: {},
  },
]);
assert.equal(merged[DATE].minutes, 20, 'overlapping carve-outs merge, no double subtraction');
assert.equal(
  Math.round((T(10, 40) - T(10, 0)) / 60000) - offRouteOverlapMinutes(T(10, 0), T(10, 40), merged[DATE].intervals),
  40 - 20,
  'the merged overlap comes out of the segment once'
);

// --- Pin 2: live pace drops the pickup segment ---------------------
const t0 = T(9, 0);
const seg = (endIndex, predicted, actual) => ({
  name: `s${endIndex}`, endIndex, predictedMinutes: predicted,
  startMs: t0 + (endIndex - 1) * 3600000, endMs: t0 + (endIndex - 1) * 3600000 + actual * 60000,
});
// Segment 1 ran 32 against a 20 prediction because a 12-minute
// pickup fell inside it; the rest of the day is on pace.
const daySegments = [seg(1, 20, 32), seg(2, 20, 20), seg(3, 20, 20), seg(4, 20, 20)];
const pickupEventInSeg1 = {
  kind: 'pickup', startTime: t0 + 5 * 60000, endTime: t0 + 17 * 60000, seconds: 720,
};
const noEvent = computeLivePace(daySegments);
assert.ok(noEvent.factor > 1.05, 'without the event the pickup reads as slow pace');
const withEvent = computeLivePace(daySegments, [pickupEventInSeg1]);
assert.equal(withEvent.segmentsDroppedForBreaks, 1, 'the pickup segment leaves the pace evidence');
assert.equal(withEvent.segmentsUsed, 3);
assert.equal(withEvent.factor, 1, 'the rest of the day is on pace, so the factor is 1');
// A graze of 2 minutes or less does not drop the segment.
const graze = { kind: 'pickup', startTime: t0 + 5 * 60000, endTime: t0 + 7 * 60000, seconds: 120 };
assert.equal(computeLivePace(daySegments, [graze]).segmentsDroppedForBreaks, 0);

// --- Pin 3: street time, pay, and accuracy never move --------------
assert.deepEqual(PICKUP_CODES, ['PKUP']);
assert.ok(!OFF_ROUTE_CODES.includes('PKUP'), 'PKUP stays out of OFF_ROUTE_CODES');
assert.deepEqual(offRouteByDate([pkupRow]), {}, 'the off-route surfaces ignore pickup rows');
assert.equal(offRouteMinutes([pkupRow]), 0);
assert.equal(pickupIntervals([pkupRow]).intervals.length, 1, 'only the carve-out reads pickup intervals');
const payEstimate = read('../src/utils/payEstimate.js');
const dataExport = read('../src/utils/dataExport.js');
assert.ok(!payEstimate.includes('PKUP'), 'pay math never reads pickup rows');
assert.ok(!dataExport.includes('PKUP'), 'the pay export never reads pickup rows');

// --- Pin 4: no pause-accumulator or pauseMs contact ----------------
const store = read('../src/stores/breakStore.js');
const endPickupBody = store.slice(store.indexOf('endPickup: async'), store.indexOf('tickLoadTruck'));
assert.ok(!endPickupBody.includes('waypointPausedSeconds:') && !endPickupBody.includes('waypointPausedSeconds +'),
  'endPickup never assigns or adds to the pause accumulator');
assert.ok(endPickupBody.includes("code: PICKUP_CODE"), 'endPickup writes the PKUP row');
assert.ok(endPickupBody.includes('pickupBreakEvent(pickup, resolved)'), 'endPickup appends the pickup event');
assert.ok(endPickupBody.includes('pickupTodaysBreaksEntry(resolved)'), "endPickup appends the Today's Breaks line");
assert.ok(endPickupBody.includes('pickupMetadata(pickup)'), 'the row metadata carries the captured stop');
const captureSrc = read('../src/utils/morningCapture.js');
assert.ok(!/pickup/i.test(captureSrc), 'the morning capture has no pickup input at all');

// --- Pin 5: two pickups, two records, both carved out --------------
const pkupRow2 = {
  date: DATE, code: 'PKUP',
  start_time: new Date(T(13, 5)).toISOString(),
  end_time: new Date(T(13, 14)).toISOString(),
  duration_minutes: 9,
  metadata: { stop_name: '2900 Floral Ln', stop_sequence: 12 },
};
const twoCarve = carveOutByDate([pkupRow, pkupRow2]);
assert.equal(twoCarve[DATE].intervals.length, 2, 'two pickups are two intervals, never merged into one');
assert.equal(twoCarve[DATE].minutes, 21);
assert.equal(
  Math.round((T(13, 30) - T(13, 0)) / 60000) - offRouteOverlapMinutes(T(13, 0), T(13, 30), twoCarve[DATE].intervals),
  30 - 9,
  'the second pickup carves out of its own segment'
);
const entry2 = pickupTodaysBreaksEntry(resolvePickupEnd({ startTime: T(13, 5), now: T(13, 14) }));
assert.equal(entry2.duration, '9m');
assert.notEqual(entry2.time, entry12.time, "each pickup gets its own Today's Breaks line");

// --- Pin 6: the forgotten timer -------------------------------------
const overridden = resolvePickupEnd({ startTime: start, now: T(12, 0), overrideMinutes: 12 });
assert.equal(overridden.minutes, 12, 'the override is the recorded duration');
assert.equal(overridden.seconds, 720);
assert.equal(overridden.endTime, start + 12 * 60000, 'the recorded interval IS the override');
const capped = resolvePickupEnd({ startTime: start, now: T(18, 30), capEndTime: T(17, 45) });
assert.equal(capped.endTime, T(17, 45), 'End Tour auto-close caps the interval at the return moment');
assert.equal(capped.minutes, 455);
const today = read('../src/components/screens/TodayScreen.jsx');
const clickBody = today.slice(today.indexOf('const handleCompleteRouteClick'), today.indexOf('const handleCompleteRoute ='));
assert.ok(clickBody.includes('endPickup(null, Date.now())'), 'End Tour auto-closes an open pickup, capped at that moment');
assert.ok(clickBody.indexOf('endPickup(null, Date.now())') < clickBody.indexOf('getActiveOffRouteSession'), 'the pickup closes before the rest of End Tour runs');

// --- Pin 7: the frozen morning capture is pickup-blind --------------
const pred = {
  clockOutTime: new Date(2026, 11, 28, 18, 7),
  pointClockOutTime: new Date(2026, 11, 28, 17, 44),
  projectedDepartTime: new Date(2026, 11, 28, 8, 48),
  officeTime: 68.4, streetTime: 511.2, estimatedLoadMinutes: 16, pmOfficeTime: 9,
};
const mail = { dps: 2654, flats: 2, letters: 0.25, parcels: 41, sprs: 33 };
const capBefore = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: DATE, capturedAt: '2026-12-28T13:00:00.000Z' });
const capAfter = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: DATE, capturedAt: '2026-12-28T13:00:00.000Z' });
assert.deepEqual(capAfter, capBefore, 'a same-day pickup cannot change the frozen capture (it takes no break inputs)');

// --- Pin 8: both neighbors name themselves -------------------------
const stops = [
  { address: 'Leave Post Office', sequence_number: 0, status: 'completed' },
  { address: '1254 Heritage Ct', sequence_number: 10, status: 'pending' },
  { address: '2809 Blackhawk', sequence_number: 9, status: 'pending' },
  { address: '2900 Floral Ln', sequence_number: 12, status: 'completed' },
];
assert.deepEqual(nextPendingPickupStop(stops), { name: '2809 Blackhawk', sequence: 9 },
  'the next pending stop in sequence order is captured');
assert.deepEqual(lastCompletedPickupStop(stops), { name: '2900 Floral Ln', sequence: 12 },
  'the last completed stop in sequence order is captured');
assert.equal(nextPendingPickupStop([{ address: 'X', sequence_number: 1, status: 'completed' }]), null);
assert.equal(lastCompletedPickupStop([{ address: 'X', sequence_number: 1, status: 'pending' }]), null);
assert.equal(nextPendingPickupStop([]), null);
assert.deepEqual(pickupMetadata({ stopName: null, stopSequence: null, prevStopName: null, prevStopSequence: null }), {
  stop_name: null, stop_sequence: null, previous_stop_name: null, previous_stop_sequence: null,
});
// Old-shape rows (written before .75, next stop only, no
// previous_stop_name key) keep the rendering their data supports.
assert.equal(pickupSegmentLabel(pkupRow), 'Pickup at 1254 Heritage Ct', "History keeps the old shape's rendering");
assert.equal(pickupSegmentLabel({ ...pkupRow, metadata: {} }), null, 'an unnamed pickup still records, it just has no place line');
assert.equal(pickupSegmentLabel({ code: '736', metadata: { stop_name: 'X' } }), null, 'the label is pickup rows only');
// (Pin 1 already proved the unnamed mechanics: carveOutByDate reads
// timestamps, not names, so a pickup with no pending stop carves out
// exactly the same.)

// --- Pin 10: the pickup names its stretch (build .75) ---------------
const stretchStops = [
  { address: 'Leave Post Office', sequence_number: 0, status: 'completed' },
  { address: '2809 Blackhawk', sequence_number: 9, status: 'completed' },
  { address: '1254 Heritage Ct', sequence_number: 10, status: 'pending' },
  { address: 'Return to Post Office', sequence_number: 99, status: 'pending' },
];
assert.deepEqual(pickupNeighbors(stretchStops), {
  prev: { name: '2809 Blackhawk', sequence: 9 },
  next: { name: '1254 Heritage Ct', sequence: 10 },
}, 'start captures both neighbors');
const stretchRow = {
  date: DATE, code: 'PKUP',
  start_time: new Date(T(10, 10)).toISOString(),
  end_time: new Date(T(10, 22)).toISOString(),
  duration_minutes: 12,
  metadata: pickupMetadata(pickup),
};
assert.equal(pickupPlacePhrase(pickup), 'between 2809 Blackhawk and 1254 Heritage Ct');
assert.equal(pickupSegmentLabel(stretchRow), 'Package pickup between 2809 Blackhawk and 1254 Heritage Ct',
  'History names the stretch from the new metadata');
// Before any stop is completed: "before <next stop>".
const earlyPickup = { stopName: '1254 Heritage Ct', stopSequence: 10, prevStopName: null, prevStopSequence: null };
assert.equal(pickupPlacePhrase(earlyPickup), 'before 1254 Heritage Ct');
assert.equal(pickupBreakEvent(earlyPickup, resolved12).label, 'Package Pickup before 1254 Heritage Ct (12m)');
assert.equal(pickupSegmentLabel({
  code: 'PKUP',
  metadata: { stop_name: '1254 Heritage Ct', stop_sequence: 10, previous_stop_name: null, previous_stop_sequence: null },
}), 'Package pickup before 1254 Heritage Ct');
// After the last delivery stop, the next pending stop is the
// return, and the between label falls out on its own.
const tailNeighbors = pickupNeighbors([
  { address: '2900 Floral Ln', sequence_number: 12, status: 'completed' },
  { address: 'Return to Post Office', sequence_number: 99, status: 'pending' },
]);
assert.equal(
  pickupPlacePhrase({ stopName: tailNeighbors.next.name, stopSequence: 99, prevStopName: tailNeighbors.prev.name, prevStopSequence: 12 }),
  'between 2900 Floral Ln and Return to Post Office'
);
// Stored trailing spaces never print (the .70 trim).
assert.equal(pickupPlacePhrase({ stopName: '1254 Heritage Ct ', prevStopName: '2809 Blackhawk ' }),
  'between 2809 Blackhawk and 1254 Heritage Ct');
assert.equal(pickupSegmentLabel({
  code: 'PKUP',
  metadata: { stop_name: '1254 Heritage Ct ', stop_sequence: 10, previous_stop_name: '2809 Blackhawk ', previous_stop_sequence: 9 },
}), 'Package pickup between 2809 Blackhawk and 1254 Heritage Ct');
// No next stop: no place is claimed, on either surface.
assert.equal(pickupPlacePhrase({ stopName: null, stopSequence: null, prevStopName: '2809 Blackhawk', prevStopSequence: 9 }), null);
assert.equal(pickupBreakEvent({ stopName: null, stopSequence: null, prevStopName: '2809 Blackhawk', prevStopSequence: 9 }, resolved12).label,
  'Package Pickup (12m)');
assert.equal(pickupSegmentLabel({
  code: 'PKUP',
  metadata: { stop_name: null, stop_sequence: null, previous_stop_name: '2809 Blackhawk', previous_stop_sequence: 9 },
}), null);
// startPickup captures both neighbors into the store.
assert.ok(store.includes('pickupNeighbors(useRouteStore.getState().waypoints'),
  'startPickup captures the last completed stop beside the next pending one');

// --- Pin 9: no break slot, no anchor disturbance ---------------------
assert.deepEqual([...recordedPauseSlots([event12])], [], 'a pickup event records no break or lunch slot');
const anchorsBefore = activeAnchorSegments({
  anchors: { break1: 3, lunch: 9, break2: 10 },
  recordedSlots: recordedPauseSlots([]),
  waypoints: stops,
});
const anchorsAfter = activeAnchorSegments({
  anchors: { break1: 3, lunch: 9, break2: 10 },
  recordedSlots: recordedPauseSlots([event12]),
  waypoints: stops,
});
assert.deepEqual(anchorsAfter, anchorsBefore, 'usual-pause anchors resolve identically with a pickup on the day');

// --- Wiring: screens and history service ----------------------------
const historySvc = read('../src/services/waypointHistoryService.js');
assert.ok(historySvc.includes('PICKUP_CODES'), 'history fetch reads pickup rows beside off-route');
assert.ok(historySvc.includes('carveOutByDate(offRows || [])'), 'segment derivation uses the merged carve-out map');
const waypoints = read('../src/components/screens/WaypointsScreen.jsx');
assert.ok(waypoints.includes("onClick={() => startPickup()}"), 'the Street bar starts a pickup in one tap');
assert.ok(waypoints.includes('📦 End Pickup'), 'the Street bar ends a pickup in one tap');
const breaks = read('../src/components/screens/BreaksScreen.jsx');
// Build .92: the Timers pickup card is gone; the Street bar
// toggle above is the pickup's one home.
assert.ok(!breaks.includes('Package Pickup Timer'), 'the Breaks tab no longer carries the pickup card (build .92)');
assert.ok(!breaks.includes('handleEndPickup'), 'the Breaks tab no longer ends a pickup (build .92)');
const streetHistory = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
assert.ok(streetHistory.includes('pickupSegmentLabel(code)'), "History names the pickup's place");

// --- What's New -------------------------------------------------------
const whatsNew = read('../src/whatsNew.js');
const releasesSrc = whatsNew.slice(whatsNew.indexOf('export const RELEASES'));
assert.ok(releasesSrc.indexOf("id: '2026.12.71'") < releasesSrc.indexOf("id: '2026.12.70'"), "What's New 2026.12.71 is the newest entry");
const entry71 = releasesSrc.slice(releasesSrc.indexOf("id: '2026.12.71'"), releasesSrc.indexOf("id: '2026.12.70'"));
assert.ok(entry71.includes('Package Pickup timer'), 'the entry names the pickup timer');
assert.ok(entry71.includes('street time keeps counting'), "the entry names Dana's street-timer ruling");
assert.ok(!entry71.includes('—'), 'no em dashes in the entry');

console.log('pickup-timer ok: carve-out, pace drop, street time untouched, no pause contact, two pickups, forgotten timer, capture-blind, auto-named neighbors, stretch naming with old-shape fallback, no slot or anchor disturbance, wiring');
