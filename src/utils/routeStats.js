/**
 * routeStats — the 3996 card and the workweek hours card (Dana,
 * Dec 17, 2026). Pure functions over this route's own logged history;
 * scripts/test-route-stats.mjs proves the math.
 *
 * Definitions, stated the same way in the UI:
 *  - A day's paid time = 722 AM office + 721 street (raw, not the
 *    assistance-normalized street time, this is time actually
 *    worked) + 744 PM office, minus lunch under the one lunch rule
 *    the whole app uses (utils/dayMarks.js, unified Dec 25, 2026):
 *    no lunch comes out of a day at or under six hours, the route's
 *    own lunch comes out of a longer day, and a day marked No lunch
 *    taken keeps its full time. That makes "over 8" mean over 8
 *    paid hours, which is what a 3996 is about.
 *  - Usable days only: not excluded, office and street actually
 *    logged and plausible, no future rows, and today only once it
 *    is a plausible completed day (a day in progress is not a short day).
 *  - 3996 card: assistance days are left out (help received hides
 *    what the route itself demanded) and counted in the open. Last
 *    up to 10 usable days of each weekday, counts shown honestly —
 *    "9 of the last 10" only when there really are 10.
 *  - Workweek: the Sat-Fri service week the rest of the app uses
 *    (uspsConstants.getWorkweekStart, WORKWEEK_START_DAY = Saturday).
 *    There is NO pay-period anchor anywhere in the code or data, so
 *    no pay period is shown or guessed; that needs one known pay
 *    period start date from the carrier. Regular = first 8 paid
 *    hours of each logged day, overtime = the rest, penalty time =
 *    the part past 10 paid hours in a day (weekly past-56 is flagged
 *    as standing, not folded in, because daily and weekly penalty
 *    overlap in payroll and this log cannot settle that). Logged
 *    days on THIS route only: NS-day work, other routes, leave and
 *    training are not in this log, so payroll can differ. The card
 *    says so.
 *  - Two-sided split (Dec 25, 2026): the workweek summary also
 *    carries routePaidMinutes (own route) beside offRouteMinutes
 *    (helping, recorded 732/736). Both are paid, both are in the
 *    total, and the two always sum to it; the cards show them as
 *    separate lines so a carrier can see help given apart from
 *    their own route, the mirror of assistance received.
 *
 * Nothing here ranks carriers or scores anyone against a standard.
 * It is one route's own days, counted plainly.
 */

import { lunchDeduction, isNoLunch } from './dayMarks.js';

// Default lunch length when a caller does not pass the route's own
// (routes.lunch_duration). Kept exported: paidCrossings still reads
// it for the live-day clock, which is a different mechanism.
export const LUNCH_MINUTES = 30;
export const PAID_DAY_MINUTES = 8 * 60;
export const PENALTY_DAY_MINUTES = 10 * 60;
export const WEEKLY_PENALTY_MINUTES = 56 * 60;
export const WEEKLY_LIMIT_MINUTES = 60 * 60;
export const DAILY_LIMIT_MINUTES = 12 * 60;
export const WEEKDAY_SAMPLE = 10;

const DAY_NAMES = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

// "2026-12-17" -> local Date at noon. Never new Date(str): that parses
// as UTC midnight and can shift the weekday in Central time.
export function parseDateKey(key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

export function dateKeyOf(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function num(v) {
  return Number(v) || 0;
}

/**
 * Paid minutes for one logged day, or null when the day is unusable.
 * Lunch comes out through the one rule (utils/dayMarks.js): the
 * floor test uses the day's gross (722 + raw 721 + 744), at or under
 * six hours nothing comes out, over six hours the route's lunch
 * comes out once, and the day's No lunch taken mark cancels it. The
 * day's operation codes are never read here, so a BRK_LUNCH timer
 * row cannot take lunch out a second time.
 */
export function paidMinutesOfDay(day, lunchMinutes = LUNCH_MINUTES) {
  if (!day || day.excludeFromAverages || day.exclude_from_averages) return null;
  const am722 = num(day.officeTime ?? day.office_time);
  // Raw street on purpose: streetTimeNormalized adjusts for
  // assistance, which is right for predictions and wrong for hours
  // actually worked.
  const street721 = num(day.streetTime ?? day.street_time);
  const pm744 = num(day.pmOfficeTime ?? day.pm_office_time);
  if (am722 <= 0 || am722 > 240) return null;
  if (street721 < 120 || street721 > 840) return null;
  if (pm744 < 0 || pm744 > 180) return null;
  const gross = am722 + street721 + pm744;
  const paid = gross - lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch: isNoLunch(day) });
  if (paid <= 0 || paid > 16 * 60) return null;
  return paid;
}

export function hasAssistance(day) {
  return !!(day?.auxiliaryAssistance ?? day?.auxiliary_assistance) || num(day?.assistanceMinutes ?? day?.assistance_minutes) > 0;
}

/**
 * Best Performance (Stats): the fastest raw street day, but never a
 * day with assistance received (Dana, Dec 25, 2026). A help day's low
 * street time is partly the helper's work, not the carrier's own
 * performance: Dec 2, 2026 "won" at 143 street minutes because 300
 * minutes of the route had been handed off. Assistance days are
 * skipped entirely, the same markers hasAssistance reads. Returns
 * null when no clean day exists; the Stats card then does not render.
 */
export function bestPerformanceDay(days) {
  const eligible = (days || []).filter((day) => day && !hasAssistance(day));
  if (!eligible.length) return null;
  return eligible.reduce((best, day) => {
    const streetTime = day.streetTime || day.street_time || 999999;
    const bestTime = best.streetTime || best.street_time || 999999;
    return streetTime < bestTime ? day : best;
  }, eligible[0]);
}

/** Usable completed days, newest first. */
export function usableDays(history, today = new Date(), lunchMinutes = LUNCH_MINUTES) {
  const todayKey = dateKeyOf(today);
  return (history || [])
    .map((day) => {
      const date = parseDateKey(day?.date);
      const paid = paidMinutesOfDay(day, lunchMinutes);
      if (!date || paid == null) return null;
      // Future rows are out. Today counts only if it is already a
      // plausible completed day (the filters above): a day in
      // progress has no finished street time logged.
      if (dateKeyOf(date) > todayKey) return null;
      return { day, date, key: dateKeyOf(date), paidMinutes: paid, assistance: hasAssistance(day) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.key < b.key ? 1 : -1));
}

/**
 * How often this route goes over 8 paid hours, by weekday.
 * Returns rows for weekdays that have at least one usable day,
 * Monday-first (the carrier's week as lived, Sunday last if present).
 */
export function overEightByWeekday(history, today = new Date(), sample = WEEKDAY_SAMPLE, lunchMinutes = LUNCH_MINUTES) {
  const days = usableDays(history, today, lunchMinutes);
  const assistanceLeftOut = days.filter((d) => d.assistance).length;
  const own = days.filter((d) => !d.assistance);

  const rows = [];
  for (const weekday of [1, 2, 3, 4, 5, 6, 0]) {
    const recent = own.filter((d) => d.date.getDay() === weekday).slice(0, sample);
    if (!recent.length) continue;
    const over = recent.filter((d) => d.paidMinutes > PAID_DAY_MINUTES);
    rows.push({
      weekday,
      label: DAY_NAMES[weekday],
      days: recent.length,
      overDays: over.length,
      // Average overage ON the days that went over — the 3996 number.
      avgMinutesOver: over.length
        ? Math.round(over.reduce((s, d) => s + (d.paidMinutes - PAID_DAY_MINUTES), 0) / over.length)
        : 0,
      avgPaidMinutes: Math.round(recent.reduce((s, d) => s + d.paidMinutes, 0) / recent.length),
    });
  }

  const recentAll = own.slice(0, 30);
  const overAll = recentAll.filter((d) => d.paidMinutes > PAID_DAY_MINUTES);
  return {
    rows,
    assistanceLeftOut,
    sample,
    last30: {
      days: recentAll.length,
      overDays: overAll.length,
      avgMinutesOver: overAll.length
        ? Math.round(overAll.reduce((s, d) => s + (d.paidMinutes - PAID_DAY_MINUTES), 0) / overAll.length)
        : 0,
    },
  };
}

function serviceWeekStart(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const diff = start.getDay() === 6 ? 0 : -(start.getDay() + 1);
  start.setDate(start.getDate() + diff);
  return start;
}

function offRouteMinutesFor(offRouteMap, key) {
  const v = offRouteMap?.[key];
  const minutes = Number(typeof v === 'number' ? v : v?.minutes);
  return Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0;
}

function summarizeWorkweek(usable, start, offRouteMap = {}) {
  const end = new Date(start); end.setDate(end.getDate() + 6);
  const startKey = dateKeyOf(start), endKey = dateKeyOf(end);
  // Paid route time is the existing 722 + raw 721 + 744 - lunch.
  // Recorded 732/736 is then ADDED here, for hours worked only: he
  // worked the helper/collections time, but it is never street time
  // and this function never feeds a prediction or street average.
  const days = usable.filter((d) => d.key >= startKey && d.key <= endKey)
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((d) => {
      const offRouteMinutes = offRouteMinutesFor(offRouteMap, d.key);
      return { ...d, routePaidMinutes: d.paidMinutes, offRouteMinutes, paidMinutes: d.paidMinutes + offRouteMinutes };
    });
  let regular = 0, overtime = 0, penalty = 0;
  for (const d of days) {
    regular += Math.min(d.paidMinutes, PAID_DAY_MINUTES);
    overtime += Math.max(0, d.paidMinutes - PAID_DAY_MINUTES);
    penalty += Math.max(0, d.paidMinutes - PENALTY_DAY_MINUTES);
  }
  const total = regular + overtime;
  return {
    weekStart: start, weekEnd: end, startKey, endKey,
    daysLogged: days.length,
    days: days.map((d) => ({ key: d.key, paidMinutes: d.paidMinutes, routePaidMinutes: d.routePaidMinutes, offRouteMinutes: d.offRouteMinutes, assistance: d.assistance })),
    regularMinutes: regular, overtimeMinutes: overtime, penaltyMinutes: penalty,
    // The two-sided split (Dana, Dec 25, 2026): own-route paid time
    // and helping time (recorded 732/736), shown as two lines under
    // the total. routePaidMinutes + offRouteMinutes === totalMinutes
    // by construction: the lunch rule already ran inside each day's
    // own-route paid minutes, so the whole deduction sits on the
    // own-route line and the helping line is the recorded time as-is.
    routePaidMinutes: days.reduce((sum, d) => sum + d.routePaidMinutes, 0),
    offRouteMinutes: days.reduce((sum, d) => sum + d.offRouteMinutes, 0),
    totalMinutes: total,
    minutesPast56: Math.max(0, total - WEEKLY_PENALTY_MINUTES),
    minutesTo60: WEEKLY_LIMIT_MINUTES - total,
    longestDayMinutes: days.length ? Math.max(...days.map((d) => d.paidMinutes)) : 0,
    daysPast12: days.filter((d) => d.paidMinutes > DAILY_LIMIT_MINUTES).length,
  };
}

/** Sat-Fri service week containing `today`, logged days only. */
export function workweekHours(history, today = new Date(), offRouteMap = {}, lunchMinutes = LUNCH_MINUTES) {
  return summarizeWorkweek(usableDays(history, today, lunchMinutes), serviceWeekStart(today), offRouteMap);
}

/** Current Sat-Fri week first, then earlier service weeks. */
export function recentWorkweeks(history, today = new Date(), count = 10, offRouteMap = {}, lunchMinutes = LUNCH_MINUTES) {
  const usable = usableDays(history, today, lunchMinutes);
  const current = serviceWeekStart(today);
  return Array.from({ length: Math.max(1, count) }, (_, i) => {
    const start = new Date(current); start.setDate(start.getDate() - i * 7);
    return { ...summarizeWorkweek(usable, start, offRouteMap), isCurrent: i === 0 };
  });
}
