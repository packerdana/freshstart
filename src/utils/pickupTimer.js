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
 *  - At start, the next pending stop's name and sequence are
 *    captured automatically, so the record names the place with
 *    zero extra taps. A pickup with no pending stop still times
 *    and still carves out; it just has no name.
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
 */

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
  const stopName = pickup?.stopName || null;
  return {
    kind: 'pickup',
    label: stopName
      ? `${PICKUP_LABEL} at ${stopName} (${minutes}m)`
      : `${PICKUP_LABEL} (${minutes}m)`,
    startTime: resolved.startTime,
    endTime: resolved.endTime,
    seconds: resolved.seconds,
    stopName,
    stopSequence: pickup?.stopSequence ?? null,
  };
}

/** The Today's Breaks list entry, in the .69 Load Truck shape. */
export function pickupTodaysBreaksEntry(resolved) {
  return {
    type: PICKUP_LABEL,
    icon: PICKUP_ICON,
    time: new Date(resolved.endTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
    duration: `${resolved.minutes}m`,
  };
}

/** operation_codes code_name for a pickup row. The stop's name
 *  rides the metadata, not the name: the row reads the same for
 *  every carrier, and History names the place from the metadata
 *  (pickupSegmentLabel in utils/offRoute.js). */
export function pickupOpCodeName() {
  return PICKUP_LABEL;
}

/** Metadata for the PKUP operation_codes row: the stop captured
 *  at start, or honest nulls when there was no pending stop. */
export function pickupMetadata(pickup) {
  return {
    stop_name: pickup?.stopName || null,
    stop_sequence: pickup?.stopSequence ?? null,
  };
}
