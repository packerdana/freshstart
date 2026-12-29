import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * One-yardstick live finish pin (build .81; checklist item 77,
 * found live by Dana Dec 29, 2026 on route C025).
 *
 * The bug: the Street screen showed each stop an adjusted expected
 * time from the re-priced segment chain, but the End of Tour's live
 * shift (scheduleOffset in WaypointsScreen) graded the tap against
 * a different figure, the stop's predictedMinutes with recorded
 * pauses subtracted. Two yardsticks:
 *   Stop 4, 2900 Floral Ln: bathroom pause 12:51-1:04 PM (correct,
 *   kept), card showed 1:01 PM, Dana tapped 1:05:25 PM, about 4
 *   minutes late against the shown time, and the End of Tour moved
 *   only +1 (4:32 to 4:33).
 *   Stop 5, 2823 Cass St: card showed 1:47 PM, Dana tapped
 *   1:47:23 PM, dead on the shown time, and the End of Tour moved
 *   6 minutes EARLIER (4:33 to 4:27), because the baseline allowed
 *   about 48 minutes for a stretch he drove in 42.
 * Dana's ruling: "It should go off an average." The shown times
 * already come from the averaged chain; the finish must be graded
 * against the shown time itself.
 *
 * The fix (utils/liveFinish): at each tap the finish moves by
 * exactly (tap − the chain price the carrier was shown), applied
 * to the pre-tap chain finish, and the result is stored on the
 * device. Between taps the screen's offset absorbs the chain's
 * re-pricing, so the finish holds. These pins replay Dana's two
 * stops against the util with his real times (CT, Dec 29, 2026)
 * and hold the screen wiring. Whether it feels right on the street
 * is Dana's phone check.
 */

const { captureLiveFinish, liveFinishOffset, liveFinishMatches } = await import(
  '../src/utils/liveFinish.js'
);

const DATE = '2026-12-29';
const ROUTE = 'route-25';
const at = (h, m, s = 0) => new Date(2026, 11, 29, h, m, s);

/* A chain as it stood just before the stop-5 tap: stop 5 still
 * carries its chain price (1:47 PM, the time Dana was shown) and
 * the return stop carries the chain finish (4:33 PM, the finish
 * Dana was shown, with the day's offset at 0 in this fixture). */
const preTapChainStop5 = [
  { id: 'w4', sequence_number: 4, address: '2900 Floral Ln', predictedTime: at(13, 5, 25), confidence: 'actual' },
  { id: 'w5', sequence_number: 5, address: '2823 Cass St', predictedTime: at(13, 47), confidence: 'medium' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at(16, 33), confidence: 'medium' },
];
const stop5 = { id: 'w5', sequence_number: 5, status: 'completed', delivery_time: at(13, 47, 23).toISOString() };

/* Dana hit the shown time dead on (23 seconds past the minute):
 * the finish must stay at 4:33, not slide to 4:27. */
const after5 = captureLiveFinish({
  predictions: preTapChainStop5, waypoint: stop5, entry: null, date: DATE, routeId: ROUTE,
});
assert.equal(after5.fromSeq, 5);
assert.equal(after5.eotMs, at(16, 33).getTime() + 23_000);

/* The chain then re-prices underneath (live pace drops the return
 * price to 4:27, the move Dana actually saw). The stored finish
 * holds the End of Tour at 4:33: the offset absorbs the re-price. */
const repricedChain = [
  { id: 'w5', sequence_number: 5, address: '2823 Cass St', predictedTime: at(13, 47, 23), confidence: 'actual' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at(16, 27), confidence: 'medium' },
];
const off5 = liveFinishOffset({
  entry: after5, predictions: repricedChain, date: DATE, routeId: ROUTE, lastCompletedSeq: 5,
});
assert.equal(off5.minutes, 6);
assert.equal(off5.fromSeq, 5);
/* The offset is whole minutes (the same granularity every live
 * time in the app displays at), so the displayed finish lands in
 * the same minute as the stored finish. */
assert.equal(
  Math.floor((at(16, 27).getTime() + off5.minutes * 60000) / 60000),
  Math.floor(after5.eotMs / 60000)
);

/* Stop 4 replay: chain price 1:01 PM, tap 1:05:25 PM (about 4 late
 * against the shown time), chain finish 4:32 PM. The finish must
 * move the full amount the tap missed by, not the +1 Dana saw. */
const preTapChainStop4 = [
  { id: 'w4', sequence_number: 4, address: '2900 Floral Ln', predictedTime: at(13, 1), confidence: 'medium' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at(16, 32), confidence: 'medium' },
];
const stop4 = { id: 'w4', sequence_number: 4, status: 'completed', delivery_time: at(13, 5, 25).toISOString() };
const after4 = captureLiveFinish({
  predictions: preTapChainStop4, waypoint: stop4, entry: null, date: DATE, routeId: ROUTE,
});
assert.equal(after4.eotMs, at(16, 32).getTime() + (4 * 60 + 25) * 1000);

/* An early tap moves the finish earlier by the earliness. */
const early = captureLiveFinish({
  predictions: preTapChainStop4,
  waypoint: { ...stop4, delivery_time: at(12, 56).toISOString() },
  entry: null, date: DATE, routeId: ROUTE,
});
assert.equal(early.eotMs, at(16, 32).getTime() - 5 * 60000);

/* Already-handled stops never re-capture (an undone and re-tapped
 * stop is handled by the screen rolling the marker back first). */
assert.equal(
  captureLiveFinish({ predictions: preTapChainStop5, waypoint: stop5, entry: after5, date: DATE, routeId: ROUTE }),
  after5
);

/* Post-hoc capture (the stop's entry already reads 'actual', the
 * pre-tap price gone): a stored finish is kept as the anchor and
 * only the marker advances; with no stored finish the current
 * chain finish seeds it. */
const postHocKept = captureLiveFinish({
  predictions: repricedChain, waypoint: stop5, entry: after4, date: DATE, routeId: ROUTE,
});
assert.equal(postHocKept.eotMs, after4.eotMs);
assert.equal(postHocKept.fromSeq, 5);
const postHocSeed = captureLiveFinish({
  predictions: repricedChain, waypoint: stop5, entry: null, date: DATE, routeId: ROUTE,
});
assert.equal(postHocSeed.eotMs, at(16, 27).getTime());

/* A stop the chain never priced (no time was shown) moves nothing:
 * the marker advances and the finish stands. */
const gapChain = [
  { id: 'w5', sequence_number: 5, address: '2823 Cass St', predictedTime: null, confidence: 'none' },
  { id: 'w99', sequence_number: 99, address: 'Return to Post Office', predictedTime: at(16, 27), confidence: 'medium' },
];
const gap = captureLiveFinish({
  predictions: gapChain, waypoint: stop5, entry: after4, date: DATE, routeId: ROUTE,
});
assert.equal(gap.eotMs, after4.eotMs);
assert.equal(gap.fromSeq, 5);

/* The offset applies only when the stored finish covers exactly
 * the most recent completion, on the same day and route. */
assert.equal(liveFinishOffset({ entry: after5, predictions: repricedChain, date: DATE, routeId: ROUTE, lastCompletedSeq: 4 }), null);
assert.equal(liveFinishOffset({ entry: after5, predictions: repricedChain, date: '2026-12-30', routeId: ROUTE, lastCompletedSeq: 5 }), null);
assert.equal(liveFinishOffset({ entry: after5, predictions: repricedChain, date: DATE, routeId: 'route-26', lastCompletedSeq: 5 }), null);
assert.equal(liveFinishMatches(after5, DATE, ROUTE), true);
assert.equal(liveFinishMatches(after5, DATE, 'route-26'), false);

/* Screen wiring: the capture effect and the offset preference are
 * in WaypointsScreen, and the pre-.81 formula survives only as the
 * fallback below them. */
const screen = readFileSync(new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8');
assert.ok(screen.includes("from '../../utils/liveFinish'"), 'WaypointsScreen imports the live finish util');
assert.ok(screen.includes('captureLiveFinish({ predictions: waypointPredictions'), 'the capture effect grades fresh completions against the standing chain');
assert.ok(screen.includes('liveFinishOffset({'), 'scheduleOffset consults the stored finish');
assert.ok(
  screen.indexOf('liveFinishOffset({') < screen.indexOf('pausedSecondsBefore(deliveryMs)'),
  'the stored finish is consulted before the old baseline formula'
);
assert.ok(screen.includes('writeLiveFinish(next)'), 'captures persist to the device store');

/* The chain and the pause behavior are untouched by this build:
 * the Dec 17 restore comment still stands in the prediction
 * service, and comfort stops still write their pause event. */
const predService = readFileSync(new URL('../src/services/waypointPredictionService.js', import.meta.url), 'utf8');
assert.ok(predService.includes('Restored verbatim Dec 17, 2026'), 'the chain pause shift is untouched');
const breakStore = readFileSync(new URL('../src/stores/breakStore.js', import.meta.url), 'utf8');
assert.ok(breakStore.includes('comfortBreakEvent(stop, endTime)'), 'comfort stops still record their pause event');

/* What's New 2026.12.81 is present. */
const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
assert.ok(whatsNew.includes("id: '2026.12.81'"), "What's New 2026.12.81 is present");

console.log('test-live-finish: ok');
