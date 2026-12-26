import assert from 'node:assert/strict';

import {
  TOSSED_SEGMENT_TAG,
  isTossedSegment,
  withTossedSegmentTag,
  withoutTossedSegmentTag,
  segmentSampleExcluded,
  medianOf,
  segmentSamplesByName,
  flagWildSegments,
  tossedSegmentsFromRows,
  tossedCountsByDateFromRows,
  OUTLIER_MIN_SAMPLES,
} from '../src/utils/segmentToss.js';
import { buildSegmentDurations } from '../src/services/similarWaypointService.js';

/**
 * Segment-sample toss (Dana, Dec 26, 2026): the app flags a wild
 * time between stops, the carrier alone tosses it at End of Day,
 * and a toss takes that sample and the next stretch's sample out
 * of learning. These tests lock the tag contract, the flag
 * thresholds, and the learning effect of the day shape
 * waypointHistoryService.groupDeliveriesByDate now emits for a
 * tossed day (tossed stop's durationFromPrevious null, next
 * stop's null, everything else untouched).
 */

// --- Tag contract ---------------------------------------------------
assert.equal(withTossedSegmentTag(null), TOSSED_SEGMENT_TAG);
assert.equal(withTossedSegmentTag(''), TOSSED_SEGMENT_TAG);
assert.equal(withTossedSegmentTag('customer out'), `customer out • ${TOSSED_SEGMENT_TAG}`);
assert.equal(
  withTossedSegmentTag(`customer out • ${TOSSED_SEGMENT_TAG}`),
  `customer out • ${TOSSED_SEGMENT_TAG}`,
  'tagging twice does not stack the tag'
);
assert.equal(isTossedSegment(TOSSED_SEGMENT_TAG), true);
assert.equal(isTossedSegment(`note • ${TOSSED_SEGMENT_TAG}`), true);
assert.equal(isTossedSegment('an ordinary note'), false);
assert.equal(isTossedSegment(null), false);
assert.equal(isTossedSegment(undefined), false);

assert.equal(withoutTossedSegmentTag(`customer out • ${TOSSED_SEGMENT_TAG}`), 'customer out');
assert.equal(withoutTossedSegmentTag(TOSSED_SEGMENT_TAG), '');
assert.equal(withoutTossedSegmentTag('an ordinary note'), 'an ordinary note');
assert.equal(withoutTossedSegmentTag(null), null);
// Round trip: tag then strip returns the original note.
assert.equal(withoutTossedSegmentTag(withTossedSegmentTag('gate code 4')), 'gate code 4');

// --- Exclusion decision (the read side's one decision point) -------
assert.equal(segmentSampleExcluded({ tossed: true }), true);
assert.equal(segmentSampleExcluded({ previousTossed: true }), true);
assert.equal(segmentSampleExcluded({ previousNoEstimate: true }), true);
assert.equal(segmentSampleExcluded({}), false);
assert.equal(segmentSampleExcluded({ tossed: false, previousTossed: false, previousNoEstimate: false }), false);
assert.equal(segmentSampleExcluded(), false);

// --- Median ----------------------------------------------------------
assert.equal(medianOf([10]), 10);
assert.equal(medianOf([8, 9, 10, 11, 12]), 10);
assert.equal(medianOf([8, 10]), 9);
assert.equal(medianOf([]), null);
assert.equal(medianOf([null, undefined, NaN]), null);

// --- Flagging ---------------------------------------------------------
const day = (date, timings) => ({ date, waypoint_timings: timings });
const timing = (name, durationFromPrevious, extra = {}) => ({ name, durationFromPrevious, ...extra });

// Priors for segment B: five samples, median 10.
const priorsB = [8, 9, 10, 11, 12].map((v, i) =>
  day(`2026-12-${10 + i}`, [timing('Leave Post Office', 0, { isStart: true }), timing('B', v)]));
const todayWith = (bMinutes) => day('2026-12-20', [
  timing('Leave Post Office', 0, { isStart: true }),
  timing('B', bMinutes),
]);

// Super long: 45 against a usual 10 is past 3x. Flagged.
{
  const flags = flagWildSegments(todayWith(45), priorsB);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].name, 'B');
  assert.equal(flags[0].minutes, 45);
  assert.equal(flags[0].medianMinutes, 10);
  assert.equal(flags[0].sampleSize, 5);
}
// Exactly 3x is NOT past 3x. Not flagged.
assert.equal(flagWildSegments(todayWith(30), priorsB).length, 0);
// Long but inside the fence. Not flagged.
assert.equal(flagWildSegments(todayWith(25), priorsB).length, 0);
// Super short: 2 against a usual 10 is under a third. Flagged.
assert.equal(flagWildSegments(todayWith(2), priorsB).length, 1);
// Exactly a third is NOT under a third. Not flagged.
{
  const priors9 = [9, 9, 9, 9, 9].map((v, i) =>
    day(`2026-12-${10 + i}`, [timing('Leave Post Office', 0, { isStart: true }), timing('B', v)]));
  assert.equal(flagWildSegments(todayWith(3), priors9).length, 0);
  assert.equal(flagWildSegments(todayWith(2), priors9).length, 1);
}
// Zero (the double tap) against a real usual time. Flagged.
assert.equal(flagWildSegments(todayWith(0), priorsB).length, 1);
// Too few prior samples: no "usual" yet, no flag however wild.
{
  const thin = priorsB.slice(0, OUTLIER_MIN_SAMPLES - 1);
  assert.equal(thin.length, 4);
  assert.equal(flagWildSegments(todayWith(170), thin).length, 0);
}
// Sub-minute usual: ratios cannot judge honestly. Never flagged.
{
  const tiny = [0, 0, 1, 0, 0].map((v, i) =>
    day(`2026-12-${10 + i}`, [timing('Leave Post Office', 0, { isStart: true }), timing('B', v)]));
  assert.equal(flagWildSegments(todayWith(60), tiny).length, 0);
}
// The anchor and untimed entries are never flagged.
{
  const today = day('2026-12-20', [
    timing('Leave Post Office', 0, { isStart: true }),
    timing('B', null),
  ]);
  assert.equal(flagWildSegments(today, priorsB).length, 0);
}
// Samples already out (null durations on prior days) do not count
// toward the 5 a segment needs.
{
  const withNulls = [
    ...priorsB.slice(0, 3),
    day('2026-12-15', [timing('Leave Post Office', 0, { isStart: true }), timing('B', null)]),
    day('2026-12-16', [timing('Leave Post Office', 0, { isStart: true }), timing('B', null)]),
  ];
  assert.equal(segmentSamplesByName(withNulls).get('B').length, 3);
  assert.equal(flagWildSegments(todayWith(170), withNulls).length, 0);
}

// --- Learning effect of a toss ---------------------------------------
// Route shape: anchor, A, B, C, D. Clean days time B at 12, C at 14.
const NAMES = ['Leave Post Office', 'A', 'B', 'C', 'D'];
const cleanDay = (date) => ({
  date, distance: 0,
  waypoint_timings: [
    timing('Leave Post Office', 0, { isStart: true }),
    timing('A', 10), timing('B', 12), timing('C', 14), timing('D', 16),
  ],
});
const clean = [cleanDay('2026-12-10'), cleanDay('2026-12-11'), cleanDay('2026-12-12')];
const near = (a, b) => Math.abs(a - b) < 1e-9;

// The tossed day as groupDeliveriesByDate now emits it: the carrier
// tossed B (its tap was bad), so B's duration is null and C's is
// null too (it started from B's bad tap). A and D keep true times.
const tossedDay = {
  date: '2026-12-13', distance: 0,
  waypoint_timings: [
    timing('Leave Post Office', 0, { isStart: true }),
    timing('A', 10),
    { name: 'B', durationFromPrevious: null, tossed: true, tossedMinutes: 170 },
    timing('C', null),
    timing('D', 16),
  ],
};

{
  const segs = buildSegmentDurations(NAMES, [...clean, tossedDay], []);
  const byName = Object.fromEntries(segs.map((s) => [s.name, s]));
  assert.ok(near(byName.B.minutes, 12), 'tossed sample is out of B');
  assert.equal(byName.B.sampleSize, 3);
  assert.ok(near(byName.C.minutes, 14), 'the neighbor sample is out of C too');
  assert.equal(byName.C.sampleSize, 3);
  assert.ok(near(byName.D.minutes, 16), 'later stretches still learn from the tossed day');
  assert.ok(near(byName.A.minutes, 10));
}
// Same when the tossed day only reaches the broader pool.
{
  const segs = buildSegmentDurations(NAMES, clean, [tossedDay]);
  const byName = Object.fromEntries(segs.map((s) => [s.name, s]));
  assert.ok(near(byName.B.minutes, 12));
  assert.ok(near(byName.C.minutes, 14));
}
// The plain average path (numeric durations only, the rule
// calculateWaypointAveragesFromDeliveries applies) agrees.
{
  const mean = (days, name) => {
    const vals = days.flatMap((d) => d.waypoint_timings)
      .filter((t) => t.name === name && typeof t.durationFromPrevious === 'number')
      .map((t) => t.durationFromPrevious);
    return vals.reduce((s, v) => s + v, 0) / vals.length;
  };
  assert.equal(mean([...clean, tossedDay], 'B'), 12);
  assert.equal(mean([...clean, tossedDay], 'C'), 14);
}
// An untossed wild sample still counts. Flagging never excludes on
// its own: the same day, tag never applied, bends B's number.
{
  const wildDay = {
    date: '2026-12-13', distance: 0,
    waypoint_timings: [
      timing('Leave Post Office', 0, { isStart: true }),
      timing('A', 10), timing('B', 170), timing('C', 14), timing('D', 16),
    ],
  };
  const segs = buildSegmentDurations(NAMES, [...clean, wildDay], []);
  const segB = segs.find((s) => s.name === 'B');
  assert.equal(segB.sampleSize, 4);
  assert.ok(segB.minutes > 12, 'untossed wild sample still teaches');
}
// Restore: the tag comes off, the exclusion decision flips back,
// and the day's real durations count again.
{
  const notes = withTossedSegmentTag('porch drop');
  assert.equal(isTossedSegment(notes), true);
  const restored = withoutTossedSegmentTag(notes);
  assert.equal(isTossedSegment(restored), false);
  assert.equal(segmentSampleExcluded({ tossed: isTossedSegment(restored) }), false);
  const restoredDay = {
    date: '2026-12-13', distance: 0,
    waypoint_timings: [
      timing('Leave Post Office', 0, { isStart: true }),
      timing('A', 10), timing('B', 170), timing('C', 14), timing('D', 16),
    ],
  };
  const segs = buildSegmentDurations(NAMES, [...clean, restoredDay], []);
  assert.equal(segs.find((s) => s.name === 'B').sampleSize, 4, 'restored sample counts again');
  assert.equal(segs.find((s) => s.name === 'C').sampleSize, 4, 'restored neighbor counts again');
}

// --- History list helpers ----------------------------------------------
{
  const rows = [
    { id: 'w0', address: 'Leave Post Office', sequence_number: 0, status: 'completed', delivery_time: '2026-12-20T13:00:00.000Z', notes: null },
    { id: 'w1', address: 'A', sequence_number: 1, status: 'completed', delivery_time: '2026-12-20T13:10:00.000Z', notes: null },
    { id: 'w2', address: 'B', sequence_number: 2, status: 'completed', delivery_time: '2026-12-20T16:10:00.000Z', notes: `late tap • ${TOSSED_SEGMENT_TAG}` },
    { id: 'w3', address: 'C', sequence_number: 3, status: 'completed', delivery_time: '2026-12-20T16:25:00.000Z', notes: null },
    { id: 'w4', address: 'D', sequence_number: 4, status: 'pending', delivery_time: null, notes: TOSSED_SEGMENT_TAG },
  ];
  const tossed = tossedSegmentsFromRows(rows);
  assert.equal(tossed.length, 1, 'only completed tagged rows list');
  assert.equal(tossed[0].waypointId, 'w2');
  assert.equal(tossed[0].name, 'B');
  assert.equal(tossed[0].minutes, 180, 'display minutes carry the same 180 guardrail');
}
{
  const counts = tossedCountsByDateFromRows([
    { date: '2026-12-20', notes: TOSSED_SEGMENT_TAG },
    { date: '2026-12-20', notes: `x • ${TOSSED_SEGMENT_TAG}` },
    { date: '2026-12-19', notes: TOSSED_SEGMENT_TAG },
    { date: '2026-12-19', notes: 'ordinary' },
    { date: '2026-12-18', notes: null },
  ]);
  assert.equal(counts.get('2026-12-20'), 2);
  assert.equal(counts.get('2026-12-19'), 1);
  assert.equal(counts.get('2026-12-18'), undefined);
}

console.log('segment-toss ok');
