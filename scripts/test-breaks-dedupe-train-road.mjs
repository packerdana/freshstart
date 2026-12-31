import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  TRAIN_STOP_TYPE,
  ROAD_STOP_TYPE,
  comfortStopCode,
  comfortStopIcon,
  comfortStopLabel,
  comfortBreakEvent,
  openComfortStop,
} from '../src/utils/fuelStop.js';
import { breakOverlapMinutes } from '../src/utils/endOfDayInsights.js';
import {
  opCodeForTimerEvent,
  timerRowKeyForEvent,
  unwindTimerEvent,
} from '../src/utils/timerVoid.js';
import { buildDayNotesSummary } from '../src/utils/dayNotesSummary.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * Breaks timer dedupe plus Stop for train / Road blocked
 * (build .102; checklist item 105, Dana, Dec 30, 2026).
 *
 * Dana, looking at the Breaks tab: "Bathroom and Comfort Stop
 * are redundant. Break and then Take Break #1, Take Break #2,
 * you probably don't need that second or that third break."
 * He was right on both: the card's Bathroom timer and the
 * allocation card's Comfort Stop button recorded the same
 * comfort stop, and the card's generic Break countdown
 * started the same ten-minute break the Take marks record.
 * Both tiles are cut; the Comfort Stop button is the one
 * bathroom door and Take Break #1/#2 are the only doors into
 * the two contract breaks. The freed slots went to two
 * comfort toggles on the fuel machinery: Stop for train
 * (BRK_TRAIN) and Road blocked (BRK_ROAD), the waits that
 * are not the carrier's pace and used to hide inside the
 * Other tile's free text. These pins hold the card's exact
 * tile set and order, the new stops' storage/learning/void
 * contract (identical to fuel's), the historical codes'
 * rendering, and the migration that lets the two new codes
 * land. Whether it feels right with gloves on is Dana's
 * phone check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const breaks = read('src/components/screens/BreaksScreen.jsx');
const store = read('src/stores/breakStore.js');

/* ---- The card: exact tile set, exact order -------------------- */

const tilesAt = breaks.indexOf('const tiles = [');
assert.ok(tilesAt > 0, 'the BREAK TIMERS card renders from one tiles list');
const tilesBlock = breaks.slice(tilesAt, breaks.indexOf('];', tilesAt));
const order = [
  "id: 'vehicle'",
  "id: 'phone'",
  "id: 'customer'",
  'TRAIN_STOP_TYPE',
  'ROAD_STOP_TYPE',
  "id: 'other'",
];
let last = -1;
for (const marker of order) {
  const at = tilesBlock.indexOf(marker);
  assert.ok(at > last, `tile order: ${marker} sits after the previous tile`);
  last = at;
}
assert.ok(!breaks.includes("id: 'bathroom'"), 'the Bathroom timer tile is gone from the card');
assert.ok(!breaks.includes("id: 'break'"), 'the generic Break countdown tile is gone from the card');
assert.ok(!breaks.includes('Train delay'), 'the Other prompt no longer offers the train example');
assert.ok(breaks.includes('Example: Funeral procession'), 'the Other prompt names a wait no button covers');

/* ---- The doors that stay -------------------------------------- */

assert.ok(breaks.includes("logComfortStop('bathroom')"), 'the Comfort Stop button still logs a bathroom stop');
assert.ok(breaks.includes('🚽 Comfort Stop'), 'the Comfort Stop button still reads Comfort Stop');
for (const mark of ['takeLunch', 'takeBreak1', 'takeBreak2']) {
  assert.ok(breaks.includes(mark), `the allocation mark ${mark} stays`);
}
assert.ok(breaks.includes("logComfortStop(tile.type)") && breaks.includes('endComfortStop(index)'),
  'the comfort tiles toggle a comfort stop on the fuel machinery, started and ended on the card');

/* ---- The new stops: types, codes, icons, labels --------------- */

assert.equal(TRAIN_STOP_TYPE, 'train');
assert.equal(ROAD_STOP_TYPE, 'roadblocked');
assert.equal(comfortStopCode('train'), 'BRK_TRAIN');
assert.equal(comfortStopCode('roadblocked'), 'BRK_ROAD');
assert.equal(comfortStopIcon('train'), '🚂');
assert.equal(comfortStopIcon('roadblocked'), '🚧');
assert.equal(comfortStopLabel('train'), 'Stop for train');
assert.equal(comfortStopLabel('roadblocked'), 'Road blocked');
// The label a stop already carries resolves its code too:
// timerVoid derives a voided comfort event's code from the
// label when the stop entry itself is gone.
assert.equal(comfortStopCode('stop for train'), 'BRK_TRAIN');
assert.equal(comfortStopCode('road blocked'), 'BRK_ROAD');
// The older types keep their exact labels (logComfortStop's
// capitalized type word, unchanged by the label helper).
assert.equal(comfortStopLabel('bathroom'), 'Bathroom');
assert.equal(comfortStopLabel('fuel'), 'Fuel');
assert.equal(comfortStopLabel('phone'), 'Phone');
assert.equal(comfortStopLabel('other'), 'Other');
assert.ok(store.includes('label: comfortStopLabel(stopType)'),
  'logComfortStop writes the shared label, so the log, notes and code_name read the button wording');

/* ---- Learning: out of the segment, like fuel ------------------- */

const T = (h, m) => Date.parse(`2026-12-30T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`);
const segStart = T(10, 0);
const segEnd = T(10, 40);
const trainStop = { type: 'train', startTime: T(10, 10), endTime: null, label: comfortStopLabel('train'), secondsElapsed: null };
const trainEvent = comfortBreakEvent(trainStop, T(10, 18));
assert.equal(trainEvent.kind, 'comfort');
assert.equal(trainEvent.label, 'Stop for train (8m)');
assert.equal(breakOverlapMinutes(segStart, segEnd, [trainEvent]), 8, 'a train wait nets out of its segment');
const roadEvent = comfortBreakEvent({ type: 'roadblocked', label: comfortStopLabel('roadblocked'), startTime: T(10, 10) }, T(10, 18));
assert.equal(roadEvent.label, 'Road blocked (8m)');
assert.equal(breakOverlapMinutes(segStart, segEnd, [roadEvent]), 8, 'a road-blocked wait nets out the same way');
const fuelEvent = comfortBreakEvent({ type: 'fuel', label: 'Fuel', startTime: T(10, 10) }, T(10, 18));
assert.equal(breakOverlapMinutes(segStart, segEnd, [fuelEvent]), 8, 'parity with fuel, the machinery they ride');

// The still-open stop of each new type is found by type.
const openStops = [
  { type: 'train', startTime: 30, endTime: null, label: 'Stop for train' },
  { type: 'roadblocked', startTime: 40, endTime: 50, label: 'Road blocked' },
];
assert.equal(openComfortStop(openStops, 'train').index, 0);
assert.equal(openComfortStop(openStops, 'roadblocked').stop, null, 'an ended road stop is not open');

/* ---- Void: the .82 unwind reaches both new stops --------------- */

const dayWith = (stop, event) => ({
  breakEvents: [event],
  todaysBreaks: [{ type: stop.label, icon: comfortStopIcon(stop.type), time: '10:18 AM', duration: '8m', startTime: stop.startTime, endTime: event.endTime }],
  comfortStops: [{ ...stop, endTime: event.endTime, secondsElapsed: 480 }],
  waypointPausedSeconds: 480,
});
for (const [stop, event, code] of [
  [{ type: 'train', label: 'Stop for train', startTime: T(10, 10) }, trainEvent, 'BRK_TRAIN'],
  [{ type: 'roadblocked', label: 'Road blocked', startTime: T(10, 10) }, roadEvent, 'BRK_ROAD'],
]) {
  const day = dayWith(stop, event);
  assert.equal(timerRowKeyForEvent(event, day.comfortStops).code, code,
    `${code}: the void key resolves from the stop type`);
  assert.equal(opCodeForTimerEvent(event, []), code,
    `${code}: and from the event label when the stop entry is gone`);
  const unwound = unwindTimerEvent(day, event);
  assert.equal(unwound.removed, true);
  assert.equal(unwound.breakEvents.length, 0, 'the event comes out');
  assert.equal(unwound.comfortStops.length, 0, 'the comfort log entry comes out');
  assert.equal(unwound.todaysBreaks.length, 0, "the Today's Breaks entry comes out");
  assert.equal(unwound.waypointPausedSeconds, 0, 'the waypoint pause is given back');
}

/* ---- Day notes: the new stops land like the other comfort stops - */

{
  const summary = buildDayNotesSummary({
    comfortStops: [{ type: 'train', label: 'Stop for train', startTime: T(10, 10), endTime: T(10, 18) }],
    dateStr: '2026-12-30',
  });
  assert.ok(summary && summary.includes('Stop for train'), 'an ended train stop writes its day-notes line');
}

/* ---- History stays readable: the old codes keep their meaning -- */

assert.equal(opCodeForTimerEvent({ kind: 'break', label: 'Bathroom', startTime: T(9, 0) }), 'BRK_BATH',
  'a pre-.102 Bathroom timer event still names its BRK_BATH row');
assert.equal(opCodeForTimerEvent({ kind: 'break', label: 'Break', startTime: T(9, 0) }), 'BRK_BREAK',
  'a pre-.102 Break countdown event still names its BRK_BREAK row');
assert.equal(opCodeForTimerEvent({ kind: 'comfort', label: 'Bathroom (4m)', startTime: T(9, 0) }), 'BRK_BATHROOM',
  'a bathroom comfort event still names its BRK_BATHROOM row');
assert.equal(comfortStopCode('bathroom'), 'BRK_BATHROOM');
assert.equal(comfortStopCode('fuel'), 'BRK_FUEL');

/* ---- The migration that lets the two new codes land ------------ */

const migration = read('supabase/migrations/20261230000000_allow_train_road_operation_codes.sql');
assert.ok(migration.includes("'BRK_TRAIN'") && migration.includes("'BRK_ROAD'"),
  'the allow-list widening names both new codes');
assert.ok(migration.includes("'BRK_BATH'") && migration.includes("'BRK_BREAK'"),
  'the widened list keeps every code the app already writes');

/* ---- What's New ------------------------------------------------- */

assert.equal(RELEASES[0].id, '2026.12.115', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.102');
assert.ok(own.bullets.some((b) => b.includes('Stop for train') && b.includes('Road blocked')),
  'the release names both new buttons');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('breaks-dedupe-train-road ok: tiles Vehicle/Phone/Customer/train/road/Other in order, duplicates cut, new stops ride the fuel machinery through learning, notes and void, old codes intact');
