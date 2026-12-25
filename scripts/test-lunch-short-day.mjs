import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  LUNCH_FLOOR_MINUTES, lunchDeduction, netDayMinutes, isShortDay,
  isNoLunch, withNoLunch, shortDayReasonOf, withShortDayReason,
  markExcludesFromAverages, shortDayMarkLabel,
} from '../src/utils/dayMarks.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';

// The rule (Dana, Dec 25, 2026; ELM 432.33): over 6 hours gross, the
// route's lunch comes out of the day total. At or under 6 hours, a
// lunch never comes due, so nothing comes out. A No lunch taken mark
// cancels the subtraction on any day.

// Over the floor: the full lunch comes out, once.
assert.equal(lunchDeduction({ grossMinutes: 500, lunchMinutes: 30, noLunch: false }), 30);
assert.equal(netDayMinutes({ grossMinutes: 500, lunchMinutes: 30, noLunch: false }), 470);
// Exactly at the floor and under it: nothing comes out.
assert.equal(LUNCH_FLOOR_MINUTES, 360);
assert.equal(lunchDeduction({ grossMinutes: 360, lunchMinutes: 30, noLunch: false }), 0);
assert.equal(lunchDeduction({ grossMinutes: 359, lunchMinutes: 30, noLunch: false }), 0);
assert.equal(lunchDeduction({ grossMinutes: 200, lunchMinutes: 30, noLunch: false }), 0);
// One minute over the floor: lunch comes out.
assert.equal(lunchDeduction({ grossMinutes: 361, lunchMinutes: 30, noLunch: false }), 30);
// The mark cancels it on a long day.
assert.equal(lunchDeduction({ grossMinutes: 500, lunchMinutes: 30, noLunch: true }), 0);
// A route with no lunch length set deducts nothing.
assert.equal(lunchDeduction({ grossMinutes: 500, lunchMinutes: 0, noLunch: false }), 0);
console.log('lunch deduction rule ok');

// The marks ride daily_log, the same as sideways and split.
assert.equal(isNoLunch({ daily_log: { noLunch: true } }), true);
assert.equal(isNoLunch({ dailyLog: { noLunch: true } }), true);
assert.equal(isNoLunch({ daily_log: {} }), false);
assert.equal(isNoLunch({ daily_log: { noLunch: false } }), false);
assert.deepEqual(withNoLunch({ sideways: true }, true), { sideways: true, noLunch: true });
assert.deepEqual(withNoLunch({ noLunch: true }, false), { noLunch: false });
console.log('no lunch mark ok');

// Short-day trigger: net under 480 fires, at 480 it does not.
assert.equal(isShortDay(479), true);
assert.equal(isShortDay(480), false);
assert.equal(isShortDay(500), false);
assert.equal(isShortDay(0), false);
// Net is what counts: a 500 gross day is short once lunch is out,
// a 510 gross day lands exactly on eight and is not short.
assert.equal(isShortDay(netDayMinutes({ grossMinutes: 500, lunchMinutes: 30, noLunch: false })), true);
assert.equal(isShortDay(netDayMinutes({ grossMinutes: 510, lunchMinutes: 30, noLunch: false })), false);
console.log('short day trigger ok');

// Leave marks: annual, sick, LWOP exclude from averages; left early
// does not. Junk in the log reads as unmarked.
assert.equal(markExcludesFromAverages('annual_leave'), true);
assert.equal(markExcludesFromAverages('sick'), true);
assert.equal(markExcludesFromAverages('lwop'), true);
assert.equal(markExcludesFromAverages('left_early'), false);
assert.equal(markExcludesFromAverages(null), false);
assert.equal(shortDayReasonOf({ daily_log: { shortDayReason: 'lwop' } }), 'lwop');
assert.equal(shortDayReasonOf({ daily_log: { shortDayReason: 'junk' } }), null);
assert.equal(shortDayReasonOf({ daily_log: { shortDayReason: null } }), null);
assert.equal(shortDayReasonOf({}), null);
assert.deepEqual(withShortDayReason({ splitDay: true }, 'sick'), { splitDay: true, shortDayReason: 'sick' });
assert.deepEqual(withShortDayReason({ shortDayReason: 'sick' }, null), { shortDayReason: null });
assert.equal(shortDayMarkLabel('annual_leave'), 'Annual leave');
assert.equal(shortDayMarkLabel('left_early'), 'Left early');
console.log('short day marks ok');

// Through the History merge, per-day at the day's own route's lunch:
// over the floor subtracts; the mark cancels; short days untouched;
// a BRK_LUNCH timer row never subtracts a second time.
let r = mergeHistoryDays({
  routeId: 'route-a',
  lunchByRoute: { 'route-a': 30 },
  routeHistory: [
    { date: '2026-12-20', street_time: 520, office_time: 62, pm_office_time: 10 }, // 592 gross
    { date: '2026-12-19', street_time: 520, office_time: 62, pm_office_time: 10, daily_log: { noLunch: true } },
    { date: '2026-12-18', street_time: 300, office_time: 60, pm_office_time: 0 }, // exactly 360
    { date: '2026-12-17', street_time: 200, office_time: 40, pm_office_time: 5, daily_log: { shortDayReason: 'annual_leave' } },
  ],
});
assert.equal(r.length, 4);
assert.equal(r[0].gross_minutes, 592);
assert.equal(r[0].lunch_minutes, 30);
assert.equal(r[0].total_minutes, 562);
assert.equal(r[1].no_lunch, true);
assert.equal(r[1].lunch_minutes, 0);
assert.equal(r[1].total_minutes, 592);
assert.equal(r[2].total_minutes, 360);
assert.equal(r[3].total_minutes, 245);
assert.equal(r[3].short_day_reason, 'annual_leave');

r = mergeHistoryDays({
  routeId: 'route-a',
  lunchByRoute: { 'route-a': 30 },
  routeHistory: [{ date: '2026-12-17', street_time: 520, office_time: 62, pm_office_time: 10 }],
  operationCodes: [
    { date: '2026-12-17', code: '721', duration_minutes: 515, start_time: '2026-12-17T15:00:00Z' },
    { date: '2026-12-17', code: 'BRK_LUNCH', duration_minutes: 30 },
  ],
});
// Gross is 515 + 62 + 10 = 587; lunch comes out exactly once: 557, not 527.
assert.equal(r[0].gross_minutes, 587);
assert.equal(r[0].lunch_minutes, 30);
assert.equal(r[0].total_minutes, 557);

// No lunch info supplied (older callers, other tests): totals stay gross.
r = mergeHistoryDays({ routeHistory: [
  { date: '2026-12-17', street_time: 520, office_time: 62, pm_office_time: 10 },
]});
assert.equal(r[0].total_minutes, 592);
assert.equal(r[0].lunch_minutes, 0);
console.log('history merge lunch ok');

// Wiring: the card is in the End of Day Review, Today builds its data,
// History can edit the marks, and the service feeds the merge.
const eod = readFileSync(new URL('../src/components/shared/EndOfDayReport.jsx', import.meta.url), 'utf8');
assert.ok(eod.includes('DayDetailsCard'), 'EndOfDayReport renders DayDetailsCard');
const card = readFileSync(new URL('../src/components/shared/eod/DayDetailsCard.jsx', import.meta.url), 'utf8');
assert.ok(card.includes('applyShortDayMark'), 'card writes marks through the service');
assert.ok(card.includes('createDayNote'), 'sick note saves as a day note');
assert.ok(!card.includes('balance'), 'no leave-balance tracking anywhere in the card');
const today = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
assert.ok(today.includes('dayDetails:'), 'TodayScreen builds dayDetails for the report');
const svc = readFileSync(new URL('../src/services/streetTimeHistoryService.js', import.meta.url), 'utf8');
assert.ok(svc.includes('lunchByRoute'), 'history service resolves lunch per route');
const hist = readFileSync(new URL('../src/components/screens/StreetTimeHistoryScreen.jsx', import.meta.url), 'utf8');
assert.ok(hist.includes('handleShortDayMark'), 'History day detail edits the marks');
assert.ok(hist.includes('handleToggleNoLunch'), 'History day detail edits No lunch taken');
console.log('lunch short-day wiring ok');
