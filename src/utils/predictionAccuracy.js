/**
 * predictionAccuracy: the Stats Prediction Accuracy card's
 * grading (build .78, Dec 28, 2026; Dana approved the fix the
 * same evening: "Build the fix: grade the card against the
 * frozen morning numbers").
 *
 * The card used to grade against route_history.predicted_clock_out.
 * That field is NOT the morning number: TodayScreen's completion
 * save overwrites it at End Tour with the last live estimate, a
 * number that has watched the whole day happen, so the card
 * graded the prediction against an end-of-day figure and
 * flattered itself (Dana's card read avg error 7m and 4/14 within
 * 5 on Dec 28, 2026, a day the morning number missed by 66).
 *
 * The honest predicted is the frozen morning capture
 * (dailyLog.morningPrediction, build .62): the number the carrier
 * was actually given, frozen at the Leave Post Office tap. This
 * grading reads ONLY that capture:
 *  - A day with no capture is not graded at all. There is no
 *    morning number to grade, and falling back to the saved
 *    predicted_clock_out for those days would re-blend the two
 *    pools the End of Day scoreboard (predictionScoreboard in
 *    utils/endOfDayInsights.js) deliberately keeps apart.
 *  - The actual side stays route-only: recorded work off route
 *    (732/736 minutes, supplied by the caller in offRouteMap)
 *    comes out of the actual clock-out, because the morning
 *    number never contained it. Grading total clock-out would
 *    charge the app for helping time it never claimed to
 *    predict.
 *  - Casing another route (build .111, item 129) is the mirror
 *    image: the frozen capture DOES contain the recorded casing
 *    minutes (they advanced the number at Leave) and so does
 *    the actual day, so the caller's casingMap minutes come out
 *    of both sides. Folded blocks (he carried the cased route)
 *    are his own office time and are not in the map's
 *    helpMinutes, so they stay in the grade.
 *  - The graded count is whatever survives, so the card's
 *    "last N days" label is the honest count, not a fixed 14.
 *
 * One known limitation, verified Dec 28, 2026: the capture object
 * carries no mark of WHERE it froze. buildMorningCapture writes
 * the identical shape from both freeze sites (the Leave tap in
 * WaypointsScreen, the End Tour fallback in TodayScreen), so a
 * fallback capture stamped at day close is indistinguishable in
 * the stored data from a genuine morning freeze; capturedAt is
 * only circumstantial (a late Leave tap and an early End Tour
 * overlap). All captures are graded, the same as the scoreboard.
 */

import { isCountMarked } from './countMark.js';
import { isExaminationDay } from './examinationDay.js';

const toMins = (t) => {
  const s = String(t || '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(s)) return null;
  const [hh, mm] = s.split(':').map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
};

const captureClockOut = (d) => d?.dailyLog?.morningPrediction?.clockOut
  || d?.daily_log?.morningPrediction?.clockOut
  || null;

/**
 * Grade the most recent capture days in `history` (newest first,
 * the store's order) against their route-only actual clock-outs.
 * Scans up to `candidates` history rows and grades at most `limit`
 * days. Returns null when no day in the window carries a frozen
 * morning capture and an actual clock-out; otherwise
 * { rows, avgAbsError, within5, minY, maxY } with rows in
 * chronological order, each { date, predicted, actual, error }
 * in minutes, error = actual - predicted.
 */
export function predictionAccuracyFromCaptures(history = [], offRouteMap = {}, { limit = 14, candidates = 30, casingMap = {} } = {}) {
  const safeHistory = (history || []).filter(Boolean);

  const rows = [];
  for (const d of safeHistory.slice(0, candidates)) {
    if (rows.length >= limit) break;
    // 1838-C marked days are SKIPPED (build .117, checklist item
    // 133; Dana ruled the skip for both the 3999 and the 1838-C
    // marks): on a day management counted the casing, the miss
    // comes from being watched, not from the app being wrong, so
    // the day does not count in this card's average. The skip is
    // scorekeeping only — the marked day still got its full
    // morning estimate from its volumes that morning, and its
    // own End of Day grade still runs (with its Line 23 minutes
    // taken out of both sides, item 134).
    if (isCountMarked(d)) continue;
    // 3999 examination days are skipped the same way (build
    // .118, checklist item 132; the Addendum 3 ruling covered
    // both marks): the day ran under an examiner, so its miss
    // is the watched day, not the app's error. Scorekeeping
    // only — the day still got its full morning estimate and
    // its own End of Day grade.
    if (isExaminationDay(d)) continue;
    const predictedRaw = toMins(captureClockOut(d));
    const actualRaw = toMins(d?.actualClockOut ?? d?.actual_clock_out);
    if (predictedRaw == null || actualRaw == null) continue;
    // Casing another route (build .111): the frozen capture
    // contains the day's recorded casing minutes (they advanced
    // the prediction at Leave) and the actual day contains them
    // too, so they come out of BOTH sides and the error is the
    // own-route error alone. Folded minutes are the carrier's
    // own office time and stay in.
    const casing = casingMap?.[d.date]?.helpMinutes ?? casingMap?.[d.date]?.minutes ?? casingMap?.[d.date] ?? 0;
    const predicted = predictedRaw - casing;
    const actual = actualRaw - (offRouteMap?.[d.date]?.minutes || 0) - casing;
    rows.push({
      date: d.date,
      predicted,
      actual,
      error: actual - predicted,
    });
  }
  rows.reverse();

  if (!rows.length) return null;

  const avgAbsError = Math.round(rows.reduce((s, r) => s + Math.abs(r.error), 0) / rows.length);
  const within5 = rows.filter((r) => Math.abs(r.error) <= 5).length;

  const minY = Math.min(...rows.flatMap((r) => [r.predicted, r.actual]));
  const maxY = Math.max(...rows.flatMap((r) => [r.predicted, r.actual]));

  return {
    rows,
    avgAbsError,
    within5,
    minY,
    maxY,
  };
}
