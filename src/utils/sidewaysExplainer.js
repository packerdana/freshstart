/**
 * sidewaysExplainer — when the sideways mode explainer on the Street
 * screen starts collapsed (Dana, Dec 24, 2026).
 *
 * The explainer is long because it has to teach the mode honestly, and
 * a carrier who has read and understood it does not need it taking up
 * the Street screen every day. Dana's approved design: the full text
 * sits behind a tappable header bar and starts EXPANDED until either
 * of two signals fires, whichever comes first:
 *  (a) the carrier taps the Got it button at the bottom of the
 *      expanded explainer, or
 *  (b) the carrier completes a first sideways day (a day carrying the
 *      sideways marker that reached End Tour).
 * From then on it starts collapsed for that carrier; one tap on the
 * bar reopens it any time. A carrier who never fires either signal
 * sees it expanded, exactly as before this change.
 *
 * The Got it fact is remembered per carrier with the app's existing
 * per-user persistence pattern (the same shape as whatsNew.js's
 * hasSeen/markSeen): a plain localStorage key carrying the user id,
 * storage injected so the logic is testable, try/catch so a storage
 * failure fails toward showing the explainer, never toward hiding it.
 *
 * The completed-day signal needs no storage at all: it is read from
 * the route's own history. A history row is a completed day when the
 * End Tour save stamped its actual clock-out on it (TodayScreen
 * writes actualClockOut at End Tour), so a sideways day still in
 * progress, whose row exists from the morning write-through but has
 * no clock-out yet, does not count.
 */

import { isSidewaysDay } from './sideways.js';

export const sidewaysExplainerSeenKey = (userId) =>
  `rw-sideways-explainer-seen:${userId}`;

/** True when this carrier has tapped Got it on the explainer. */
export function hasSidewaysExplainerGotIt(storage, userId) {
  if (!storage || !userId) return false;
  try {
    return storage.getItem(sidewaysExplainerSeenKey(userId)) === '1';
  } catch {
    return false;
  }
}

/** Remember that this carrier tapped Got it. */
export function markSidewaysExplainerGotIt(storage, userId) {
  if (!storage || !userId) return;
  try {
    storage.setItem(sidewaysExplainerSeenKey(userId), '1');
  } catch {}
}

/**
 * True when the route's history holds at least one sideways day that
 * reached End Tour: the sticky sideways marker plus the actual
 * clock-out the End Tour save stamps on the row.
 */
export function hasCompletedSidewaysDay(history) {
  return (history || []).some(
    (day) => isSidewaysDay(day) && !!day?.actualClockOut
  );
}

/**
 * The starting state: collapsed once either signal has fired,
 * expanded while neither has.
 */
export function sidewaysExplainerStartsCollapsed({
  gotIt = false,
  completedSidewaysDay = false,
} = {}) {
  return !!(gotIt || completedSidewaysDay);
}
