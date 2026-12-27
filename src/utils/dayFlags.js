// Day flags (TEST BUILD — branch: per-route-model-test)
//
// A day flag is a carrier-named marker on a day: a recurring extra load
// that plain volume does not capture (Onalaska's weekly newspaper, ADVO
// days, whatever that office throws at them). The carrier checks it off
// in the morning next to the boxholder, and the per-route model learns
// what a flagged day costs in street time — the same flagged-vs-unflagged
// comparison it already makes for the boxholder. A flag is a pure day
// marker, NEVER added volume: no footage, no piece count.
//
// This module is the pure, dependency-free half (normalizing, the cap,
// weekday hints) so it can be unit-tested in Node. Storage lives in
// services/dayFlagsService.js.

import { effectiveBoxholderCount } from './boxholderCounts.js';

// Morning screen space is the hard limit, and every flag needs its own
// stack of flagged days before it means anything. Four covers every
// real case we have heard (design proposal, Dec 22, 2026).
export const MAX_DAY_FLAGS_PER_ROUTE = 4;

// One checkbox row on Today has to hold the name on one line.
export const DAY_FLAG_NAME_MAX = 25;

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function makeDayFlagId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch {}
  return `flag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Normalize one flag definition, wherever it came from (the Supabase
 * table, the device mirror, a form). Returns null for anything that is
 * not a usable flag. The history follows the flag's id, not its name,
 * so renaming never orphans past days.
 */
export function normalizeDayFlag(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id != null ? String(raw.id) : '';
  const name = String(raw.name || '').trim().slice(0, DAY_FLAG_NAME_MAX);
  if (!id || !name) return null;
  const wd = raw.usualWeekday ?? raw.usual_weekday;
  const usualWeekday = Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : null;
  // The boxholder answer, asked once at creation (Dec 27, 2026):
  // true = this flag IS a boxholder kind of flag, false = it is not,
  // null = never answered (every flag from before the question
  // existed). Anything that is not a real boolean reads as null.
  const bh = raw.isBoxholder ?? raw.is_boxholder;
  const isBoxholder = bh === true ? true : bh === false ? false : null;
  return {
    id,
    routeId: raw.routeId ?? raw.route_id ?? null,
    name,
    usualWeekday,
    isBoxholder,
    archived: !!(raw.archived ?? false),
    createdAt: raw.createdAt ?? raw.created_at ?? null,
  };
}

/** True only for a flag whose carrier answered yes, it is a boxholder. */
export function flagIsBoxholderKind(flag) {
  return !!flag && flag.isBoxholder === true;
}

/**
 * One Today check-off, figured purely so it can be unit-tested: the
 * flag joins or leaves the day's flag list, and checking a
 * boxholder-kind flag also checks the day's boxholder, so the second
 * check cannot be missed. The auto-check is a default, not a lock:
 * unchecking the flag never drags the boxholder with it, and the
 * carrier can still uncheck the boxholder by hand afterward.
 */
export function applyFlagToggle(current, flag, checked) {
  if (!flag || !flag.id) {
    return {
      dayFlags: Array.isArray(current?.dayFlags) ? [...current.dayFlags] : [],
      hasBoxholder: !!current?.hasBoxholder,
      boxholderCount: current?.boxholderCount ?? null,
    };
  }
  const cur = Array.isArray(current?.dayFlags) ? current.dayFlags : [];
  const dayFlags = checked
    ? [...new Set([...cur, flag.id])]
    : cur.filter((id) => id !== flag.id);
  const hasBoxholder = checked && flagIsBoxholderKind(flag) ? true : !!current?.hasBoxholder;
  // Boxholder count floor (Dec 27, 2026, item 59): the auto-check
  // may only RAISE the day's street boxholder count to at least
  // one. A count the carrier set higher (a two-boxholder day) is
  // theirs; checking or unchecking a flag never brings it down.
  let boxholderCount = current?.boxholderCount ?? null;
  if (checked && flagIsBoxholderKind(flag)) {
    boxholderCount = Math.max(
      effectiveBoxholderCount(current?.boxholderCount, current?.hasBoxholder),
      1
    );
  }
  return { dayFlags, hasBoxholder, boxholderCount };
}

/** How many history rows (raw route_history shape) carry a flag. */
export function countDaysWithFlag(rows, flagId) {
  return (rows || []).filter(
    (r) => r && Array.isArray(r.day_flags) && r.day_flags.includes(flagId)
  ).length;
}

/**
 * The delete roll-in, figured on one raw route_history row: the flag
 * id comes off the day, and when the flag was a boxholder kind, the
 * day becomes a normal boxholder day. Returns the column values to
 * write, or null when the row does not carry the flag.
 */
export function stripFlagFromHistoryRow(row, flagId, rollIntoBoxholder) {
  if (!row || !Array.isArray(row.day_flags) || !row.day_flags.includes(flagId)) return null;
  return {
    day_flags: row.day_flags.filter((id) => id !== flagId),
    has_boxholder: rollIntoBoxholder ? true : !!row.has_boxholder,
  };
}

export function normalizeDayFlags(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const flag = normalizeDayFlag(raw);
    if (!flag || seen.has(flag.id)) continue;
    seen.add(flag.id);
    out.push(flag);
  }
  // Stable order: creation order, so the Today checkbox list does not
  // reshuffle between mornings.
  out.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.name.localeCompare(b.name));
  return out;
}

export function activeDayFlags(flags) {
  return (flags || []).filter((f) => f && !f.archived);
}

// The cap counts flags the carrier can still check off; an archived
// flag that stopped happening does not eat a slot.
export function canAddDayFlag(flags) {
  return activeDayFlags(flags).length < MAX_DAY_FLAGS_PER_ROUTE;
}

/** Weekday (0=Sun..6=Sat) of a local YYYY-MM-DD date string. */
export function weekdayOfDateStr(dateStr) {
  const p = String(dateStr || '').split('-');
  if (p.length !== 3) return null;
  const dt = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  return isNaN(dt) ? null : dt.getDay();
}

/** "Usually today" hint: the flag's usual weekday is this date's weekday. */
export function isUsuallyOn(flag, dateStr) {
  if (!flag || flag.usualWeekday == null) return false;
  return weekdayOfDateStr(dateStr) === flag.usualWeekday;
}
