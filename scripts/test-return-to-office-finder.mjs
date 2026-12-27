import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { isReturnToOfficeWaypoint } from '../src/utils/recoveredDay.js';

/**
 * Checklist item 8 (Dec 27, 2026): one Return to Office finder.
 *
 * Before this build there were two: the Street screen's strict one
 * (sequence 99, or a name carrying both "return" and "post office")
 * and a loose one inside estimateReturnTime that matched any stop
 * whose name or address merely contained "return". predictionService
 * feeds estimateReturnTime's result into the clock-out override once
 * any waypoint is completed, so a mid-route return-to-sender stop
 * could anchor the headline clock-out for the rest of the day while
 * the Street screen pointed at the real Return stop.
 *
 * The shared finder itself is behavior-pinned here and in
 * test-recovered-day.mjs. estimateReturnTime cannot be imported in
 * Node (its module chain uses extensionless imports Vite resolves),
 * so its delegation and its preserved no-match guard are pinned from
 * source, the same pattern as the other service wiring pins.
 */

// (a) A mid-route return-to-sender stop is never selected, whether
// the "return" rides in the name or in the address.
assert.equal(
  isReturnToOfficeWaypoint({ sequence_number: 12, name: 'Return to Sender', address: '1420 Main St' }),
  false,
);
assert.equal(
  isReturnToOfficeWaypoint({ sequence_number: 12, name: '1420 Main St', address: 'Return to Sender' }),
  false,
);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 7, name: '1100 Return Rd' }), false);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 7, address: '1100 Return Rd' }), false);
// One word alone is never enough, either way.
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 3, name: 'Post Office Lobby' }), false);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 0, name: 'Leave Post Office' }), false);

// (b) A sequence-99 stop is selected, whatever its name says.
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 99, name: 'Return to Post Office' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 99, name: 'End of Street Time' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence: 99, name: 'Last Stop' }), true);

// (c) A name carrying both "return" and "post office" is selected at
// any sequence, in either field, in any case.
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 98, name: 'Return to Post Office' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 12, address: 'Return to Post Office' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 12, name: 'RETURN TO POST OFFICE' }), true);

// Selection over a predictions-shaped list: the exact find both
// consumers now run lands on the real Return stop, past the
// return-to-sender stop sitting mid-route.
const predictions = [
  { sequence_number: 0, name: 'Leave Post Office', predictedTime: new Date(2026, 11, 27, 8, 0) },
  { sequence_number: 12, name: 'Return to Sender', address: '1420 Main St', predictedTime: new Date(2026, 11, 27, 11, 5) },
  { sequence_number: 99, name: 'Return to Post Office', predictedTime: new Date(2026, 11, 27, 17, 40) },
];
assert.equal(predictions.find((p) => isReturnToOfficeWaypoint(p)).sequence_number, 99);

// (e) The no-match case: a day whose only "return" stop is the
// sender stop finds nothing, which is what sends estimateReturnTime
// to its preserved null (pinned from source below).
const noMatchDay = [
  { sequence_number: 0, name: 'Leave Post Office', predictedTime: new Date(2026, 11, 27, 8, 0) },
  { sequence_number: 12, name: 'Return to Sender', address: '1420 Main St', predictedTime: new Date(2026, 11, 27, 11, 5) },
];
assert.equal(noMatchDay.find((p) => isReturnToOfficeWaypoint(p)), undefined);

// (d) Wiring: every consumer runs the one shared finder.
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const waypointPredictionService = read('../src/services/waypointPredictionService.js');
assert.ok(
  waypointPredictionService.includes("import { isReturnToOfficeWaypoint } from '../utils/recoveredDay';"),
  'waypointPredictionService imports the shared finder',
);
assert.ok(
  waypointPredictionService.includes('predictions.find(p => isReturnToOfficeWaypoint(p))'),
  'estimateReturnTime delegates to the shared finder',
);
// The loose matcher is gone from the service entirely.
assert.ok(!waypointPredictionService.includes("includes('return')"), 'no return-name match left in waypointPredictionService');
assert.ok(!waypointPredictionService.includes("name === 'Return to PO'"), 'exact-name fallbacks gone');
// (e) The preserved no-match behavior, byte for byte the pre-fix
// guard: no matching stop, or a matching stop the chain gave no
// predicted time (the .25 no-estimate case), returns null.
assert.ok(
  /if \(!returnWaypoint \|\| !returnWaypoint\.predictedTime\) \{\s+return null;\s+\}/.test(waypointPredictionService),
  'estimateReturnTime keeps its no-match / no-estimate null guard',
);

const predictionService = read('../src/services/predictionService.js');
assert.ok(
  predictionService.includes("import { estimateReturnTime, predictWaypointTimesDetailed } from './waypointPredictionService';"),
  'predictionService reaches the Return stop only through estimateReturnTime',
);
assert.ok(
  predictionService.includes('estimateReturnTime(waypoints, predictions, pointDepartTime)'),
  'the clock-out override path calls estimateReturnTime',
);
assert.ok(!predictionService.includes("includes('return')"), 'predictionService carries no finder of its own');

const waypointsScreen = read('../src/components/screens/WaypointsScreen.jsx');
assert.ok(
  waypointsScreen.includes("import { isReturnToOfficeWaypoint } from '../../utils/recoveredDay';"),
  'WaypointsScreen imports the shared finder',
);
assert.ok(
  waypointsScreen.includes('waypointPredictions.find(p => isReturnToOfficeWaypoint(p))'),
  'the Street screen end-of-tour lookup delegates to the shared finder',
);
assert.ok(!waypointsScreen.includes('seqNum === 99'), 'the inline strict copy is gone from WaypointsScreen');

// Globally: no loose name-contains-"return" matcher survives
// anywhere in src. Every remaining includes('return') is half of
// the strict pair, in the one shared implementation.
const srcRoot = new URL('../src/', import.meta.url);
for (const entry of readdirSync(srcRoot, { recursive: true })) {
  const rel = String(entry);
  if (!/\.(js|jsx)$/.test(rel)) continue;
  const text = readFileSync(new URL(rel, srcRoot), 'utf8');
  if (text.includes("includes('return')")) {
    assert.ok(
      text.includes("includes('post office')"),
      `${rel} matches on "return" without the strict "post office" half`,
    );
  }
}

console.log('test-return-to-office-finder: all assertions passed');
