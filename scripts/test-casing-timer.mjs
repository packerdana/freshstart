import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

import {
  CASING_CODE,
  casingByDate,
  casingHelpMinutes,
  casingLineForBlock,
  casingRouteKey,
  casingRowMatchesRoute,
  carveOfficeMinutes,
  mergeCasingIntoOffRouteMap,
} from '../src/utils/casing.js';
import { routeOnlyAccuracy, predictionScoreboard } from '../src/utils/endOfDayInsights.js';
import { predictionAccuracyFromCaptures } from '../src/utils/predictionAccuracy.js';
import { workweekHours } from '../src/utils/routeStats.js';
import { getLocalDateString } from '../src/utils/time.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * Casing another route: the "Double cased" timer (build .111,
 * checklist item 129; designed and ruled by Dana on the Dec 30,
 * 2026 call, every open question answered there).
 *
 * The rulings these pins hold:
 *  1. Entry is a "Double cased" checkbox on the Office screen;
 *     the route is named by picking one of his routes or typing
 *     the number.
 *  2. The timer starts cold, before his own day/route exists.
 *  3. Mid-morning it pauses his own AM office time and End
 *     casing returns him with no second tap (his office time is
 *     a derivation, so the pause IS the carve: the block comes
 *     out of route start to first 721 everywhere it is derived).
 *  4. The minutes are not his office time and teach his model
 *     nothing; leave and finish predictions advance by the full
 *     block minutes (the .106 pass-through treatment).
 *  5. The grade takes the actual casing minutes out of both
 *     sides: Dana's example (number 4:30, casing 55, back 4:45,
 *     own route on pace) grades on time, not 15 late.
 *  6. No expected-time prompt: Start Route closes a running
 *     timer at that moment, stamped, and the End of Day Report
 *     flags the closure on the block's line.
 *  7. The report names each block "Cased Route 24: 40 min" in
 *     Special Conditions; in the pay split the minutes sit
 *     inside "Helping other routes" (paid throughout).
 *  8. The minutes never write into the other route's history:
 *     a help block's row stays on the helper's day route.
 *  9. Multiple blocks in one morning add together.
 * 10. Q3: starting the cased route as his day folds the block
 *     into that route's office time; never starting any route
 *     leaves the block on his home route's record as help.
 *
 * Pins: (1) the wiring by source read; (2) the pure math
 * replayed (carve cases, grade, captures, pay); (3) the REAL
 * casingService replayed against a functional in-memory
 * supabase (scripts/stubs-casing/): cold start, plain end, the
 * Start Route backstop stamp, the attach and fold, the
 * never-started case; (4) the REAL predictionService replayed
 * with and without the casing term. Whether it feels right on
 * the phone is Dana's check.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const span = (src, from, to) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `span start found: ${from}`);
  const b = to ? src.indexOf(to, a) : src.length;
  assert.ok(b > a, `span end found after start: ${to}`);
  return src.slice(a, b);
};

/* ---- (1) Source pins ---------------------------------------- */

const today = read('../src/components/screens/TodayScreen.jsx');
const street = read('../src/components/screens/WaypointsScreen.jsx');
const stats = read('../src/components/screens/StatsScreen.jsx');
const routeStatsScreen = read('../src/components/screens/RouteStatsScreen.jsx');
const eod = read('../src/components/shared/EndOfDayReport.jsx');
const predSvc = read('../src/services/predictionService.js');
const casingSvc = read('../src/services/casingService.js');
const historySvc = read('../src/services/streetTimeHistoryService.js');

/* The checkbox is the door, in Dana's words, on the Office
 * screen, gated to before Start Route like the load card. */
assert.ok(today.includes('>Double cased</span>'), 'Office screen lost the Double cased checkbox');
assert.ok(today.includes('checked={casingOpen || !!casingSession}'), 'Double cased checkbox is not wired to the pop-out');
assert.ok(today.includes('End casing'), 'Office casing card lost End casing');
assert.ok(today.includes('Start casing timer'), 'Office casing card lost the start button');
assert.ok(today.includes('casingRouteInput'), 'typed route entry missing');
assert.ok(today.includes('casingPickedRouteId'), 'picked route entry missing');

/* The service records under the letter code with the route in
 * metadata, and owns the attach. */
assert.ok(casingSvc.includes("CASING_CODE"), 'casing service lost the DCAS code');
assert.ok(casingSvc.includes('casing_route'), 'casing service lost the route metadata');
assert.ok(casingSvc.includes('attachCasingRowsToRoute'), 'casing service lost the Start Route attach');
assert.ok(casingSvc.includes('folded_into_office'), 'casing service lost the fold stamp');
assert.ok(casingSvc.includes("auto_ended: true"), 'casing service lost the backstop stamp');

/* Start Route: the backstop close runs inside the handler, and
 * the capture branch attaches and carves before the office
 * capture lands. */
const startRouteBody = span(today, 'const handleStartRoute = async () => {', 'const handleStartRoutePopupOk');
assert.ok(startRouteBody.includes("endCasingSession({ autoEnded: 'start_route' })"), 'Start Route does not close a running casing timer');
assert.ok(startRouteBody.includes('attachCasingRowsToRoute'), 'Start Route does not attach the casing rows');
assert.ok(startRouteBody.includes('carveOfficeMinutes'), 'Start Route capture is not carved');

/* End Tour: the safety close and the fallback carve. */
const completeClickBody = span(today, 'const handleCompleteRouteClick = async', 'const handleCompleteRoute = async');
assert.ok(completeClickBody.includes("endCasingSession({ autoEnded: 'end_tour' })"), 'End Tour does not close a stranded casing timer');
const completeBody = span(today, 'const handleCompleteRoute = async', 'const handleForgotRouteCorrect');
assert.ok(completeBody.includes('Casing fallback carve'), 'End Tour lost the fallback carve');
assert.ok(completeBody.includes('casingBlocks: todayCasingBlocks'), 'report data lost the casing blocks');
assert.ok(completeBody.includes('casingMinutes: todayCasing.helpMinutes'), 'report insights lost today\'s casing minutes');
assert.ok(completeBody.includes('casingByDate: casingMap'), 'report insights lost the casing map');
assert.ok(completeBody.includes("'DCAS': todayCasing.helpMinutes"), 'day-details gross lost the casing minutes');
assert.ok(completeBody.includes('casingRows: casingRowsForNotes'), 'day notes lost the casing rows');

/* Cancel Route names and ends a running casing timer too
 * (item 120's treatment, extended). */
const cancelBody = span(today, 'const handleCancelRoute = async () => {', 'const totalStreetMinutesFromEnded');
assert.ok(cancelBody.includes('The casing timer is still running'), 'Cancel Route does not name a running casing timer');

/* The prediction: Today passes the live term, Waypoints passes
 * it at the anchor and at the freeze (so the frozen number
 * holds the actual minutes exactly once), Stats passes today's. */
assert.ok(today.includes('casingMinutes: casingPredictionMinutes'), 'Today prediction lost the casing term');
assert.equal(street.split('casingMinutes: await casingMinutesForPrediction()').length - 1, 2, 'Waypoints must pass the casing term at the anchor AND the freeze');
assert.ok(stats.includes('casingMinutes: casingMap[getLocalDateString()]?.helpMinutes || 0'), 'Stats today prediction lost the casing term');
assert.ok(predSvc.includes('options?.casingMinutes'), 'predictionService lost the casing option');
assert.ok(predSvc.includes('casingMinutes: casingShiftMinutes'), 'prediction does not expose its casing minutes');

/* Pay: Stats and the per-route panel read the merged map for
 * pay, and the unmerged map for accuracy. */
assert.ok(stats.includes('workweekHours(hoursHistory || history || [], new Date(), payHelpMap'), 'Stats workweek lost the merged pay map');
assert.ok(stats.includes('recentWorkweeks(hoursHistory || history || [], new Date(), 10, payHelpMap'), 'Stats weeks lost the merged pay map');
assert.ok(routeStatsScreen.includes('predictionAccuracyFromCaptures(rows || [], offRouteMap, { casingMap })'), 'RouteStats accuracy lost the casing map');
assert.ok(routeStatsScreen.includes('offRouteMap: payHelpMap'), 'RouteStats pay paths lost the merged map');

/* History agreement: the derived 722 is carved in the summary,
 * the day detail, and this screen's own today timeline. */
assert.ok(historySvc.includes("'DCAS': 'Cased Another Route'"), 'history service lost the DCAS name');
assert.equal(historySvc.split('carveOfficeMinutes(').length - 1, 2, 'history service must carve both derived 722s');
assert.ok(stats.includes('carveOfficeMinutes(rawDerived722, todayOps'), 'Stats today timeline lost the carve');

/* The End of Day line, Dana's shape, in Special Conditions,
 * with the backstop flag on the block's own line. */
assert.ok(eod.includes('Cased {block.route}: {block.minutes} min'), 'EOD lost the Cased Route line');
assert.ok(eod.includes('The timer was still running when you tapped Start Route'), 'EOD lost the backstop flag');
assert.ok(eod.includes('(casingBlocks && casingBlocks.length > 0)'), 'Special Conditions does not open for casing alone');

/* What's New carries the build on top. */
assert.equal(RELEASES[0].id, '2026.12.117', "What's New entry for the current build is on top");
assert.ok(RELEASES.find((r) => r.id === '2026.12.111').bullets.some((b) => b.includes('Double cased')), "What's New lost the Double cased bullet");

console.log('casing timer: source pins ok');

/* ---- (2) Pure math replays ---------------------------------- */

const day = getLocalDateString();
const at = (h, m) => { const d = new Date(`${day}T00:00:00`); d.setHours(h, m, 0, 0); return d; };
const block = (sh, sm, eh, em, meta = {}) => ({
  code: CASING_CODE,
  date: day,
  start_time: at(sh, sm).toISOString(),
  end_time: at(eh, em).toISOString(),
  duration_minutes: Math.round((at(eh, em) - at(sh, sm)) / 60000),
  metadata: meta,
});
const spanStart = at(7, 30).getTime();
const spanEnd = at(9, 0).getTime(); // first 721: raw derived morning = 90

/* Carve: a cold block entirely before his start time was never
 * in the derivation and comes out as zero. */
assert.equal(carveOfficeMinutes(90, [block(6, 50, 7, 20)], spanStart, spanEnd), 90, 'cold block before start: no carve');
/* A mid-morning block inside the span comes out whole: this is
 * the pause, and End casing needs no resume because the
 * derivation never counted it. */
assert.equal(carveOfficeMinutes(90, [block(7, 45, 8, 25)], spanStart, spanEnd), 50, 'mid-morning block: carved whole');
/* A straddling block comes out by its overlap only. */
assert.equal(carveOfficeMinutes(90, [block(7, 10, 7, 50)], spanStart, spanEnd), 70, 'straddle: overlap only');
/* Two blocks add together (ruling 9). */
assert.equal(carveOfficeMinutes(90, [block(7, 40, 8, 0), block(8, 10, 8, 35)], spanStart, spanEnd), 45, 'two blocks add');
/* Folded: a block on the route he then carried is his own
 * office time. The part inside the span was already counted;
 * the part before his start time is added back. */
assert.equal(carveOfficeMinutes(90, [block(6, 55, 7, 35, { folded_into_office: true })], spanStart, spanEnd), 125, 'folded block: pre-start part added back');
assert.equal(carveOfficeMinutes(90, [block(7, 40, 8, 10, { folded_into_office: true })], spanStart, spanEnd), 90, 'folded block inside the span: unchanged');

/* By-date shape: minutes split help vs folded; the EOD line is
 * Dana's shape. */
{
  const map = casingByDate([
    block(7, 40, 8, 20, { casing_route: '24' }),
    block(8, 30, 8, 55, { casing_route: '31' }),
    block(6, 55, 7, 35, { casing_route: '24', folded_into_office: true }),
  ]);
  const entry = map[day];
  assert.equal(entry.minutes, 105, 'by-date total');
  assert.equal(entry.helpMinutes, 65, 'by-date help');
  assert.equal(entry.foldedMinutes, 40, 'by-date folded');
  assert.equal(casingLineForBlock(entry.blocks[0]), 'Cased Route 24: 40 min', 'the EOD line shape');
  assert.equal(casingHelpMinutes([block(7, 40, 8, 20), block(6, 55, 7, 35, { folded_into_office: true })]), 40, 'help minutes skip folded');
}

/* Route matching for the fold: his decorations all name the
 * same route; a different number does not match. */
assert.equal(casingRouteKey('C025'), casingRouteKey('25'));
assert.equal(casingRouteKey('Route 24'), casingRouteKey('24'));
assert.ok(casingRowMatchesRoute(block(7, 0, 7, 10, { casing_route: '25' }), { routeId: 'r-x', routeNumber: 'C025' }), 'typed 25 folds into C025');
assert.ok(!casingRowMatchesRoute(block(7, 0, 7, 10, { casing_route: '31' }), { routeId: 'r-x', routeNumber: 'C025' }), 'route 31 does not fold into C025');
assert.ok(casingRowMatchesRoute(block(7, 0, 7, 10, { casing_route_id: 'r-x' }), { routeId: 'r-x', routeNumber: 'C025' }), 'picked id folds');

/* The grade (ruling 5): the frozen number holds the actual
 * casing minutes (it froze at Leave, after casing ended) and
 * the actual day holds them, so they come out of both sides.
 * Dana's worked example: on pace on his own route, back at
 * 4:45 with 55 minutes of casing in the day and in the number:
 * on time, not 15 late. The route-only clock-out takes the
 * casing out, and off-route extra still comes out of the miss. */
{
  const acc = routeOnlyAccuracy('16:45', '16:45', 0, 55);
  assert.equal(acc.miss, 0, 'Dana\'s example grades on time');
  assert.equal(acc.casingMinutes, 55);
  assert.equal(acc.routeOnlyClockOutMinutes, 16 * 60 + 45 - 55, 'route-only clock-out sheds the casing');
  const withHelp = routeOnlyAccuracy('16:45', '17:05', 20, 55);
  assert.equal(withHelp.miss, 0, 'off-route extra still comes out of the miss');
  const plain = routeOnlyAccuracy('16:30', '16:45', 0, 0);
  assert.equal(plain.miss, 15, 'no casing recorded: the old math, untouched');
}

/* The scoreboard carries the day\'s casing on its row. */
{
  const history = [{
    date: '2026-12-20',
    actualClockOut: '16:45',
    dailyLog: { morningPrediction: { clockOut: '16:45' } },
  }];
  const board = predictionScoreboard(history, {
    todayDate: day,
    casingByDate: { '2026-12-20': { minutes: 55, helpMinutes: 55, foldedMinutes: 0, blocks: [] } },
  });
  assert.equal(board.morning.rows[0].miss, 0, 'scoreboard grades the casing day on time');
  assert.equal(board.morning.rows[0].casingMinutes, 55, 'scoreboard row carries the casing minutes');
}

/* The Stats accuracy card sheds casing from both sides and
 * leaves folded minutes in. */
{
  const history = [{
    date: '2026-12-20',
    actualClockOut: '16:45',
    dailyLog: { morningPrediction: { clockOut: '16:45' } },
  }];
  const graded = predictionAccuracyFromCaptures(history, {}, { casingMap: { '2026-12-20': { helpMinutes: 55 } } });
  assert.equal(graded.rows[0].error, 0, 'captures grade on time');
  assert.equal(graded.rows[0].predicted, 16 * 60 + 45 - 55, 'predicted sheds the casing');
  assert.equal(graded.rows[0].actual, 16 * 60 + 45 - 55, 'actual sheds the casing');
  const folded = predictionAccuracyFromCaptures(history, {}, { casingMap: { '2026-12-20': { helpMinutes: 0, minutes: 55, foldedMinutes: 55 } } });
  assert.equal(folded.rows[0].predicted, 16 * 60 + 45, 'folded minutes stay in the grade');
}

/* Pay (ruling 7): through the merged map the casing minutes
 * are paid and land on the helping line; unmerged, they are
 * nowhere in the split. Folded minutes never merge (they are
 * already inside the day's office figure). */
{
  const historyDay = {
    date: day, officeTime: 90, streetTime: 330, pmOfficeTime: 0, dailyLog: {},
  };
  const casingMap = { [day]: { minutes: 40, helpMinutes: 40, foldedMinutes: 0, blocks: [] } };
  const merged = mergeCasingIntoOffRouteMap({}, casingMap);
  const withCasing = workweekHours([historyDay], new Date(), merged, 30);
  assert.equal(withCasing.offRouteMinutes, 40, 'casing lands on the helping line');
  assert.equal(withCasing.routePaidMinutes, 390, 'own-route line unchanged');
  assert.equal(withCasing.totalMinutes, 430, 'casing minutes are paid');
  const without = workweekHours([historyDay], new Date(), {}, 30);
  assert.equal(without.offRouteMinutes, 0, 'unmerged: no helping minutes');
  assert.equal(without.totalMinutes, 390, 'unmerged: casing unpaid in the split');
  const foldedMerged = mergeCasingIntoOffRouteMap({}, { [day]: { minutes: 40, helpMinutes: 0, foldedMinutes: 40, blocks: [] } });
  assert.equal(foldedMerged[day], undefined, 'folded minutes never merge into pay help');
}

console.log('casing timer: pure math pins ok');

/* ---- (3) casingService replay -------------------------------- */

register('./stubs-casing/loader.mjs', import.meta.url);

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
};

const { casingService } = await import('../src/services/casingService.js');
const { __tables } = await import('./stubs-casing/supabase.mjs');
const rows = __tables.operation_codes;
const minsAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();
const setAge = (row, m) => { row.start_time = minsAgo(m); };

/* Cold start (ruling 2): no route, no day, the block still
 * records, named by the typed number. A second start returns
 * the same block instead of stacking. */
let blockA;
{
  blockA = await casingService.startCasingSession({ routeId: null, casingRoute: '24' });
  assert.equal(blockA.code, 'DCAS', 'cold start records a DCAS row');
  assert.equal(blockA.route_id, null, 'cold start needs no day route');
  assert.equal(blockA.metadata.casing_route, '24', 'typed route rides the row');
  const again = await casingService.startCasingSession({ routeId: null, casingRoute: '99' });
  assert.equal(again.id, blockA.id, 'no stacking: the open block is returned');
  const active = await casingService.getActiveCasingSession();
  assert.equal(active.id, blockA.id, 'the cold block is the active one');
  setAge(rows.find((r) => r.id === blockA.id), 40);
  const ended = await casingService.endCasingSession();
  assert.equal(ended.duration_minutes, 40, 'plain end records the block');
  assert.equal(ended.metadata.auto_ended, undefined, 'a hand end carries no backstop stamp');
}

/* The Start Route backstop (ruling 6): the closure is stamped
 * with its reason, the way .110 stamps its backstops. */
let blockB;
{
  blockB = await casingService.startCasingSession({ routeId: 'route-25', casingRoute: '31' });
  setAge(rows.find((r) => r.id === blockB.id), 25);
  const ended = await casingService.endCasingSession({ autoEnded: 'start_route' });
  assert.equal(ended.duration_minutes, 25, 'backstop records the minutes that ran');
  assert.equal(ended.metadata.auto_ended, true, 'backstop stamps the row');
  assert.equal(ended.metadata.auto_end_reason, 'start_route', 'backstop names its reason');
  const byDate = casingByDate(await casingService.fetchTodayCasingRows());
  assert.equal(byDate[day].helpMinutes, 65, 'two blocks add for the day');
  assert.equal(casingLineForBlock(byDate[day].blocks[0]), 'Cased Route 24: 40 min', 'the EOD line from real rows');
  assert.equal(byDate[day].blocks[1].autoEnded, true, 'the report flag reads off the row');
}

/* The attach (rulings 8 and 10): his day starts on route 24.
 * The picked block folds, the typed-24 block folds, the
 * route-31 block stays help and moves onto HIS day route —
 * nothing lands on route 31. */
let blockC;
{
  blockC = await casingService.startCasingSession({ routeId: 'route-25', casingRoute: 'Route 24', casingRouteId: 'route-24' });
  setAge(rows.find((r) => r.id === blockC.id), 15);
  await casingService.endCasingSession();

  const attached = await casingService.attachCasingRowsToRoute('route-24', '24');
  const byId = Object.fromEntries(attached.map((r) => [r.id, r]));
  assert.equal(byId[blockC.id].metadata.folded_into_office, true, 'picked route folds when he starts it');
  assert.equal(byId[blockA.id].metadata.folded_into_office, true, 'typed number folds when he starts that route');
  assert.equal(byId[blockB.id].metadata.folded_into_office, false, 'another route stays help');
  assert.equal(byId[blockB.id].route_id, 'route-24', 'the help block moves onto his day route');
  assert.ok(rows.every((r) => r.route_id !== 'route-31'), 'nothing writes into the other route');
  const forRoute24 = await casingService.fetchCasingRows('route-24');
  assert.equal(forRoute24.length, 3, 'the day route holds the morning\'s blocks');
  const forRoute31 = await casingService.fetchCasingRows('route-31');
  assert.equal(forRoute31.length, 0, 'the helped route\'s record is untouched');
  assert.equal(casingHelpMinutes(forRoute24), 25, 'after the fold only the help block grades out');
}

/* Never started (ruling 10, second half): a block on a day he
 * never starts any route stays on his home route's record as
 * help given. */
{
  const blockD = await casingService.startCasingSession({ routeId: 'route-25', casingRoute: '44' });
  setAge(rows.find((r) => r.id === blockD.id), 10);
  await casingService.endCasingSession();
  const homeRows = await casingService.fetchCasingRows('route-25');
  assert.equal(homeRows.length, 1, 'the unstarted day\'s block stays home');
  assert.equal(homeRows[0].id, blockD.id);
  assert.notEqual(homeRows[0].metadata.folded_into_office, true, 'no fold without a day start');
  assert.equal(casingHelpMinutes(homeRows), 10, 'it reads as help given');
}

console.log('casing timer: service replay ok');

/* ---- (4) predictionService replay ----------------------------- */

{
  const { calculateFullDayPrediction } = await import('../src/services/predictionService.js');
  const cfg = { startTime: '07:30', dpsTime: 0 };
  const mail = { dps: 500, flats: 100, letters: 800, parcels: 40, sprs: 30, safetyTalk: 0, hasBoxholder: false };
  const base = await calculateFullDayPrediction(mail, cfg, [], [], 'route-1', 0, {}, null, {});
  const one = await calculateFullDayPrediction(mail, cfg, [], [], 'route-1', 0, {}, null, { casingMinutes: 40 });
  const two = await calculateFullDayPrediction(mail, cfg, [], [], 'route-1', 0, {}, null, { casingMinutes: 65 });
  assert.equal((one.leaveOfficeTime - base.leaveOfficeTime) / 60000, 40, 'leave advances by the block minutes');
  assert.equal((one.clockOutTime - base.clockOutTime) / 60000, 40, 'finish advances by the block minutes');
  assert.equal((one.projectedDepartTime - base.projectedDepartTime) / 60000, 40, 'depart advances with them');
  assert.equal((two.clockOutTime - base.clockOutTime) / 60000, 65, 'two blocks advance by their sum');
  assert.equal(one.casingMinutes, 40, 'the prediction exposes its casing minutes');
  assert.equal(base.casingMinutes, 0, 'no casing, no shift');
}

console.log('casing timer: prediction replay ok');
console.log('test-casing-timer: all pins passed');
