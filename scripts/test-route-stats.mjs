import assert from 'node:assert/strict';

import {
  paidMinutesOfDay,
  overEightByWeekday,
  workweekHours,
  recentWorkweeks,
  parseDateKey,
} from '../src/utils/routeStats.js';

/**
 * 3996 / workweek stats tests (Dana, Dec 17, 2026).
 * Paid = 722 + raw 721 + 744 minus lunch under the one rule
 * (utils/dayMarks.js): every day built below runs over six hours at
 * the default 30-minute lunch, so each reads gross minus 30.
 * Week = Sat-Fri service week.
 * No pay period anywhere: there is no anchor in the data to test.
 */

// Thu Dec 17, 2026 (verified weekday). Its service week is
// Sat Dec 12 - Fri Dec 18, 2026.
const today = new Date(2026, 11, 17, 12);

// paidMinutes: lunch out once, raw street (not normalized), junk out.
{
  assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14 }), 530);
  assert.equal(
    paidMinutesOfDay({ officeTime: 66, streetTime: 400, streetTimeNormalized: 480, pmOfficeTime: 14 }),
    450,
    'hours worked uses raw street, not assistance-normalized',
  );
  assert.equal(paidMinutesOfDay({ officeTime: 0, streetTime: 480, pmOfficeTime: 14 }), null, 'office not logged');
  assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 60, pmOfficeTime: 14 }), null, 'partial day');
  assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14, excludeFromAverages: true }), null);
}

// Weekday parsing never shifts in Central time.
assert.equal(parseDateKey('2026-12-14').getDay(), 1, 'Dec 14 2026 is a Monday');

const day = (date, paid, extra = {}) => ({
  // office 60 + street + pm 10 - 30 lunch = paid  =>  street = paid - 40
  date, officeTime: 60, streetTime: paid - 40, pmOfficeTime: 10, ...extra,
});

// 3996: Mondays heavy, one assistance Monday left out and counted,
// sample capped at the last 10 of that weekday, small samples honest.
{
  const mondays = [];
  // 12 Mondays ending Mon Dec 14, 2026: oldest two light (must fall
  // out of the last-10 sample), then 9 over by 47 and 1 exactly 8.
  const last = new Date(2026, 11, 14, 12);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(last); d.setDate(d.getDate() - i * 7);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const paid = i >= 10 ? 420 : i === 0 ? 480 : 527;
    mondays.push(day(key, paid));
  }
  const history = [
    ...mondays,
    day('2026-12-07', 600, { auxiliaryAssistance: true, assistanceMinutes: 60 }), // dup-date assistance day
    day('2026-12-15', 470), // one Tuesday, under
    day('2026-12-25', 600), // future: out
  ];
  const r = overEightByWeekday(history, today);
  const mon = r.rows.find((x) => x.label === 'Mondays');
  assert.equal(mon.days, 10, 'last 10 Mondays only');
  assert.equal(mon.overDays, 9);
  assert.equal(mon.avgMinutesOver, 47, 'avg overage on the over days');
  assert.equal(r.assistanceLeftOut, 1);
  const tue = r.rows.find((x) => x.label === 'Tuesdays');
  assert.deepEqual([tue.days, tue.overDays, tue.avgMinutesOver], [1, 0, 0], 'small sample shown as-is');
}

// Workweek: Sat Dec 12 - Fri Dec 18; regular/OT/penalty split,
// last week's Friday and next Saturday stay out, assistance day
// still counts as hours worked.
{
  const history = [
    day('2026-12-11', 600), // last service week
    day('2026-12-12', 540), // Sat: 8 + 1 OT
    day('2026-12-14', 660), // Mon: 8 + 3 OT, 1h penalty
    day('2026-12-15', 470, { auxiliaryAssistance: true }),
    day('2026-12-16', 480),
    day('2026-12-19', 600), // next service week (and future)
  ];
  const w = workweekHours(history, today);
  assert.equal(w.startKey, '2026-12-12');
  assert.equal(w.endKey, '2026-12-18');
  assert.equal(w.daysLogged, 4);
  assert.equal(w.regularMinutes, 480 + 480 + 470 + 480);
  assert.equal(w.overtimeMinutes, 60 + 180);
  assert.equal(w.penaltyMinutes, 60, 'only the part past 10 paid hours');
  assert.equal(w.totalMinutes, 540 + 660 + 470 + 480);
  assert.equal(w.minutesPast56, 0);
  assert.equal(w.minutesTo60, 3600 - w.totalMinutes);
  assert.equal(w.longestDayMinutes, 660);
  assert.equal(w.daysPast12, 0);
}

// Empty history: no rows, zero week, nothing invented.
{
  assert.deepEqual(overEightByWeekday([], today).rows, []);
  assert.equal(workweekHours([], today).totalMinutes, 0);
}


// Hours by week: 10 Sat-Fri weeks, helper in paid/OT and shown
// separate, never in route paid/street, future and partial out.
{
  const history = [
    day('2026-12-18', 480), // Fri current, +47 helper => 527, 47 OT
    day('2026-12-12', 540),
    day('2026-12-05', 500), day('2026-12-07', 500),
    day('2026-11-28', 480),
    day('2026-12-19', 600), // future vs Dec 18
    { date: '2026-12-16', officeTime: 60, streetTime: 60, pmOfficeTime: 10 },
  ];
  const weeks = recentWorkweeks(history, new Date(2026, 11, 18, 12), 10, { '2026-12-18': { minutes: 47 }, '2026-12-16': { minutes: 30 } });
  assert.equal(weeks.length, 10);
  assert.deepEqual(weeks.slice(0,4).map(w=>w.startKey), ['2026-12-12','2026-12-05','2026-11-28','2026-11-21']);
  assert.equal(weeks[0].isCurrent, true);
  assert.equal(weeks[0].daysLogged, 2, 'partial day and its extra not invented into a day');
  assert.equal(weeks[0].totalMinutes, 540 + 527);
  assert.equal(weeks[0].overtimeMinutes, 60 + 47);
  assert.equal(weeks[0].offRouteMinutes, 47);
  assert.equal(weeks[0].days[1].routePaidMinutes, 480, 'helper not route/street time');
  assert.equal(weeks[1].totalMinutes, 1000);
  assert.equal(weeks[3].daysLogged, 0);
  assert.equal(workweekHours(history, new Date(2026,11,18,12), {'2026-12-18':47}).totalMinutes, 1067);
}

// Two-sided split (Dana, Dec 25, 2026): own-route paid minutes and
// helping minutes (recorded 732/736) are separate lines that always
// sum to the same total the cards already showed. A day can carry
// BOTH assistance received and help given; neither side eats the
// other, and the lunch deduction lives entirely on the own-route
// line (it ran inside paidMinutesOfDay before helping was added).
{
  const history = [
    day('2026-12-12', 540), // Sat: own route only
    day('2026-12-14', 660, { auxiliaryAssistance: true, assistanceMinutes: 60 }), // Mon: help received AND given
    day('2026-12-15', 470), // Tue: own route only
  ];
  const offRoute = { '2026-12-12': { minutes: 60 }, '2026-12-14': { minutes: 45 } };
  const w = workweekHours(history, today, offRoute);
  assert.equal(w.routePaidMinutes, 540 + 660 + 470, 'own-route line is the paid days as already computed');
  assert.equal(w.offRouteMinutes, 105, 'helping line is the recorded 732/736 only');
  assert.equal(w.routePaidMinutes + w.offRouteMinutes, w.totalMinutes, 'the two lines sum to the total');
  assert.equal(w.totalMinutes, 1670 + 105, 'total unchanged from before the split existed');
  const mon = w.days.find((d) => d.key === '2026-12-14');
  assert.equal(mon.assistance, true, 'assistance received still reads on the day');
  assert.equal(mon.routePaidMinutes, 660, 'help given does not come out of the own-route line');
  assert.equal(mon.offRouteMinutes, 45);
  assert.equal(mon.paidMinutes, 705, 'both directions count in the day paid total');

  // A week with no helping: the helping line is zero and the
  // own-route line is the whole total, byte-identical to before.
  const plain = workweekHours(history, today);
  assert.equal(plain.offRouteMinutes, 0);
  assert.equal(plain.routePaidMinutes, plain.totalMinutes);

  // Hours by week carries the same split per week.
  const weeks = recentWorkweeks(history, today, 2, offRoute);
  assert.equal(weeks[0].routePaidMinutes + weeks[0].offRouteMinutes, weeks[0].totalMinutes);
  assert.equal(weeks[0].routePaidMinutes, 1670);
  assert.equal(weeks[1].routePaidMinutes, weeks[1].totalMinutes, 'an earlier week with no helping is all own-route');
}

console.log('route-stats tests passed');
