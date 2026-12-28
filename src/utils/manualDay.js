/**
 * manualDay: a day added by hand ("Add a missed day", checklist
 * item 60, Dec 27, 2026; Dana authorized the build the same day).
 *
 * The hole this closes: a carrier who never opened the app on a
 * day has no route_history row at all, and every pay surface
 * silently undercounts the day (the Stats fine print has always
 * disclosed it: NS-day work, leave and training not in this log
 * are not counted, so payroll can differ). The entry, from the
 * Paycheck section in Stats, creates a REAL day row and stamps
 * it in its daily_log (the same home as the noLunch mark, the
 * short-day marks, and the recovered/salvaged stamps, so no
 * migration is needed), recording what kind of day it was and
 * the hours the carrier entered.
 *
 * The stamp's terms, all settled with Dana:
 *  - Entered hours are PAID hours, what the pay stub shows, so
 *    no lunch ever comes out of a hand entry (the entry copy
 *    says so).
 *  - The day counts toward pay and paid hours everywhere pay
 *    is figured (routeStats.paidHoursMinutesOfDay reads the
 *    stamp; payEstimate prices it by kind), and toward NOTHING
 *    else: paidMinutesOfDay refuses it, and the model pool, the
 *    route averages, and the record days all gate on the stamp,
 *    so a hand day never teaches the app anything.
 *  - One entry per date. A date that already carries real app
 *    data (logged times or entered volumes, or timer rows) is
 *    refused at entry and pointed at Fix This Day instead.
 *  - A hand entry GIVES WAY: the moment the row carries logged
 *    times (the carrier used the app that day after all), the
 *    stamp stops governing and the day is an ordinary logged
 *    day everywhere. That is what isManualDay encodes: stamp
 *    present AND no logged times on the row.
 *
 * Kind pricing lives in payEstimate (the rate splits) and in
 * manualDayPaidMinutesFor below (the paid-hours figure); both
 * follow the carrier pay research (routewise-team/
 * carrier-pay-rules-2026-12-27.md: ELM 434, Articles 8 and 11).
 */

import { PAID_DAY_MINUTES } from './dayMarks.js';

export const MANUAL_DAY_KINDS = [
  { id: 'worked', label: 'Worked' },
  { id: 'annual', label: 'Annual leave' },
  { id: 'sick', label: 'Sick leave' },
  { id: 'ns', label: 'NS day worked' },
  { id: 'training', label: 'Training' },
  { id: 'holiday_off', label: 'Holiday (day off)' },
  { id: 'holiday_worked', label: 'Holiday (worked)' },
];

const KIND_IDS = new Map(MANUAL_DAY_KINDS.map((k) => [k.id, k]));

// Entered hours past a full double tour are a typo, not a day:
// the entry refuses them and the paid path ignores a stamp
// carrying them.
export const MANUAL_DAY_MAX_HOURS = 16;

const logOf = (day) => day?.dailyLog ?? day?.daily_log ?? null;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Display label for a kind id, or null when the id is not a kind. */
export function manualDayKindLabel(kind) {
  return KIND_IDS.get(kind)?.label || null;
}

/**
 * The day's hand-entry stamp, { kind, hours, addedAt }, or null
 * when the day carries no usable stamp (absent, unknown kind, or
 * hours outside the sane range). Hours are the hours the carrier
 * ENTERED: worked hours for the worked kinds, hours worked that
 * day for the leave kinds (0 when the whole day was leave), 0
 * for a holiday taken off.
 */
export function manualDayOf(day) {
  const raw = logOf(day)?.manualDay;
  if (!raw || typeof raw !== 'object') return null;
  if (!KIND_IDS.has(raw.kind)) return null;
  const hours = Number(raw.hours);
  if (!Number.isFinite(hours) || hours < 0 || hours > MANUAL_DAY_MAX_HOURS) return null;
  return { kind: raw.kind, hours, addedAt: raw.addedAt ?? null };
}

/** A new dailyLog carrying the hand-entry stamp. */
export function withManualDayStamp(dailyLog, { kind, hours, addedAtMs } = {}) {
  return {
    ...(dailyLog || {}),
    manualDay: {
      kind,
      hours: num(hours),
      addedAt: addedAtMs != null ? new Date(addedAtMs).toISOString() : new Date().toISOString(),
    },
  };
}

/**
 * True when the row carries logged times (AM office, street, or
 * PM office, either spelling). Volumes alone are not times: the
 * morning autosave writes volumes before a single minute is
 * logged, and volumes never price a day.
 */
export function dayHasLoggedTimes(day) {
  if (!day) return false;
  return (
    num(day.officeTime ?? day.office_time) > 0
    || num(day.streetTime ?? day.street_time) > 0
    || num(day.pmOfficeTime ?? day.pm_office_time) > 0
  );
}

/**
 * True when this day is governed by its hand entry: stamped,
 * and not since turned into a real logged day. Every pay and
 * learning gate reads this one predicate, so the gives-way rule
 * can never drift between surfaces.
 */
export function isManualDay(day) {
  return manualDayOf(day) != null && !dayHasLoggedTimes(day);
}

/**
 * True when the row carries real app data worth protecting from
 * a hand entry: logged times, or volumes the carrier entered in
 * the app. The entry flow refuses these dates (and dates with
 * timer rows, which the service checks separately) and points
 * at Fix This Day.
 */
export function dayHasRealData(day) {
  if (!day) return false;
  if (dayHasLoggedTimes(day)) return true;
  return (
    num(day.dps) > 0
    || num(day.flats) > 0
    || num(day.letters) > 0
    || num(day.parcels) > 0
    || num(day.sprs ?? day.spurs) > 0
  );
}

/**
 * Paid minutes for a hand entry of this kind and entered hours,
 * or null when the entry cannot count (no hours where hours are
 * the day, or hours outside the sane range). The figures are
 * PAID minutes: no lunch comes out, ever, because the carrier
 * entered paid hours.
 *  - worked / training: the entered hours, as entered.
 *  - annual / sick: the existing leave fill rule (the same one
 *    paidHoursMinutesOfDay runs for a logged leave-marked day):
 *    the day tops up to a full paid 480; entered hours are the
 *    hours WORKED that day and may be 0.
 *  - ns: the Article 8.8.B guarantee (Dana's ruling, Dec 27,
 *    2026): a called-in day off pays at least 8 hours, so an
 *    entry under 8 counts 8.
 *  - holiday (day off): holiday leave pay, 8 hours.
 *  - holiday (worked): the 8 hours of holiday leave pay plus
 *    the hours worked.
 */
export function manualDayPaidMinutesFor(kind, hours) {
  if (!KIND_IDS.has(kind)) return null;
  const h = Number(hours);
  if (!Number.isFinite(h) || h < 0 || h > MANUAL_DAY_MAX_HOURS) return null;
  const worked = Math.round(h * 60);
  switch (kind) {
    case 'worked':
    case 'training':
      return worked > 0 ? worked : null;
    case 'annual':
    case 'sick':
      return Math.max(worked, PAID_DAY_MINUTES);
    case 'ns':
      return worked > 0 ? Math.max(worked, PAID_DAY_MINUTES) : null;
    case 'holiday_off':
      return PAID_DAY_MINUTES;
    case 'holiday_worked':
      return worked > 0 ? PAID_DAY_MINUTES + worked : null;
    default:
      return null;
  }
}

/** Paid minutes for a stamped day, or null. */
export function manualDayPaidMinutes(day) {
  const stamp = manualDayOf(day);
  if (!stamp) return null;
  return manualDayPaidMinutesFor(stamp.kind, stamp.hours);
}

/**
 * True when the Article 8.8.B day-off guarantee is what sets
 * this entry's paid figure (an NS entry under 8 hours). The
 * entry form and the day displays use it to show both numbers
 * honestly: the hours worked and the 8 paid.
 */
export function nsGuaranteeApplies(kind, hours) {
  const h = Number(hours);
  return kind === 'ns' && Number.isFinite(h) && h > 0 && h < PAID_DAY_MINUTES / 60;
}
