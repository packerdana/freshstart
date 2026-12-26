/**
 * Day-type backfill gate (pure helpers, unit-tested in
 * scripts/test-day-type.mjs).
 *
 * The backfill repairs route_history.day_type labels that disagree
 * with getDayType(date). It used to run once per route per device and
 * never again (a localStorage 'done' flag), so a bad label written
 * after that one run stayed wrong forever: Dana's 2026-12-26 row sat
 * at 'normal' on a day-after-holiday (Dec 26, 2026). The gate is now
 * a timestamp: the check may run at most once per interval per route,
 * and it keeps re-checking on later loads for as long as the app is
 * used. A bad row written next month is repaired on a later load,
 * not just rows that existed at some one-time pass.
 */

// 12 hours: in practice the check runs on the morning history load,
// and a label written later that day is repaired by the next morning
// at the latest. The scan itself is one small read (date + day_type
// over the lookback window) and only writes rows that differ.
export const DAY_TYPE_BACKFILL_INTERVAL_MS = 12 * 60 * 60 * 1000;

export function dayTypeBackfillStampKey(routeId) {
  return `rw_daytype_backfill_v2:${routeId}`;
}

/**
 * Should the backfill run now? lastRunMs is the stored timestamp of
 * the last COMPLETED scan (null/NaN when it has never run, e.g. the
 * old v1 'done' flag is a different key and never reads as a stamp).
 */
export function shouldRunDayTypeBackfill(lastRunMs, nowMs) {
  if (!Number.isFinite(lastRunMs)) return true;
  if (!Number.isFinite(nowMs)) return false;
  return nowMs - lastRunMs >= DAY_TYPE_BACKFILL_INTERVAL_MS;
}

export function parseDayTypeBackfillStamp(raw) {
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}
