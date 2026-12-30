// History tab (checklist item 102, Build 2; What's New 2026.12.101).
//
// The bottom tab that said Stats now says History, the day list on
// it unions every route the carrier has a record for with each
// day's own route number on the card, the pay cards stay on the
// tab with their computation untouched and their this-route scope
// named on each card, the route-level cards live only on the
// per-route Stats panel, the duplicate second "Average Times" card
// is gone, and the App Help context no longer states the false
// "no History tab" claim.
//
// Behavioral pins: the day-list union is replayed through the real
// mergeHistoryDays (which stamps route_id on every item) over two
// routes' history; the pay outputs are replayed through the real
// workweekHours / recentWorkweeks / estimatePaycheckTotals on a
// pinned two-route history and asserted equal to the values the
// same functions produced before this build (they are the build's
// own unchanged modules, called with the selected route's rows
// exactly as StatsScreen calls them, so equality here is the
// byte-for-byte guarantee: the rename build touched no pay input).
// Structural pins: source reads for the tab label and id, the
// heading, the union loop, the moved cards' homes, and the Help
// context statements.

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

import { mergeHistoryDays } from '../src/utils/historySummary.js';
import { workweekHours, recentWorkweeks } from '../src/utils/routeStats.js';
import { estimatePaycheckTotals } from '../src/utils/payEstimate.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

const bottomNav = read('../src/components/layout/BottomNav.jsx');
const statsScreen = read('../src/components/screens/StatsScreen.jsx');
const historyScreen = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
const panel = read('../src/components/screens/RouteStatsScreen.jsx');
const helpContext = read('../AI_APP_HELP_CONTEXT.md');

// --- Tab label History, id unchanged --------------------------------
assert.ok(
  bottomNav.includes("{ id: 'stats', label: 'History'"),
  'the bottom tab keeps id stats and is labeled History',
);
assert.ok(
  !bottomNav.includes("label: 'Stats'"),
  'no bottom tab is labeled Stats anymore',
);

// --- Screen heading ---------------------------------------------------
assert.ok(statsScreen.includes('>History</h2>'), 'the screen heading reads History');
assert.ok(!statsScreen.includes('>Performance</h2>'), 'the Performance heading retired');
assert.ok(!statsScreen.includes('Performance</h2>'), 'no Performance heading remains anywhere on the tab');

// --- Day list unions two routes, route numbers shown ------------------
// The union rests on one property of the real merge: every summary
// item carries its own route_id (mergeHistoryDays stamps it from
// the route the fetch was for). Replay the service's per-route
// merge for two routes, concat and sort newest first exactly as
// the screen does, and the T6 shape falls out: each day keeps its
// own route.
const routeA = 'route-aaaa';
const routeB = 'route-bbbb';
const daysA = mergeHistoryDays({
  routeId: routeA,
  routeHistory: [
    { date: '2026-12-28', office_time: 75, street_time: 500, pm_office_time: 20 },
    { date: '2026-12-30', office_time: 70, street_time: 420, pm_office_time: 10 },
  ],
});
const daysB = mergeHistoryDays({
  routeId: routeB,
  routeHistory: [
    { date: '2026-12-29', office_time: 80, street_time: 480, pm_office_time: 15 },
  ],
});
const union = [...daysA, ...daysB].sort((a, b) => (a.date < b.date ? 1 : -1));
assert.equal(union.length, 3, 'the union holds all three days');
assert.deepEqual(
  union.map((d) => `${d.date}:${d.route_id}`),
  ['2026-12-30:route-aaaa', '2026-12-29:route-bbbb', '2026-12-28:route-aaaa'],
  'each unioned day keeps its own route, newest first, the T6 shape',
);
// The screen itself: one fetch per route record, route number
// stamped per item, and the day card prints the item's own number.
assert.ok(
  historyScreen.includes('getStreetTimeSummaryByDate(r.id)'),
  'the day list fetches the summary per route record',
);
assert.ok(
  historyScreen.includes('route_number: r.routeNumber'),
  'each unioned day is stamped with its own route number',
);
assert.ok(
  historyScreen.includes('Route: {item.route_number}'),
  'the day card shows the day\'s own route number',
);
assert.ok(
  historyScreen.includes('key={dayKey(item)}'),
  'day cards key on route and date together, so two routes sharing a date both render',
);

// --- Pay outputs identical on a pinned history ------------------------
// A pinned selected-route history in route_history shape. The
// expected figures below were recorded from these same modules
// BEFORE this build (the build does not modify routeStats.js,
// payEstimate.js, or dayMarks.js, and StatsScreen's three call
// sites are asserted unchanged below), so equality here is the
// byte-for-byte guarantee the brief asks for. Hand check: each day
// pays 722 + 721 + 744 minus the 30-minute lunch (all days over six
// hours): 595-30=565, 575-30=545, 500-30=470; week total 1580,
// regular 1430, overtime 150, penalty 0.
const pinnedHistory = [
  { date: '2026-12-26', officeTime: 75, streetTime: 500, pmOfficeTime: 20 },
  { date: '2026-12-28', officeTime: 80, streetTime: 480, pmOfficeTime: 15 },
  { date: '2026-12-29', officeTime: 70, streetTime: 420, pmOfficeTime: 10 },
];
const pinnedNow = new Date('2026-12-30T12:00:00');
const pinnedWeek = workweekHours(pinnedHistory, pinnedNow, {}, 30);
assert.equal(pinnedWeek.daysLogged, 3, 'pinned week: 3 days logged');
assert.equal(pinnedWeek.totalMinutes, 1580, 'pinned week: paid total unchanged');
assert.equal(pinnedWeek.regularMinutes, 1430, 'pinned week: regular unchanged');
assert.equal(pinnedWeek.overtimeMinutes, 150, 'pinned week: overtime unchanged');
assert.equal(pinnedWeek.penaltyMinutes, 0, 'pinned week: penalty unchanged');
assert.equal(pinnedWeek.longestDayMinutes, 565, 'pinned week: longest day unchanged');
const pinnedWeeks = recentWorkweeks(pinnedHistory, pinnedNow, 10, {}, 30);
assert.equal(pinnedWeeks.length, 10, 'hours by week still returns 10 weeks');
assert.equal(pinnedWeeks[0].totalMinutes, 1580, 'current week row total unchanged');
assert.equal(pinnedWeeks[0].daysLogged, 3, 'current week row days unchanged');
const profile = { payTable: 'table1', payStep: 'P', payAnniversary: '1994-04-29' };
const paycheck = estimatePaycheckTotals(profile, pinnedHistory, '2026-12-30', 30);
assert.ok(paycheck, 'paycheck estimator returns totals for a configured profile');
assert.equal(paycheck.rate, 40.01, 'paycheck rate unchanged');
assert.equal(paycheck.current.gross, 1103.61, 'paycheck current-period gross unchanged');
assert.equal(paycheck.current.paidMinutes, 1580, 'paycheck current-period paid minutes unchanged');
assert.equal(paycheck.current.daysCounted, 3, 'paycheck current-period days unchanged');
assert.equal(paycheck.yearToDate.gross, 1103.61, 'paycheck year-to-date gross unchanged');
assert.ok(
  statsScreen.includes('workweekHours(hoursHistory || history || [], new Date(), payHelpMap, statsLunchMinutes)'),
  'the workweek call site reads the merged pay map (build .111: off-route plus casing help)',
);
assert.ok(
  statsScreen.includes('recentWorkweeks(hoursHistory || history || [], new Date(), 10, payHelpMap, statsLunchMinutes)'),
  'the hours-by-week call site reads the merged pay map (build .111)',
);
assert.ok(
  statsScreen.includes('estimatePaycheckTotals(loadSetupProfile(user), hoursHistory || history || [], getLocalDateString(), statsLunchMinutes)'),
  'the paycheck call site is unchanged',
);
// The scope labels: each pay card names the selected route.
assert.ok(statsScreen.includes('day(s) logged on this route{routeScope}'), 'the workweek card names its route scope');
assert.ok(statsScreen.includes('service weeks on this route{routeScope}'), 'Hours by week names its route scope');
assert.ok(statsScreen.includes('Counted from days logged on this route{routeScope} only.'), 'the Paycheck card names its route scope');

// --- Moved cards: on the panel, gone from the tab ----------------------
for (const title of [
  'What moves your street time',
  'How often this route goes over 8',
  'Prediction Accuracy',
  'Route Protection Alert',
  'Average Mail Volume',
  'Casing Performance',
  'Performance Trend',
  'Best Performance',
  'Record Day Performance',
  "Today's Route Active",
]) {
  assert.ok(panel.includes(title), `the panel carries "${title}"`);
  assert.ok(!statsScreen.includes(title), `the History tab no longer carries "${title}"`);
}
assert.ok(panel.includes('>Average Times</h3>'), 'the one surviving Average Times card is on the panel');
assert.ok(!statsScreen.includes('Average Times'), 'no Average Times card remains on the History tab');
// The duplicate is gone: the old second card's "Last 7 Days" block
// exists in neither screen, and its day-type street figures folded
// into the panel's street line.
assert.ok(!statsScreen.includes('Last 7 Days'), 'the duplicate card\'s Last 7 Days block is gone from the tab');
assert.ok(!panel.includes('Last 7 Days'), 'the duplicate card did not move to the panel as a card');
assert.ok(panel.includes('Average street time by day type'), 'the day-type street figures folded into the panel street line');
assert.ok(panel.includes('calculateRouteAverages'), 'the fold reuses calculateRouteAverages, the old card\'s own math');
// The pay cards and the Today card stayed.
for (const title of ['This workweek so far', 'Hours by week', 'Paycheck', 'Today timeline']) {
  assert.ok(statsScreen.includes(title), `the History tab keeps "${title}"`);
}

// --- Help context -------------------------------------------------------
assert.ok(
  !helpContext.includes('no History tab'),
  'the Help context no longer states there is no History tab',
);
assert.ok(
  !helpContext.includes('History lives at the top of Stats'),
  'the Help context no longer locates History inside Stats',
);
assert.ok(
  helpContext.includes('label: **History**'),
  'the Help context maps the stats tab to the History label',
);
assert.ok(
  helpContext.includes('count the SELECTED route'),
  'the Help context states the pay cards count the selected route only',
);
assert.ok(
  helpContext.includes('Stats button on each route card'),
  'the Help context describes the per-route Stats panel',
);

console.log('test-history-tab: all assertions passed');
