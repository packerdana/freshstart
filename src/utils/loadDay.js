// The day's Load Truck totals when a carrier loads more than once
// (build .69, Dana, Dec 28, 2026: "second entry is the new total,
// load times add up").
//
// A second hamper of parcels can show up after the first load is
// already done. The carrier starts the load timer again and enters
// the NEW TOTAL package count for the day, not just the second
// hamper's count. The semantics pinned here:
//
// - packageCount: the LATEST entered total wins (it is a corrected
//   day total, never a sum of the two entries).
// - time: every session's minutes count once. totalSeconds is the
//   exact sum; totalMinutes is the sum of each session's rounded
//   minutes, matching how a single session's minutes are figured
//   (Math.round(seconds / 60)) and handed to 721 street time.
// - sessions: how many load sessions have ended today.
//
// The accumulator is one object { date, packageCount, totalSeconds,
// totalMinutes, sessions }. It belongs to one local date: merging a
// session whose date differs from the accumulator's starts a fresh
// accumulator from that session alone, so yesterday's loads can
// never leak into today even if a daily reset was missed.

export function mergeLoadSession(accumulator, session) {
  const { dateStr, packageCount, seconds } = session || {};
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const safeCount = Math.max(0, Number(packageCount) || 0);
  const sessionMinutes = Math.round(safeSeconds / 60);

  if (!accumulator || accumulator.date !== dateStr) {
    return {
      date: dateStr,
      packageCount: safeCount,
      totalSeconds: safeSeconds,
      totalMinutes: sessionMinutes,
      sessions: 1,
    };
  }

  return {
    date: dateStr,
    packageCount: safeCount,
    totalSeconds: (Number(accumulator.totalSeconds) || 0) + safeSeconds,
    totalMinutes: (Number(accumulator.totalMinutes) || 0) + sessionMinutes,
    sessions: (Number(accumulator.sessions) || 0) + 1,
  };
}

// True when the accumulator holds at least one finished load
// session for the given local date (drives the second-load line on
// the Load Truck card).
export function hasLoadSessionToday(accumulator, dateStr) {
  return !!accumulator && accumulator.date === dateStr && (Number(accumulator.sessions) || 0) > 0;
}

// The number the Office Load Truck card's count box comes up
// showing (build .93, checklist item 94, the reverse half of
// Dana's "either one should update"). Precedence: a load count
// already entered today wins, because the .69 latest-total rule
// makes it the day's standing total and a second load starts
// from it; otherwise today's scanner total, when one is
// entered, so a total typed into Morning Inputs is already in
// the box. Zero means no prefill: the box comes up empty. The
// number is a starting point only; the carrier can type over
// it, and starting the load uses the number the box shows.
export function loadCountPrefill(accumulator, dateStr, scannerTotal) {
  if (hasLoadSessionToday(accumulator, dateStr)) {
    const count = Number(accumulator?.packageCount) || 0;
    if (count > 0) return count;
  }
  const total = Number(scannerTotal) || 0;
  return total > 0 ? total : 0;
}
