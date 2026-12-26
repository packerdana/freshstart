import { supabase } from '../lib/supabase';
import { getDayType } from '../utils/holidays';
import { toLocalDateKey } from '../utils/dateKey';
import {
  dayTypeBackfillStampKey,
  parseDayTypeBackfillStamp,
  shouldRunDayTypeBackfill,
} from '../utils/dayTypeBackfill';

function ymd(dateLike) {
  // route_history.date comes back as YYYY-MM-DD string
  if (typeof dateLike === 'string') return dateLike;
  return toLocalDateKey(dateLike);
}

function readStamp(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    return parseDayTypeBackfillStamp(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStamp(key) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(Date.now()));
    }
  } catch {
    // ignore localStorage failures; worst case the check runs again
  }
}

/**
 * Backfill route_history.day_type using our deterministic getDayType(date).
 *
 * Self-healing, not one-time: the check re-runs on later loads, gated
 * to at most once per DAY_TYPE_BACKFILL_INTERVAL_MS per route (see
 * utils/dayTypeBackfill.js). The old v1 gate ran once per device and
 * never again, so a bad label written afterwards (Dana's 2026-12-26
 * row, stamped 'normal' on a day-after-holiday) stayed wrong. Saves
 * now stamp the computed type at write time too; this scan is the
 * safety net for rows written any other way.
 *
 * Safe:
 * - only updates rows where the computed type differs from stored day_type
 * - uses RLS-protected updates (only affects the signed-in user's routes)
 * - the gate stamp is written only after a scan completes, so a
 *   failed read retries on the next load instead of waiting out the
 *   interval
 */
export async function backfillDayTypesForRoute(routeId, daysBack = 365) {
  if (!routeId) return { updated: 0 };

  const key = dayTypeBackfillStampKey(routeId);
  if (!shouldRunDayTypeBackfill(readStamp(key), Date.now())) {
    return { updated: 0, skipped: true };
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysBack);
  const cutoffStr = ymd(cutoff);

  const { data: rows, error } = await supabase
    .from('route_history')
    .select('date, day_type')
    .eq('route_id', routeId)
    .gte('date', cutoffStr)
    .order('date', { ascending: false });

  if (error) throw error;

  const updates = [];
  for (const r of rows || []) {
    const dateStr = ymd(r.date);
    const computed = getDayType(dateStr);
    const stored = r.day_type || 'normal';
    if (computed !== stored) {
      updates.push({ date: dateStr, day_type: computed, from: stored });
    }
  }

  // Apply updates sequentially to stay friendly to Supabase + mobile networks.
  let updated = 0;
  for (const u of updates) {
    const { error: upErr } = await supabase
      .from('route_history')
      .update({ day_type: u.day_type })
      .eq('route_id', routeId)
      .eq('date', u.date);

    if (upErr) throw upErr;
    updated += 1;
  }

  // Scan completed (even when there was nothing to fix): stamp it so
  // the next run waits out the interval.
  writeStamp(key);

  return { updated };
}
