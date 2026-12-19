/**
 * Work off route (Dana, Dec 18 2026): 736 relay / helping another
 * route and 732 collections are NEVER this route's street time, for
 * anybody. The morning number is built from 722 + 721 + lunch + 744
 * only (predictionService / perRouteModelService know nothing about
 * 732/736), so recorded off-route minutes must also come out of any
 * clock-out accuracy score: going back out for a missed spur is not
 * the app missing its number.
 *
 * Saved route_history.street_time normally ALREADY excludes these
 * segments: starting off-route pauses the 721 timer and completion
 * sums 721 segments only. So nothing here subtracts off-route from
 * street_time — that would double-subtract. These helpers are for
 * wall-clock things that really do contain it: clock-out, waypoint
 * mark-to-mark segments.
 */

export const OFF_ROUTE_CODES = ['732', '736'];

/** Sane ended segments as merged [startMs, endMs] intervals, plus
 *  duration-only minutes for rows with no usable timestamps.
 *  Overlapping timers count once. A forgotten timer (>12 h) is not
 *  trusted as extra work. */
export function offRouteIntervals(rows = []) {
  const intervals = [];
  let durationOnlyMinutes = 0;
  for (const r of rows || []) {
    if (!OFF_ROUTE_CODES.includes(String(r?.code))) continue;
    const s = r.start_time ? new Date(r.start_time).getTime() : NaN;
    const e = r.end_time ? new Date(r.end_time).getTime() : NaN;
    if (Number.isFinite(s) && Number.isFinite(e) && e > s && e - s <= 12 * 3600000) {
      intervals.push([s, e]);
      continue;
    }
    if (r.end_time || !r.start_time) {
      const d = Number(r.duration_minutes);
      if (Number.isFinite(d) && d > 0 && d <= 720) durationOnlyMinutes += d;
    }
    // Still-running timer: not counted. Completion ends it first.
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([...iv]);
  }
  return { intervals: merged, durationOnlyMinutes };
}

export function offRouteMinutes(rows = []) {
  const { intervals, durationOnlyMinutes } = offRouteIntervals(rows);
  const mins = intervals.reduce((sum, [s, e]) => sum + (e - s) / 60000, 0) + durationOnlyMinutes;
  return Math.round(mins);
}

/** { '2026-12-18': { minutes, intervals } } from operation_codes rows. */
export function offRouteByDate(rows = []) {
  const grouped = {};
  for (const r of rows || []) {
    if (!r?.date || !OFF_ROUTE_CODES.includes(String(r.code))) continue;
    (grouped[r.date] ||= []).push(r);
  }
  const out = {};
  for (const [date, dayRows] of Object.entries(grouped)) {
    const minutes = offRouteMinutes(dayRows);
    if (minutes > 0) out[date] = { minutes, intervals: offRouteIntervals(dayRows).intervals };
  }
  return out;
}

/** Minutes of off-route inside a wall-clock span (waypoint segment). */
export function offRouteOverlapMinutes(startMs, endMs, intervals = []) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  let total = 0;
  for (const [s, e] of intervals || []) {
    const overlap = Math.min(endMs, e) - Math.max(startMs, s);
    if (overlap > 0) total += overlap / 60000;
  }
  return total;
}
