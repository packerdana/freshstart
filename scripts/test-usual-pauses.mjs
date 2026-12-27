import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  normalizeUsualPauses,
  slotAfterSequence,
  slotBeforeFirstStop,
  withUsualPause,
  swapUsualPauseSequences,
  recordedPauseSlots,
  activeAnchorSegments,
  usualPauseLine,
  usualPauseBeforeFirstLine,
  BEFORE_FIRST_STOP,
  USUAL_PAUSE_SLOTS,
} from '../src/utils/usualPauses.js';
import {
  computeLivePace,
  buildPredictionChain,
} from '../src/services/similarWaypointService.js';
import {
  hasShownPauseRelearnNotice,
  markPauseRelearnNoticeShown,
  isCompletedHistoryDay,
  hasRecordedPauseEvent,
  shouldShowPauseRelearnNotice,
  PAUSE_RELEARN_NOTICE_TEXT,
  ESTABLISHED_HISTORY_DAYS,
} from '../src/utils/pauseRelearnNotice.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * Usual breaks and lunch anchors (Dana, Dec 27, 2026). The traps
 * these lock down:
 *  1. An anchored segment is out of the live pace evidence, exactly
 *     like a recorded pause, with or without any recorded events.
 *  2. NO double count: anchors are positions only. They carry no
 *     minutes, and the prediction chain's recorded-pause shift is
 *     fed by recorded pauses alone, never by an anchor.
 *  3. The replacement rule: a pause recorded with the timer takes
 *     its slot for the day and that slot's anchor sits out; the
 *     other slots keep their anchors. Extra recorded breaks replace
 *     nothing.
 *  4. The marks themselves: normalize, set, move, clear, one pause
 *     per stop, and marks follow their stops through a reorder.
 *  5. The guardrail: the one-time relearn notice fires only for a
 *     first recorded pause on a route with an established history,
 *     and only once per route on a device.
 *  6. The End of Day lunch wording states the normal case.
 *  7. The before-first-stop position (.54): stored as -1, one pause
 *     per position, swaps never move it, it resolves to no pace
 *     segment while still counting its slot active, and a recorded
 *     pause replaces it for the day like any other anchor.
 */

// ---------- 4 (marks) first, the rest build on them ----------

assert.deepEqual(normalizeUsualPauses(null), { break1: null, lunch: null, break2: null });
assert.deepEqual(
  normalizeUsualPauses({ break1: null, lunch: null, break2: null }),
  { break1: null, lunch: null, break2: null },
  'stored nulls stay unset: Number(null) is 0, and 0 is Leave Post Office, not "no mark"'
);
assert.deepEqual(normalizeUsualPauses('not json'), { break1: null, lunch: null, break2: null });
assert.deepEqual(
  normalizeUsualPauses('{"break1":0,"lunch":12,"break2":98}'),
  { break1: 0, lunch: 12, break2: 98 },
  'a stored JSON string parses'
);
assert.deepEqual(
  normalizeUsualPauses({ break1: -3, lunch: 'x', break2: 98.9 }),
  { break1: null, lunch: null, break2: 98 },
  'negative and non-numeric sequences are not marks'
);
assert.deepEqual(
  normalizeUsualPauses({ break1: 5, lunch: 5, break2: 9 }),
  { break1: 5, lunch: null, break2: 9 },
  'one pause per stop: the earlier slot keeps a shared sequence'
);

{
  let a = withUsualPause(null, 'lunch', 12);
  assert.deepEqual(a, { break1: null, lunch: 12, break2: null });
  a = withUsualPause(a, 'lunch', 20);
  assert.equal(a.lunch, 20, 'setting a slot again moves it');
  a = withUsualPause(a, 'break1', 20);
  assert.deepEqual(a, { break1: 20, lunch: null, break2: null },
    'marking another pause after the same stop takes the spot over');
  a = withUsualPause(a, 'break1', null);
  assert.deepEqual(a, { break1: null, lunch: null, break2: null }, 'null clears a mark');
  assert.equal(withUsualPause(a, 'nap', 3).break1, null, 'unknown slots are ignored');
}

assert.equal(slotAfterSequence({ break1: 0, lunch: 12, break2: 98 }, 0), 'break1');
assert.equal(slotAfterSequence({ break1: 0, lunch: 12, break2: 98 }, 98), 'break2');
assert.equal(slotAfterSequence({ break1: 0 }, 7), null);

{
  const a = { break1: 3, lunch: 12, break2: 98 };
  assert.deepEqual(
    swapUsualPauseSequences(a, 3, 12),
    { break1: 12, lunch: 3, break2: 98 },
    'a reorder swap moves each mark with its stop'
  );
  assert.deepEqual(swapUsualPauseSequences(a, 3, 3), a, 'same sequence is a no-op');
  assert.deepEqual(
    swapUsualPauseSequences(a, 3, 40),
    { break1: 40, lunch: 12, break2: 98 },
    'a mark follows its stop even when the other stop has no mark'
  );
}

assert.equal(usualPauseLine('lunch'), 'Usual lunch after this stop');
assert.equal(usualPauseLine('break1'), 'Usual first break after this stop');
for (const slot of USUAL_PAUSE_SLOTS) {
  assert.ok(!usualPauseLine(slot).includes('—'), 'no em dashes in carrier copy');
}

// ---------- 4b. The before-first-stop position (Dec 27, 2026, .54) ----------
// Dana's own first break is after loading, before he taps Leave
// Post Office: before stop 0 exists. The spec promised that
// position; .53 quietly mapped it to "after Leave Post Office".
// It is stored as BEFORE_FIRST_STOP (-1), a position, not a stop.

assert.equal(BEFORE_FIRST_STOP, -1);
assert.deepEqual(
  normalizeUsualPauses({ break1: -1, lunch: 12, break2: 98 }),
  { break1: -1, lunch: 12, break2: 98 },
  'the before-first-stop position is a mark'
);
assert.deepEqual(
  normalizeUsualPauses('{"break1":-1}'),
  { break1: -1, lunch: null, break2: null },
  'a stored JSON string with the position parses'
);
assert.deepEqual(
  normalizeUsualPauses({ break1: -1, lunch: -1, break2: -2 }),
  { break1: -1, lunch: null, break2: null },
  'one pause per position: the earlier slot keeps the shared before-first position, and -2 is not a mark'
);

{
  let a = withUsualPause(null, 'break1', BEFORE_FIRST_STOP);
  assert.deepEqual(a, { break1: -1, lunch: null, break2: null }, 'a slot can be set before the first stop');
  a = withUsualPause(a, 'lunch', BEFORE_FIRST_STOP);
  assert.deepEqual(a, { break1: null, lunch: -1, break2: null },
    'setting another slot there takes the position over');
  a = withUsualPause(a, 'lunch', 12);
  assert.deepEqual(a, { break1: null, lunch: 12, break2: null },
    'a slot moves off the position onto a stop');
  a = withUsualPause({ break1: -1, lunch: null, break2: null }, 'break1', null);
  assert.deepEqual(a, { break1: null, lunch: null, break2: null }, 'null clears a mark on the position');
}

assert.equal(slotBeforeFirstStop({ break1: -1, lunch: 12 }), 'break1');
assert.equal(slotBeforeFirstStop({ break1: 0, lunch: 12 }), null);
assert.equal(slotAfterSequence({ break1: -1, lunch: 12 }, 0), null,
  'the before-first mark never answers for a real stop, not even Leave Post Office');
assert.equal(slotAfterSequence({ break1: -1, lunch: 12 }, -1), null,
  'and it is not read back as "after" the position either');

{
  const a = { break1: -1, lunch: 12, break2: 98 };
  assert.deepEqual(
    swapUsualPauseSequences(a, 12, 98),
    { break1: -1, lunch: 98, break2: 12 },
    'a reorder swap moves the stop marks and leaves the before-first mark where it is'
  );
  assert.deepEqual(swapUsualPauseSequences(a, -1, 12), a,
    'a swap asked about the position is a no-op: it is not a stop number');
  assert.deepEqual(swapUsualPauseSequences(a, 12, -1), a);
}

assert.equal(usualPauseBeforeFirstLine('break1'), 'Usual first break before your first stop');
assert.equal(usualPauseBeforeFirstLine('lunch'), 'Usual lunch before your first stop');
for (const slot of USUAL_PAUSE_SLOTS) {
  assert.ok(!usualPauseBeforeFirstLine(slot).includes('—'), 'no em dashes in carrier copy');
}

// ---------- 3. Replacement rule ----------

const stops = [
  { sequence_number: 0, name: 'Leave Post Office' },
  { sequence_number: 1, name: '1st Stop' },
  { sequence_number: 2, name: 'Maple Ave' },
  { sequence_number: 3, name: 'Elm St' },
  { sequence_number: 98, name: 'Last Stop' },
  { sequence_number: 99, name: 'Return to Post Office' },
];
const danaAnchors = { break1: 0, lunch: 2, break2: 98 };

{
  const none = activeAnchorSegments({ anchors: danaAnchors, recordedSlots: new Set(), waypoints: stops });
  assert.deepEqual(none.segmentEnds, [1, 3, 5],
    'after Leave comes segment 1, after Maple comes segment 3, after Last Stop comes the Return segment');
  assert.deepEqual(none.activeSlots, ['break1', 'lunch', 'break2']);
  assert.deepEqual(none.replacedSlots, []);
}

{
  // Recorded lunch (timer event) replaces only the lunch anchor.
  const recorded = recordedPauseSlots([
    { kind: 'lunch', startTime: 1000, endTime: 2000, seconds: 1800 },
  ]);
  const r = activeAnchorSegments({ anchors: danaAnchors, recordedSlots: recorded, waypoints: stops });
  assert.deepEqual(r.segmentEnds, [1, 5]);
  assert.deepEqual(r.replacedSlots, ['lunch']);
  assert.deepEqual(r.activeSlots, ['break1', 'break2'],
    'a recorded lunch leaves the break anchors alone');
}

{
  // Timer break allocated to break1, manual check-off on break2.
  const recorded = recordedPauseSlots([
    { kind: 'break', allocation: 'break1', startTime: 1, endTime: 2, seconds: 600 },
    { kind: 'break2', startTime: 3, endTime: 4, seconds: 600 },
  ]);
  assert.deepEqual([...recorded].sort(), ['break1', 'break2']);
  const r = activeAnchorSegments({ anchors: danaAnchors, recordedSlots: recorded, waypoints: stops });
  assert.deepEqual(r.segmentEnds, [3], 'only the lunch anchor is left standing');
  assert.deepEqual(r.replacedSlots, ['break1', 'break2']);
}

{
  // An extra recorded break (no slot left to allocate) replaces nothing.
  const recorded = recordedPauseSlots([
    { kind: 'break', label: '10-Min Break', startTime: 1, endTime: 2, seconds: 600 },
  ]);
  assert.equal(recorded.size, 0);
  const r = activeAnchorSegments({ anchors: danaAnchors, recordedSlots: recorded, waypoints: stops });
  assert.deepEqual(r.segmentEnds, [1, 3, 5]);
}

{
  // A mark after the final stop, or on a stop not run today, holds no segment.
  const r = activeAnchorSegments({
    anchors: { break1: 99, lunch: 42, break2: null },
    recordedSlots: new Set(),
    waypoints: stops,
  });
  assert.deepEqual(r.segmentEnds, []);
  assert.deepEqual(r.activeSlots, []);
}

{
  // Dana's own setup with the .54 position: first break before the
  // first stop, lunch after Maple, second break after Last Stop.
  // The before-first mark holds NO segment (pace evidence starts at
  // the segment ending at the second stop), but the slot is active:
  // the day's usual first break is in place.
  const r = activeAnchorSegments({
    anchors: { break1: -1, lunch: 2, break2: 98 },
    recordedSlots: new Set(),
    waypoints: stops,
  });
  assert.deepEqual(r.segmentEnds, [3, 5],
    'no segment end for the before-first mark; the other marks resolve as before');
  assert.deepEqual(r.activeSlots, ['break1', 'lunch', 'break2']);
  assert.deepEqual(r.replacedSlots, []);
}

{
  // A recorded first break elsewhere replaces the before-first
  // anchor for the day, exactly like a mark after a stop.
  const recorded = recordedPauseSlots([
    { kind: 'break', allocation: 'break1', startTime: 1, endTime: 2, seconds: 600 },
  ]);
  const r = activeAnchorSegments({
    anchors: { break1: -1, lunch: 2, break2: 98 },
    recordedSlots: recorded,
    waypoints: stops,
  });
  assert.deepEqual(r.segmentEnds, [3, 5]);
  assert.deepEqual(r.replacedSlots, ['break1']);
  assert.deepEqual(r.activeSlots, ['lunch', 'break2']);
}

// ---------- 1. Anchor pace treatment ----------

const t0 = new Date(2026, 11, 27, 9, 0).getTime();
const seg = (endIndex, predicted, actual) => ({
  name: `s${endIndex}`, endIndex, predictedMinutes: predicted,
  startMs: t0 + endIndex * 3600000, endMs: t0 + endIndex * 3600000 + actual * 60000,
});
// Four on-pace segments except segment 2, which holds a 30-minute
// lunch inside a 20-minute prediction (actual 50).
const daySegments = [seg(1, 20, 20), seg(2, 20, 50), seg(3, 20, 20), seg(4, 20, 20)];

{
  const unanchored = computeLivePace(daySegments);
  assert.ok(unanchored.factor > 1.1,
    `without the anchor the lunch reads as slow pace (got ${unanchored.factor})`);

  const anchored = computeLivePace(daySegments, [], 0, [2]);
  assert.equal(anchored.segmentsDroppedForAnchors, 1);
  assert.equal(anchored.segmentsDroppedForBreaks, 0);
  assert.equal(anchored.segmentsUsed, 3);
  assert.equal(anchored.factor, 1, 'an anchored lunch is not slow pace');
}

{
  // Anchor drops apply even when a recorded pause exists elsewhere,
  // and a segment dropped for both reasons is excluded once.
  const lunchEvent = [{ kind: 'lunch', startTime: t0 + 3 * 3600000 + 5 * 60000, endTime: t0 + 3 * 3600000 + 35 * 60000, seconds: 1800 }];
  const both = computeLivePace(daySegments, lunchEvent, 0, [2]);
  assert.equal(both.segmentsDroppedForAnchors, 1);
  assert.equal(both.segmentsDroppedForBreaks, 1, 'the recorded lunch drops its own segment');
  assert.equal(both.segmentsUsed, 2);
}

{
  // Thin evidence after the drop: not applied, but the drop is reported.
  const thin = computeLivePace([seg(1, 10, 10), seg(2, 10, 40)], [], 0, [2]);
  assert.equal(thin.applied, false);
  assert.equal(thin.segmentsDroppedForAnchors, 1);
}

// ---------- 2. No double count ----------

{
  // Anchors resolve to positions only: no minutes ride along.
  const r = activeAnchorSegments({ anchors: danaAnchors, recordedSlots: new Set(), waypoints: stops });
  assert.ok(r.segmentEnds.every((n) => Number.isInteger(n)));
  assert.ok(!JSON.stringify(r).includes('inutes'), 'anchor resolution carries no duration');
}

{
  // The prediction chain takes no anchor input at all: given the
  // same segments and pauseMs, its times are what they are. The
  // service's pauseMs line is fed by recorded pauses alone.
  const src = readFileSync(
    new URL('../src/services/waypointPredictionService.js', import.meta.url), 'utf8'
  );
  const pauseLine = src.split('\n').find((l) => l.includes('const pauseMs'));
  assert.ok(pauseLine && pauseLine.includes('waypointPauseMinutes'),
    'pauseMs is computed from the recorded pause total');
  assert.ok(!/anchor/i.test(pauseLine), 'no anchor feeds the recorded-pause shift');
  assert.ok(src.includes('anchors.segmentEnds'),
    'anchors reach computeLivePace as segment positions');

  const segments = [
    { name: 'Leave Post Office', minutes: 0, source: 'similar-days', sampleSize: 8 },
    { name: '1st Stop', minutes: 20, source: 'similar-days', sampleSize: 8 },
    { name: 'Maple Ave', minutes: 50, source: 'similar-days', sampleSize: 8 },
  ];
  const input = stops.slice(0, 3).map((w) => ({ ...w, status: 'pending' }));
  const base = new Date(2026, 11, 27, 9, 0);
  const noPause = buildPredictionChain({ input, segments, actualMs: [null, null, null], baseStartTime: base, paceFactor: 1, pauseMs: 0 });
  const withRecorded = buildPredictionChain({ input, segments, actualMs: [null, null, null], baseStartTime: base, paceFactor: 1, pauseMs: 30 * 60000 });
  assert.equal(
    withRecorded[2].predictedTime.getTime() - noPause[2].predictedTime.getTime(),
    30 * 60000,
    'the shift is exactly the recorded pause, and only ever that'
  );
}

// ---------- 5. Guardrail ----------

{
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  assert.equal(hasShownPauseRelearnNotice(storage, 'r1'), false);
  markPauseRelearnNoticeShown(storage, 'r1');
  assert.equal(hasShownPauseRelearnNotice(storage, 'r1'), true);
  assert.equal(hasShownPauseRelearnNotice(storage, 'r2'), false, 'per route');
  assert.equal(hasShownPauseRelearnNotice(null, 'r1'), false, 'no storage, no memory');

  assert.equal(isCompletedHistoryDay({ actual_clock_out: '17:00' }), true);
  assert.equal(isCompletedHistoryDay({ date: '2026-12-01' }), false);
  assert.equal(hasRecordedPauseEvent([{ kind: 'lunch', startTime: 1, endTime: 2 }]), true);
  assert.equal(hasRecordedPauseEvent([{ kind: 'comfort', startTime: 1, endTime: 2 }]), false);
  assert.equal(hasRecordedPauseEvent([]), false);

  const base = { completedDays: ESTABLISHED_HISTORY_DAYS, recordedToday: true, alreadyShown: false };
  assert.equal(shouldShowPauseRelearnNotice(base), true, 'established route, first recording: warn');
  assert.equal(shouldShowPauseRelearnNotice({ ...base, completedDays: ESTABLISHED_HISTORY_DAYS - 1 }), false,
    'a young route has nothing baked in to warn about');
  assert.equal(shouldShowPauseRelearnNotice({ ...base, recordedToday: false }), false);
  assert.equal(shouldShowPauseRelearnNotice({ ...base, alreadyShown: true }), false, 'once only');
  assert.ok(!PAUSE_RELEARN_NOTICE_TEXT.includes('—'), 'no em dashes in carrier copy');
}

// ---------- 6. End of Day lunch wording ----------

{
  const card = readFileSync(
    new URL('../src/components/shared/eod/DayDetailsCard.jsx', import.meta.url), 'utf8'
  );
  assert.ok(card.includes('Lunch: taken.'), 'the normal case is stated first');
  assert.ok(card.includes('Lunch: not taken.'), 'the exception is a state, not a question');
  assert.ok(card.includes('Mark as no lunch taken'));
  assert.ok(!card.includes('Lunch came out of today\'s total:'),
    'the old lead-in that read as a question is gone');
}

{
  const release = RELEASES.find((r) => r.id === '2026.12.53');
  assert.ok(release, 'What\'s New 2026.12.53 exists');
  assert.ok(release.bullets.length >= 3 && release.bullets.length <= 5);
  for (const b of release.bullets) {
    assert.ok(!b.includes('—'), 'no em dashes in What\'s New copy');
  }
}

{
  const release = RELEASES.find((r) => r.id === '2026.12.54');
  assert.ok(release, 'What\'s New 2026.12.54 exists');
  assert.ok(release.bullets.length >= 3 && release.bullets.length <= 5);
  assert.ok(release.bullets.join(' ').includes('before your first stop'),
    'the .54 entry names the new position in carrier words');
  for (const b of release.bullets) {
    assert.ok(!b.includes('—'), 'no em dashes in What\'s New copy');
  }
}

console.log('test-usual-pauses: all assertions passed');
