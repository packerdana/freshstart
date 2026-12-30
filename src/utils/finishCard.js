// Finish card at the last waypoint (build .83; checklist item 79,
// from the Dec 29, 2026 End-of-Tour completion brainstorm, idea 1).
//
// The problem, verified in the Doug and Mei accuracy studies of
// Dec 29, 2026: carriers believe the last waypoint finishes the
// day. It does not; only End of Tour saves the day (history, pay,
// the frozen morning capture). Before this build, completing the
// final stop silently switched the carrier to the Office tab at
// the Start 744 area and nothing anywhere said the day was still
// open. This util holds the card's two pure decisions so the
// screens stay thin and the pins can replay them:
//
//   isFinalStopCompletion: did THIS mark complete the day's final
//     stop? The final stop is the highest-sequence stop among the
//     day's non-skipped stops (the Return to Post Office stop) —
//     the exact rule the Dec 23, 2026 board handoff in
//     WaypointsScreen's handleMarkCompleted already used for the
//     silent tab switch, moved here unchanged so both the switch
//     and the card read off one definition.
//
//   finishCardDue: has the card already had its one showing
//     today? The shown day is stored on the device only
//     (utils/displayPrefs, rw-finish-card-day, the .80 device-pref
//     pattern); the card is due whenever the stored day is not
//     today. Shown once per day, only on the final stop, never
//     repeated that day. Nothing is synced; no migration.

export function isFinalStopCompletion(stops, waypointId) {
  const dayStops = (stops || []).filter((w) => w?.status !== 'skipped');
  const completedWp = dayStops.find((w) => w.id === waypointId);
  if (!completedWp) return false;
  const maxSeq = dayStops.reduce(
    (m, w) => Math.max(m, Number(w.sequence_number || 0)),
    -Infinity
  );
  return Number(completedWp.sequence_number || 0) === maxSeq;
}

export function finishCardDue({ shownDay, today } = {}) {
  if (!today) return false;
  return shownDay !== today;
}
