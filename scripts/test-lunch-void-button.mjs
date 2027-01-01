import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

/**
 * Lunch void button pin (build .107; checklist item 110).
 *
 * Dana, live on route Dec 30, 2026: he hit the lunch button by
 * accident, the countdown was running, and there was no way to
 * throw it away. The store's discard (cancelLunch, build .82)
 * shipped unwired: no component called it, so the running lunch's
 * only way out was the orange card's End button, which RECORDS
 * the lunch as taken with the elapsed seconds. The Breaks screen
 * renders no running-lunch UI at all.
 *
 * The build wires cancelLunch to a "Started by mistake? Void it"
 * button on the Street screen's orange timer card, shown only
 * while lunch is the running timer. End is byte-untouched, and a
 * running break keeps the card exactly as it was.
 *
 * These pins: (1) the screen wiring by source read, including that
 * the two other components that read lunchActive (TodayScreen,
 * EndOfTourPredictionCard) gained no void and were left alone;
 * (2) a replay of the REAL store in Node, with the server layer
 * stubbed by scripts/stubs/loader.mjs (breakStore's import graph
 * runs through supabase and Vite-style extensionless specifiers,
 * which is why the older scripts pinned it from source only):
 * seed a day with a recorded break and a running break timer,
 * start lunch, void it, and the lunch is gone with no trace while
 * everything else stands. Whether it feels right with gloves on
 * is Dana's phone check.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/* ---- (1) Screen wiring, by source read ----------------------- */

const screen = read('../src/components/screens/WaypointsScreen.jsx');

assert.ok(
  screen.includes('const cancelLunch = useBreakStore((state) => state.cancelLunch);'),
  'the Street screen subscribes to the store cancelLunch'
);
assert.ok(
  screen.includes('if (!confirm("Void this lunch? It comes out of today\'s record completely.")) return;'),
  'the void asks first, in the .82 void wording'
);
assert.ok(screen.includes('await cancelLunch();'), 'the confirm path calls cancelLunch');
assert.ok(
  /\{lunchActive && \(\s*<div className="mt-2 flex justify-end">\s*<button\s+onClick=\{handleVoidLunch\}/.test(screen),
  'the Void it button renders only while lunch is the running timer'
);
assert.ok(screen.includes('Started by mistake? Void it'), 'the button carries its words');
assert.ok(
  screen.includes('onClick={() => { if (lunchActive) { endLunch(); } else { endBreak(); } }}'),
  'the End button is exactly as it was: endLunch for lunch, endBreak for a break'
);
assert.equal(
  screen.split('Started by mistake? Void it').length - 1,
  2,
  'two void buttons on the orange card: the .107 lunch void, plus the running-break void build .110 added (checklist item 124)'
);

/* The other two lunchActive readers were checked and left alone:
 * TodayScreen only copies the flag into the prediction inputs;
 * EndOfTourPredictionCard only reads it to hide the manual
 * check-off while a timer runs and to word a status line. Neither
 * renders a live lunch timer with controls, so neither gains a
 * void. */
for (const rel of [
  '../src/components/screens/TodayScreen.jsx',
  '../src/components/shared/EndOfTourPredictionCard.jsx',
]) {
  assert.ok(!read(rel).includes('cancelLunch'), `${rel} stays untouched: no cancelLunch`);
}
console.log('lunch void button: screen wiring ok');

/* ---- (2) Store replay ---------------------------------------- */

register('./stubs/loader.mjs', import.meta.url);

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
};

const { default: useBreakStore } = await import('../src/stores/breakStore.js');
const { savedStates, clearCalls } = await import('./stubs/breakService.mjs');
const store = useBreakStore;

/* No lunch running: the discard is a no-op and changes nothing. */
{
  const before = store.getState();
  const result = await before.cancelLunch();
  assert.deepEqual(result, { ok: false }, 'void with no lunch running refuses');
  assert.equal(store.getState().lunchActive, false);
  assert.equal(savedStates.length, 0, 'nothing was saved for the refused void');
}

/* Dana's day shape at the accidental tap: Break #1 already
 * recorded (its event, its Today's Breaks row, its 600 pause
 * seconds), a second break timer still running, then lunch
 * started by mistake. */
const T0 = Date.now();
const breakEvent = {
  kind: 'break1', label: 'Break #1',
  startTime: T0 - 3_600_000, endTime: T0 - 3_000_000, seconds: 600,
};
const breaksRow = { type: 'Break #1', icon: '☕', time: '9:50 AM', duration: '10m' };
store.setState({
  break1Taken: true,
  breakEvents: [breakEvent],
  todaysBreaks: [breaksRow],
  waypointPausedSeconds: 600,
  breakActive: true,
  breakType: { id: 'break', label: 'Break', countDown: true, duration: 600 },
  breakStartTime: T0 - 60_000,
  breakTime: 540,
});

await store.getState().startLunch();
{
  const s = store.getState();
  assert.equal(s.lunchActive, true, 'the accidental lunch is running');
  assert.ok(Number.isFinite(s.lunchStartTime), 'the lunch has a start time');
  assert.equal(s.lunchTime, 30 * 60, 'the countdown starts at 30:00');
}
/* A minute of countdown goes by. */
store.setState({ lunchTime: 29 * 60 });

const voidResult = await store.getState().cancelLunch();
assert.deepEqual(voidResult, { ok: true, rowRemoved: true }, 'the void reports the discard');

{
  const s = store.getState();
  assert.equal(s.lunchActive, false, 'the countdown is gone');
  assert.equal(s.lunchTime, 30 * 60, 'lunch time resets to the full 30 minutes');
  assert.equal(s.lunchStartTime, null, 'no lunch start survives the void');
  assert.equal(s.lunchEndTime, null, 'no lunch end was written');
  assert.equal(s.lunchTaken, false, 'lunch is NOT marked taken');
  assert.deepEqual(s.breakEvents, [breakEvent], 'no lunch event was added; the break event stands');
  assert.deepEqual(s.todaysBreaks, [breaksRow], "Today's Breaks gained no lunch row");
  assert.equal(s.waypointPausedSeconds, 600, 'the recorded pause is the break\u2019s alone, unchanged');
  assert.equal(s.break1Taken, true, 'the recorded break stays taken');
  assert.equal(s.breakActive, true, 'the other RUNNING timer is still running');
  assert.equal(s.breakTime, 540, 'the other timer kept its countdown');
  assert.equal(s.breakStartTime, T0 - 60_000, 'the other timer kept its start');
}

/* The saved state: cancelLunch saved the cleared state whole (the
 * .82 design: save, never null the server blob), so the last save
 * carries the other timers inside it, and the nulling path was
 * never touched. */
assert.equal(clearCalls.length, 0, 'clearBreakState (the nulling path) was never called');
assert.equal(savedStates.length, 2, 'one save for the lunch start, one for the void');
assert.equal(savedStates[0].lunchActive, true, 'the start save saw the lunch running');
{
  const last = savedStates[savedStates.length - 1];
  assert.equal(last.lunchActive, false, 'the void save carries the cleared lunch');
  assert.equal(last.lunchStartTime, null, 'the void save carries no lunch start');
  assert.equal(last.lunchTaken, false, 'the void save does not mark lunch taken');
  assert.equal(last.break1Taken, true, 'the void save preserves the recorded break');
  assert.equal(last.breakActive, true, 'the void save preserves the running break timer');
  assert.equal(last.breakEvents.length, 1, 'the void save preserves the break event');
  assert.equal(last.waypointPausedSeconds, 600, 'the void save preserves the pause total');
}
console.log('lunch void button: store replay ok');

/* ---- What's New ---------------------------------------------- */

const { RELEASES } = await import('../src/whatsNew.js');
assert.equal(RELEASES[0].id, '2026.12.121', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.107');
assert.ok(own, 'the .107 entry is still in the list');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, 'the .107 entry carries 3-5 bullets');
assert.ok(!JSON.stringify(own).includes('—'), 'the .107 entry has no em dashes');
assert.ok(/void/i.test(`${own.title} ${own.bullets.join(' ')}`), 'the .107 entry is about voiding the lunch');
console.log('lunch void button: whats-new ok');

console.log('test-lunch-void-button: ok');
process.exit(0);
