/**
 * routeStats — the 3996 card and the workweek hours card (Dana,
 * Dec 17, 2026). Pure functions over this route's own logged history;
 * scripts/test-route-stats.mjs proves the math.
 *
 * Definitions, stated the same way in the UI:
 *  - A day's paid time = 722 AM office + 721 street (raw, not the
 *    assistance-normalized street time — this is time actually
 *    worked) + 744 PM office, minus the 30-minute lunch. That is the
 *    same lunch assumption Stats already used, and it makes "over 8"
 *    mean over 8 paid hours, which is what a 3996 is about. A
 *    no-lunch day will read 30 minutes low; the log does not record
 *    no-lunch reliably, so the card says the assumption out loud.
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
 *
 * Nothing here ranks carriers or scores anyone against a standard.
 * It is one route's own days, counted plainly.
 */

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

/** Paid minutes for one logged day, or null when the day is unusable. */
export function paidMinutesOfDay(day) {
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
  const paid = am722 + street721 + pm744 - LUNCH_MINUTES;
  if (paid <= 0 || paid > 16 * 60) return null;
  return paid;
}

export function hasAssistance(day) {
  return !!(day?.auxiliaryAssistance ?? day?.auxiliary_assistance) || num(day?.assistanceMinutes ?? day?.assistance_minutes) > 0;
}

/** Usable completed days, newest first. */
export function usableDays(history, today = new Date()) {
  const todayKey = dateKeyOf(today);
  return (history || [])
    .map((day) => {
      const date = parseDateKey(day?.date);
      const paid = paidMinutesOfDay(day);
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
export function overEightByWeekday(history, today = new Date(), sample = WEEKDAY_SAMPLE) {
  const days = usableDays(history, today);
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

/** Sat-Fri service week containing `today`, logged days only. */
export function workweekHours(history, today = new Date()) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  // Back up to Saturday (getDay 6), same rule as uspsConstants.
  const diff = start.getDay() === 6 ? 0 : -(start.getDay() + 1);
  start.setDate(start.getDate() + diff);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const startKey = dateKeyOf(start);
  const endKey = dateKeyOf(end);

  const days = usableDays(history, today)
    .filter((d) => d.key >= startKey && d.key <= endKey)
    .sort((a, b) => (a.key < b.key ? -1 : 1));

  let regular = 0;
  let overtime = 0;
  let penalty = 0;
  for (const d of days) {
    regular += Math.min(d.paidMinutes, PAID_DAY_MINUTES);
    overtime += Math.max(0, d.paidMinutes - PAID_DAY_MINUTES);
    penalty += Math.max(0, d.paidMinutes - PENALTY_DAY_MINUTES);
  }
  const total = regular + overtime;

  return {
    weekStart: start,
    weekEnd: end,
    startKey,
    endKey,
    daysLogged: days.length,
    days: days.map((d) => ({ key: d.key, paidMinutes: d.paidMinutes, assistance: d.assistance })),
    regularMinutes: regular,
    overtimeMinutes: overtime,
    penaltyMinutes: penalty,
    totalMinutes: total,
    minutesPast56: Math.max(0, total - WEEKLY_PENALTY_MINUTES),
    minutesTo60: WEEKLY_LIMIT_MINUTES - total,
    longestDayMinutes: days.length ? Math.max(...days.map((d) => d.paidMinutes)) : 0,
    daysPast12: days.filter((d) => d.paidMinutes > DAILY_LIMIT_MINUTES).length,
  };
}
