import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Pause pass-through pin (build .106; checklist item 109, Dana's
 * ruling Dec 30, 2026, given live on route 25).
 *
 * Dana ended a bathroom break and his next stop still showed the
 * old time. The chain half was already right: ending a comfort
 * stop adds its seconds to waypointPausedSeconds, and the chain
 * adds the day's whole recorded pause to every future stop's
 * displayed price. But the .81 one-yardstick offset absorbed the
 * pause between taps (its target was the stored finish, full
 * stop), so nothing on screen moved until the next tap graded it
 * in. Dana's ruling, given the choice stated plainly: a finished
 * break moves the upcoming stop times and the finish RIGHT AWAY
 * when it ends. Pace re-pricing stays absorbed; recorded pauses
 * pass through.
 *
 * The mechanism (utils/liveFinish): the stored entry carries a
 * pause watermark, pauseAtCaptureMinutes, the day's recorded
 * pause (whole minutes, the same figure the chain's pauseMs is
 * built from) in effect when the entry was captured. The offset's
 * target finish is storedFinish + (currentPause − watermark).
 *
 * These pins prove, in order:
 *  1. No pause between taps: Dana's Dec 29, 2026 item 77 cases
 *     grade exactly as .81 (dead-on moves the finish by 0, the
 *     stop 4 delta is the full miss).
 *  2. A recorded pause ending between taps moves the next stop's
 *     displayed time and the displayed finish later by exactly
 *     the pause, with no tap in between.
 *  3. A tap dead on the NEW shown time then moves the finish by
 *     0 (the pause is never counted twice).
 *  4. A tap late or early against the new shown time moves the
 *     finish by exactly that delta.
 *  5. Voiding the break (.82) unwinds the landed pause from the
 *     displayed times and the finish too.
 *  6. The pre-.81 fallback offset path keeps its existing
 *     behavior (it already subtracts recorded pauses before the
 *     anchor tap, and it engages exactly when no stored finish
 *     covers the last completion).
 *  7. A second pause later the same day passes through the same
 *     way (the watermark advances at each capture).
 * Plus: an entry written before .106 (no watermark) behaves
 * exactly as .81 until its next capture stamps one.
 */

/* localStorage stub, in place before the util's read/write paths
 * are exercised (the module only touches it inside functions). */
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};

const {
  captureLiveFinish,
  liveFinishOffset,
  pausePassThroughMinutes,
  readLiveFinish,
  writeLiveFinish,
} = await import('../src/utils/liveFinish.js');
const { unwindTimerEvent } = await import('../src/utils/timerVoid.js');
const { comfortBreakEvent } = await import('../src/utils/fuelStop.js');
const { RELEASES } = await import('../src/whatsNew.js');

const shown = (predTime, offset) => new Date(predTime).getTime() + offset.minutes * 60000;

/* ------------------------------------------------------------------
 * 1. The Dec 29, 2026 item 77 cases, with the watermark machinery
 * engaged and the pause total UNCHANGED between capture and
 * offset: the grading is .81's, to the second.
 * ------------------------------------------------------------------ */
const D29 = '2026-12-29';
const ROUTE29 = 'route-25';
const at29 = (h, m, s = 0) => new Date(2026, 11, 29, h, m, s);

const preTapChainStop5 = [
  { id: 'w4', sequence_number: 4, address: '2900 Floral Ln', predictedTime: at29(13, 5, 25), confidence: 'actual' },
  { id: 'w5', sequence_number: 5, address: '2823 Cass St', predictedTime: at29(13, 47), confidence: 'medium' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at29(16, 33), confidence: 'medium' },
];
const stop5 = { id: 'w5', sequence_number: 5, status: 'completed', delivery_time: at29(13, 47, 23).toISOString() };

/* The day's pause at that tap was 13 minutes (the 12:51-1:04 PM
 * bathroom break, already inside the chain's prices). Dead on the
 * shown time: the finish stays at 4:33 and change, as .81. */
const after5 = captureLiveFinish({
  predictions: preTapChainStop5, waypoint: stop5, entry: null, date: D29, routeId: ROUTE29, currentPauseMinutes: 13,
});
assert.equal(after5.eotMs, at29(16, 33).getTime() + 23_000);
assert.equal(after5.pauseAtCaptureMinutes, 13, 'the capture stamps the pause total in effect at the tap');

const repricedChain29 = [
  { id: 'w5', sequence_number: 5, address: '2823 Cass St', predictedTime: at29(13, 47, 23), confidence: 'actual' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at29(16, 27), confidence: 'medium' },
];
const off5 = liveFinishOffset({
  entry: after5, predictions: repricedChain29, date: D29, routeId: ROUTE29, lastCompletedSeq: 5, currentPauseMinutes: 13,
});
assert.equal(off5.minutes, 6, 'pace re-pricing is still absorbed whole when the pause total has not moved');
assert.equal(pausePassThroughMinutes(after5, 13), 0);

/* Stop 4 replay: shown 1:01 PM, tapped 1:05:25 PM, chain finish
 * 4:32 PM. The finish moves the full 4:25 miss, as .81. */
const preTapChainStop4 = [
  { id: 'w4', sequence_number: 4, address: '2900 Floral Ln', predictedTime: at29(13, 1), confidence: 'medium' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at29(16, 32), confidence: 'medium' },
];
const stop4 = { id: 'w4', sequence_number: 4, status: 'completed', delivery_time: at29(13, 5, 25).toISOString() };
const after4 = captureLiveFinish({
  predictions: preTapChainStop4, waypoint: stop4, entry: null, date: D29, routeId: ROUTE29, currentPauseMinutes: 13,
});
assert.equal(after4.eotMs, at29(16, 32).getTime() + (4 * 60 + 25) * 1000);

/* A legacy call (no pause total supplied, the pre-.106 shape)
 * behaves exactly as .81 and stamps no watermark. */
const legacy = captureLiveFinish({
  predictions: preTapChainStop4, waypoint: stop4, entry: null, date: D29, routeId: ROUTE29,
});
assert.equal(legacy.eotMs, after4.eotMs);
assert.ok(!('pauseAtCaptureMinutes' in legacy), 'no pause total supplied, no watermark stamped');

/* ------------------------------------------------------------------
 * The main scenario, Dec 30, 2026 shape. Chain A is the day with
 * no recorded pause yet: stop 3 at 10:00, stop 4 at 10:40, stop 5
 * at 11:20, return at 12:00.
 * ------------------------------------------------------------------ */
const DATE = '2026-12-30';
const ROUTE = 'route-25';
const at = (h, m, s = 0) => new Date(2026, 11, 30, h, m, s);
const wp = (id, seq, address, time, confidence = 'medium') => ({
  id, sequence_number: seq, address, predictedTime: time, confidence,
});
const chainA = [
  wp('w3', 3, '1301 31st Pl', at(10, 0)),
  wp('w4', 4, '1301 28th St S', at(10, 40)),
  wp('w5', 5, '2900 Floral Ln', at(11, 20)),
  wp('w99', 99, 'Return to Post Office', at(12, 0)),
];

/* Stop 3 tapped at 10:02, two late, no pause recorded yet. */
const stop3 = { id: 'w3', sequence_number: 3, status: 'completed', delivery_time: at(10, 2).toISOString() };
const E1 = captureLiveFinish({
  predictions: chainA, waypoint: stop3, entry: null, date: DATE, routeId: ROUTE, currentPauseMinutes: 0,
});
assert.equal(E1.eotMs, at(12, 2).getTime());
assert.equal(E1.pauseAtCaptureMinutes, 0);

const chainA2 = [
  wp('w3', 3, '1301 31st Pl', at(10, 2), 'actual'),
  wp('w4', 4, '1301 28th St S', at(10, 40)),
  wp('w5', 5, '2900 Floral Ln', at(11, 20)),
  wp('w99', 99, 'Return to Post Office', at(12, 0)),
];
const offBase = liveFinishOffset({
  entry: E1, predictions: chainA2, date: DATE, routeId: ROUTE, lastCompletedSeq: 3, currentPauseMinutes: 0,
});
assert.equal(offBase.minutes, 2);
assert.equal(shown(at(10, 40), offBase), at(10, 42).getTime(), 'baseline: stop 4 shows 10:42');
assert.equal(shown(at(12, 0), offBase), at(12, 2).getTime(), 'baseline: the finish shows 12:02');

/* ------------------------------------------------------------------
 * 2. A 6-minute bathroom pause ends between taps. The chain
 * re-prices with the pause inside it (every future stop +6), and
 * the displayed times must move by the same 6, with no tap.
 * ------------------------------------------------------------------ */
const chainB = [
  wp('w3', 3, '1301 31st Pl', at(10, 2), 'actual'),
  wp('w4', 4, '1301 28th St S', at(10, 46)),
  wp('w5', 5, '2900 Floral Ln', at(11, 26)),
  wp('w99', 99, 'Return to Post Office', at(12, 6)),
];
assert.equal(pausePassThroughMinutes(E1, 6), 6);
const offPause = liveFinishOffset({
  entry: E1, predictions: chainB, date: DATE, routeId: ROUTE, lastCompletedSeq: 3, currentPauseMinutes: 6,
});
assert.equal(shown(at(10, 46), offPause), at(10, 48).getTime(), 'stop 4 moves from 10:42 to 10:48, the whole pause');
assert.equal(shown(at(11, 26), offPause), at(11, 28).getTime(), 'stop 5 moves by the same 6');
assert.equal(shown(at(12, 6), offPause), at(12, 8).getTime(), 'the finish moves from 12:02 to 12:08, the whole pause');

/* ------------------------------------------------------------------
 * 3. Tap stop 4 dead on the NEW shown time (10:48): the finish
 * must not move again. The pause is counted exactly once.
 * ------------------------------------------------------------------ */
const stop4OnTime = { id: 'w4', sequence_number: 4, status: 'completed', delivery_time: at(10, 48).toISOString() };
const E2 = captureLiveFinish({
  predictions: chainB, waypoint: stop4OnTime, entry: E1, date: DATE, routeId: ROUTE, currentPauseMinutes: 6,
});
assert.equal(E2.eotMs, at(12, 8).getTime(), 'dead on the new shown time: the finish stays at 12:08');
assert.equal(E2.pauseAtCaptureMinutes, 6, 'the watermark advances to the pause total the pre-tap chain carried');

const chainC = [
  wp('w4', 4, '1301 28th St S', at(10, 48), 'actual'),
  wp('w5', 5, '2900 Floral Ln', at(11, 26)),
  wp('w99', 99, 'Return to Post Office', at(12, 6)),
];
const offAfterTap = liveFinishOffset({
  entry: E2, predictions: chainC, date: DATE, routeId: ROUTE, lastCompletedSeq: 4, currentPauseMinutes: 6,
});
assert.equal(shown(at(12, 6), offAfterTap), at(12, 8).getTime(), 'after the tap the finish still reads 12:08, no double count');
assert.equal(shown(at(11, 26), offAfterTap), at(11, 28).getTime(), 'stop 5 still reads 11:28');

/* ------------------------------------------------------------------
 * 4. Late and early taps against the NEW shown time move the
 * finish by exactly the delta (graded from the same E1 state).
 * ------------------------------------------------------------------ */
const late = captureLiveFinish({
  predictions: chainB,
  waypoint: { id: 'w4', sequence_number: 4, status: 'completed', delivery_time: at(10, 51).toISOString() },
  entry: E1, date: DATE, routeId: ROUTE, currentPauseMinutes: 6,
});
assert.equal(late.eotMs, at(12, 11).getTime(), 'three late against the new shown time: the finish moves three');
const early = captureLiveFinish({
  predictions: chainB,
  waypoint: { id: 'w4', sequence_number: 4, status: 'completed', delivery_time: at(10, 45).toISOString() },
  entry: E1, date: DATE, routeId: ROUTE, currentPauseMinutes: 6,
});
assert.equal(early.eotMs, at(12, 5).getTime(), 'three early against the new shown time: the finish moves three earlier');

/* ------------------------------------------------------------------
 * 5. Voiding the break unwinds the landed pause. The .82 planner
 * takes the stop's seconds back out of waypointPausedSeconds;
 * feeding that reduced total to the offset (with the chain back
 * at its pause-free prices) returns every displayed time to the
 * pre-break reading.
 * ------------------------------------------------------------------ */
const bathStop = { type: 'bathroom', label: 'Bathroom', startTime: at(10, 10).getTime(), endTime: at(10, 16).getTime(), secondsElapsed: 360 };
const bathEvent = comfortBreakEvent(bathStop, at(10, 16).getTime());
const dayState = {
  breakEvents: [bathEvent],
  todaysBreaks: [{ type: 'Bathroom', icon: '🚽', time: '10:16 AM', duration: '6m', startTime: bathStop.startTime, endTime: bathStop.endTime }],
  comfortStops: [bathStop],
  waypointPausedSeconds: 360,
};
const unwound = unwindTimerEvent(dayState, bathEvent);
assert.equal(unwound.removed, true);
assert.equal(unwound.waypointPausedSeconds, 0, 'the void takes the pause seconds back out of the day total');
assert.equal(Math.round(unwound.waypointPausedSeconds / 60), 0);

const offVoided = liveFinishOffset({
  entry: E1, predictions: chainA2, date: DATE, routeId: ROUTE, lastCompletedSeq: 3,
  currentPauseMinutes: Math.round(unwound.waypointPausedSeconds / 60),
});
assert.equal(shown(at(10, 40), offVoided), at(10, 42).getTime(), 'after the void, stop 4 is back to 10:42');
assert.equal(shown(at(12, 0), offVoided), at(12, 2).getTime(), 'after the void, the finish is back to 12:02');

/* ------------------------------------------------------------------
 * 7. A second pause later the same day (10 minutes, after the
 * stop-4 capture stamped the watermark at 6) passes through the
 * same way: only the new 10 moves the display, not the whole 16.
 * ------------------------------------------------------------------ */
const chainD = [
  wp('w4', 4, '1301 28th St S', at(10, 48), 'actual'),
  wp('w5', 5, '2900 Floral Ln', at(11, 36)),
  wp('w99', 99, 'Return to Post Office', at(12, 16)),
];
assert.equal(pausePassThroughMinutes(E2, 16), 10, 'only the pause since the last capture passes through');
const offSecond = liveFinishOffset({
  entry: E2, predictions: chainD, date: DATE, routeId: ROUTE, lastCompletedSeq: 4, currentPauseMinutes: 16,
});
assert.equal(shown(at(11, 36), offSecond), at(11, 38).getTime(), 'stop 5 moves from 11:28 to 11:38, the second pause only');
assert.equal(shown(at(12, 16), offSecond), at(12, 18).getTime(), 'the finish moves from 12:08 to 12:18, the second pause only');

/* ------------------------------------------------------------------
 * Backward compatibility: an entry written before .106 has no
 * watermark. It parses, and the offset treats it exactly as .81
 * (the pause stays absorbed) until a capture stamps one.
 * ------------------------------------------------------------------ */
const oldEntry = { date: DATE, routeId: ROUTE, fromSeq: 3, eotMs: at(12, 2).getTime() };
assert.equal(pausePassThroughMinutes(oldEntry, 6), 0, 'no watermark, no pass-through');
const offOld = liveFinishOffset({
  entry: oldEntry, predictions: chainB, date: DATE, routeId: ROUTE, lastCompletedSeq: 3, currentPauseMinutes: 6,
});
assert.equal(shown(at(12, 6), offOld), at(12, 2).getTime(), 'a pre-.106 entry holds the finish at 12:02, the .81 behavior');

store.set('rw-live-finish', JSON.stringify(oldEntry));
assert.deepEqual(readLiveFinish(), oldEntry, 'a pre-.106 entry still parses');
writeLiveFinish(E2);
assert.deepEqual(readLiveFinish(), E2, 'a .106 entry round-trips with its watermark');

/* ------------------------------------------------------------------
 * 6. The fallback path is untouched and still the only math when
 * no stored finish covers the last completion: the offset returns
 * null there, and the screen's fallback still grades the tap
 * against predictedMinutes with recorded pauses subtracted.
 * ------------------------------------------------------------------ */
assert.equal(
  liveFinishOffset({ entry: E2, predictions: chainC, date: DATE, routeId: ROUTE, lastCompletedSeq: 3, currentPauseMinutes: 6 }),
  null,
  'no stored finish for the last completion: the offset steps aside and the fallback runs'
);
const screen = readFileSync(new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8');
assert.ok(
  screen.includes('const actualMinutes = rawActualMinutes - pausedMinutes;'),
  'the fallback still subtracts recorded pauses before the anchor tap'
);
assert.ok(
  screen.indexOf('liveFinishOffset({') < screen.indexOf('pausedSecondsBefore(deliveryMs)'),
  'the stored finish is still consulted before the fallback'
);
assert.ok(!screen.includes('pausePassThroughMinutes'), 'the screen never passes pauses through by hand; the util owns it');

/* Screen wiring for the pass-through itself: both the offset and
 * the capture receive the day's current recorded pause, figured
 * from waypointPausedSeconds with the same rounding the chain
 * uses for its pauseMs. */
const pauseFeeds = screen.match(/currentPauseMinutes: Math\.round\(\(waypointPausedSeconds \|\| 0\) \/ 60\)/g) || [];
assert.equal(pauseFeeds.length, 2, 'the offset and the capture are both fed the current pause total');
assert.ok(
  screen.includes('waypoints, startTimeForSchedule, currentRouteId, pauseMinutes, null,'),
  'the chain still receives its pauseMinutes from the same total'
);

/* What's New 2026.12.108 is on top; this build's own entry is
 * the .106 one below it, read by id (3-5 bullets, no em dashes). */
assert.equal(RELEASES[0].id, '2026.12.108', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.106');
assert.ok(own, 'the .106 entry is still in the list');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, 'the .106 entry carries 3-5 bullets');
assert.ok(!JSON.stringify(own).includes('—'), 'the .106 entry has no em dashes');

console.log('test-live-finish-pause-passthrough: ok');
