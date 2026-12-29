/**
 * Package pickup timer (Dana, Dec 28, 2026; build .71).
 *
 * A big package pickup is real street work that used to vanish
 * into the segment it fell inside: twelve minutes loading a
 * pickup taught the app that the drive to that stop takes twelve
 * minutes longer than it does, and nothing anywhere in the day's
 * record said why the stop took that long. Dana's scenario, in
 * his words: a supervisor asks "what were you doing at this place
 * for that long" and the carrier answers "I had a package pickup,
 * took me 12 minutes to load it." This timer is that answer, with
 * timestamps a supervisor cannot call invented.
 *
 * Shape (the team's design, Dana approved):
 *  - One tap starts it, one tap ends it, from the Street bar
 *    (beside Fuel) or the Breaks screen card. No typing, no piece
 *    count, no forgotten-timer nudge in v1.
 *  - At start, the stops on both sides are captured automatically:
 *    the last completed stop behind the pickup and the next
 *    pending stop ahead of it, so the record names the stretch
 *    with zero extra taps. A pickup with no pending stop still
 *    times and still carves out; it just has no name.
 *  - Ending appends a break event of kind 'pickup' (which drops
 *    the segment it fell inside from the live pace evidence,
 *    through computeLivePace's break-overlap rule) and writes an
 *    operation_codes row under the PKUP code, whose overlap is
 *    subtracted from that segment's learned duration at history
 *    derivation time (utils/offRoute.js carve-out), exactly the
 *    way Work Off Route minutes come out of segment learning.
 *  - The minutes are legitimate 721 street time: they stay in the
 *    day's street time, pay, and accuracy. Pickup seconds are
 *    NEVER added to waypointPausedSeconds, and the prediction
 *    chain's pauseMs is untouched: the pause shift is recorded
 *    breaks and lunch only (restored verbatim Dec 17, 2026, do
 *    not fix), and pickup minutes are already inside the actuals
 *    once the stop completes, so shifting by them too would count
 *    them twice.
 *  - A forgotten timer is corrected the way breaks are: an
 *    override duration on end (mirroring endBreak), and End Tour
 *    auto-closes an open pickup, capped at the End Tour moment.
 *
 * Naming (build .75, Dana, Dec 28, 2026): the pickup is named
 * for the STRETCH it fell on, never for one stop. A customer
 * can request a pickup anywhere between two waypoints, so the
 * .71 wording ("Package pickup at <next stop>") could put an
 * address in the record where the pickup never happened, and a
 * wrong address is worse than none when a supervisor reads it.
 * Both neighbors are captured at start, and every surface
 * renders "Package pickup between <last completed stop> and
 * <next stop>" (or "before <next stop>" when no stop has been
 * completed yet). Rows written before .75 carry only the next
 * stop and keep their old rendering; nothing is rewritten.
 */

import { trimStopName } from '../services/similarWaypointService.js';

export const PICKUP_CODE = 'PKUP';
export const PICKUP_LABEL = 'Package Pickup';
export const PICKUP_ICON = '📦';

/**
 * The next pending stop, the way the Street screen itself picks
 * it: pending stops in sequence order, first one wins. Returns
 * { name, sequence } or null when nothing is pending.
 */
export function nextPendingPickupStop(waypoints) {
  const pending = (Array.isArray(waypoints) ? waypoints : [])
    .filter((w) => w && w.status === 'pending')
    .sort((a, b) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0));
  if (!pending.length) return null;
  const w = pending[0];
  return {
    name: w.address || w.name || null,
    sequence: Number.isFinite(Number(w.sequence_number)) ? Number(w.sequence_number) : null,
  };
}

/**
 * The last completed stop, the other end of the stretch a
 * pickup fell on (build .75): completed stops in sequence
 * order, last one wins. Returns { name, sequence } or null
 * when no stop has been completed yet.
 */
export function lastCompletedPickupStop(waypoints) {
  const completed = (Array.isArray(waypoints) ? waypoints : [])
    .filter((w) => w && w.status === 'completed')
    .sort((a, b) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0));
  if (!completed.length) return null;
  const w = completed[completed.length - 1];
  return {
    name: w.address || w.name || null,
    sequence: Number.isFinite(Number(w.sequence_number)) ? Number(w.sequence_number) : null,
  };
}

/**
 * Both neighbors of a pickup, captured at start (build .75):
 * { prev, next }, either of which can be null. startPickup
 * stores both; the pickup object everywhere downstream carries
 * them as stopName/stopSequence (next) and prevStopName/
 * prevStopSequence (last completed).
 */
export function pickupNeighbors(waypoints) {
  return {
    prev: lastCompletedPickupStop(waypoints),
    next: nextPendingPickupStop(waypoints),
  };
}

/**
 * The place phrase for a pickup (build .75): the stretch it
 * fell on. Both neighbors known: "between A and B". Only the
 * next stop: "before B". No next stop: null, no place claimed
 * at all. Names go through trimStopName (.70), so a stored
 * trailing space never prints.
 */
export function pickupPlacePhrase(pickup) {
  const next = trimStopName(pickup?.stopName || '');
  if (!next) return null;
  const prev = trimStopName(pickup?.prevStopName || '');
  return prev ? `between ${prev} and ${next}` : `before ${next}`;
}

/**
 * Resolve how a pickup ends. Plain end: the interval is start to
 * now, capped at capEndTime when one is given (End Tour passes
 * its own moment, so an auto-closed pickup never runs past the
 * return). Override (the carrier forgot to stop it and corrects
 * the minutes, mirroring endBreak): the recorded interval IS the
 * override, start plus the corrected minutes, whatever the clock
 * says. Returns { startTime, endTime, seconds, minutes }.
 */
export function resolvePickupEnd({ startTime, now, overrideMinutes = null, capEndTime = null } = {}) {
  const start = Number(startTime);
  const rawNow = Number(now);
  if (!Number.isFinite(start) || !Number.isFinite(rawNow) || rawNow <= start) {
    const t = Number.isFinite(start) ? start : rawNow;
    return { startTime: t, endTime: t, seconds: 0, minutes: 0 };
  }
  if (overrideMinutes != null) {
    const minutes = Math.max(0, Math.round(Number(overrideMinutes) || 0));
    return {
      startTime: start,
      endTime: start + minutes * 60000,
      seconds: minutes * 60,
      minutes,
    };
  }
  let end = rawNow;
  if (capEndTime != null && Number.isFinite(Number(capEndTime))) {
    end = Math.min(end, Number(capEndTime));
  }
  end = Math.max(start, end);
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  return { startTime: start, endTime: end, seconds, minutes: Math.round(seconds / 60) };
}

/**
 * The break event endPickup appends. Kind 'pickup' is deliberate:
 * computeLivePace drops any completed segment overlapped by more
 * than 2 minutes of timestamped break events, whatever their
 * kind, so the pickup segment leaves the pace evidence; while
 * recordedPauseSlots, paidCrossings and the pause-relearn notice
 * all key on 'break'/'lunch' kinds only, so a pickup marks no
 * break slot recorded and replaces no usual-pause anchor.
 */
export function pickupBreakEvent(pickup, resolved) {
  const minutes = resolved?.minutes ?? 0;
  const place = pickupPlacePhrase(pickup);
  return {
    kind: 'pickup',
    label: place
      ? `${PICKUP_LABEL} ${place} (${minutes}m)`
      : `${PICKUP_LABEL} (${minutes}m)`,
    startTime: resolved.startTime,
    endTime: resolved.endTime,
    seconds: resolved.seconds,
    stopName: pickup?.stopName || null,
    stopSequence: pickup?.stopSequence ?? null,
    prevStopName: pickup?.prevStopName || null,
    prevStopSequence: pickup?.prevStopSequence ?? null,
  };
}

/** The Today's Breaks list entry, in the .69 Load Truck shape.
 *  From build .82 it also carries the span itself, so the list's
 *  Void button can name the exact break event (and through it the
 *  exact operation_codes row) it removes; entries written before
 *  .82 pair to their event by order instead (utils/timerVoid). */
export function pickupTodaysBreaksEntry(resolved) {
  return {
    type: PICKUP_LABEL,
    icon: PICKUP_ICON,
    time: new Date(resolved.endTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    duration: `${resolved.minutes}m`,
    startTime: resolved.startTime,
    endTime: resolved.endTime,
  };
}

/** operation_codes code_name for a pickup row. The stretch's
 *  names ride the metadata, not the name: the row reads the
 *  same for every carrier, and History names the stretch from
 *  the metadata (pickupSegmentLabel in utils/offRoute.js). */
export function pickupOpCodeName() {
  return PICKUP_LABEL;
}

/** Metadata for the PKUP operation_codes row: both neighbors
 *  captured at start (build .75), or honest nulls. Rows written
 *  before .75 have no previous_stop_* keys at all, which is how
 *  the History label tells the two shapes apart. */
export function pickupMetadata(pickup) {
  return {
    stop_name: pickup?.stopName || null,
    stop_sequence: pickup?.stopSequence ?? null,
    previous_stop_name: pickup?.prevStopName || null,
    previous_stop_sequence: pickup?.prevStopSequence ?? null,
  };
}
