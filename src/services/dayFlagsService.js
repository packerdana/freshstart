import {
  MAX_DAY_FLAGS_PER_ROUTE,
  canAddDayFlag,
  countDaysWithFlag,
  makeDayFlagId,
  normalizeDayFlag,
  normalizeDayFlags,
  stripFlagFromHistoryRow,
} from '../utils/dayFlags.js';

/**
 * Day flag definitions, per route (TEST BUILD).
 *
 * Storage follows the app's existing patterns, no new client machinery:
 * - Account home: the `route_day_flags` table (migration
 *   20261222000000_add_day_flags.sql), owner RLS via the parent route,
 *   same shape as route_day_weather.
 * - Device mirror: localStorage `rw-day-flags:<routeId>`, written FIRST
 *   on every change (the setup-profile pattern), so a flag created at
 *   the case is never lost to a failed network call or to a database
 *   that has not been migrated yet. Reads prefer the server when it
 *   answers and fall back to the mirror; a successful server read
 *   refreshes the mirror.
 *
 * The per-day marks themselves do NOT live here: they ride the day's
 * route_history row as `day_flags` (an array of flag ids), saved and
 * loaded with the rest of the day's volumes.
 *
 * Dec 27, 2026: a flag definition also carries the boxholder answer
 * (is_boxholder, asked once at creation; null = never answered), and
 * deleteDayFlag removes a flag for good, rolling a boxholder kind's
 * days into normal boxholder days on the way out.
 */

const mirrorKey = (routeId) => `rw-day-flags:${routeId || 'none'}`;

function readMirror(routeId) {
  try {
    const raw = localStorage.getItem(mirrorKey(routeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? normalizeDayFlags(parsed) : [];
  } catch {
    return [];
  }
}

function writeMirror(routeId, flags) {
  try {
    localStorage.setItem(mirrorKey(routeId), JSON.stringify(flags || []));
  } catch {}
}

async function getSupabase() {
  // Lazy import: pure helpers around this module are unit-tested in
  // Node, where the app's extensionless supabase import does not
  // resolve (same reason setupProfile.js imports lazily).
  const { supabase } = await import('../lib/supabase');
  return supabase;
}

// The is_boxholder column arrives with migration
// 20261227030000_add_is_boxholder_to_day_flags.sql, which Dana applies
// by hand. Until it lands, reads and writes retry without the column
// (the has_boxholder / daily_log pattern from route_history): a flag
// read from an unmigrated table simply has no answer yet, and a new
// answer lives in the device mirror until the column exists.
const FLAG_COLS = 'id, route_id, name, usual_weekday, archived, created_at, is_boxholder';
const FLAG_COLS_LEGACY = 'id, route_id, name, usual_weekday, archived, created_at';

function isMissingBoxholderColumn(error) {
  const msg = String(error?.message || error || '');
  return msg.includes('is_boxholder') && (msg.includes('does not exist') || msg.includes('Could not find'));
}

function toRow(flag, routeId, { includeBoxholder = true } = {}) {
  const row = {
    id: flag.id,
    route_id: routeId,
    name: flag.name,
    usual_weekday: flag.usualWeekday,
    archived: !!flag.archived,
    updated_at: new Date().toISOString(),
  };
  if (includeBoxholder) row.is_boxholder = flag.isBoxholder ?? null;
  return row;
}

/**
 * All flag definitions for a route (active and archived). Server first,
 * mirror fallback. Never throws — a route with no readable flags simply
 * has none.
 */
export async function listDayFlags(routeId) {
  if (!routeId) return [];
  try {
    const supabase = await getSupabase();
    if (supabase) {
      const read = (cols) => supabase
        .from('route_day_flags')
        .select(cols)
        .eq('route_id', routeId)
        .order('created_at', { ascending: true });
      let { data, error } = await read(FLAG_COLS);
      if (error && isMissingBoxholderColumn(error)) {
        ({ data, error } = await read(FLAG_COLS_LEGACY));
      }
      if (!error && Array.isArray(data)) {
        const flags = normalizeDayFlags(data);
        writeMirror(routeId, flags);
        return flags;
      }
    }
  } catch {}
  return readMirror(routeId);
}

/**
 * Create a flag on a route. Name is the only required input. Enforces
 * the per-route cap on ACTIVE flags. Returns the created flag, or null
 * when the cap is reached or the name is blank.
 */
export async function createDayFlag(routeId, { name, usualWeekday = null, isBoxholder = null } = {}) {
  if (!routeId) return null;
  const existing = await listDayFlags(routeId);
  if (!canAddDayFlag(existing)) return null;
  const flag = normalizeDayFlag({
    id: makeDayFlagId(),
    routeId,
    name,
    usualWeekday,
    isBoxholder,
    archived: false,
    createdAt: new Date().toISOString(),
  });
  if (!flag) return null;

  const next = normalizeDayFlags([...existing, flag]);
  writeMirror(routeId, next);
  try {
    const supabase = await getSupabase();
    if (supabase) {
      let { error } = await supabase.from('route_day_flags').insert(toRow(flag, routeId));
      if (error && isMissingBoxholderColumn(error)) {
        ({ error } = await supabase
          .from('route_day_flags')
          .insert(toRow(flag, routeId, { includeBoxholder: false })));
      }
      if (error) console.warn('[dayFlags] Server create failed, mirror holds it:', error.message || error);
    }
  } catch (e) {
    console.warn('[dayFlags] Server create failed, mirror holds it:', e?.message || e);
  }
  return flag;
}

/**
 * Patch a flag (rename, usual weekday, archive/restore). The id never
 * changes, so the flag's history follows it. Returns the updated flag
 * or null when not found.
 */
export async function updateDayFlag(routeId, flagId, patch = {}) {
  if (!routeId || !flagId) return null;
  const existing = await listDayFlags(routeId);
  const current = existing.find((f) => f.id === flagId);
  if (!current) return null;
  const updated = normalizeDayFlag({ ...current, ...patch, id: current.id });
  if (!updated) return null;

  const next = existing.map((f) => (f.id === flagId ? updated : f));
  writeMirror(routeId, next);
  try {
    const supabase = await getSupabase();
    if (supabase) {
      const write = (row) => supabase
        .from('route_day_flags')
        .update(row)
        .eq('id', flagId)
        .eq('route_id', routeId);
      let { error } = await write(toRow(updated, routeId));
      if (error && isMissingBoxholderColumn(error)) {
        ({ error } = await write(toRow(updated, routeId, { includeBoxholder: false })));
      }
      if (error) console.warn('[dayFlags] Server update failed, mirror holds it:', error.message || error);
    }
  } catch (e) {
    console.warn('[dayFlags] Server update failed, mirror holds it:', e?.message || e);
  }
  return updated;
}

// The route's history rows in the raw column shape the delete flow
// works on. A failure reads as no rows: the delete confirmation then
// counts zero days rather than blocking the delete on a read error.
async function fetchFlagHistoryRows(routeId) {
  try {
    const supabase = await getSupabase();
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('route_history')
      .select('id, date, day_flags, has_boxholder')
      .eq('route_id', routeId)
      .limit(5000);
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.warn('[dayFlags] History read for flag delete failed:', e?.message || e);
    return [];
  }
}

/** How many of the route's history days carry this flag. */
export async function countFlagDays(routeId, flagId) {
  if (!routeId || !flagId) return 0;
  const rows = await fetchFlagHistoryRows(routeId);
  return countDaysWithFlag(rows, flagId);
}

/**
 * Delete a flag for good (Dana, Dec 27, 2026), the permanent sibling
 * of Archive. The flag id comes off every history day that carries
 * it; when the flag was a boxholder kind (rollIntoBoxholder), those
 * days become normal boxholder days, otherwise they become plain
 * days. Then the definition itself is deleted, server and mirror.
 * A flag is never volume: the roll-in only flips has_boxholder.
 * Returns { daysUpdated } or null when the flag is not found.
 */
export async function deleteDayFlag(routeId, flagId, { rollIntoBoxholder = false } = {}) {
  if (!routeId || !flagId) return null;
  const existing = await listDayFlags(routeId);
  const current = existing.find((f) => f.id === flagId);
  if (!current) return null;

  writeMirror(routeId, existing.filter((f) => f.id !== flagId));

  let daysUpdated = 0;
  try {
    const supabase = await getSupabase();
    if (supabase) {
      const rows = await fetchFlagHistoryRows(routeId);
      for (const row of rows) {
        const values = stripFlagFromHistoryRow(row, flagId, rollIntoBoxholder);
        if (!values) continue;
        const { error } = await supabase
          .from('route_history')
          .update(values)
          .eq('id', row.id)
          .eq('route_id', routeId);
        if (error) {
          console.warn('[dayFlags] History day update during delete failed:', error.message || error);
        } else {
          daysUpdated += 1;
        }
      }
      const { error } = await supabase
        .from('route_day_flags')
        .delete()
        .eq('id', flagId)
        .eq('route_id', routeId);
      if (error) console.warn('[dayFlags] Server delete failed, mirror holds it:', error.message || error);
    }
  } catch (e) {
    console.warn('[dayFlags] Server delete failed, mirror holds it:', e?.message || e);
  }
  return { daysUpdated };
}

export { MAX_DAY_FLAGS_PER_ROUTE };
