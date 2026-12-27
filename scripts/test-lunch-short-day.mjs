import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  LUNCH_FLOOR_MINUTES, lunchDeduction, netDayMinutes, isShortDay,
  isNoLunch, withNoLunch, shortDayReasonOf, withShortDayReason,
  markExcludesFromAverages, shortDayMarkLabel,
} from '../src/utils/dayMarks.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';
import { paidMinutesOfDay, workweekHours } from '../src/utils/routeStats.js';
import { RELEASES } from '../src/whatsNew.js';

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

// Paid-hours cards (routeStats) follow the same rule (Dec 25, 2026,
// What's New 2026.12.23): paidMinutesOfDay runs the day's gross
// through lunchDeduction at the route's lunch, with the mark read off
// the day's daily_log. Before this, the cards took a flat 30 out of
// every day, floor or no floor, mark or no mark.
// Long day: the route's lunch comes out once, and it is the route's
// lunch, not a hardcoded 30.
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14 }, 30), 530);
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14 }, 45), 515);
// No lunch argument: the default 30 still applies (older callers).
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14 }), 530);
// At and under the six-hour floor: nothing comes out, even though
// the day is a usable paid day (street over the 120-minute floor).
assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 290, pmOfficeTime: 10 }, 30), 360, 'gross exactly 360');
assert.equal(paidMinutesOfDay({ officeTime: 60, streetTime: 280, pmOfficeTime: 10 }, 30), 350, 'gross under 360');
// The No lunch taken mark cancels the deduction on a long day,
// under either daily_log spelling the day record can carry.
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14, dailyLog: { noLunch: true } }, 30), 560);
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14, daily_log: { noLunch: true } }, 30), 560);
// A day whose codes carry a BRK_LUNCH row still deducts exactly
// once: paidMinutesOfDay never reads codes, the deduction is the
// single lunchDeduction on the gross (530, not 500).
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14, codes: { '721': 480, BRK_LUNCH: 30 } }, 30), 530);
// The unusable-day gates are unchanged.
assert.equal(paidMinutesOfDay({ officeTime: 66, streetTime: 480, pmOfficeTime: 14, excludeFromAverages: true }, 30), null);
assert.equal(paidMinutesOfDay({ officeTime: 0, streetTime: 480, pmOfficeTime: 14 }, 30), null);
// Plumbing: the lunch length reaches the workweek card. Mon Dec 14,
// 2026 (service week Sat Dec 12 - Fri Dec 18) at gross 350 pays 350
// under the floor, where the old flat rule paid 320.
{
  const w = workweekHours(
    [{ date: '2026-12-14', officeTime: 60, streetTime: 280, pmOfficeTime: 10 }],
    new Date(2026, 11, 17, 12), {}, 30);
  assert.equal(w.totalMinutes, 350);
  assert.equal(w.days[0].paidMinutes, 350);
}
console.log('paid-hours lunch rule ok');

// History Day details gating (.56, Dec 27, 2026): the four leave
// marks render only on a day that is actually short (the summary
// item's total_minutes is already net of lunch) or on a day already
// carrying a mark, so the mark can be cleared. On a full unmarked
// day the buttons read like the app was asking the carrier to pick
// leave (Dana's Tue Dec 22, 2026: 595 gross / 565 net, nothing
// marked). The No lunch taken button stays on every day.
const showLeaveMarksFor = (item) => isShortDay(item.total_minutes) || !!item.short_day_reason;
assert.equal(showLeaveMarksFor({ total_minutes: 565, short_day_reason: null }), false, 'full unmarked day hides the leave marks');
assert.equal(showLeaveMarksFor({ total_minutes: 480, short_day_reason: null }), false, 'exactly eight hours is not short');
assert.equal(showLeaveMarksFor({ total_minutes: 479, short_day_reason: null }), true, 'a short day shows the leave marks');
assert.equal(showLeaveMarksFor({ total_minutes: 565, short_day_reason: 'sick' }), true, 'a marked full day keeps its buttons for clearing');
assert.equal(showLeaveMarksFor({ total_minutes: 0, short_day_reason: null }), false, 'an empty day shows nothing');
// Source pins: the History block computes the gate once, from the
// net total and the day's own mark, and applies it to exactly the
// marks map and the footnote. The EOD card is untouched by this.
assert.ok(hist.includes("import { SHORT_DAY_MARKS, shortDayMarkLabel, withNoLunch, isShortDay } from '../../utils/dayMarks';"), 'History imports isShortDay');
assert.ok(hist.includes('const showLeaveMarks = isShortDay(item.total_minutes) || !!item.short_day_reason;'), 'History computes the leave-mark gate from net total or an existing mark');
assert.ok(hist.includes('{showLeaveMarks && SHORT_DAY_MARKS.map('), 'the leave marks render behind the gate');
assert.equal(hist.split('showLeaveMarks &&').length - 1, 2, 'the gate wraps exactly the marks and the footnote');
assert.ok(hist.includes('Annual leave, sick leave, and LWOP also keep the day out of your averages.'), 'the footnote still rides with the marks');
// No lunch taken renders before and outside the gate.
{
  const blockStart = hist.indexOf('Day details (Dana, Dec 25, 2026): lunch and the');
  const noLunchBtn = hist.indexOf('No lunch taken', blockStart);
  assert.ok(blockStart >= 0 && noLunchBtn > blockStart, 'Day details block and its No lunch button found');
  assert.ok(!hist.slice(blockStart, noLunchBtn).includes('showLeaveMarks'), 'No lunch taken is not behind the leave-mark gate');
}
console.log('history day details gating ok');

// What's New 2026.12.56, pinned by id: the entry names the gating
// and the untouched No lunch button, in carrier words, no em dashes.
{
  const release = RELEASES.find((r) => r.id === '2026.12.56');
  assert.ok(release, 'What\'s New 2026.12.56 exists');
  const text = release.bullets.join(' ');
  assert.ok(text.includes('under eight hours'), '.56 names the short-day gate');
  assert.ok(text.includes('No lunch taken'), '.56 names the untouched No lunch button');
  for (const b of release.bullets) assert.ok(!b.includes('—'), 'no em dashes in .56 bullets');
}
console.log('whats new .56 ok');
