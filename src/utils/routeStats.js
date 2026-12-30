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
 *    paid hours, which is what a 3996 is about. The six-hour floor
 *    test reads the day's gross from the one shared definition
 *    (grossDayMinutes, unified Dec 26, 2026): the whole worked day,
 *    recorded helping (732/736) included, so a day that crosses six
 *    hours only with helping counted has lunch out here exactly as
 *    it does in History. The deduction itself still lands on the
 *    own-route minutes; helping shows as its own line, recorded
 *    as-is, in the workweek split below.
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
 *  - Short-day pay (Dec 27, 2026): the workweek totals (workweek
 *    card, Hours by week) run on a paid-specific computation,
 *    paidHoursMinutesOfDay below, NOT on paidMinutesOfDay. A day
 *    carrying a short-day mark (utils/dayMarks.js) is paid by
 *    Dana's rule: annual or sick leave fills the day to a full
 *    paid 480 (the leave is paid), LWOP and left early count the
 *    hours worked only. Unmarked days are paidMinutesOfDay
 *    exactly, guards and all. The fill is a pay figure only: the
 *    3996 card above the workweek card keeps the shared
 *    computation, because its per-weekday figures are averages
 *    and no average may ever see a filled day.
 *  - Recovered days (Dec 27, 2026): a day whose End Tour was
 *    forgotten and later closed from evidence (utils/recoveredDay.js)
 *    counts its net worked minutes in the same paid totals, per
 *    Dana's ruling that pay counts a recovered day in full while
 *    averages never see it. paidMinutesOfDay and usableDays keep
 *    it out, so the 3996 card, the model, and every learning
 *    input never see the reconstructed finish.
 *  - Salvaged days (Dec 27, 2026): a forgotten day the carrier
 *    could not close at all, saved for its finished parts only
 *    (office time, volumes, completed stops) with the street
 *    time dropped and a salvaged stamp in its daily_log. Pay
 *    counts the finished parts (office plus ended PM, closed
 *    helping riding the caller's map as on any day) and never a
 *    street minute and never a fill: the carrier really cased
 *    that mail, and filling the street would invent hours
 *    nobody knows. The day is NOT excluded from averages (the
 *    stamp carries the meaning, not the flag, so the office
 *    pair selector and the waypoint sampler still learn from
 *    it), but paidMinutesOfDay and usableDays reject it on the
 *    missing street time alone, so no street average, model
 *    input, or 3996 figure ever sees it. If the day is later
 *    excluded for another cause, the paid path honors that
 *    exclusion like any other day's.
 *  - Hand-added days (Dec 27, 2026, checklist item 60): a day
 *    the carrier typed in from the Paycheck section because the
 *    app was never opened that day, stamped in its daily_log
 *    (utils/manualDay.js). Pay counts it in full at the stamp's
 *    own paid-hours figure (entered hours are paid hours; the
 *    leave fill, the NS-day 8-hour guarantee, and the holiday
 *    leave pay are all in the stamp's arithmetic), and
 *    paidMinutesOfDay refuses it outright, so it reaches no
 *    average, model input, or worked-minutes figure. If the row
 *    later gains logged times the stamp gives way and the day
 *    is an ordinary logged day.
 *
 *  - Clock anchor (Dec 29, 2026, build .95): an ordinary
 *    completed day that recorded both ends of its clock (the
 *    morning capture's frozen start time and the saved actual
 *    clock-out, read by the one reader in utils/dayMarks.js) is
 *    paid on the span between them, lunch out by the same
 *    figure the piece path deducts -- the anchor build .94 put
 *    under the Daily Timeline total, moved into the paid base
 *    so pay and the timeline read the same day the same way.
 *    Dana verified the result live against his Virtual
 *    Timecard: the post office's BT/ET/Work figures for Dec 28
 *    and 29, 2026 (7:30-18:25 = 10:25; 7:30-16:24 = 8:24)
 *    match the anchored totals to the minute, where the piece
 *    sum read 13 and 22 minutes short and the stored overtime
 *    read 133 and 2 against the post office's 145 and 24 past
 *    eight. The piece sum remains the fallback for a day
 *    missing either end of the clock (Dana's Dec 26, 2026,
 *    whose morning capture is the old shape with no inputs
 *    object: the 7:15 begin he entered that morning, the one
 *    the post office's BT 07.25 confirms, was never carried
 *    into the saved record by that version, so the day has no
 *    stored begin to anchor on and keeps its piece figures
 *    exactly), and the special rulings
 *    above keep their own figures: the leave fill, recovered,
 *    salvaged, and hand-added branches in
 *    paidHoursMinutesOfDay never reach the anchor, because
 *    their minutes are set by their rulings, not by a sum.
 *
 * Nothing here ranks carriers or scores anyone against a standard.
 * It is one route's own days, counted plainly.
 */

import { lunchDeduction, isNoLunch, grossDayMinutes, shortDayReasonOf, markExcludesFromAverages, clockAnchoredTotal, clockEndsOfDay } from './dayMarks.js';
import { isRecoveredDay, isSalvagedDay, RECOVERED_EXCLUSION_REASON } from './recoveredDay.js';
import { isManualDay, manualDayPaidMinutes } from './manualDay.js';
import { isBeforeRouteChange } from './routeChange.js';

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
 * floor test uses the day's gross (the shared grossDayMinutes: the
 * whole worked day, this day's recorded helping minutes included),
 * at or under six hours nothing comes out, over six hours the
 * route's lunch comes out once, and the day's No lunch taken mark
 * cancels it. Helping minutes reach this function as a number
 * because route_history rows do not carry them; callers who hold
 * the off-route map pass the day's recorded 732/736 minutes in.
 * They count toward the floor because lunch came out of the whole
 * day (Dana, Dec 26, 2026), but the deduction itself comes out of
 * the own-route minutes: the workweek split shows helping as its
 * own line at its recorded length and adds it back on top. The
 * day's operation codes are never read here, so a BRK_LUNCH timer
 * row cannot take lunch out a second time.
 *
 * Since build .95 the figure itself answers to the clock when
 * the day recorded both ends of it (the header note has the
 * ruling): the span between the frozen begin and the saved
 * clock-out, lunch out by the deduction above, helping taken
 * back off so the caller's own-line add-back still sums to the
 * day. The piece figure below is the fallback, kept for every
 * day missing an end of the clock.
 */
export function paidMinutesOfDay(day, lunchMinutes = LUNCH_MINUTES, helpingMinutes = 0) {
  if (!day) return null;
  // A day added by hand (utils/manualDay.js) has no worked
  // minutes to learn from: it counts in pay only, through
  // paidHoursMinutesOfDay below, and never here, so no average,
  // usable-day pool, or 3996-style worked figure ever sees it.
  if (isManualDay(day)) return null;
  if (day.excludeFromAverages || day.exclude_from_averages) return null;
  const am722 = num(day.officeTime ?? day.office_time);
  // Raw street on purpose: streetTimeNormalized adjusts for
  // assistance, which is right for predictions and wrong for hours
  // actually worked.
  const street721 = num(day.streetTime ?? day.street_time);
  const pm744 = num(day.pmOfficeTime ?? day.pm_office_time);
  if (am722 <= 0 || am722 > 240) return null;
  if (street721 < 120 || street721 > 840) return null;
  if (pm744 < 0 || pm744 > 180) return null;
  const own = am722 + street721 + pm744;
  const help = Math.max(0, num(helpingMinutes));
  const gross = grossDayMinutes({ '722': am722, '721': street721, '744': pm744, '736': help });
  const deduction = lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch: isNoLunch(day) });
  // The clock anchor (build .95, see the header note): when the
  // day recorded both ends of its clock, the paid figure is the
  // span between them, lunch out by the figure just computed --
  // the same anchor the Daily Timeline total runs on (build
  // .94), so the two read the same day the same way. The span
  // covers the whole day, the carrier's helping time included,
  // so the helping minutes come off the anchored total here:
  // the deduction lands on the own-route minutes in the piece
  // path, and callers add helping back as its own line (the
  // two-sided split in summarizeWorkweek), so the split still
  // sums to the day's paid total. A day missing either end of
  // the clock keeps the piece figure exactly as before. The
  // plausibility guards above keep their job either way: the
  // anchor replaces a usable day's arithmetic, never a day's
  // inclusion, so no average or pool gains or loses a day.
  const { beginTime, clockOutTime } = clockEndsOfDay(day);
  const anchored = clockAnchoredTotal({ beginTime, clockOutTime, lunchMinutes: deduction });
  const paid = anchored != null ? anchored - help : own - deduction;
  if (paid <= 0 || paid > 16 * 60) return null;
  return paid;
}

/**
 * Paid minutes for the paid-hours totals only (the workweek card
 * and Hours by week), under Dana's short-day pay rule (Dec 27,
 * 2026). Net worked minutes are figured exactly as in
 * paidMinutesOfDay (the one lunch rule on the unified gross), but a
 * day carrying a short-day mark (daily_log.shortDayReason,
 * utils/dayMarks.js) is not thrown away for being short, and it is
 * paid by its mark:
 *  - annual leave or sick leave: the rest of the eight was filled
 *    with PAID leave, so the day counts a full paid 480, net worked
 *    minutes plus a leave fill up to 480. A day already at or over
 *    480 net gets no fill and counts as it does everywhere else.
 *  - LWOP: unpaid, so the day counts its worked minutes only.
 *  - left early, no leave type: worked minutes only. No paid leave
 *    was claimed; that mark's job is keeping the day in the
 *    averages, not filling its pay.
 * An UNMARKED day is paidMinutesOfDay exactly: the guards keep
 * their job for unexplained days that look like forgotten timers.
 * Since build .95 that also means an unmarked day inherits the
 * clock anchor through paidMinutesOfDay; the marked, recovered,
 * salvaged, and hand-added branches below and above are the
 * rulings that keep their own figures instead.
 *
 * The rescue is narrow. It lifts only (a) the under-120-minutes
 * street guard, and (b) the averages exclusion when that exclusion
 * is the leave mark's own doing: applyShortDayMark sets
 * exclude_from_averages with the mark itself as the reason, so a
 * day whose exclusion_reason names any other cause stays out, and
 * so does a left-early day under an unrelated exclusion. The
 * implausibility guards stay in force for marked days too: office
 * over 240, street over 840, PM office over 180. One guard does
 * NOT apply to a marked day: office logged. A leave day can
 * honestly carry no 722 (Dana's Dec 14, 2026: sick, street and
 * PM office only), and the mark explains the day, so a missing
 * office figure no longer voids it; a marked day with no worked
 * minutes at all still counts nothing, on the net check.
 * (Corrected Dec 27, 2026, when the pay alignment build pinned
 * that real day through this function.)
 *
 * The fill is a PAY figure only. This function feeds the workweek
 * totals and, since the Dec 27, 2026 follow-up Dana approved, the
 * 3996 card (overEightByWeekday), which counts paid days and
 * minutes past eight. paidMinutesOfDay and usableDays are
 * untouched, so the model, every learning input, and the shared
 * averages keep seeing actual worked minutes, and a leave-marked
 * day keeps its exclude_from_averages behavior there.
 *
 * A RECOVERED day (Dec 27, 2026: End Tour forgotten, the day
 * closed the next morning from the app's best evidence and
 * stamped recovered in its daily_log) rides the same rescue for
 * the same reason. Dana's ruling in the approved proposal: pay
 * counts in full, averages never see it. So the paid path counts
 * the day's net worked minutes (no fill; a recovered day is a
 * full worked day, not a short one) whenever the day's exclusion
 * is the recovered stamp's own doing: exclusion_reason
 * "recovered", or no reason carried, where the stamp in the log
 * is the attribution, the same reading the leave marks get. An
 * exclusion_reason naming any other cause keeps the day out.
 * The implausibility guards stay in force; the under-120 street
 * guard lifts, because a carrier who confirms a near-zero close
 * for an accidental 721 tap has explained the short street time
 * the same way a mark explains a short day.
 *
 * A SALVAGED day (Dec 27, 2026: End Tour forgotten and the
 * finish unknowable, the day saved for its finished parts with
 * the street time dropped; utils/recoveredDay.js) gets its own
 * branch above the recovered one: office plus ended PM, the
 * lunch rule on the street-less gross, no street minutes and
 * no fill. See the header note for the full ruling.
 */
export function paidHoursMinutesOfDay(day, lunchMinutes = LUNCH_MINUTES, helpingMinutes = 0) {
  if (isSalvagedDay(day)) {
    // Salvaged (Dec 27, 2026): finished parts only. The stamp
    // never sets exclude_from_averages, so an exclusion flag on
    // a salvaged day is a later decision by someone else, and
    // the paid path honors it the way paidMinutesOfDay honors
    // any excluded day. Street time is not read at all: not
    // counted, and not allowed to disqualify the day either.
    // The implausibility guards on the parts that ARE claimed
    // stay in force. Lunch runs on the street-less gross (the
    // one rule, utils/dayMarks.js); an office-only gross sits
    // under the six-hour floor in practice, so it takes nothing.
    if (day?.excludeFromAverages || day?.exclude_from_averages) return null;
    const am722 = num(day.officeTime ?? day.office_time);
    const pm744 = num(day.pmOfficeTime ?? day.pm_office_time);
    if (am722 > 240) return null;
    if (pm744 < 0 || pm744 > 180) return null;
    const own = am722 + pm744;
    const help = Math.max(0, num(helpingMinutes));
    const gross = grossDayMinutes({ '722': am722, '744': pm744, '736': help });
    const net = own - lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch: isNoLunch(day) });
    if (net <= 0 || net > 16 * 60) return null;
    return net;
  }
  if (isManualDay(day)) {
    // Added by hand (Dec 27, 2026, checklist item 60): the day
    // exists only because the carrier typed it, so its paid
    // figure is the stamp's own arithmetic (utils/manualDay.js):
    // entered hours are PAID hours, no lunch ever comes out,
    // leave kinds fill to 480 under the same rule a logged
    // leave-marked day gets, an NS day floors at the Article
    // 8.8.B guarantee of 8 paid hours, and the holiday kinds
    // carry their leave pay. An exclusion flag set later by
    // someone else keeps the day out, the way the salvaged
    // branch above honors it. A stamp whose hours cannot count
    // (none entered where hours are the day) counts nothing.
    if (day?.excludeFromAverages || day?.exclude_from_averages) return null;
    return manualDayPaidMinutes(day);
  }
  if (isRecoveredDay(day)) {
    if (day?.excludeFromAverages || day?.exclude_from_averages) {
      const reason = day?.exclusionReason ?? day?.exclusion_reason ?? null;
      if (reason && reason !== RECOVERED_EXCLUSION_REASON) return null;
    }
    const am722 = num(day.officeTime ?? day.office_time);
    const street721 = num(day.streetTime ?? day.street_time);
    const pm744 = num(day.pmOfficeTime ?? day.pm_office_time);
    if (am722 <= 0 || am722 > 240) return null;
    if (street721 > 840) return null;
    if (pm744 < 0 || pm744 > 180) return null;
    const own = am722 + street721 + pm744;
    const help = Math.max(0, num(helpingMinutes));
    const gross = grossDayMinutes({ '722': am722, '721': street721, '744': pm744, '736': help });
    const net = own - lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch: isNoLunch(day) });
    if (net <= 0 || net > 16 * 60) return null;
    return net;
  }
  const mark = shortDayReasonOf(day);
  if (!mark) return paidMinutesOfDay(day, lunchMinutes, helpingMinutes);
  if (day?.excludeFromAverages || day?.exclude_from_averages) {
    if (!markExcludesFromAverages(mark)) return null;
    const reason = day?.exclusionReason ?? day?.exclusion_reason ?? null;
    if (reason && reason !== mark) return null;
  }
  const am722 = num(day.officeTime ?? day.office_time);
  const street721 = num(day.streetTime ?? day.street_time);
  const pm744 = num(day.pmOfficeTime ?? day.pm_office_time);
  // No "office must be logged" guard on a marked day (corrected
  // Dec 27, 2026, the pay alignment build): the mark itself is
  // the carrier's explanation of the day, and a leave day can
  // honestly have no 722 on it. Dana's Mon Dec 14, 2026 is the
  // real case: marked sick, street 232 + PM office 2, office_time
  // never logged, and the day must still fill to a paid 480. The
  // old guard read that day as a broken row and paid it nothing,
  // on every surface that runs this function. The guards that
  // stay are the implausible ones (office over 240, street over
  // 840, PM office over 180) and the net check below: a marked
  // day with no worked minutes at all still counts nothing.
  if (am722 > 240) return null;
  if (street721 > 840) return null;
  if (pm744 < 0 || pm744 > 180) return null;
  const own = am722 + street721 + pm744;
  const help = Math.max(0, num(helpingMinutes));
  const gross = grossDayMinutes({ '722': am722, '721': street721, '744': pm744, '736': help });
  const net = own - lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch: isNoLunch(day) });
  if (net <= 0 || net > 16 * 60) return null;
  if (mark === 'annual_leave' || mark === 'sick') return Math.max(net, PAID_DAY_MINUTES);
  return net;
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
export function bestPerformanceDay(days, opts = {}) {
  // A day with no recorded street time (a salvaged day, whose
  // street was dropped because nobody knows when it ended) is
  // never eligible: it has no street performance to be best at.
  // Pinned explicitly (Dec 27, 2026) rather than left to the old
  // missing-value fallback, which read a missing street time as
  // 999999 and would have let a street-less day "win" a history
  // containing nothing else.
  //
  // Route change (checklist item 52): with the route's
  // street_reset_date stamp passed in, days on the old territory
  // are not eligible either; Best Performance is a street figure.
  // No stamp (the default) means behavior exactly as before.
  // This is the ONLY place in this file that reads the stamp:
  // every paid-hours path below is an office-side figure and
  // keeps the whole history.
  const recordedStreet = (day) => {
    const n = Number(day?.streetTime ?? day?.street_time);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const eligible = (days || []).filter(
    (day) => day
      && !hasAssistance(day)
      && recordedStreet(day) != null
      && !isBeforeRouteChange(day.date, opts.streetResetDate ?? null)
  );
  if (!eligible.length) return null;
  return eligible.reduce((best, day) => {
    return recordedStreet(day) < recordedStreet(best) ? day : best;
  }, eligible[0]);
}

/** Usable completed days, newest first. The off-route map, when a
 *  caller holds it, feeds each day's recorded helping minutes into
 *  paidMinutesOfDay so the lunch floor test sees the whole worked
 *  day (Dana, Dec 26, 2026). */
export function usableDays(history, today = new Date(), lunchMinutes = LUNCH_MINUTES, offRouteMap = {}) {
  const todayKey = dateKeyOf(today);
  return (history || [])
    .map((day) => {
      const date = parseDateKey(day?.date);
      if (!date) return null;
      const key = dateKeyOf(date);
      const paid = paidMinutesOfDay(day, lunchMinutes, offRouteMinutesFor(offRouteMap, key));
      if (paid == null) return null;
      // Future rows are out. Today counts only if it is already a
      // plausible completed day (the filters above): a day in
      // progress has no finished street time logged.
      if (key > todayKey) return null;
      return { day, date, key, paidMinutes: paid, assistance: hasAssistance(day) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.key < b.key ? 1 : -1));
}

/** Usable completed days for the paid-hours totals, newest first:
 *  usableDays with paidHoursMinutesOfDay in place of
 *  paidMinutesOfDay, so a marked short day counts in the workweek
 *  totals under Dana's pay rule (Dec 27, 2026). The 3996 card
 *  (overEightByWeekday) reads this same path since the Dec 27,
 *  2026 follow-up. Same date discipline: no future rows, and
 *  today only once it is a plausible completed day. */
export function usablePaidDays(history, today = new Date(), lunchMinutes = LUNCH_MINUTES, offRouteMap = {}) {
  const todayKey = dateKeyOf(today);
  return (history || [])
    .map((day) => {
      const date = parseDateKey(day?.date);
      if (!date) return null;
      const key = dateKeyOf(date);
      const paid = paidHoursMinutesOfDay(day, lunchMinutes, offRouteMinutesFor(offRouteMap, key));
      if (paid == null) return null;
      if (key > todayKey) return null;
      return { day, date, key, paidMinutes: paid, assistance: hasAssistance(day) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.key < b.key ? 1 : -1));
}

/**
 * How often this route goes over 8 paid hours, by weekday.
 * Returns rows for weekdays that have at least one usable day,
 * Monday-first (the carrier's week as lived, Sunday last if present).
 *
 * The days come from the PAID path (usablePaidDays), the same one
 * the workweek totals read (Dec 27, 2026 follow-up, Dana approved):
 * a day marked annual or sick counts its filled paid 480 here too,
 * so it shows as a paid day that did not go over, and LWOP and
 * left-early days count the hours they worked. In the .33 build
 * this card deliberately stayed on the worked-minutes path; Dana
 * has since ruled the card follows the same pay rule as the
 * workweek totals. The fill still reaches no average: this card
 * counts days and minutes past eight on days that went over, and
 * a filled day sits at exactly 480, never over.
 */
export function overEightByWeekday(history, today = new Date(), sample = WEEKDAY_SAMPLE, lunchMinutes = LUNCH_MINUTES, offRouteMap = {}) {
  const days = usablePaidDays(history, today, lunchMinutes, offRouteMap);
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
  // Paid route time is the existing 722 + raw 721 + 744 - lunch,
  // figured by paidHoursMinutesOfDay (usablePaidDays above), so a
  // marked short day counts here under Dana's pay rule (Dec 27,
  // 2026): annual or sick filled to a full paid 480, LWOP and left
  // early at the hours worked. Recorded 732/736 is then ADDED
  // here, for hours worked only: he worked the helper/collections
  // time, but it is never street time and this function never
  // feeds a prediction or street average. The lunch floor test
  // inside the paid computation already saw those minutes
  // (usablePaidDays passed this same map in), so a day that
  // crosses six hours only with helping counted has lunch out of
  // its own-route line, matching History (Dana, Dec 26, 2026).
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
    // own-route line and the helping line is the recorded time
    // as-is. The rule's floor test counts the whole worked day,
    // helping included (unified Dec 26, 2026).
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
  return summarizeWorkweek(usablePaidDays(history, today, lunchMinutes, offRouteMap), serviceWeekStart(today), offRouteMap);
}

/** Current Sat-Fri week first, then earlier service weeks. */
export function recentWorkweeks(history, today = new Date(), count = 10, offRouteMap = {}, lunchMinutes = LUNCH_MINUTES) {
  const usable = usablePaidDays(history, today, lunchMinutes, offRouteMap);
  const current = serviceWeekStart(today);
  return Array.from({ length: Math.max(1, count) }, (_, i) => {
    const start = new Date(current); start.setDate(start.getDate() - i * 7);
    return { ...summarizeWorkweek(usable, start, offRouteMap), isCurrent: i === 0 };
  });
}
