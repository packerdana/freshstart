import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

/**
 * Trap-audit batch pin (build .110; checklist items 114-124
 * and 127).
 *
 * Dana walked the Dec 30, 2026 trap audit item by item and
 * ruled on each; this build is the batch he ordered ("build
 * that batch and then push it"). Every item was a door that
 * was missing, one-way, or lying:
 *
 *  114 the Work Off Route 3x "auto-end" only changed the
 *      screen; nothing was recorded, and End Tour could leave
 *      a session open. Now the 3x end and the End Tour backstop
 *      both run the real end, stamp the row, and the End of Day
 *      Report flags it with a minutes fix.
 *  115 "NO, FORGOT TO END" showed expected minutes and recorded
 *      actual hours. endOffRouteActivity takes a duration
 *      override now, and the modal passes the expected minutes.
 *  116 "Back Out to Street (pause 744)" rendered only for
 *      Back-to-Office 744s; it renders for every running 744.
 *  117 the split-day stamp landed on the Back to Office tap,
 *      before the choice; it lands in the two picking handlers.
 *  118 zeroing 744 in Fix Day left the timeline row standing;
 *      the save now removes the deterministic row too.
 *  119 the off-route timer gains "Started by mistake? Void it"
 *      (delete the open row, resume the paused timer).
 *  120 Cancel Route names an active off-route session in its
 *      confirm and ends it as part of the cancel.
 *  121 Move Day asked the overwrite question blind; it asks
 *      only when the destination has a record, and Cancel
 *      aborts the move.
 *  122 the running Load Truck card gains the void
 *      (cancelLoadTruck: state cleared, nothing recorded).
 *  123 route switching mid-day is refused on both surfaces.
 *  124 the orange Street timer card gains the void for a
 *      running non-lunch break (the store's cancelBreak).
 *  127 the finish fork gains a Cancel door: dismissal stamped
 *      to the current completion, no state change, and tapping
 *      the completed final stop re-opens the fork.
 *
 * These pins: (1) each item's wiring by source read; (2) a
 * replay of the REAL offRouteService against a functional
 * in-memory supabase (scripts/stubs-offroute/): the override
 * records exactly the expected minutes, the auto-end stamps
 * the row, the void deletes the row and resumes the street,
 * the duration fix rewrites the row, and a second end finds
 * nothing (no double-ending); (3) a replay of the REAL
 * breakStore: cancelLoadTruck clears a running load recording
 * nothing, refuses when idle, and cancelBreak still discards
 * a seeded running break; (4) the fork dismissal helpers
 * replayed pure. Whether it feels right on the phone is
 * Dana's check.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const span = (src, from, to) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `span start found: ${from}`);
  const b = to ? src.indexOf(to, a) : src.length;
  assert.ok(b > a, `span end found after start: ${to}`);
  return src.slice(a, b);
};

/* ---- (1) Source pins, item by item --------------------------- */

const offRoute = read('../src/services/offRouteService.js');
const modal = read('../src/components/shared/WorkOffRouteModal.jsx');
const today = read('../src/components/screens/TodayScreen.jsx');
const street = read('../src/components/screens/WaypointsScreen.jsx');
const routesScreen = read('../src/components/screens/RoutesScreen.jsx');
const fixDay = read('../src/components/shared/FixDayEditor.jsx');
const pmSync = read('../src/services/pmOfficeSyncService.js');
const breakStoreSrc = read('../src/stores/breakStore.js');
const eod = read('../src/components/shared/EndOfDayReport.jsx');
const eodCard = read('../src/components/shared/eod/AutoEndedOffRouteCard.jsx');

/* 115: the override exists in the service and the modal's
 * correction passes the expected minutes. */
assert.ok(offRoute.includes('overrideDurationMinutes'), '115: endOffRouteActivity accepts a duration override');
assert.ok(offRoute.includes('durationMinutes = opts.overrideDurationMinutes;'), '115: the override replaces the elapsed span');
assert.ok(modal.includes('overrideDurationMinutes: expectedDuration'), '115: NO, FORGOT TO END passes the expected minutes');

/* 114: the 3x branch ends for real BEFORE the stage shows, the
 * End Tour backstop stamps its end, the report gets the rows,
 * and the report renders the flag card with the fix. */
const stageEffect = span(modal, 'elapsedTime >= expectedSeconds * 3', 'const formatTime');
assert.ok(stageEffect.includes("endOffRouteActivity({ autoEnded: 'three_x_expected' })"), '114: at 3x the modal runs the real end, stamped');
assert.ok(
  stageEffect.indexOf("endOffRouteActivity({ autoEnded: 'three_x_expected' })") < stageEffect.indexOf("setStage('auto-ended')"),
  '114: the end lands BEFORE the auto-ended stage shows, so its claims are true'
);
assert.ok(modal.includes('autoEndedSummary?.durationMinutes'), '114: the auto-ended stage shows the RECORDED minutes, not a screen clock');
assert.ok(today.includes("endOffRouteActivity({ resumeStreet: false, autoEnded: 'end_tour' })"), '114: End Tour ends an open session through the same path, stamped');
assert.ok(today.includes('const autoEndedOffRoute ='), '114: the completion handler collects the auto-ended rows');
assert.ok(today.includes('autoEndedOffRoute,'), '114: the rows ride reportData to the report');
assert.ok(offRoute.includes("select('id, date, code, start_time, end_time, duration_minutes, metadata')"), '114: the row fetch carries the id the fix writes by');
assert.ok(eod.includes("import AutoEndedOffRouteCard from './eod/AutoEndedOffRouteCard';"), '114: the report imports the flag card');
assert.ok(eod.includes('<AutoEndedOffRouteCard items={reportData.autoEndedOffRoute} />'), '114: the report renders the flag card');
assert.ok(eodCard.includes('updateOffRouteDuration(item.id, minutes)'), '114: the card fix writes through the service');
assert.ok(offRoute.includes('async updateOffRouteDuration(sessionId, minutes)'), '114: the service has the duration fix');

/* 119: the void exists in the service and on the modal's
 * timer-active stage. */
assert.ok(offRoute.includes('async voidOffRouteActivity()'), '119: the service has the void');
assert.ok(modal.includes('onClick={handleVoidActivity}'), '119: the timer stage wires the void button');
assert.ok(modal.includes("Void this off-route timer? It comes out of today's record completely, and your paused timer picks back up."), '119: the void asks first, in plain words');

/* 116: the gate is gone from the render and the pause in the
 * handler no longer asks for the flag. */
assert.ok(!today.includes('{backToOffice744 && !pmOfficeSession.is_paused && ('), '116: the back-to-office gate is off the render');
const pmCard = span(today, 'Back Out to Street for EVERY running 744', 'Back Out to Street (pause 744)');
assert.ok(pmCard.includes('{!pmOfficeSession.is_paused && ('), '116: the door renders for every running 744');
assert.ok(pmCard.includes('onClick={handleBackOutToStreet}'), '116: the door is wired to the existing handler');
const backOut = span(today, 'const handleBackOutToStreet = async () => {', 'const handleEndOffRouteNow = async () => {');
assert.ok(!backOut.includes('if (pmOfficeSession && backToOffice744)'), '116: the handler no longer requires the flag');
assert.ok(backOut.includes('if (!pmOfficeSession.is_paused)'), '116: the handler pauses a running 744 and skips an already-paused one');

/* 117: no stamp in handleBackToOffice; the stamp lives in the
 * helper and lands in both picking handlers; the modal words
 * match the new behavior. */
const backToOffice = span(today, 'const handleBackToOffice = async () => {', 'const stampSplitDay = () => {');
assert.ok(!backToOffice.includes('withSplitDay('), '117: opening the choice no longer stamps the day split');
assert.ok(today.includes('const stampSplitDay = () => {'), '117: the stamp is one helper');
assert.ok(span(today, 'const handleBackToOffice722 = async () => {', 'const handleBackToOffice744').includes('stampSplitDay();'), '117: picking 722 stamps the day');
assert.ok(span(today, 'const handleBackToOffice744 = async () => {', 'const handleBackOutToStreet').includes('stampSplitDay();'), '117: picking 744 stamps the day');
assert.ok(today.includes('Picking office work makes today a split day.'), '117: the choice warning says when the split lands');
assert.ok(!today.includes('Pausing here makes today a split day.'), '117: the old warning, which the Never Mind path made a lie, is gone');

/* 118: the zero case removes the deterministic row in the same
 * save that zeroes route_history. */
assert.ok(pmSync.includes('export async function removePmOfficeFromHistory'), '118: the sync service has the remove');
assert.ok(pmSync.includes('`rw_744_${routeId}_${date}`'), '118: the remove targets the same deterministic row the sync writes');
assert.ok(span(pmSync, 'export async function removePmOfficeFromHistory', null).includes(".delete()"), '118: the remove deletes the row');
assert.ok(fixDay.includes("import { syncPmOfficeToHistory, removePmOfficeFromHistory } from '../../services/pmOfficeSyncService';"), '118: the editor imports the remove');
assert.ok(fixDay.includes('await removePmOfficeFromHistory({'), '118: the editor calls the remove on the zero case');

/* 120: the cancel names the session and ends it; both base
 * confirms stand verbatim. */
const cancel = span(today, 'const handleCancelRoute = async () => {', 'const totalStreetMinutesFromEnded');
assert.ok(cancel.includes("? 'collections (732)' : 'relay assistance (736)'"), '120: the cancel names the running activity');
assert.ok(cancel.includes('timer is still running. Cancelling ends it too, and its time is recorded.'), '120: the confirm says the cancel ends it and records the time');
assert.ok(cancel.includes('await offRouteService.endOffRouteActivity({ resumeStreet: false });'), '120: the cancel ends the session through the normal end path');
assert.ok(cancel.includes("'Cancel route start? This will stop the 721 and 744 timers. Your mail volume data will be kept.'"), '120: the with-744 base confirm stands verbatim');
assert.ok(cancel.includes("'Cancel route start? This will stop the 721 timer. Your mail volume data will be kept.'"), '120: the plain base confirm stands verbatim');

/* 121: the question is behind a real pre-check, and Cancel
 * aborts. The old blind question is gone. */
assert.ok(fixDay.includes('getTodayRouteHistory(fixDayMoveRouteId, fixDayRecord.date)'), '121: the move pre-checks the destination');
assert.ok(fixDay.includes('Cancel = do not move the day'), '121: the question, when asked, says Cancel means do not move');
assert.ok(fixDay.includes('if (!overwrite) return;'), '121: Cancel aborts the move');
assert.ok(!fixDay.includes('If the selected route already has data for'), '121: the old blind question is gone');

/* 122: the store gains the discard; the card wires it under
 * FINISH LOADING. */
const cancelLoad = span(breakStoreSrc, 'cancelLoadTruck: async () => {', '// === PACKAGE PICKUP TIMER');
assert.ok(cancelLoad.includes('loadTruckActive: false'), '122: the discard clears the running load');
assert.ok(cancelLoad.includes('await saveBreakState(get());'), '122: the discard saves the cleared state like cancelLunch');
assert.ok(!cancelLoad.includes('endLoadTruck'), '122: the discard never runs the recording end');
assert.ok(today.includes('const cancelLoadTruck = useBreakStore((state) => state.cancelLoadTruck);'), '122: the Office screen subscribes to the discard');
assert.ok(today.includes('if (!confirm("Void this load timer? It comes out of today\'s record completely.")) return;'), '122: the void asks first');
assert.ok(
  today.indexOf('✅ FINISH LOADING') < today.indexOf('onClick={handleOfficeVoidLoadTruck}'),
  '122: the void sits under FINISH LOADING on the running card'
);

/* 123: both surfaces refuse while a day is in progress, before
 * their switch confirms. */
const selectSpan = span(today, 'Select Route', '{/* December numbers');
assert.ok(selectSpan.includes('if (routeStarted) {'), '123: the Office picker checks the day first');
assert.ok(selectSpan.includes("You can't switch routes while a day is in progress."), '123: the refusal says why, in plain words');
assert.ok(
  selectSpan.indexOf('if (routeStarted) {') < selectSpan.indexOf('Are you sure you want to switch to'),
  '123: the refusal comes before the switch confirm'
);
assert.ok(routesScreen.includes('routeStarted, loadUserRoutes'), '123: the Routes screen reads the day-in-progress flag');
const routeSelect = span(routesScreen, 'const handleRouteSelect = (routeId) => {', 'if (statsRoute) {');
assert.ok(routeSelect.includes('if (routeStarted) {'), '123: the Routes screen refuses mid-day too');
assert.ok(routeSelect.includes("You can't switch routes while a day is in progress."), '123: the same refusal on the second surface');

/* 124: the Street card wires cancelBreak for a running break;
 * the lunch void block stands as it was. */
assert.ok(street.includes('const cancelBreak = useBreakStore((state) => state.cancelBreak);'), '124: the Street screen subscribes to cancelBreak');
assert.ok(street.includes('if (!confirm("Void this break? It comes out of today\'s record completely.")) return;'), '124: the break void asks first, in the void wording');
assert.ok(street.includes('{!lunchActive && breakActive && ('), '124: the break void renders only for a running non-lunch break');
assert.ok(street.includes('onClick={handleVoidBreak}'), '124: the button calls the break void');
assert.ok(street.includes('{lunchActive && ('), '124: the lunch void block still stands');

/* 127: TodayScreen dismisses and gates on the dismissal; the
 * Cancel door sits below the Mistake door; the Street tap on
 * the completed final stop routes back to the fork. */
assert.ok(today.includes('const [forkDismissed, setForkDismissed] = useState(false);'), '127: the dismissal is state on the Office screen');
assert.ok(today.includes('}) && !forkDismissed && ('), '127: the fork render honors the dismissal');
assert.ok(today.includes('const handleFinishForkCancel = () => {'), '127: the Cancel handler exists');
const forkDoors = span(today, 'finishForkVisible({', '{showCompletionDialog && (');
assert.ok(forkDoors.includes('onClick={handleFinishForkCancel}'), '127: the Cancel door is wired');
assert.ok(
  forkDoors.indexOf('That tap was a mistake') < forkDoors.indexOf('onClick={handleFinishForkCancel}'),
  '127: Cancel sits below the Mistake door'
);
assert.ok(street.includes('finalStopOf(waypoints)?.id === waypoint.id'), '127: the Street tap checks for the final stop');
assert.ok(street.includes('window.localStorage.removeItem(forkDismissalKey(currentRouteId, getLocalDateString()))'), '127: the tap clears the dismissal');
console.log('trap-audit batch: source pins ok');

/* ---- (2) finishCard dismissal helpers, replayed pure -------- */

const { forkDismissalKey, forkDismissalStamp, isForkDismissed, finishForkVisible } =
  await import('../src/utils/finishCard.js');

assert.equal(forkDismissalKey('route-1', '2026-12-30'), 'rw-fork-dismissed-route-1-2026-12-30', '127: the dismissal key is per route and day');
const finalDone = { status: 'completed', delivery_time: '2026-12-30T15:04:00.000Z' };
assert.equal(forkDismissalStamp(finalDone), '2026-12-30T15:04:00.000Z', '127: the stamp is the completion time');
assert.equal(forkDismissalStamp({ status: 'completed', delivery_time: null }), 'completed', '127: a completed stop with no time still stamps');
assert.equal(forkDismissalStamp({ status: 'pending', delivery_time: null }), null, '127: a pending stop has no stamp');
assert.equal(forkDismissalStamp(null), null, '127: no stop, no stamp');
assert.equal(isForkDismissed('2026-12-30T15:04:00.000Z', finalDone), true, '127: the same completion stays dismissed');
assert.equal(isForkDismissed('2026-12-30T09:00:00.000Z', finalDone), false, '127: an earlier completion stamp does not hold a later completion down');
assert.equal(isForkDismissed(null, finalDone), false, '127: no stamp, no dismissal');
assert.equal(isForkDismissed('2026-12-30T15:04:00.000Z', { status: 'pending', delivery_time: null }), false, '127: undoing the stop lifts the dismissal');
assert.equal(
  finishForkVisible({ finalStopDone: true, daySaved: false, pmOfficeRunning: false, flowOpen: false }),
  true,
  '127: the fork rule itself is unchanged (the dismissal gates it in the screen, not here)'
);
console.log('trap-audit batch: fork dismissal helpers ok');

/* ---- (3) offRouteService replay ------------------------------ */

register('./stubs-offroute/loader.mjs', import.meta.url);

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
};

const { offRouteService } = await import('../src/services/offRouteService.js');
const { __tables } = await import('./stubs-offroute/supabase.mjs');
const rows = __tables.operation_codes;
const { getLocalDateString } = await import('../src/utils/time.js');
const todayStr = getLocalDateString();
const minsAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();

/* 115: the override records exactly the expected minutes, with
 * the end at start + minutes, however long the timer ran. */
{
  const { offRouteSession } = await offRouteService.startOffRouteActivity('collections', 20, 'route-1', { location: 'Box A' });
  const row = rows.find((r) => r.id === offRouteSession.id);
  row.start_time = minsAgo(100); // the carrier forgot for 100 minutes

  const result = await offRouteService.endOffRouteActivity({ overrideDurationMinutes: 20 });
  assert.equal(result.endedOffRouteSession.duration_minutes, 20, '115: the recorded duration is the expected minutes, not the 100 that went by');
  assert.equal(
    new Date(result.endedOffRouteSession.end_time).getTime() - new Date(result.endedOffRouteSession.start_time).getTime(),
    20 * 60_000,
    '115: the recorded end is start + the expected minutes'
  );
  assert.equal(result.resumedStreetSession, null, '115: nothing was paused, so no street segment is invented');
}

/* 114: the auto-end records the real span and stamps the row;
 * the EOD fix then rewrites it; a second end finds nothing. */
let autoEndedId;
{
  const { offRouteSession } = await offRouteService.startOffRouteActivity('relay', 30, 'route-1', { helping_route: 'C26' });
  const row = rows.find((r) => r.id === offRouteSession.id);
  row.start_time = minsAgo(95);
  autoEndedId = row.id;

  const result = await offRouteService.endOffRouteActivity({ autoEnded: 'three_x_expected' });
  assert.equal(result.endedOffRouteSession.duration_minutes, 95, '114: the auto-end records the real span');
  assert.equal(result.endedOffRouteSession.metadata.auto_ended, true, '114: the row is stamped auto-ended');
  assert.equal(result.endedOffRouteSession.metadata.auto_end_reason, 'three_x_expected', '114: the row carries the reason');
  assert.equal(result.endedOffRouteSession.metadata.helping_route, 'C26', '114: the stamp keeps the row metadata');

  const fixed = await offRouteService.updateOffRouteDuration(autoEndedId, 45);
  assert.equal(fixed.duration_minutes, 45, '114: the EOD fix rewrites the recorded minutes');
  assert.equal(
    new Date(fixed.end_time).getTime() - new Date(fixed.start_time).getTime(),
    45 * 60_000,
    '114: the EOD fix moves the end to start + the fixed minutes'
  );

  await assert.rejects(
    () => offRouteService.endOffRouteActivity({ autoEnded: 'end_tour' }),
    /No active off-route timer found/,
    '114: no double-ending: a second end is refused, it cannot re-record the session'
  );
}

/* 119: the void deletes the open row and resumes the street
 * the start paused, recording nothing. */
{
  rows.push({
    id: 'seed-721', session_id: 'rw_111_carrier', date: todayStr, code: '721',
    code_name: 'Street Time', start_time: minsAgo(180), end_time: null,
    route_id: 'route-1', user_id: 'user-1',
  });
  const { offRouteSession } = await offRouteService.startOffRouteActivity('relay', 30, 'route-1', { helping_route: 'C26' });
  assert.equal(offRouteSession.metadata.paused_street, true, '119: the start paused the street segment');
  const seeded = rows.find((r) => r.id === 'seed-721');
  assert.ok(seeded.end_time, '119: the street segment was ended by the pause');

  const voided = await offRouteService.voidOffRouteActivity();
  assert.equal(voided.voidedOffRouteSession.id, offRouteSession.id, '119: the void reports the discarded session');
  assert.ok(!rows.some((r) => r.id === offRouteSession.id), '119: the open row is deleted, not ended');
  const resumed = rows.find((r) => r.code === '721' && r.end_time == null && r.id !== 'seed-721');
  assert.ok(resumed, '119: the paused street timer picks back up as a new segment');
  const recorded = await offRouteService.fetchOffRouteRows('route-1', { dates: [todayStr] });
  assert.ok(!recorded.some((r) => r.id === offRouteSession.id), '119: nothing about the voided session is recorded');

  const voidAgain = await offRouteService.voidOffRouteActivity();
  assert.equal(voidAgain, null, '119: voiding with nothing running is a no-op');
}
console.log('trap-audit batch: off-route replay ok');

/* ---- (4) breakStore replay ----------------------------------- */

const { default: useBreakStore } = await import('../src/stores/breakStore.js');
const { savedStates, clearCalls } = await import('./stubs/breakService.mjs');
const store = useBreakStore;

/* 122: the load discard refuses when idle, then clears a
 * running load recording nothing. */
{
  const idle = await store.getState().cancelLoadTruck();
  assert.deepEqual(idle, { ok: false }, '122: voiding with no load running refuses');

  await store.getState().startLoadTruck(25);
  assert.equal(store.getState().loadTruckActive, true, '122: the load is running');
  assert.equal(store.getState().loadTruckPackageCount, 25, '122: the load carries its count');

  const result = await store.getState().cancelLoadTruck();
  assert.deepEqual(result, { ok: true }, '122: the void reports the discard');
  const s = store.getState();
  assert.equal(s.loadTruckActive, false, '122: the load timer is gone');
  assert.equal(s.loadTruckTime, 0, '122: no load minutes survive');
  assert.equal(s.loadTruckStartTime, null, '122: no load start survives');
  assert.equal(s.loadTruckPackageCount, 0, '122: the count is cleared');
  assert.equal(s.loadDay, null, '122: no load day was recorded');
  assert.ok(!s.todaysBreaks.some((b) => /load/i.test(b?.type || '')), "122: Today's Breaks gained no load row");
  assert.equal(clearCalls.length, 0, '122: the discard saves the cleared state; it never nulls the server blob');
  const lastSave = savedStates[savedStates.length - 1];
  assert.equal(lastSave.loadTruckActive, false, '122: the saved state carries the cleared load');
}

/* 124: the store discard the new Street button calls still
 * throws a running break away and records nothing. */
{
  store.setState({
    breakActive: true,
    breakType: { id: 'break', label: 'Break', countDown: true, duration: 600 },
    breakStartTime: Date.now() - 60_000,
    breakTime: 540,
    breakEvents: [],
    todaysBreaks: [],
  });
  await store.getState().cancelBreak();
  const s = store.getState();
  assert.equal(s.breakActive, false, '124: the break timer is gone');
  assert.deepEqual(s.breakEvents, [], '124: no break event was recorded');
  assert.deepEqual(s.todaysBreaks, [], "124: Today's Breaks gained no row");
}
console.log('trap-audit batch: break store replay ok');

/* ---- What's New ---------------------------------------------- */

const { RELEASES } = await import('../src/whatsNew.js');
assert.equal(RELEASES[0].id, '2026.12.112', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.110');
assert.ok(own, 'the .110 entry is in the list');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, 'the .110 entry carries 3-5 bullets');
assert.ok(!JSON.stringify(own).includes('—'), 'the .110 entry has no em dashes');
assert.ok(/void/i.test(own.bullets.join(' ')), 'the .110 entry tells carriers about the voids');
assert.ok(/switch/i.test(own.bullets.join(' ')), 'the .110 entry tells carriers about the route-switch refusal');
assert.ok(/Cancel/.test(own.bullets.join(' ')), 'the .110 entry tells carriers about the fork Cancel');
console.log('trap-audit batch: whats-new ok');

console.log('test-trap-audit-batch: ok');
process.exit(0);
