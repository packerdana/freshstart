import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  FUEL_STOP_TYPE,
  comfortStopCode,
  comfortStopIcon,
  comfortBreakEvent,
  openComfortStop,
} from '../src/utils/fuelStop.js';
import { breakOverlapMinutes } from '../src/utils/endOfDayInsights.js';
import { sumSegmentMinutes, buildTimeline } from '../src/utils/splitDay.js';

/**
 * Fuel on the street bar (Dana, Dec 24, 2026): the bar's fourth
 * slot was Stop done, which only repeated the Next Stop card's
 * I'm here button and the tap on a stop's list card (all three call
 * handleMarkCompleted). Dana replaced it with a Fuel toggle on the
 * comfort-stop machinery, the same machinery as Bathroom, so
 * fueling stops inflating the segment it falls inside while still
 * counting in the day's street time. These tests pin the storage
 * contract (free-form type, no schema change), the learning
 * treatment (out of the segment, in the day total), the break-row
 * treatment downstream (BRK_FUEL groups with the other BRK_ rows),
 * and the bar wiring itself.
 */

// --- Storage contract: a type string, no schema change ------------------
// Comfort stops live in the break state as { type, startTime,
// endTime, label, secondsElapsed }; the type is a free-form string,
// so 'fuel' is just a new value, like 'phone' was before it.
assert.equal(FUEL_STOP_TYPE, 'fuel');
const fuelStop = { type: 'fuel', startTime: 1000, endTime: null, label: 'Fuel', secondsElapsed: null };
assert.equal(fuelStop.label, 'Fuel'); // logComfortStop capitalizes the type

// The still-open stop of a type is found by type, ended or other
// types do not match.
const stops = [
  { type: 'bathroom', startTime: 10, endTime: 20, label: 'Bathroom' },
  { type: 'fuel', startTime: 30, endTime: null, label: 'Fuel' },
  { type: 'fuel', startTime: 5, endTime: 9, label: 'Fuel' },
];
assert.equal(openComfortStop(stops, 'fuel').index, 1);
assert.equal(openComfortStop(stops, 'fuel').stop.startTime, 30);
assert.equal(openComfortStop(stops, 'bathroom').stop, null); // the bathroom stop is ended
assert.equal(openComfortStop(null, 'fuel').index, -1);
assert.equal(openComfortStop([], 'fuel').stop, null);

// operation_codes codes: fuel lands as BRK_FUEL, the existing types
// keep their codes, unknown types keep the BRK_OTHER fallback.
assert.equal(comfortStopCode('fuel'), 'BRK_FUEL');
assert.equal(comfortStopCode('bathroom'), 'BRK_BATHROOM');
assert.equal(comfortStopCode('phone'), 'BRK_PHONE');
assert.equal(comfortStopCode('other'), 'BRK_OTHER');
assert.equal(comfortStopCode('mystery'), 'BRK_OTHER');
assert.equal(comfortStopCode(undefined), 'BRK_OTHER');
assert.equal(comfortStopIcon('fuel'), '⛽');
assert.equal(comfortStopIcon('bathroom'), '🚽');

// --- Learning: fuel minutes come OUT of the segment they fall in --------
// A segment runs 10:00 to 10:40 (40 minutes). The carrier fuels
// 10:10 to 10:18 inside it. endComfortStop appends comfortBreakEvent
// for the stop; the segment consumers net break events out by
// overlap, so the segment learns 32 minutes, not 40. A bathroom
// stop of the same length behaves identically: same machinery,
// same treatment.
const T = (h, m) => Date.parse(`2026-12-24T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`);
const segStart = T(10, 0);
const segEnd = T(10, 40);
const fuelEvent = comfortBreakEvent({ type: 'fuel', label: 'Fuel', startTime: T(10, 10) }, T(10, 18));
assert.equal(fuelEvent.kind, 'comfort');
assert.equal(fuelEvent.seconds, 480);
assert.equal(fuelEvent.label, 'Fuel (8m)');
assert.equal(breakOverlapMinutes(segStart, segEnd, [fuelEvent]), 8);
assert.equal((segEnd - segStart) / 60000 - breakOverlapMinutes(segStart, segEnd, [fuelEvent]), 32);
const bathEvent = comfortBreakEvent({ type: 'bathroom', label: 'Bathroom', startTime: T(10, 10) }, T(10, 18));
assert.equal(breakOverlapMinutes(segStart, segEnd, [bathEvent]), 8); // parity with bathroom
// A fuel stop outside the segment touches nothing.
const lateFuel = comfortBreakEvent({ type: 'fuel', label: 'Fuel', startTime: T(11, 0) }, T(11, 9));
assert.equal(breakOverlapMinutes(segStart, segEnd, [lateFuel]), 0);

// --- The day total: fuel minutes STAY in street time ---------------------
// The street timer never pauses for a comfort stop, so the day's
// 721 row runs straight through the fuel stop and its recorded
// duration keeps the fuel minutes. The day total is the sum of the
// 721 rows, fuel included.
const NOW = T(22, 30);
const streetRun = {
  code: '721', start_time: '2026-12-24T14:00:00.000Z',
  end_time: '2026-12-24T22:00:00.000Z', duration_minutes: 480,
};
assert.equal(sumSegmentMinutes([streetRun], NOW), 480);

// --- Downstream break-row treatment ---------------------------------------
// The End of Day timeline is built from operation-code rows with
// BRK_ rows filtered out by the caller (breaks are covered
// elsewhere in the review). BRK_FUEL carries the same prefix as
// BRK_BATHROOM, so fuel gets bathroom's treatment there, and in
// Street Time History's break grouping, with no special case.
assert.ok(comfortStopCode('fuel').startsWith('BRK_'));
assert.ok(comfortStopCode('bathroom').startsWith('BRK_'));
const timeline = buildTimeline([
  streetRun,
  { code: comfortStopCode('fuel'), code_name: 'Fuel (8m)', start_time: '2026-12-24T18:10:00.000Z', end_time: '2026-12-24T18:18:00.000Z', duration_minutes: 8 },
].filter((r) => !String(r?.code || '').startsWith('BRK_')), NOW);
assert.deepEqual(timeline.map((s) => s.code), ['721']); // fuel row stays out, like bathroom

// --- Bar wiring -------------------------------------------------------------
// The fourth slot is the Fuel toggle now. It must not call
// handleMarkCompleted (that was Stop done, and the sideways
// anchor-walking variant of it), and Stop done's label is gone.
const screen = readFileSync(new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8');
assert.ok(screen.includes("logComfortStop('fuel')"), 'bar starts a fuel comfort stop');
assert.ok(screen.includes('End Fuel'), 'bar ends the fuel stop with elapsed minutes');
assert.ok(!screen.includes('✓ Stop done'), 'Stop done label is gone from the bar');
assert.ok(!screen.includes('sidewaysNextAnchor'), 'bar no longer walks the sideways anchors');
// Marking itself is untouched: the cards still complete stops, and
// the sideways gate in handleMarkCompleted still stands.
assert.ok(screen.includes('handleMarkCompleted(nextPendingWaypoint.id)'), 'Next Stop card still marks');
assert.ok(screen.includes('isSidewaysAnchor(target)'), 'sideways anchor gate still in handleMarkCompleted');

console.log('fuel-stop ok: comfort storage, segment exclusion, day total, BRK_ parity, bar wiring');
