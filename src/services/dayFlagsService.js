import {
  MAX_DAY_FLAGS_PER_ROUTE,
  canAddDayFlag,
  makeDayFlagId,
  normalizeDayFlag,
  normalizeDayFlags,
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

function toRow(flag, routeId) {
  return {
    id: flag.id,
    route_id: routeId,
    name: flag.name,
    usual_weekday: flag.usualWeekday,
    archived: !!flag.archived,
    updated_at: new Date().toISOString(),
  };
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
      const { data, error } = await supabase
        .from('route_day_flags')
        .select('id, route_id, name, usual_weekday, archived, created_at')
        .eq('route_id', routeId)
        .order('created_at', { ascending: true });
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
export async function createDayFlag(routeId, { name, usualWeekday = null } = {}) {
  if (!routeId) return null;
  const existing = await listDayFlags(routeId);
  if (!canAddDayFlag(existing)) return null;
  const flag = normalizeDayFlag({
    id: makeDayFlagId(),
    routeId,
    name,
    usualWeekday,
    archived: false,
    createdAt: new Date().toISOString(),
  });
  if (!flag) return null;

  const next = normalizeDayFlags([...existing, flag]);
  writeMirror(routeId, next);
  try {
    const supabase = await getSupabase();
    if (supabase) {
      const { error } = await supabase.from('route_day_flags').insert(toRow(flag, routeId));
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
      const { error } = await supabase
        .from('route_day_flags')
        .update(toRow(updated, routeId))
        .eq('id', flagId)
        .eq('route_id', routeId);
      if (error) console.warn('[dayFlags] Server update failed, mirror holds it:', error.message || error);
    }
  } catch (e) {
    console.warn('[dayFlags] Server update failed, mirror holds it:', e?.message || e);
  }
  return updated;
}

export { MAX_DAY_FLAGS_PER_ROUTE };
