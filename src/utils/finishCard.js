// Finish fork at the last waypoint (build .83 as a once-a-day
// card, checklist item 79; revised to Dana's fork in build .84,
// checklist item 80 — both from the Dec 29, 2026 End-of-Tour
// completion brainstorm, idea 1, and Dana's same-evening design
// on the call).
//
// The problem, verified in the Doug and Mei accuracy studies of
// Dec 29, 2026: carriers believe the last waypoint finishes the
// day. It does not; only End of Tour saves the day (history, pay,
// the frozen morning capture). Build .83 answered with a card
// that said so once a day, with a "Got it" that waved it off.
// Dana's revision, in his words: a screen comes up whose only two
// options are Start 744 and End Tour — and 744 is NOT a
// requirement, because some carriers just drop and go and end
// tour. So the fork is a state, not a notification:
//
//   isFinalStopCompletion: did THIS mark complete the day's
//     final stop? The final stop is the highest-sequence stop
//     among the day's non-skipped stops (the Return to Post
//     Office stop) — the exact rule the Dec 23, 2026 board
//     handoff in WaypointsScreen's handleMarkCompleted already
//     used for the silent tab switch, moved here unchanged in
//     .83 so both the switch and the fork read off one
//     definition.
//
//   finalStopCompleted: is the day's final stop (same rule)
//     standing completed right now? This is the fork's trigger
//     state, read fresh from today's stops on every Office
//     landing.
//
//   finishForkVisible: the whole visibility rule in one place.
//     The fork shows when the final stop is completed, the day
//     is not yet saved, no 744 is currently running, and no part
//     of the completion flow is already open. It follows that it
//     waits for a carrier who backs out of the review unsaved,
//     steps aside while 744 runs (the PM card carries End Tour
//     then), returns if 744 stops without a save, and never
//     appears once the day is saved. No per-day memory, nothing
//     stored; the .83 once-a-day claim rule (finishCardDue and
//     the rw-finish-card-day device pref) is gone.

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

export function finalStopCompleted(stops) {
  const dayStops = (stops || []).filter((w) => w?.status !== 'skipped');
  if (!dayStops.length) return false;
  const maxSeq = dayStops.reduce(
    (m, w) => Math.max(m, Number(w.sequence_number || 0)),
    -Infinity
  );
  const finalStop = dayStops.find(
    (w) => Number(w.sequence_number || 0) === maxSeq
  );
  return !!finalStop && finalStop.status === 'completed';
}

export function finishForkVisible({
  finalStopDone,
  daySaved,
  pmOfficeRunning,
  flowOpen,
} = {}) {
  return !!finalStopDone && !daySaved && !pmOfficeRunning && !flowOpen;
}
