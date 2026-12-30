import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Timer void pin (build .82; checklist item 78, team review
 * team-review-timer-void-2026-12-29.md).
 *
 * Dana, live on route Dec 29, 2026: "I accidentally hit pick up
 * packages timer and I don't have a way to delete any timers." His
 * accidental pickup (2:35:47-2:40:37 PM, 5 minutes, a pickup that
 * never happened; his real one was 9:48-9:51 AM) wrote a PKUP row
 * whose minutes were being carved out of that stretch's learning.
 * The team's call: a same-day void that HARD-DELETES the timer
 * everywhere it landed. An ended timer lives in exactly four
 * places (the operation_codes row, breakEvents,
 * waypointPausedSeconds, the display lists) and every consumer
 * re-reads those fresh, so the unwind is: event out, pause
 * restored, entry out, row deleted by route + date + code +
 * start_time. No tombstone: no reader selects metadata, so a
 * voided flag would be invisible to the carve-out query.
 *
 * These pins replay Dana's Dec 29 shape against the pure planner
 * (utils/timerVoid): two pickups in one day, a bathroom comfort
 * stop, a lunch, a Load Truck line in the middle of Today's
 * Breaks. Voiding the accidental pickup must release its learning
 * carve-out and leave the real pickup, the lunch and the bathroom
 * exactly as they were. Whether it feels right with gloves on is
 * Dana's phone check.
 */

const {
  opCodeForTimerEvent,
  timerRowKeyForEvent,
  matchTodaysBreaksIndex,
  matchEventForTodaysBreaksEntry,
  unwindTimerEvent,
  localDateStringFor,
} = await import('../src/utils/timerVoid.js');
const { carveOutByDate } = await import('../src/utils/offRoute.js');
const { pickupBreakEvent, pickupTodaysBreaksEntry, resolvePickupEnd } = await import(
  '../src/utils/pickupTimer.js'
);
const { comfortBreakEvent } = await import('../src/utils/fuelStop.js');

const DATE = '2026-12-29';
const T = (h, m, s = 0) => new Date(2026, 11, 29, h, m, s).getTime();

/* Dana's day, Dec 29, 2026 (server times): a bathroom comfort
 * stop 9:14:04-9:18:27, the REAL pickup 9:48:39-9:51:12 (3m), a
 * lunch 12:05-12:35, a midday Load Truck line, and the ACCIDENTAL
 * pickup 14:35:47-14:40:37 (5m). */
const bathroomStop = { type: 'bathroom', label: 'Bathroom', startTime: T(9, 14, 4), endTime: T(9, 18, 27), secondsElapsed: 263 };
const bathroomEvent = comfortBreakEvent(bathroomStop, T(9, 18, 27));
const pickup1Event = pickupBreakEvent(
  { stopName: '3115 Baier Lane', stopSequence: 6, prevStopName: '1909 Sunset Dr', prevStopSequence: 5 },
  resolvePickupEnd({ startTime: T(9, 48, 39), now: T(9, 51, 12) }),
);
const lunchEvent = { kind: 'lunch', label: 'Lunch', startTime: T(12, 5), endTime: T(12, 35), seconds: 30 * 60 };
const pickup2Event = pickupBreakEvent(
  { stopName: '617 Cliffwood Ln', stopSequence: 7, prevStopName: '2823 Cass St', prevStopSequence: 6 },
  resolvePickupEnd({ startTime: T(14, 35, 47), now: T(14, 40, 37) }),
);

const stamped = (base, ev) => ({ ...base, startTime: ev.startTime, endTime: ev.endTime });
const makeDay = () => ({
  breakEvents: [bathroomEvent, pickup1Event, lunchEvent, pickup2Event],
  todaysBreaks: [
    // The bathroom line predates the .82 startTime stamp (written
    // earlier the same day): it must still pair by order.
    { type: 'Bathroom', icon: '🚽', time: '9:18 AM', duration: '4m' },
    pickupTodaysBreaksEntry(resolvePickupEnd({ startTime: T(9, 48, 39), now: T(9, 51, 12) })),
    { type: 'Load Truck', icon: '🚚', time: '11:02 AM', duration: '18m', packages: 142 },
    stamped({ type: 'Lunch', icon: '🍔', time: '12:35 PM', duration: '30m' }, lunchEvent),
    pickupTodaysBreaksEntry(resolvePickupEnd({ startTime: T(14, 35, 47), now: T(14, 40, 37) })),
  ],
  comfortStops: [bathroomStop],
  // Lunch + bathroom pause the waypoints; pickups never do (.71).
  waypointPausedSeconds: 263 + 30 * 60,
});

/* --- Row keys: every timer family names the row it wrote ------- */
assert.equal(localDateStringFor(T(14, 35, 47)), DATE);
assert.deepEqual(timerRowKeyForEvent(pickup2Event), {
  code: 'PKUP', date: DATE, startTime: T(14, 35, 47), startTimeISO: new Date(T(14, 35, 47)).toISOString(),
});
assert.equal(timerRowKeyForEvent(pickup1Event).code, 'PKUP');
assert.equal(timerRowKeyForEvent(lunchEvent).code, 'BRK_LUNCH');
assert.equal(timerRowKeyForEvent(bathroomEvent, [bathroomStop]).code, 'BRK_BATHROOM',
  'comfort code resolves exactly from the stop type');
assert.equal(opCodeForTimerEvent(bathroomEvent, []), 'BRK_BATHROOM',
  'and from the event label when the stop entry is gone');
assert.equal(opCodeForTimerEvent({ kind: 'break1', startTime: T(10, 0) }), 'BRK_BREAK_1');
assert.equal(opCodeForTimerEvent({ kind: 'break', allocation: 'break2', startTime: T(10, 0) }), 'BRK_BREAK_2');
assert.equal(opCodeForTimerEvent({ kind: 'break', label: 'Vehicle', startTime: T(10, 0) }), 'BRK_VEH');
assert.equal(opCodeForTimerEvent({ kind: 'break', label: 'Train delay', startTime: T(10, 0) }), 'BRK_OTHER');
assert.equal(timerRowKeyForEvent(null), null, 'no event, no row key: a running timer has written nothing');
assert.equal(timerRowKeyForEvent({ kind: 'mystery', startTime: T(10, 0) }), null);

/* --- Pairing: Today's Breaks rows find their events ------------ */
{
  const day = makeDay();
  assert.equal(matchEventForTodaysBreaksEntry(day.todaysBreaks, day.breakEvents, 0), bathroomEvent,
    'unstamped legacy entry pairs by order');
  assert.equal(matchEventForTodaysBreaksEntry(day.todaysBreaks, day.breakEvents, 1), pickup1Event);
  assert.equal(matchEventForTodaysBreaksEntry(day.todaysBreaks, day.breakEvents, 2), null,
    'the Load Truck row has no event and gets no void');
  assert.equal(matchEventForTodaysBreaksEntry(day.todaysBreaks, day.breakEvents, 3), lunchEvent);
  assert.equal(matchEventForTodaysBreaksEntry(day.todaysBreaks, day.breakEvents, 4), pickup2Event);
  assert.equal(matchTodaysBreaksIndex(day.todaysBreaks, day.breakEvents, bathroomEvent), 0);
  assert.equal(matchTodaysBreaksIndex(day.todaysBreaks, day.breakEvents, lunchEvent), 3);
  assert.equal(matchTodaysBreaksIndex(day.todaysBreaks, day.breakEvents, pickup2Event), 4);
}

/* --- The carve-out before and after the void ------------------- */
const rowFor = (ev) => ({
  date: DATE,
  code: timerRowKeyForEvent(ev).code,
  start_time: new Date(ev.startTime).toISOString(),
  end_time: new Date(ev.endTime).toISOString(),
  duration_minutes: Math.round(ev.seconds / 60),
});
{
  // Carve-out minutes are wall-clock (the merged intervals), so
  // the two pickups total 153s + 290s = 7 minutes, not 3 + 5.
  const both = carveOutByDate([rowFor(pickup1Event), rowFor(pickup2Event)]);
  assert.equal(both[DATE].intervals.length, 2, 'both pickups carve out before the void');
  assert.equal(both[DATE].minutes, 7);
  const after = carveOutByDate([rowFor(pickup1Event)]);
  assert.equal(after[DATE].minutes, 3, 'deleting the accidental row releases its minutes at the next derivation');
  assert.equal(after[DATE].intervals.length, 1, 'the real pickup still carves out');
}

/* --- Void the accidental pickup (Dana's case) ------------------ */
{
  const day = makeDay();
  const out = unwindTimerEvent(day, pickup2Event);
  assert.equal(out.removed, true);
  assert.deepEqual(out.breakEvents, [bathroomEvent, pickup1Event, lunchEvent],
    'the real pickup, the bathroom and the lunch are untouched');
  assert.equal(out.todaysBreaks.length, 4);
  assert.ok(out.todaysBreaks.some((e) => e.type === 'Package Pickup' && e.startTime === pickup1Event.startTime),
    "the real pickup's line stays");
  assert.ok(!out.todaysBreaks.some((e) => e.startTime === pickup2Event.startTime),
    "the accidental pickup's line is gone");
  assert.ok(out.todaysBreaks.some((e) => e.type === 'Load Truck'), 'Load Truck is not a timer void target');
  assert.equal(out.waypointPausedSeconds, day.waypointPausedSeconds,
    'a pickup never added pause seconds, so its void moves none');
  assert.deepEqual(out.slotClears, {});
  assert.deepEqual(out.comfortStops, [bathroomStop]);

  // A second void of the same event is a no-op, not a corruption.
  const again = unwindTimerEvent({ ...day, breakEvents: out.breakEvents, todaysBreaks: out.todaysBreaks }, pickup2Event);
  assert.equal(again.removed, false);
  assert.deepEqual(again.breakEvents, out.breakEvents);
}

/* --- Void the FIRST pickup instead: the second survives -------- */
{
  const day = makeDay();
  const out = unwindTimerEvent(day, pickup1Event);
  assert.deepEqual(out.breakEvents, [bathroomEvent, lunchEvent, pickup2Event]);
  assert.ok(out.todaysBreaks.some((e) => e.startTime === pickup2Event.startTime),
    'rows and events match on start_time, so the other pickup is intact');
}

/* --- Void the lunch: pause and slot unwind --------------------- */
{
  const day = makeDay();
  const out = unwindTimerEvent(day, lunchEvent);
  assert.equal(out.waypointPausedSeconds, 263, 'lunch seconds come back out of the pause');
  assert.deepEqual(out.slotClears, { lunchTaken: false, lunchStartTime: null, lunchEndTime: null });
  assert.ok(!out.todaysBreaks.some((e) => e.type === 'Lunch'));
}

/* --- Void the bathroom: pause, entry and the comfort log ------- */
{
  const day = makeDay();
  const out = unwindTimerEvent(day, bathroomEvent);
  assert.equal(out.waypointPausedSeconds, 30 * 60);
  assert.deepEqual(out.comfortStops, [], 'the ended stop leaves the log too, so day notes never claim it');
  assert.ok(!out.todaysBreaks.some((e) => e.type === 'Bathroom'));
}

/* --- Void a break slot: its taken flag clears ------------------ */
{
  const slotEvent = { kind: 'break', allocation: 'break2', label: '10-Min Break #2', startTime: T(15, 0), endTime: T(15, 10), seconds: 600 };
  const day = {
    breakEvents: [slotEvent],
    todaysBreaks: [stamped({ type: '10-Min Break #2', icon: '☕', time: '3:10 PM', duration: '10m' }, slotEvent)],
    comfortStops: [],
    waypointPausedSeconds: 600,
  };
  const out = unwindTimerEvent(day, slotEvent);
  assert.deepEqual(out.slotClears, { break2Taken: false, break2StartTime: null, break2EndTime: null });
  assert.equal(out.waypointPausedSeconds, 0);
}

/* --- Wiring: the store actions and the screen controls --------- */
const storeSrc = readFileSync(new URL('../src/stores/breakStore.js', import.meta.url), 'utf8');
for (const name of ['voidPickup', 'voidComfortStop', 'voidTimerEvent', 'cancelLunch', 'retryPendingTimerVoidDeletes']) {
  assert.ok(storeSrc.includes(`${name}:`), `breakStore carries ${name}`);
}
assert.ok(storeSrc.includes('deleteTimerOpCodeRow'), 'the store deletes rows through the verified helper');
assert.ok(storeSrc.includes('unwindEventAndDeleteRow'), 'ended voids share the one unwind path');
for (const undo of ['undoLunch', 'undoBreak1', 'undoBreak2']) {
  const body = storeSrc.slice(storeSrc.indexOf(`${undo}:`), storeSrc.indexOf(`${undo}:`) + 2600);
  assert.ok(body.includes('deleteTimerRowOrQueue'), `${undo} now deletes its server row too`);
}
const svcSrc = readFileSync(new URL('../src/services/timerVoidService.js', import.meta.url), 'utf8');
assert.ok(svcSrc.includes(".from('operation_codes')") && svcSrc.includes('.delete()'),
  'the helper hard-deletes the row');
assert.ok(svcSrc.includes("removed !== 1"), 'and verifies exactly one row was removed');

const screenSrc = readFileSync(new URL('../src/components/screens/BreaksScreen.jsx', import.meta.url), 'utf8');
// Build .92: the two running-timer void links (the running
// pickup card and the running lunch view) went with the
// slimming; voiding a running lunch or pickup is now
// end-then-void through the Today's Breaks list below,
// the memo's named accepted loss.
assert.equal(screenSrc.split('Started by mistake? Void it').length - 1, 0,
  'the running-timer void links are gone with their views (build .92)');
assert.ok(screenSrc.includes('matchEventForTodaysBreaksEntry'), "Today's Breaks rows resolve their events");
assert.ok(screenSrc.includes('handleVoidEntry'), 'and offer Void per row');
assert.ok(screenSrc.includes('will finish removing from the record when you have signal'),
  'a failed row delete is said plainly on screen, never silent');

console.log('timer-void ok: ended PKUP void releases the carve-out, running timers write nothing, undos delete their rows');
