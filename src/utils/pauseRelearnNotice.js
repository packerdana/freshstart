/**
 * pauseRelearnNotice — the one-time heads-up for a carrier who starts
 * recording breaks and lunch with the timer after running a long time
 * without it (spec: usual-breaks-lunch-proposal-2026-12-27.md,
 * Guardrail).
 *
 * Why it exists: a route's learned segment times were built from days
 * as they were run. If the pauses on those days were never recorded,
 * they sit inside the segment times. The day the carrier starts
 * recording, the recorded-pause shift stacks on top of segments that
 * already contain the pause, so stop times can run late until enough
 * recorded days accumulate. Warn once, do not block.
 *
 * The decision is deliberately simple and device-local, in the app's
 * per-key localStorage pattern (see utils/sidewaysExplainer.js,
 * storage injected so the logic is testable):
 *   - the route has an established history (at least
 *     ESTABLISHED_HISTORY_DAYS completed days), AND
 *   - a break or lunch was recorded today (a finished break/lunch
 *     event exists), AND
 *   - this device has not shown the notice for this route before.
 * The notice is marked shown when it is displayed, so it fires once
 * per route per device. A carrier who has always recorded can dismiss
 * it and never sees it again; the wording is conditional ("if you
 * have not been recording...") so it reads true either way.
 */

export const ESTABLISHED_HISTORY_DAYS = 20;

export const pauseRelearnNoticeKey = (routeId) =>
  `rw-pause-relearn-notice:${routeId || 'none'}`;

/** True when this device already showed the notice for this route. */
export function hasShownPauseRelearnNotice(storage, routeId) {
  if (!storage || !routeId) return false;
  try {
    return storage.getItem(pauseRelearnNoticeKey(routeId)) === '1';
  } catch {
    return false;
  }
}

/** Remember that the notice was shown for this route on this device. */
export function markPauseRelearnNoticeShown(storage, routeId) {
  if (!storage || !routeId) return;
  try {
    storage.setItem(pauseRelearnNoticeKey(routeId), '1');
  } catch {
    // A storage failure only means the notice may show again.
  }
}

/** A completed day: an End Tour save stamped its clock-out on it. */
export const isCompletedHistoryDay = (row) =>
  !!(row && (row.actual_clock_out || row.actualClockOut));

/** True when a finished break or lunch event exists in the list. */
export const hasRecordedPauseEvent = (breakEvents) =>
  (breakEvents || []).some(
    (ev) =>
      (ev?.kind === 'break' || ev?.kind === 'lunch' ||
        ev?.kind === 'break1' || ev?.kind === 'break2') &&
      Number.isFinite(Number(ev?.startTime)) &&
      Number.isFinite(Number(ev?.endTime))
  );

/**
 * The whole decision, pure: show the one-time notice?
 * `alreadyShown` comes from hasShownPauseRelearnNotice.
 */
export function shouldShowPauseRelearnNotice({
  completedDays = 0,
  recordedToday = false,
  alreadyShown = false,
} = {}) {
  if (alreadyShown) return false;
  if (!recordedToday) return false;
  return Number(completedDays) >= ESTABLISHED_HISTORY_DAYS;
}

export const PAUSE_RELEARN_NOTICE_TEXT =
  'Heads up: you recorded a break or lunch with the timer today. If you have not been recording them before, your stop times may run late for a while. Your past days have those pauses baked into the times between stops, so a recorded pause can count a second time until the app relearns from recorded days. Nothing is wrong and nothing needs fixing.';
