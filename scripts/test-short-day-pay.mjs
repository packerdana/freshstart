import assert from 'node:assert/strict';

import {
  paidMinutesOfDay,
  paidHoursMinutesOfDay,
  usableDays,
  usablePaidDays,
  workweekHours,
  recentWorkweeks,
  overEightByWeekday,
} from '../src/utils/routeStats.js';

/**
 * Short-day pay tests (Dana's pay rule, Dec 27, 2026; checklist
 * item 6 in routewise-team/app-review-checklist-2026-12-26.md).
 *
 * The bug: paidMinutesOfDay throws a day away when street time is
 * under 120 minutes, and again when the day is excluded from
 * averages, which is exactly what an annual, sick, or LWOP mark
 * sets. A carrier who worked a partial day and marked it honestly
 * got none of it counted in the workweek totals. The paid-hours
 * totals now run on paidHoursMinutesOfDay, which pays a marked day
 * by Dana's rule:
 *  - annual or sick leave: the rest of the 8 was filled with PAID
 *    leave, so the day counts a full paid 480.
 *  - LWOP: unpaid, worked minutes only.
 *  - left early, no leave type: worked minutes only.
 *  - unmarked: paidMinutesOfDay exactly, guards and all.
 * The fill is a pay figure only: the shared computation
 * (paidMinutesOfDay, usableDays) is pinned unchanged below, so no
 * average ever sees a filled day. The 3996 card joined the paid
 * path in the Dec 27, 2026 follow-up and is pinned at its new
 * behavior in section (g).
 *
 * Week = Sat-Fri service week. Today is Thu Dec 17, 2026; its
 * service week is Sat Dec 12 - Fri Dec 18, 2026. The short day
 * below is Mon Dec 14, 2026: 60 office + 100 street + 0 PM office
 * = 160 gross, at or under the six-hour floor, so no lunch comes
 * out and net worked is 160.
 */

const today = new Date(2026, 11, 17, 12);

const shortDay = (extra = {}) => ({
  date: '2026-12-14', officeTime: 60, streetTime: 100, pmOfficeTime: 0, ...extra,
});
const leftEarly = shortDay({ dailyLog: { shortDayReason: 'left_early' } });
const annual = shortDay({
  dailyLog: { shortDayReason: 'annual_leave' },
  excludeFromAverages: true, exclusion_reason: 'annual_leave',
});
const annualSnake = {
  date: '2026-12-14', office_time: 60, street_time: 100, pm_office_time: 0,
  daily_log: { shortDayReason: 'annual_leave' },
  exclude_from_averages: true, exclusion_reason: 'annual_leave',
};
const sick = shortDay({
  dailyLog: { shortDayReason: 'sick' },
  excludeFromAverages: true, exclusion_reason: 'sick',
});
const lwop = shortDay({
  dailyLog: { shortDayReason: 'lwop' },
  excludeFromAverages: true, exclusion_reason: 'lwop',
});

// The old vanishing, pinned so the shared path stays honest: every
// one of these days is null under paidMinutesOfDay.
{
  assert.equal(paidMinutesOfDay(leftEarly), null, 'shared path: short street is out');
  assert.equal(paidMinutesOfDay(annual), null, 'shared path: leave-excluded day is out');
  assert.equal(paidMinutesOfDay(lwop), null, 'shared path: LWOP day is out');
}

// (a) Left early: the worked minutes count, in the function and in
// the workweek totals.
{
  assert.equal(paidHoursMinutesOfDay(leftEarly), 160);
  const w = workweekHours([leftEarly], today);
  assert.equal(w.daysLogged, 1);
  assert.equal(w.totalMinutes, 160);
  assert.equal(w.days[0].paidMinutes, 160);
}

// (b) Annual leave: the day counts a full paid 480, both field
// spellings, and in the workweek and Hours by week totals.
{
  assert.equal(paidHoursMinutesOfDay(annual), 480);
  assert.equal(paidHoursMinutesOfDay(annualSnake), 480);
  const w = workweekHours([annual], today);
  assert.equal(w.daysLogged, 1);
  assert.equal(w.totalMinutes, 480);
  assert.equal(w.regularMinutes, 480);
  assert.equal(w.overtimeMinutes, 0);
  const weeks = recentWorkweeks([annual], today, 2);
  assert.equal(weeks[0].isCurrent, true);
  assert.equal(weeks[0].totalMinutes, 480);
}

// Annual with the exclusion flag but no reason field carried (the
// Stats rows the store hands over carry dailyLog and the flag, not
// the reason): the leave mark itself is the attribution.
{
  const noReason = shortDay({
    dailyLog: { shortDayReason: 'annual_leave' }, excludeFromAverages: true,
  });
  assert.equal(paidHoursMinutesOfDay(noReason), 480);
}

// (c) Sick leave: same paid fill to 480.
{
  assert.equal(paidHoursMinutesOfDay(sick), 480);
  assert.equal(workweekHours([sick], today).totalMinutes, 480);
}

// (d) LWOP: worked minutes only, no fill.
{
  assert.equal(paidHoursMinutesOfDay(lwop), 160);
  assert.equal(workweekHours([lwop], today).totalMinutes, 160);
}

// (e) An unmarked short day is still excluded: the guard keeps its
// job for unexplained days that look like forgotten timers.
{
  assert.equal(paidHoursMinutesOfDay(shortDay()), null);
  const w = workweekHours([shortDay()], today);
  assert.equal(w.daysLogged, 0);
  assert.equal(w.totalMinutes, 0);
}

// (f) A normal full day is unchanged, marked or not, and an annual
// day already over 480 net counts as itself, no fill past the top.
{
  const full = { date: '2026-12-15', officeTime: 66, streetTime: 480, pmOfficeTime: 14 };
  assert.equal(paidMinutesOfDay(full), 530);
  assert.equal(paidHoursMinutesOfDay(full), 530);
  assert.equal(workweekHours([full], today).totalMinutes, 530);
  const longAnnual = {
    date: '2026-12-15', officeTime: 60, streetTime: 500, pmOfficeTime: 10,
    dailyLog: { shortDayReason: 'annual_leave' },
    excludeFromAverages: true, exclusion_reason: 'annual_leave',
  };
  assert.equal(paidHoursMinutesOfDay(longAnnual), 540, 'net 540 counts as 540, fill never shrinks a day');
}

// The lunch rule still runs inside the paid path, on the unified
// gross: a marked day over the floor loses its lunch before any
// fill, and helping minutes count toward the floor.
{
  const overFloor = {
    date: '2026-12-14', officeTime: 60, streetTime: 320, pmOfficeTime: 10,
    dailyLog: { shortDayReason: 'left_early' },
  };
  assert.equal(paidHoursMinutesOfDay(overFloor, 30), 360, 'gross 390, lunch out, net 360');
  assert.equal(
    paidHoursMinutesOfDay({ ...overFloor, dailyLog: { shortDayReason: 'annual_leave' }, excludeFromAverages: true, exclusion_reason: 'annual_leave' }, 30),
    480, 'annual fills from the net, not the gross');
  const helpingDay = {
    date: '2026-12-14', officeTime: 60, streetTime: 280, pmOfficeTime: 10,
    dailyLog: { shortDayReason: 'left_early' },
  };
  assert.equal(paidHoursMinutesOfDay(helpingDay, 30, 60), 320, 'gross 410 with helping: lunch out, net 320');
  assert.equal(paidHoursMinutesOfDay(helpingDay, 30, 0), 350, 'gross 350 without helping: no lunch out');
}

// The rescue is narrow: a marked day that trips an implausibility
// guard stays out, and an exclusion for an unrelated reason keeps
// any marked day out.
{
  assert.equal(
    paidHoursMinutesOfDay(shortDay({ officeTime: 300, dailyLog: { shortDayReason: 'left_early' } })),
    null, 'office over 240 stays out even when marked');
  assert.equal(
    paidHoursMinutesOfDay(shortDay({
      pmOfficeTime: 200, dailyLog: { shortDayReason: 'annual_leave' },
      excludeFromAverages: true, exclusion_reason: 'annual_leave',
    })),
    null, 'PM office over 180 stays out even when marked');
  assert.equal(
    paidHoursMinutesOfDay(shortDay({
      dailyLog: { shortDayReason: 'annual_leave' },
      excludeFromAverages: true, exclusion_reason: 'maintenance',
    })),
    null, 'an unrelated exclusion keeps an annual day out');
  assert.equal(
    paidHoursMinutesOfDay(shortDay({
      dailyLog: { shortDayReason: 'left_early' },
      excludeFromAverages: true, exclusion_reason: 'maintenance',
    })),
    null, 'an unrelated exclusion keeps a left-early day out');
}

// (g) The fill never leaks into the shared averages: the annual
// day stays out of usableDays, and no learning input or shared
// average is computed from 480 for it. The 3996 card is a pay
// surface, though, and since the Dec 27, 2026 follow-up (Dana
// approved) it reads the same paid path as the workweek totals:
// the filled day counts there as a paid day at exactly 480, a day
// logged and never a day over eight.
{
  assert.equal(usableDays([annual], today).length, 0);
  assert.equal(usablePaidDays([annual], today).length, 1);
  assert.equal(usablePaidDays([annual], today)[0].paidMinutes, 480);
  const over = overEightByWeekday([annual], today);
  assert.equal(over.rows.length, 1, 'the 3996 card counts the filled day as a paid day');
  assert.equal(over.rows[0].days, 1);
  assert.equal(over.rows[0].overDays, 0, 'a filled day sits at 480, never over');
  assert.equal(over.rows[0].avgPaidMinutes, 480);
  assert.equal(over.last30.days, 1);
  assert.equal(over.last30.overDays, 0);
}

// A marked day with no office time logged still counts
// (corrected Dec 27, 2026, the pay alignment build). The mark is
// the carrier's explanation of the day, and a leave day can
// honestly have no 722 on it. Dana's real Mon Dec 14, 2026 is
// the case, in the shape routeHistoryService hands over (office
// null, exclusion flag set, the reason carried only in the log's
// mark): sick fills it to a full paid 480. The same shape under
// LWOP counts the worked minutes, and a marked day with no
// worked minutes at all still counts nothing.
{
  const dec14Real = {
    date: '2026-12-14', officeTime: null, streetTime: 232, pmOfficeTime: 2,
    excludeFromAverages: true, dailyLog: { shortDayReason: 'sick' },
  };
  assert.equal(paidHoursMinutesOfDay(dec14Real), 480, 'sick day, office never logged: full paid 480');
  assert.equal(
    paidHoursMinutesOfDay({ ...dec14Real, dailyLog: { shortDayReason: 'lwop' } }),
    234, 'LWOP day, office never logged: worked minutes only');
  assert.equal(
    paidHoursMinutesOfDay({ date: '2026-12-14', officeTime: null, streetTime: null, pmOfficeTime: null, dailyLog: { shortDayReason: 'sick' } }),
    null, 'a marked day with nothing worked at all still counts nothing');
  assert.equal(
    paidHoursMinutesOfDay({ ...dec14Real, officeTime: 300 }),
    null, 'office over 240 still stays out even when marked and office was logged');
}

// --- Days added by hand (checklist item 60, .68) ---
// A hand entry counts in the paid path at the stamp's own
// figure and in nothing else: paidMinutesOfDay refuses it, so
// usableDays (every average's pool) never sees it, while
// usablePaidDays counts it like any paid day.
{
  const handNs = { date: '2026-10-17', dailyLog: { manualDay: { kind: 'ns', hours: 6 } } };
  assert.equal(paidHoursMinutesOfDay(handNs), 480, 'hand NS day: 6 entered pays the guaranteed 480');
  assert.equal(paidMinutesOfDay(handNs), null, 'hand day: no worked minutes, ever');
  assert.equal(usableDays([handNs]).length, 0, 'hand day stays out of the averages pool');
  assert.equal(usablePaidDays([handNs], today).length, 1, 'hand day counts in the paid-days pool');
  assert.equal(usablePaidDays([handNs], today)[0].paidMinutes, 480);

  const handAnnual = { date: '2026-10-15', dailyLog: { manualDay: { kind: 'annual', hours: 0 } } };
  assert.equal(paidHoursMinutesOfDay(handAnnual), 480, 'hand annual day at 0 worked: the fill to 480');
  const handHolidayWorked = { date: '2026-11-26', dailyLog: { manualDay: { kind: 'holiday_worked', hours: 8 } } };
  assert.equal(paidHoursMinutesOfDay(handHolidayWorked), 960, 'hand holiday worked: 480 leave plus 480 worked');
  const handExcluded = { ...handNs, excludeFromAverages: true };
  assert.equal(paidHoursMinutesOfDay(handExcluded), null, 'a later exclusion still keeps a hand day out of pay');
  const handGaveWay = { ...handNs, streetTime: 300 };
  assert.equal(paidHoursMinutesOfDay(handGaveWay), paidMinutesOfDay(handGaveWay),
    'once the row carries logged times the stamp gives way to the ordinary path');
}

console.log('test-short-day-pay: all assertions passed');
