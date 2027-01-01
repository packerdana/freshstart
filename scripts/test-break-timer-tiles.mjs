import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

/**
 * Break timer tiles show their running state (build .109;
 * checklist item 112, Dana's word on the Dec 30, 2026 call
 * after he hit it live).
 *
 * Dana, on route: "the top row vehicles, phone and customer
 * nothing happens when you click that one. But the bottom
 * ones stop for train, road blocked and other seem to work."
 * Verified before the build: the BREAK TIMERS timer tiles
 * (Vehicle, Phone, Customer, Other) called
 * breakStore.startBreak and the break really started (a
 * 4-minute BRK_VEH row sits in Dana's Dec 30 operation_codes),
 * but BreaksScreen never read the active-break state: the
 * tile never changed, no running card rendered on that
 * screen, and the only running-timer card lived on the
 * Street page. The comfort tiles (Stop for train, Road
 * blocked) toggle on the fuel machinery and turn green right
 * there, which made the dead-looking row obvious by
 * contrast. Other only seemed to work because its label
 * prompt proved the tap landed. The defect was feedback,
 * not function.
 *
 * Build .109 makes the timer tiles behave like the comfort
 * tiles on this screen: the tile whose break is running
 * turns green, reads "End <label> (<elapsed>m)" (Other shows
 * the words the carrier typed), and tapping it ends the
 * break through endBreak, the exact function the Street
 * card's End button calls. The 20-second elapsed tick that
 * already ran for an open comfort stop also runs while a
 * timer break is active. The card subtitle now says every
 * tile taps on and off right here.
 *
 * Untouched, and pinned as untouched below: breakStore's
 * recording semantics, the Street running-break card, the
 * comfort tiles and their machinery, lunch paths, pay paths.
 *
 * These pins: (1) the screen wiring by source read; (2) a
 * replay of the REAL store in Node (server layer stubbed by
 * scripts/stubs/loader.mjs, the .107 harness): a Vehicle
 * break started the tile's way ends through endBreak and
 * lands in Today's Breaks at its real minutes, an Other
 * break carries its custom label in the store the tile
 * reads, and startBreak's standing replace behavior (a
 * second start replaces the running break unrecorded) is
 * documented as found, unchanged. Whether it feels right
 * with gloves on is Dana's phone check.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

/* ---- (1) Screen wiring, by source read ----------------------- */

const screen = read('../src/components/screens/BreaksScreen.jsx');
const street = read('../src/components/screens/WaypointsScreen.jsx');

/* The screen now reads the active-break state it used to
 * ignore. */
for (const sub of ['breakActive', 'breakType', 'breakStartTime', 'endBreak']) {
  assert.ok(
    screen.includes(`const ${sub} = useBreakStore((state) => state.${sub});`),
    `BreaksScreen subscribes to the store's ${sub}`
  );
}

/* The timer-tile block, bounded so the comfort tiles' own
 * green cannot satisfy these reads. */
const tileAt = screen.indexOf('const type = { id: tile.id');
assert.ok(tileAt >= 0, 'the timer tile render stands');
const tileEnd = screen.indexOf('</button>', tileAt);
assert.ok(tileEnd > tileAt, 'the timer tile render is bounded by its button');
const tile = screen.slice(tileAt, screen.indexOf(');', tileEnd));

assert.ok(
  tile.includes('const running = breakActive && breakType?.id === tile.id;'),
  'a timer tile is running when the store\'s active break is its own'
);
assert.ok(
  tile.includes('breakType.customLabel || tile.label'),
  'the running tile labels itself from the break, so Other shows its custom label'
);
assert.ok(
  tile.includes('Math.floor((tileNow - breakStartTime) / 60000)'),
  'the elapsed minutes come off the break start against the tile tick, like the comfort tiles'
);
assert.ok(
  tile.includes('`End ${runLabel} (${minutes}m)`'),
  'the running tile reads End <label> (<elapsed>m), mirroring the comfort tiles'
);
assert.ok(
  tile.includes('bg-green-600 hover:bg-green-700'),
  'the running timer tile takes the comfort tiles\' green'
);
assert.ok(
  tile.includes("running ? 'text-white' : 'text-gray-700'"),
  'the running timer tile takes the comfort tiles\' white label'
);

/* A tap on the running tile ends through the Street card's
 * own end path, before any start branch can run. */
const endAt = tile.indexOf('await endBreak();');
const promptAt = tile.indexOf("prompt('Describe this break (required):");
const startAt = tile.indexOf('await startBreak(type);');
assert.ok(endAt >= 0, 'the running tile tap calls endBreak');
assert.ok(promptAt > endAt && startAt > endAt, 'the end branch runs before the start branches');
assert.ok(
  tile.includes('if (running) {'),
  'the end branch is gated on the tile running'
);
assert.ok(
  street.includes('const endBreak = useBreakStore((state) => state.endBreak);'),
  'the Street screen subscribes to the same store endBreak'
);
assert.ok(
  street.includes('onClick={() => { if (lunchActive) { endLunch(); } else { endBreak(); } }}'),
  'the Street card\'s End button calls that same endBreak: one end path, no second implementation'
);

/* The start path is exactly as it was. */
assert.ok(
  tile.includes('await startBreak({ ...type, customLabel: String(label).trim() });'),
  'Other still starts with its typed label'
);
assert.ok(startAt >= 0, 'a plain tile still starts its break');

/* The tick: an active timer break keeps the 20-second tile
 * tick alive alongside an open comfort stop. */
assert.ok(
  screen.includes('const timerBreakStart = breakActive ? breakStartTime : null;'),
  'the tick watches the running timer break\'s start'
);
assert.ok(
  screen.includes('if (trainOpenStart == null && roadOpenStart == null && timerBreakStart == null) return;'),
  'the tick runs while a timer break is active, not only for comfort stops'
);
assert.ok(
  screen.includes('}, [trainOpenStart, roadOpenStart, timerBreakStart]);'),
  'the tick effect re-arms on the timer break start'
);

/* The subtitle no longer singles out train and road. */
assert.ok(
  screen.includes('Count-up timers. Every tile taps on and off right here.'),
  'the card subtitle covers every tile now'
);
assert.ok(
  !screen.includes('Stop for train and Road blocked tap on and off right here'),
  'the old subtitle, true only of the comfort tiles, is gone'
);
assert.ok(
  screen.includes('Pauses waypoints, route keeps running'),
  'the pause note under the subtitle stays'
);

/* The comfort tiles are untouched. */
assert.ok(
  screen.includes('logComfortStop(tile.type)') && screen.includes('endComfortStop(index)'),
  'the comfort tiles still toggle on the fuel machinery, started and ended on the card'
);
console.log('break timer tiles: screen wiring ok');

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
const store = useBreakStore;

/* Dana's tap: Vehicle, the way the tile calls it. Four
 * minutes pass (the tick the app's timer hook runs), then
 * the tile's second tap: endBreak, the Street card's path. */
await store.getState().startBreak({ id: 'vehicle', label: 'Vehicle', icon: '🔧', countDown: false });
{
  const s = store.getState();
  assert.equal(s.breakActive, true, 'the Vehicle break is running');
  assert.equal(s.breakType?.id, 'vehicle', 'the active break is the tile\'s own: its tile is the running one');
  assert.ok(Number.isFinite(s.breakStartTime), 'the break carries the start the tile counts from');
}
store.setState({ breakStartTime: Date.now() - 4 * 60000 });
store.getState().tickBreak();
assert.equal(store.getState().breakTime, 240, 'the tick prices the elapsed at 4 minutes');
await store.getState().endBreak();
{
  const s = store.getState();
  assert.equal(s.breakActive, false, 'the second tap ended the break');
  assert.equal(s.breakType, null, 'no break stands active after the end');
  const row = s.todaysBreaks[s.todaysBreaks.length - 1];
  assert.equal(row?.type, 'Vehicle', 'the ended break lands in Today\'s Breaks as Vehicle');
  assert.equal(row?.duration, '4m', 'at its real 4 minutes');
  const event = s.breakEvents[s.breakEvents.length - 1];
  assert.equal(event?.label, 'Vehicle', 'the break event carries the Vehicle label');
  assert.equal(event?.seconds, 240, 'the event carries the 240 break seconds');
  assert.equal(s.waypointPausedSeconds, 240, 'the waypoint pause took the break seconds, as always');
}

/* Other: the store holds the typed words the running tile
 * reads for its label. */
await store.getState().startBreak({ id: 'other', label: 'Other', icon: '⏸️', countDown: false, customLabel: 'Funeral procession' });
{
  const s = store.getState();
  assert.equal(s.breakType?.id, 'other', 'the Other break is the active one');
  assert.equal(s.breakType?.customLabel, 'Funeral procession', 'the custom label the running tile shows is in the store');
}
store.setState({ breakStartTime: Date.now() - 2 * 60000 });
store.getState().tickBreak();
await store.getState().endBreak();
{
  const s = store.getState();
  const row = s.todaysBreaks[s.todaysBreaks.length - 1];
  assert.equal(row?.type, 'Other', 'the ended Other break lands in Today\'s Breaks');
  assert.equal(row?.duration, '2m', 'at its real 2 minutes');
}

/* startBreak with a break already active REPLACES it: the
 * store sets the new break over the old with no end and no
 * record for the replaced one (breakStore.startBreak sets
 * breakActive/breakType/breakStartTime outright). Build
 * .109 keeps that behavior exactly; the tiles simply
 * reflect the store, so the replaced break's tile goes
 * quiet and the new break's tile lights. Pinned as found. */
await store.getState().startBreak({ id: 'vehicle', label: 'Vehicle', icon: '🔧', countDown: false });
const rowsBefore = store.getState().todaysBreaks.length;
await store.getState().startBreak({ id: 'phone', label: 'Phone', icon: '📞', countDown: false });
{
  const s = store.getState();
  assert.equal(s.breakActive, true, 'a break still stands active after the second start');
  assert.equal(s.breakType?.id, 'phone', 'the second start replaced the first: Phone is the running break');
  assert.equal(s.todaysBreaks.length, rowsBefore, 'the replaced Vehicle break recorded nothing');
}
await store.getState().endBreak();
assert.equal(store.getState().breakActive, false, 'the day is left with no break running');
console.log('break timer tiles: store replay ok');

/* ---- What's New ---------------------------------------------- */

const { RELEASES } = await import('../src/whatsNew.js');
assert.equal(RELEASES[0].id, '2026.12.122', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.109');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, 'the .109 entry carries 3-5 bullets');
assert.ok(!JSON.stringify(own).includes('—'), 'the .109 entry has no em dashes');
assert.ok(/green/i.test(own.bullets.join(' ')), 'the .109 entry tells carriers the running tile turns green');
assert.ok(own.bullets.some((b) => b.includes('Vehicle')), 'the .109 entry names the tiles Dana named');

console.log('break-timer-tiles ok');
