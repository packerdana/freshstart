/**
 * completionClockOut: the clock-out a completed day records
 * (prediction study recommendation 7, Dec 27, 2026; Dana
 * authorized it the same night).
 *
 * The study's worst data-quality problem: actual_clock_out is
 * missing on 49 percent of route_history rows, and the missing
 * days are heavier than the recorded ones (median street 511 vs
 * 472 minutes), so every accuracy figure computed from the table,
 * including the weekly tester report, over-represents light days.
 *
 * One leak in the current write path: the normal completion save
 * (TodayScreen.handleCompleteRoute) took the day's clock-out
 * solely from the End Tour dialog's time field. The field
 * defaults to the current time, but nothing validated it, so a
 * cleared or unusable field saved NULL for a day that was, in
 * fact, completed.
 *
 * resolveCompletionClockOut is the write path's guarantee. A
 * valid entered time is recorded as entered (normalized to
 * HH:MM). A missing or unusable one falls back to the completion
 * moment itself, which is what the dialog's default already
 * promises ("Filled in with the current time. Change it only if
 * you clocked out earlier."). It is called only from the
 * completion save: a day that never completes never reaches it,
 * and still records no clock-out at all. No time is ever invented
 * for an uncompleted day, and no historical row is touched.
 */
export function resolveCompletionClockOut(value, now = new Date()) {
  const match = typeof value === 'string' ? value.trim().match(/^(\d{1,2}):(\d{2})$/) : null;
  if (match) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    }
  }
  const d = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
