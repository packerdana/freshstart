/**
 * sideways — "the day went sideways" mode (board meeting Dec 23, 2026,
 * Dana; built the same night at his direction).
 *
 * Some days are not normal days: half your DPS shows up, or you have
 * to go back to pick up packages, or something just happens and you
 * have to run your route out of order. On a day like that, waypoint
 * segment times
 * are not the route's times. Marking stops out of order anyway would
 * teach the model garbage; marking nothing makes the day look broken.
 * Sideways mode is the honest middle: the day counts, the segments
 * do not.
 *
 * The marker rides the day's daily_log JSON (route_history.daily_log,
 * already mapped both ways as dailyLog by routeHistoryService and
 * todayVolumesService), so there is no new column and no migration.
 * Three keys, all inside dailyLog:
 *  - sideways: sticky day marker. Set the first time the carrier turns
 *    the mode on and never unset that day. A day that went sideways
 *    for any stretch has a hole in its segment chain, so the whole
 *    day stays out of street learning even if the carrier turns the
 *    mode back off when the day recovers. This is the key History
 *    shows and the street learning pools read.
 *  - sidewaysActive: the live toggle. While true, waypoint marking is
 *    suspended except the two office anchors. Turning the mode off
 *    clears only this key.
 *  - sidewaysAt: ISO time the mode was first turned on that day.
 *
 * Learning rule, applied everywhere a pool is built (the same places
 * excluded days and help days are handled):
 *  - Segment times: a sideways day never enters waypoint history
 *    (waypointHistoryService drops the whole date, the way it drops
 *    help days).
 *  - Street model: a sideways day is out of the help-adjusted street
 *    pools and the prediction filter (utils/assistance.js,
 *    predictionService).
 *  - Office learning counts a sideways day like any other day
 *    (Dana's ruling, Dec 23, 2026): DPS is not cased mail, it
 *    arrives sequenced in trays, so a split or late DPS day leaves
 *    the office morning normal. The office pace/residual pairs in
 *    departPrediction do NOT filter on this marker.
 *  - The day still counts where a worked day should count: it saves
 *    normally at End Tour, shows in Day History with its marker, and
 *    pay figures it like any other day (payEstimate and routeStats
 *    never read this marker).
 */

const logOf = (day) => day?.dailyLog ?? day?.daily_log ?? null;

/** True when the day went sideways at any point (the sticky marker). */
export function isSidewaysDay(day) {
  return logOf(day)?.sideways === true;
}

/** True while sideways marking suspension is switched on right now. */
export function isSidewaysActive(inputs) {
  const log = inputs?.dailyLog ?? inputs?.daily_log ?? inputs;
  return log?.sidewaysActive === true;
}

/**
 * A new dailyLog with the mode turned on or off. Turning on sets the
 * sticky marker and stamps sidewaysAt the first time only. Turning
 * off clears sidewaysActive and leaves the marker (and the stamp)
 * in place: the day happened the way it happened.
 */
export function withSideways(dailyLog, on, atIso = null) {
  const base = { ...(dailyLog || {}) };
  if (on) {
    return {
      ...base,
      sideways: true,
      sidewaysActive: true,
      sidewaysAt: base.sidewaysAt || atIso || null,
    };
  }
  return { ...base, sidewaysActive: false };
}

/**
 * The two stops a carrier still marks in sideways mode: Leave Post
 * Office (sequence 0) and Return to Post Office (sequence 99). These
 * are the fixed template anchors and the same moments as the out and
 * back scanner scans.
 */
export function isSidewaysAnchor(waypoint) {
  const seq = Number(waypoint?.sequence_number);
  return seq === 0 || seq === 99;
}

/**
 * Out-of-order offer trigger: the carrier (not in sideways mode) is
 * marking a stop while an earlier stop is still waiting. Returns true
 * only for a genuine order break:
 *  - the target must be pending (a completion, not an undo);
 *  - skipped stops never block (gave-away stops are a plan, not a
 *    disorder);
 *  - Leave Post Office (sequence 0) still pending never blocks: it is
 *    commonly tapped a moment after the first real stop, and nagging
 *    there would cry wolf;
 *  - Return to Post Office (sequence 99) as the target never counts:
 *    coming back to the office is the day ending, not disorder.
 */
export function isOutOfOrderMark(waypoints, waypointId) {
  const list = waypoints || [];
  const target = list.find((w) => w.id === waypointId);
  if (!target || target.status !== 'pending') return false;
  const targetSeq = Number(target.sequence_number);
  if (!Number.isFinite(targetSeq) || targetSeq === 99) return false;
  return list.some((w) => {
    if (w.id === waypointId || w.status !== 'pending') return false;
    const seq = Number(w.sequence_number);
    return Number.isFinite(seq) && seq > 0 && seq < targetSeq;
  });
}
