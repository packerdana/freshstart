import assert from 'node:assert/strict';

import {
  forgotTag,
  isForgotCompletion,
  isNoEstimateForgot,
  segmentHasPlannedEstimate,
} from '../src/utils/forgotLearning.js';
import { buildSegmentDurations } from '../src/services/similarWaypointService.js';

/**
 * Forgot-mark learning rules (board meeting Dec 23, 2026, Dana):
 * a Forgot completion teaches its segment ONLY at the planned
 * estimated time (an estimate from real history). On a segment with
 * no planned estimate yet, the mark teaches nothing, and the flat
 * 6-minute stand-in must never enter the averages.
 *
 * The write side stamps the case into the notes tag; the read side
 * (waypointHistoryService.groupDeliveriesByDate) leaves a
 * no-estimate mark's timing entry out and nulls the next stop's
 * durationFromPrevious. These tests lock the tag contract and the
 * segment-building effect of that read-side output.
 */

// --- Tag contract -------------------------------------------------
assert.equal(forgotTag('expected', true), 'Estimated (Forgot: expected)');
assert.equal(forgotTag('manual', true), 'Estimated (Forgot: manual)');
assert.equal(forgotTag('expected', false), 'Estimated (Forgot: expected, no estimate)');
assert.equal(forgotTag('manual', false), 'Estimated (Forgot: manual, no estimate)');

// Detection: new no-estimate tags flagged; estimate-backed and legacy
// tags (written before this rule) are not.
assert.equal(isNoEstimateForgot('Estimated (Forgot: expected, no estimate)'), true);
assert.equal(isNoEstimateForgot('Estimated (Forgot: manual, no estimate)'), true);
assert.equal(isNoEstimateForgot('Some note • Estimated (Forgot: expected, no estimate)'), true);
assert.equal(isNoEstimateForgot('Estimated (Forgot: expected)'), false);
assert.equal(isNoEstimateForgot('Estimated (Forgot: manual)'), false);
assert.equal(isNoEstimateForgot(null), false);
assert.equal(isNoEstimateForgot(undefined), false);
assert.equal(isNoEstimateForgot(''), false);
assert.equal(isForgotCompletion('Estimated (Forgot: expected)'), true);
assert.equal(isForgotCompletion('an ordinary note'), false);

// The tap-again undo strips tags with /Estimated \(Forgot: [^)]+\)/;
// both tag shapes must match it (no ')' inside the tag).
for (const tag of [forgotTag('expected', true), forgotTag('expected', false), forgotTag('manual', false)]) {
  assert.match(tag, /^Estimated \(Forgot: [^)]+\)$/);
  assert.equal(`note • ${tag}`.replace(/\s*•?\s*Estimated \(Forgot: [^)]+\)/g, '').trim(), 'note');
}

// --- Planned-estimate gate ----------------------------------------
assert.equal(segmentHasPlannedEstimate({ segmentSource: 'recent-average' }), true);
assert.equal(segmentHasPlannedEstimate({ segmentSource: 'similar-days' }), true);
assert.equal(segmentHasPlannedEstimate({ segmentSource: 'broader-average' }), true);
assert.equal(segmentHasPlannedEstimate({ segmentSource: 'none' }), false);
assert.equal(segmentHasPlannedEstimate({}), false);
assert.equal(segmentHasPlannedEstimate(null), false);
assert.equal(segmentHasPlannedEstimate(undefined), false);

// --- Segment-building effect --------------------------------------
// Names: anchor, then A (no-estimate Forgot on the sample day),
// then B (real tap, but its segment start was the unrecorded real
// arrival at A), then C (clean segment).
const names = ['Leave Post Office', 'A', 'B', 'C'];

// The sample day as groupDeliveriesByDate now emits it: A's entry is
// omitted entirely; B's durationFromPrevious is null; C keeps its
// true duration (14).
const noEstimateDay = {
  date: '2026-12-20',
  distance: 0,
  waypoint_timings: [
    { name: 'Leave Post Office', durationFromPrevious: 0, sequence: 0 },
    { name: 'B', durationFromPrevious: null, sequence: 2 },
    { name: 'C', durationFromPrevious: 14, sequence: 3 },
  ],
};

const segs = buildSegmentDurations(names, [noEstimateDay], []);
const segA = segs.find((s) => s.name === 'A');
const segB = segs.find((s) => s.name === 'B');
const segC = segs.find((s) => s.name === 'C');
// No sample anywhere for A: minutes null, source 'none' — the caller
// labels the stand-in instead of learning it.
assert.equal(segA.minutes, null);
assert.equal(segA.source, 'none');
assert.equal(segA.sampleSize, 0);
// B's segment also gets no sample from this day (null duration, and
// the strict previous-stop check fails with A omitted).
assert.equal(segB.minutes, null);
assert.equal(segB.sampleSize, 0);
// C is unaffected: its own segment still learns from this day.
assert.equal(segC.minutes, 14);
assert.equal(segC.sampleSize, 1);

// Contrast: a day where the Forgot mark WAS backed by a planned
// estimate keeps its entry and teaches normally.
const estimatedDay = {
  date: '2026-12-21',
  distance: 0,
  waypoint_timings: [
    { name: 'Leave Post Office', durationFromPrevious: 0, sequence: 0 },
    { name: 'A', durationFromPrevious: 9, sequence: 1 },
    { name: 'B', durationFromPrevious: 11, sequence: 2 },
    { name: 'C', durationFromPrevious: 13, sequence: 3 },
  ],
};
const segs2 = buildSegmentDurations(names, [estimatedDay], []);
assert.equal(segs2.find((s) => s.name === 'A').minutes, 9);
assert.equal(segs2.find((s) => s.name === 'B').minutes, 11);
assert.equal(segs2.find((s) => s.name === 'C').minutes, 13);

console.log('test-forgot-learning: all assertions passed');
