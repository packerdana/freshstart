/**
 * stuckFlags — pure helpers for the "I'm stuck, keep going" escape hatch
 * (Dana, Dec 19, 2026: stuck on a screen, a field he expected was not
 * there, and he nearly lost the whole day's record).
 *
 * A stuck flag is a marker on the day, not a time entry: it records WHEN
 * he got stuck, on WHICH screen, and at WHICH step, so the spot can be
 * found in History afterwards and fixed. It never carries minutes and
 * never feeds predictions or averages.
 *
 * Storage mirrors how breaks reach History: a best-effort operation_codes
 * row (code STUCK, 0 minutes, detail in metadata) written by
 * stuckFlagService, plus a device-local mirror here so a flag recorded
 * with no signal still shows on this phone's History. The mirror follows
 * the app's device-only localStorage pattern (see utils/displayPrefs.js).
 */

export const STUCK_CODE = 'STUCK';
export const STUCK_CODE_NAME = 'Stuck — kept going';

const MIRROR_KEY = 'rw-stuck-flags';
const MIRROR_ROUTELESS = '_no_route';

export function makeStuckFlagId(nowMs = Date.now()) {
  return `${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseMetadata(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Normalize one operation_codes STUCK row into a flag, or null.
 *  Callers query code = STUCK, so the row's code is not re-checked. */
export function stuckFlagFromOpCode(row) {
  if (!row) return null;
  const meta = parseMetadata(row.metadata);
  if (meta.kind && meta.kind !== 'stuck_flag') return null;
  const at = row.start_time || meta.at || null;
  if (!row.date || !at) return null;
  const sessionTail = String(row.session_id || '').startsWith('stuck_')
    ? String(row.session_id).slice('stuck_'.length)
    : null;
  return {
    id: meta.id || sessionTail || `srv-${row.date}-${at}`,
    date: row.date,
    at,
    screen: meta.screen || 'unknown',
    screenLabel: meta.screen_label || meta.screen || 'Unknown screen',
    step: meta.step || null,
    waypointId: meta.waypoint_id || null,
    synced: true,
  };
}

/** Normalize a device-mirror entry into a flag, or null. */
export function stuckFlagFromMirror(entry) {
  if (!entry || !entry.date || !entry.at) return null;
  return {
    id: entry.id || `local-${entry.date}-${entry.at}`,
    date: entry.date,
    at: entry.at,
    screen: entry.screen || 'unknown',
    screenLabel: entry.screenLabel || entry.screen || 'Unknown screen',
    step: entry.step || null,
    waypointId: entry.waypointId || null,
    synced: !!entry.synced,
  };
}

/**
 * Merge server flags with the device mirror. The mirror copy of a flag
 * the server also has is dropped (same id), so a flag never shows twice;
 * a mirror-only flag is one whose server write failed or never ran.
 */
export function mergeStuckFlags(serverFlags, localFlags) {
  const byId = new Map();
  for (const f of localFlags || []) if (f) byId.set(f.id, f);
  for (const f of serverFlags || []) if (f) byId.set(f.id, f);
  return [...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export function stuckFlagsByDate(flags) {
  const map = new Map();
  for (const f of flags || []) {
    if (!map.has(f.date)) map.set(f.date, []);
    map.get(f.date).push(f);
  }
  return map;
}

function readMirrorAll() {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function readLocalStuckFlags(routeId) {
  const all = readMirrorAll();
  const list = all[routeId || MIRROR_ROUTELESS] || [];
  return (Array.isArray(list) ? list : []).map(stuckFlagFromMirror).filter(Boolean);
}

export function writeLocalStuckFlag(routeId, flag) {
  if (!flag) return;
  try {
    const all = readMirrorAll();
    const key = routeId || MIRROR_ROUTELESS;
    const list = Array.isArray(all[key]) ? all[key] : [];
    const idx = list.findIndex((f) => f && f.id === flag.id);
    if (idx >= 0) list[idx] = { ...list[idx], ...flag };
    else list.push(flag);
    all[key] = list;
    localStorage.setItem(MIRROR_KEY, JSON.stringify(all));
  } catch {
    // Mirror is a fallback only; the server row is the record of truth.
  }
}
