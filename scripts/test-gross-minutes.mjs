import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { grossDayMinutes, lunchDeduction } from '../src/utils/dayMarks.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';
import { paidMinutesOfDay, workweekHours, overEightByWeekday } from '../src/utils/routeStats.js';

/**
 * One gross, everywhere (Dana, Dec 26, 2026; team review
 * app-review-2026-12-26, Top 5 item 3). The Dec 25 lunch rule keys
 * off a day's gross minutes, but gross was computed three ways:
 * History summed all non-break operation codes (helping 732/736
 * included), while the paid-hours cards and the End of Day day
 * details counted only 722 + 721 + 744. A day at 350 own minutes
 * plus 60 helping was gross 410 in History (lunch out) and gross
 * 350 on the cards (no lunch out). Dana's call: gross counts the
 * WHOLE worked day, helping included, because lunch came out of
 * the whole day. grossDayMinutes in utils/dayMarks.js is now the
 * only computation, and every consumer feeds the lunch rule from
 * it. The deduction itself still lands on the own-route line in
 * the paid-hours split; helping shows at its recorded length.
 */

// The helper itself: worked codes in, break rows out, helping in.
{
  assert.equal(grossDayMinutes({ '722': 60, '721': 280, '744': 10 }), 350);
  assert.equal(grossDayMinutes({ '722': 60, '721': 280, '744': 10, '736': 60 }), 410);
  assert.equal(grossDayMinutes({ '722': 60, '721': 280, '744': 10, '732': 45, '736': 15 }), 410);
  assert.equal(
    grossDayMinutes({ '722': 60, '721': 280, '744': 10, '736': 60, BRK_LUNCH: 30, BRK_BREAK: 10, BRK_FUEL: 5 }),
    410, 'break rows never count as worked time');
  assert.equal(grossDayMinutes({}), 0);
  assert.equal(grossDayMinutes(null), 0);
  assert.equal(grossDayMinutes(undefined), 0);
  assert.equal(grossDayMinutes({ '721': 'oops', '722': 60 }), 60, 'junk minutes read as zero');
}
console.log('gross helper ok');

// (a) The review's example: 350 own + 60 helping = gross 410, lunch
// out, and the same day total out of every consumer path.
{
  const merged = mergeHistoryDays({
    routeId: 'route-a',
    lunchByRoute: { 'route-a': 30 },
    routeHistory: [{ date: '2026-12-26', street_time: 280, office_time: 60, pm_office_time: 10 }],
    operationCodes: [{ date: '2026-12-26', code: '736', duration_minutes: 60 }],
  });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].gross_minutes, 410, 'History gross counts helping');
  assert.equal(merged[0].lunch_minutes, 30, 'History takes lunch out over the unified floor');
  assert.equal(merged[0].total_minutes, 380);

  // Paid-hours path: the deduction lands on the own-route line
  // (350 - 30 = 320); the workweek adds the recorded helping back
  // as its own line, and the day total agrees with History.
  assert.equal(
    paidMinutesOfDay({ officeTime: 60, streetTime: 280, pmOfficeTime: 10 }, 30, 60),
    320, 'own-route paid has lunch out once the whole day crosses the floor');
  const w = workweekHours(
    [{ date: '2026-12-26', officeTime: 60, streetTime: 280, pmOfficeTime: 10 }],
    new Date(2026, 11, 26, 12),
    { '2026-12-26': { minutes: 60 } },
    30);
  assert.equal(w.days[0].routePaidMinutes, 320);
  assert.equal(w.days[0].offRouteMinutes, 60);
  assert.equal(w.days[0].paidMinutes, 380);
  assert.equal(w.totalMinutes, 380);
  assert.equal(w.totalMinutes, merged[0].total_minutes, 'workweek day total equals the History total');

  // The 3996 card path sees the same floor: with the map, the
  // Monday's own-route paid average carries the deduction.
  const monday = [{ date: '2026-12-14', officeTime: 60, streetTime: 280, pmOfficeTime: 10 }];
  const withMap = overEightByWeekday(monday, new Date(2026, 11, 16, 12), undefined, 30, { '2026-12-14': { minutes: 60 } });
  assert.equal(withMap.rows[0].avgPaidMinutes, 320, '3996 path: lunch out on the unified gross');
  const noMap = overEightByWeekday(monday, new Date(2026, 11, 16, 12), undefined, 30);
  assert.equal(noMap.rows[0].avgPaidMinutes, 350, 'no helping recorded: no deduction, as before');
}
console.log('review example agrees across consumers ok');

// (b) 350 own + 0 helping = gross 350: under the floor, no lunch
// out anywhere, exactly the pre-fix read.
{
  const merged = mergeHistoryDays({
    routeId: 'route-a',
    lunchByRoute: { 'route-a': 30 },
    routeHistory: [{ date: '2026-12-26', street_time: 280, office_time: 60, pm_office_time: 10 }],
  });
  assert.equal(merged[0].gross_minutes, 350);
  assert.equal(merged[0].lunch_minutes, 0);
  assert.equal(merged[0].total_minutes, 350);
  assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 280, pmOfficeTime: 10 }, 30, 0), 350);
  assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 280, pmOfficeTime: 10 }, 30), 350, 'helping argument defaults to none');
  const w = workweekHours(
    [{ date: '2026-12-26', officeTime: 60, streetTime: 280, pmOfficeTime: 10 }],
    new Date(2026, 11, 26, 12), {}, 30);
  assert.equal(w.totalMinutes, 350);
}
console.log('no helping, no deduction ok');

// (c) A helping day over the floor with No lunch taken marked
// keeps its lunch on every path.
{
  const merged = mergeHistoryDays({
    routeId: 'route-a',
    lunchByRoute: { 'route-a': 30 },
    routeHistory: [{ date: '2026-12-26', street_time: 280, office_time: 60, pm_office_time: 10, daily_log: { noLunch: true } }],
    operationCodes: [{ date: '2026-12-26', code: '736', duration_minutes: 60 }],
  });
  assert.equal(merged[0].gross_minutes, 410);
  assert.equal(merged[0].lunch_minutes, 0, 'the mark cancels the deduction in History');
  assert.equal(merged[0].total_minutes, 410);
  assert.equal(
    paidMinutesOfDay({ officeTime: 60, streetTime: 280, pmOfficeTime: 10, dailyLog: { noLunch: true } }, 30, 60),
    350, 'the mark cancels the deduction on the paid-hours path');
  const w = workweekHours(
    [{ date: '2026-12-26', officeTime: 60, streetTime: 280, pmOfficeTime: 10, daily_log: { noLunch: true } }],
    new Date(2026, 11, 26, 12),
    { '2026-12-26': { minutes: 60 } },
    30);
  assert.equal(w.totalMinutes, 410, 'workweek total keeps the full day too');
}
console.log('no lunch taken on a helping day ok');

// (d) The floor itself, against the unified gross: exactly 360
// does not deduct, 361 does, on both reachable paths.
{
  // Own 310 + helping 50 = 360 exactly.
  assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 240, pmOfficeTime: 10 }, 30, 50), 310, 'gross exactly 360: nothing out');
  // Own 310 + helping 51 = 361.
  assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 240, pmOfficeTime: 10 }, 30, 51), 280, 'gross 361: lunch out');
  const atFloor = mergeHistoryDays({
    routeId: 'route-a',
    lunchByRoute: { 'route-a': 30 },
    routeHistory: [{ date: '2026-12-26', street_time: 240, office_time: 60, pm_office_time: 10 }],
    operationCodes: [{ date: '2026-12-26', code: '736', duration_minutes: 50 }],
  });
  assert.equal(atFloor[0].gross_minutes, 360);
  assert.equal(atFloor[0].lunch_minutes, 0);
  const overFloor = mergeHistoryDays({
    routeId: 'route-a',
    lunchByRoute: { 'route-a': 30 },
    routeHistory: [{ date: '2026-12-26', street_time: 240, office_time: 60, pm_office_time: 10 }],
    operationCodes: [{ date: '2026-12-26', code: '736', duration_minutes: 51 }],
  });
  assert.equal(overFloor[0].gross_minutes, 361);
  assert.equal(overFloor[0].lunch_minutes, 30);
  // And the helper feeds the rule directly with the same boundary.
  assert.equal(lunchDeduction({ grossMinutes: grossDayMinutes({ '721': 360 }), lunchMinutes: 30, noLunch: false }), 0);
  assert.equal(lunchDeduction({ grossMinutes: grossDayMinutes({ '721': 300, '736': 61 }), lunchMinutes: 30, noLunch: false }), 30);
}
console.log('floor boundary on the unified gross ok');

// Wiring: every lunch-rule consumer feeds its gross from the one
// helper, and the old per-file gross sums are gone.
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const hist = read('../src/utils/historySummary.js');
  assert.ok(hist.includes('grossDayMinutes(d.codes)'), 'History gross comes from the helper');
  assert.ok(!hist.includes("startsWith('BRK_')"), 'History no longer sums gross inline');
  const svc = read('../src/services/streetTimeHistoryService.js');
  assert.ok(svc.includes('grossDayMinutes(codes)'), 'derived 722 re-run uses the same helper');
  assert.ok(!svc.includes("startsWith('BRK_')"), 'history service no longer sums gross inline');
  const stats = read('../src/utils/routeStats.js');
  assert.ok(stats.includes("grossDayMinutes({ '722': am722, '721': street721, '744': pm744, '736': help })"),
    'paidMinutesOfDay runs its floor test on the unified gross');
  assert.ok(stats.includes('offRouteMinutesFor(offRouteMap, key)'), 'usableDays feeds recorded helping into the floor test');
  const today = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(today.includes('grossDayMinutes({'), 'TodayScreen builds the day details gross from the helper');
  assert.ok(today.includes("'736': todayOffRoute.minutes || 0"), 'the End of Day gross includes today\u2019s recorded helping');
  const statsScreen = read('../src/components/screens/StatsScreen.jsx');
  // Build .111: the pay cards read the merged pay map (off-route
  // minutes plus casing help minutes), a superset of the old map.
  assert.ok(statsScreen.includes('payHelpMap, statsLunchMinutes)'), 'History passes the helping map to its pay cards');
  // The 3996-style card (How often this route goes over 8) moved to
  // the per-route Stats panel in Build 2 of item 102; the map feed
  // pin follows it there. Build .111: the panel passes the merged
  // pay map the same way.
  const panel = read('../src/components/screens/RouteStatsScreen.jsx');
  assert.ok(panel.includes('lunchMinutes, payHelpMap)'), 'the panel passes the helping map to the over-8 card');
}
console.log('gross wiring ok');

console.log('gross-minutes tests passed');
