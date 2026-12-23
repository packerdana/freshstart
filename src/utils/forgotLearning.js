/**
 * Forgot-mark learning rules (board meeting Dec 23, 2026, Dana).
 *
 * A Forgot completion stays in the day's record and shows completed
 * like any other stop. What it may teach the segment averages is
 * narrower than a real tap:
 *
 * - A Forgot mark may teach ONLY at the segment's planned estimated
 *   time: the estimate the app had for that segment from real history
 *   (a recent-average or similar-days segment). The expected-time
 *   Forgot writes exactly that chain time, so it learns as written.
 * - If the segment had NO planned estimate yet (its expected time was
 *   built on the flat 6-minute stand-in, segmentSource 'none'), the
 *   mark teaches nothing. A Forgot mark must never teach the flat
 *   6-minute default into the averages.
 *
 * The write side (WaypointsScreen's Forgot actions) stamps which case
 * a mark is into the waypoint notes tag; the read side
 * (waypointHistoryService.groupDeliveriesByDate) honors it when it
 * turns past days into segment timings. Tags written before this rule
 * ('Estimated (Forgot: expected)' / '(Forgot: manual)') carry no
 * 'no estimate' marker and keep learning as they always have.
 */

export function forgotTag(kind, hasPlannedEstimate) {
  return hasPlannedEstimate
    ? `Estimated (Forgot: ${kind})`
    : `Estimated (Forgot: ${kind}, no estimate)`;
}

export function isForgotCompletion(notes) {
  return typeof notes === 'string' && notes.includes('Estimated (Forgot:');
}

export function isNoEstimateForgot(notes) {
  return isForgotCompletion(notes) && notes.includes('no estimate');
}

/**
 * Did the app have a planned estimate for this segment — an estimate
 * from real history, not the flat stand-in? Predictions carry the
 * segment's source: 'none' (or a missing source/minutes) means the
 * expected time leaned on the stand-in for this segment.
 */
export function segmentHasPlannedEstimate(prediction) {
  if (!prediction) return false;
  if (prediction.segmentSource == null || prediction.segmentSource === 'none') return false;
  return true;
}
