#!/usr/bin/env node
// Pins for the brand-new route anchor seeding (build .87,
// checklist item 85; Dana's live repro, Dec 29, 2026 evening,
// test app). He created route C069 and its four starter stops
// never appeared. ensureRouteWaypointsForToday only seeded the
// anchors for a route with NO route_history at all, but merely
// selecting a new route makes the Office tab's volumes autosave
// write a history row for today, so by the time the Waypoints
// screen ran the check the route looked established and rule 4
// ("leave it alone") fired. The fix reuses the completion-save
// test from build .85 (utils/recoveredDay): a route is
// established only when some history row carries a completion
// save, or it has waypoint rows on some date. Autosave-only
// history leaves it brand-new and the anchors seed. The
// set-level decision is pinned behaviorally; the service wiring
// is pinned from source, the established pattern.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { hasAnyCompletionSave, hasCompletionSave } from '../src/utils/recoveredDay.js';
import { ANCHOR_WAYPOINTS } from '../src/utils/waypointTemplateSync.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/* ---- The decision: autosave-only history is still brand-new ---- */

// The volumes autosave's row, as supabase returns it: a
// daily_log carrying the morning capture, never a clock-out
// (the same shape pinned in test-recovered-day.mjs).
const autosaveRow = { id: 'h1', actual_clock_out: null, daily_log: { morningPrediction: { date: '2026-12-29' } } };
const autosaveRow2 = { id: 'h2', actual_clock_out: null, daily_log: { morningPrediction: { date: '2026-12-30' } } };
const savedRow = { id: 'h3', actual_clock_out: '17:12', daily_log: { morningPrediction: { date: '2026-12-28' } } };
const recoveredRow = { id: 'h4', actual_clock_out: '17:05', daily_log: { recovered: { evidence: 'pm-office' } } };
const salvagedRow = { id: 'h5', actual_clock_out: null, daily_log: { salvaged: { dropped: 'street time' } } };

{
  assert.equal(hasCompletionSave(autosaveRow), false, 'an autosave row alone resolves nothing');
  assert.equal(hasAnyCompletionSave([]), false, 'no history at all is brand-new');
  assert.equal(hasAnyCompletionSave(null), false, 'a missing history read is brand-new, not a crash');
  assert.equal(hasAnyCompletionSave(undefined), false);
  assert.equal(hasAnyCompletionSave([autosaveRow]), false, 'one autosave row (Dana\'s C069) still seeds the anchors');
  assert.equal(hasAnyCompletionSave([autosaveRow, autosaveRow2]), false, 'any number of autosave rows still seeds');
  assert.equal(hasAnyCompletionSave([autosaveRow, savedRow]), true, 'one finished day anywhere makes the route established');
  assert.equal(hasAnyCompletionSave([recoveredRow]), true, 'a recovered close is a saved day');
  assert.equal(hasAnyCompletionSave([salvagedRow]), true, 'a salvaged day is a saved day');
}

/* ---- The anchors themselves are unchanged ---- */

assert.deepEqual(
  ANCHOR_WAYPOINTS.map((a) => `${a.sequence_number}:${a.name}`),
  ['0:Leave Post Office', '1:1st Stop', '98:Last Stop', '99:Return to Post Office'],
  'the four starter stops are the anchors the seeding creates'
);

/* ---- The service wiring ---- */

const service = read('src/services/waypointTemplateService.js');
assert.ok(
  service.includes("import { hasAnyCompletionSave } from '../utils/recoveredDay';"),
  'the template service reuses the .85 completion-save test'
);

const ensureAt = service.indexOf('export const ensureRouteWaypointsForToday');
const ensureBody = service.slice(ensureAt);
assert.ok(
  ensureBody.includes(".select('id, actual_clock_out, daily_log')"),
  'the history read carries the fields the completion-save test reads'
);
assert.ok(
  !ensureBody.includes("route_history')\n          .select('id')"),
  'the history read is no longer a one-row existence check'
);
assert.ok(
  ensureBody.includes('hasAnyCompletionSave(historyRows)'),
  'the leave-alone decision runs the completion-save test over the whole history'
);
assert.ok(
  ensureBody.includes("supabase.from('waypoints').select('id').eq('route_id', routeId).limit(1)"),
  'the old-waypoints leg of the brand-new test is unchanged'
);
assert.ok(
  ensureBody.includes('(anyWaypoint && anyWaypoint.length > 0) || hasAnyCompletionSave(historyRows)'),
  'either leg alone still leaves the route alone'
);
assert.ok(ensureBody.includes('if (templates.length > 0)'), 'the saved-set leg still loads the saved set first');
assert.ok(ensureBody.includes('ANCHOR_WAYPOINTS.map'), 'the seeding still creates the four anchors as the saved set');
assert.ok(ensureBody.includes('await instantiateTemplates(routeId, today)'), 'the seeding still loads the anchors for today');
assert.ok(ensureBody.includes('createdAnchors: true'), 'the seeding still reports that it created the anchors');
assert.ok(service.includes('if (ensureInFlight.has(routeId)) return ensureInFlight.get(routeId);'), 'the in-flight de-dup is intact');
assert.ok(service.includes('ensureInFlight.set(routeId, run);'), 'the in-flight registration is intact');

console.log('new-route-anchors ok: autosave-only history no longer talks a brand-new route out of its starter stops');
