import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  computeEndOfTourTimes,
  anchoredPassedSlots,
  USUAL_PAUSE_STANDARD_MINUTES,
} from '../src/utils/endOfTour.js';

/**
 * Usual-pause credit for the End of Tour late number (build .72,
 * Dana, Dec 28, 2026). Dana caught it live on route: his usual
 * first break is anchored before the first stop, he had taken it,
 * and the End of Tour card still showed 6:26–7:16 — the break
 * charged a second time in the late number because only RECORDED
 * pauses ever came out of the 50-minute allowance. His words:
 * "correct the late number... that's the whole point of putting
 * that in." The corrected late end on his day is 7:06.
 *
 * Pins:
 *  1. Dana's today as a fixture: anchors {-1, 3, 10}, completed
 *     through seq 2, no breakEvents → remaining 40, latest = base
 *     + 40 (6:26 → 7:06), earliest untouched.
 *  2. Before seq 0 completes → remaining 50.
 *  3. After seq 3 completes → remaining 10; after seq 10 → 0 and
 *     latest collapses onto earliest (a single time).
 *  4. A recorded break1 (600s) with anchors set is credited once,
 *     on the recorded path; the anchor adds nothing for that slot.
 *  5. A recorded lunch is excluded from remaining exactly once,
 *     whether or not its anchor position has been passed.
 *  6. No anchors (or no anchor picture at all) → the pre-.72
 *     recorded-only behavior, unchanged.
 *  7. Pickup, fuel and comfort events never reduce remaining and
 *     never block an anchor credit.
 *  8. Source: anchors add nothing to waypointPausedSeconds /
 *     pauseMs — endOfTour never names them, and both call sites
 *     pass the anchor picture into the shared computation.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// Dana's Dec 28 base: the chain said back at the post office 6:26 PM.
const BASE = new Date(2026, 11, 28, 18, 26, 0, 0);
const prediction = { returnToPOTime: new Date(BASE) };
const START = '07:30';
const DANA_ANCHORS = { break1: -1, lunch: 3, break2: 10 };

const stopsThrough = (n) =>
  Array.from({ length: 12 }, (_, i) => ({
    sequence_number: i,
    status: i <= n ? 'completed' : 'pending',
  }));
const noStopsDone = () =>
  Array.from({ length: 12 }, (_, i) => ({ sequence_number: i, status: 'pending' }));
const picture = (waypoints, usualPauses = DANA_ANCHORS) => ({ usualPauses, waypoints });
const minutesBetween = (a, b) => (b.getTime() - a.getTime()) / 60000;

// --- Pin 1: Dana's today -------------------------------------------------
{
  const r = computeEndOfTourTimes(prediction, START, [], picture(stopsThrough(2)));
  assert.equal(r.remainingBreakLunchMinutes, 40);
  assert.equal(r.anchoredBreakMinutes, 10);
  assert.equal(r.completedBreakMinutes, 0);
  assert.deepEqual(r.creditedSlots, ['break1']);
  assert.equal(r.earliest.getTime(), BASE.getTime(), 'headline earliest must not move');
  assert.equal(minutesBetween(r.earliest, r.latest), 40);
  assert.equal(r.latest.getHours(), 19);
  assert.equal(r.latest.getMinutes(), 6, 'the corrected late end is 7:06 PM');
}

// --- Pin 2: before Leave Post Office completes ---------------------------
{
  const r = computeEndOfTourTimes(prediction, START, [], picture(noStopsDone()));
  assert.equal(r.remainingBreakLunchMinutes, 50);
  assert.equal(r.anchoredBreakMinutes, 0);
  assert.deepEqual(r.creditedSlots, []);
  assert.deepEqual(anchoredPassedSlots(DANA_ANCHORS, noStopsDone()), []);
  // Seq 0 done is exactly what passes the before-first-stop mark.
  assert.deepEqual(anchoredPassedSlots(DANA_ANCHORS, stopsThrough(0)), ['break1']);
}

// --- Pin 3: passing the lunch and second-break anchors -------------------
{
  const afterLunchStop = computeEndOfTourTimes(prediction, START, [], picture(stopsThrough(3)));
  assert.equal(afterLunchStop.remainingBreakLunchMinutes, 10);
  assert.equal(afterLunchStop.anchoredBreakMinutes, 40);
  assert.deepEqual(afterLunchStop.creditedSlots, ['break1', 'lunch']);

  const afterBreak2Stop = computeEndOfTourTimes(prediction, START, [], picture(stopsThrough(10)));
  assert.equal(afterBreak2Stop.remainingBreakLunchMinutes, 0);
  assert.equal(afterBreak2Stop.anchoredBreakMinutes, 50);
  assert.equal(afterBreak2Stop.latest.getTime(), afterBreak2Stop.earliest.getTime(),
    'nothing remaining: the card collapses to a single time');
  assert.equal(afterBreak2Stop.earliest.getTime(), BASE.getTime());
}

// --- Pin 4: recorded break1 credited once --------------------------------
{
  const timerEvent = [{ kind: 'break', allocation: 'break1', seconds: 600 }];
  const r = computeEndOfTourTimes(prediction, START, timerEvent, picture(stopsThrough(2)));
  assert.equal(r.completedBreakMinutes, 10);
  assert.equal(r.anchoredBreakMinutes, 0, 'an anchored-and-recorded slot is never credited twice');
  assert.equal(r.remainingBreakLunchMinutes, 40);
  assert.deepEqual(r.creditedSlots, ['break1']);

  // The manual check-off shape (kind = slot name) credits the same way.
  const manualEvent = [{ kind: 'break1', seconds: 600 }];
  const m = computeEndOfTourTimes(prediction, START, manualEvent, picture(stopsThrough(2)));
  assert.equal(m.remainingBreakLunchMinutes, 40);
  assert.equal(m.anchoredBreakMinutes, 0);
}

// --- Pin 5: recorded lunch excluded exactly once --------------------------
{
  const lunchEvent = [{ kind: 'lunch', seconds: 1800 }];
  // Anchor not yet passed (completed through seq 2, lunch sits after 3).
  const before = computeEndOfTourTimes(prediction, START, lunchEvent, picture(stopsThrough(2)));
  assert.equal(before.completedBreakMinutes, 30);
  assert.equal(before.anchoredBreakMinutes, 10, 'only break1 is anchor-credited');
  assert.equal(before.remainingBreakLunchMinutes, 10);
  // Anchor passed as well: still exactly one lunch credit, recorded path.
  const after = computeEndOfTourTimes(prediction, START, lunchEvent, picture(stopsThrough(3)));
  assert.equal(after.completedBreakMinutes, 30);
  assert.equal(after.anchoredBreakMinutes, 10, 'lunch is not credited a second time from its anchor');
  assert.equal(after.remainingBreakLunchMinutes, 10);
  assert.deepEqual(after.creditedSlots, ['lunch', 'break1']);
}

// --- Pin 6: no anchors → pre-.72 behavior ---------------------------------
{
  const noPicture = computeEndOfTourTimes(prediction, START, []);
  assert.equal(noPicture.remainingBreakLunchMinutes, 50);
  assert.equal(noPicture.anchoredBreakMinutes, 0);
  assert.deepEqual(noPicture.creditedSlots, []);

  const nullAnchors = computeEndOfTourTimes(
    prediction, START, [], picture(stopsThrough(10), null)
  );
  assert.equal(nullAnchors.remainingBreakLunchMinutes, 50,
    'every stop completed but nothing anchored: nothing credited');

  const recordedOnly = computeEndOfTourTimes(prediction, START, [{ kind: 'break', seconds: 600 }]);
  assert.equal(recordedOnly.remainingBreakLunchMinutes, 40);
  assert.equal(recordedOnly.completedBreakMinutes, 10);
}

// --- Pin 7: pickup / fuel / comfort never touch the allowance -------------
{
  const otherEvents = [
    { kind: 'pickup', seconds: 720 },
    { kind: 'fuel', seconds: 300 },
    { kind: 'comfort', seconds: 240 },
  ];
  const withAnchors = computeEndOfTourTimes(prediction, START, otherEvents, picture(stopsThrough(2)));
  assert.equal(withAnchors.completedBreakMinutes, 0);
  assert.equal(withAnchors.remainingBreakLunchMinutes, 40, 'the anchor credit stands, the events add nothing');
  const noAnchors = computeEndOfTourTimes(prediction, START, otherEvents);
  assert.equal(noAnchors.remainingBreakLunchMinutes, 50);
}

// --- Pin 8: source — anchors never feed the pause shift -------------------
{
  const endOfTourSrc = read('../src/utils/endOfTour.js');
  assert.ok(!endOfTourSrc.includes('waypointPausedSeconds'), 'endOfTour must not touch the pause accumulator');
  assert.ok(!endOfTourSrc.includes('pauseMs'), 'endOfTour must not touch pauseMs');

  const cardSrc = read('../src/components/shared/EndOfTourPredictionCard.jsx');
  assert.ok(cardSrc.includes('state.waypoints'), 'the card reads today\'s stops from the route store');
  assert.ok(cardSrc.includes('usualPauses: routeConfig?.usualPauses ?? null'),
    'the card passes the route\'s usual pauses into the computation');
  assert.ok(cardSrc.includes('creditedSlots'), 'the card status line is driven by the credited-slot set');
  assert.ok(!cardSrc.includes('break1Taken:') && !cardSrc.includes('lunchTaken:'),
    'the card never writes the break store\'s taken flags');

  const screenSrc = read('../src/components/screens/WaypointsScreen.jsx');
  const usualPausePasses = screenSrc.split('usualPauses: routeConfig?.usualPauses ?? null').length - 1;
  assert.ok(usualPausePasses >= 2, 'the screen passes usual pauses to the prediction AND the end-of-tour computation');
}

assert.equal(USUAL_PAUSE_STANDARD_MINUTES.break1, 10);
assert.equal(USUAL_PAUSE_STANDARD_MINUTES.lunch, 30);
assert.equal(USUAL_PAUSE_STANDARD_MINUTES.break2, 10);

console.log('end-of-tour ok: usual pauses credit the late number once, headline unmoved');
