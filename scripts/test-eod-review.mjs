import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { eodReviewPauseSlots } from '../src/utils/endOfTour.js';

/**
 * 30-Second Review usual-pause credit (build .73, Dana, Dec 28,
 * 2026). Dana ended his tour and the review showed Break #2 and
 * Lunch "Not taken" even though he took both at their usual stops:
 * the review read only the break store's recorded state, and .72's
 * anchor credit reached the End of Tour card but never this screen.
 * The review's break/lunch lines now resolve through
 * eodReviewPauseSlots: recorded first and unchanged, or
 * anchored-and-passed at the standard minutes (break 10, lunch 30).
 *
 * Pins:
 *  1. Dana's today as a fixture: anchors {-1, 3, 10}, every stop
 *     completed, break1 recorded at 10 min, nothing recorded for
 *     lunch or break2 → Break #1 Taken 10 (recorded), Lunch Taken
 *     30 (anchored), Break #2 Taken 10 (anchored).
 *  2. A recorded event's minutes win: the standard minutes are
 *     never substituted for recorded minutes (event seconds or the
 *     recorded span).
 *  3. An anchor whose stop is not completed yet → Not taken.
 *  4. No usualPauses set → the pre-.73 recorded-only lines, exactly.
 *  5. BEFORE_FIRST_STOP (-1) counts as passed once seq 0
 *     (Leave Post Office) is completed, and not before.
 *  6. Source: TodayScreen feeds the helper the route config's usual
 *     pauses and the route store's waypoints; the helper never
 *     reaches the break store, so no taken flag can be written.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const DANA_ANCHORS = { break1: -1, lunch: 3, break2: 10 };
const stopsThrough = (n) =>
  Array.from({ length: 12 }, (_, i) => ({
    sequence_number: i,
    status: i <= n ? 'completed' : 'pending',
  }));
const noStopsDone = () =>
  Array.from({ length: 12 }, (_, i) => ({ sequence_number: i, status: 'pending' }));
const NO_TAKEN = { break1: false, break2: false, lunch: false };

// --- Pin 1: Dana's today ---------------------------------------------------
{
  const r = eodReviewPauseSlots({
    breakEvents: [{ kind: 'break', allocation: 'break1', seconds: 600 }],
    taken: { break1: true, break2: false, lunch: false },
    spans: {},
    usualPauses: DANA_ANCHORS,
    waypoints: stopsThrough(11),
  });
  assert.deepEqual(r.break1, { taken: true, minutes: 10 }, 'recorded break1, recorded minutes');
  assert.deepEqual(r.lunch, { taken: true, minutes: 30 }, 'anchored lunch at the standard 30');
  assert.deepEqual(r.break2, { taken: true, minutes: 10 }, 'anchored break2 at the standard 10');
}

// --- Pin 2: recorded minutes win over the standard minutes -----------------
{
  const r = eodReviewPauseSlots({
    breakEvents: [
      { kind: 'lunch', seconds: 1500 },
      { kind: 'break', allocation: 'break2', seconds: 720 },
    ],
    taken: { break1: false, break2: true, lunch: true },
    spans: {},
    usualPauses: DANA_ANCHORS,
    waypoints: stopsThrough(11),
  });
  assert.deepEqual(r.lunch, { taken: true, minutes: 25 }, 'recorded 25, not the standard 30');
  assert.deepEqual(r.break2, { taken: true, minutes: 12 }, 'recorded 12, not the standard 10');

  // The recorded span (an event with no seconds) wins the same way.
  const t0 = 1_700_000_000_000;
  const spanned = eodReviewPauseSlots({
    breakEvents: [{ kind: 'break1' }],
    taken: { break1: true, break2: false, lunch: false },
    spans: { break1: { start: t0, end: t0 + 14 * 60000 } },
    usualPauses: DANA_ANCHORS,
    waypoints: stopsThrough(11),
  });
  assert.deepEqual(spanned.break1, { taken: true, minutes: 14 }, 'recorded span 14, not the standard 10');
}

// --- Pin 3: anchor set but its stop not completed → Not taken ---------------
{
  const r = eodReviewPauseSlots({
    breakEvents: [],
    taken: NO_TAKEN,
    spans: {},
    usualPauses: { lunch: 3, break2: 10 },
    waypoints: stopsThrough(2),
  });
  assert.deepEqual(r.lunch, { taken: false, minutes: null });
  assert.deepEqual(r.break2, { taken: false, minutes: null });
  assert.deepEqual(r.break1, { taken: false, minutes: null }, 'no anchor, no record: not taken');
}

// --- Pin 4: no usualPauses → the pre-.73 recorded-only lines ----------------
{
  const recordedOnly = eodReviewPauseSlots({
    breakEvents: [{ kind: 'break', allocation: 'break1', seconds: 600 }],
    taken: { break1: true, break2: false, lunch: false },
    spans: {},
    usualPauses: null,
    waypoints: stopsThrough(11),
  });
  assert.deepEqual(recordedOnly.break1, { taken: true, minutes: 10 });
  assert.deepEqual(recordedOnly.lunch, { taken: false, minutes: null },
    'every stop completed but nothing anchored: lunch stays not taken');
  assert.deepEqual(recordedOnly.break2, { taken: false, minutes: null });

  const nothingAtAll = eodReviewPauseSlots({
    breakEvents: [],
    taken: NO_TAKEN,
    spans: {},
    waypoints: stopsThrough(11),
  });
  assert.deepEqual(nothingAtAll, {
    break1: { taken: false, minutes: null },
    lunch: { taken: false, minutes: null },
    break2: { taken: false, minutes: null },
  });
}

// --- Pin 5: BEFORE_FIRST_STOP passes with seq 0, not before -----------------
{
  const anchors = { break1: -1 };
  const before = eodReviewPauseSlots({
    breakEvents: [], taken: NO_TAKEN, spans: {}, usualPauses: anchors, waypoints: noStopsDone(),
  });
  assert.deepEqual(before.break1, { taken: false, minutes: null },
    'seq 0 still pending: the before-first-stop break is not passed yet');

  const after = eodReviewPauseSlots({
    breakEvents: [], taken: NO_TAKEN, spans: {}, usualPauses: anchors, waypoints: stopsThrough(0),
  });
  assert.deepEqual(after.break1, { taken: true, minutes: 10 },
    'seq 0 completed: the before-first-stop break counts as taken');
}

// --- Pin 6: source wiring ----------------------------------------------------
{
  const screenSrc = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(screenSrc.includes("import { eodReviewPauseSlots } from '../../utils/endOfTour';"),
    'TodayScreen resolves the review lines through the shared helper');
  assert.ok(screenSrc.includes('usualPauses: getCurrentRouteConfig()?.usualPauses ?? null'),
    'the review gets the route config usual pauses, the prediction-card source');
  assert.ok(screenSrc.includes('waypoints,'), 'the review gets today\'s stops');
  assert.ok(!screenSrc.includes('recordedEventMinutes'),
    'the old recorded-only inline computation is gone');

  const utilSrc = read('../src/utils/endOfTour.js');
  assert.ok(!utilSrc.includes('useBreakStore') && !utilSrc.includes('stores/breakStore'),
    'the helper never imports or reads the break store, so no taken flag can be written');
  assert.ok(!utilSrc.includes('waypointPausedSeconds') && !utilSrc.includes('pauseMs'),
    'anchors still add no pause seconds anywhere');
}

console.log('eod-review ok: the 30-Second Review credits passed usual pauses, recorded minutes win');
