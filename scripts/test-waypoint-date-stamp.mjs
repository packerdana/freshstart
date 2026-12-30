#!/usr/bin/env node
// Pins for the waypoint date stamp (build .87, checklist item 84;
// Dana's live repro, Dec 29, 2026 evening, test app). He created
// route C069, added "Leave PO" and "Return to office" by hand at
// 6:55 PM Central, tapped one complete, and both stops vanished
// from Pending, Done, and All. Server state showed the rows
// dated TOMORROW: AddWaypointModal submits no date, createWaypoint
// inserted the object as-is, and the waypoints table's
// `date DEFAULT CURRENT_DATE` runs on the database's UTC clock,
// which rolls to tomorrow at 6 PM Central. The screen loads only
// the local date, so the stops were invisible until morning.
// The rule now: a row created without a date is stamped with the
// LOCAL date in waypointsService, once, before either write path
// (supabase-js insert and the REST fallback carry the same
// object); an explicit date is respected unchanged. The pure
// helper is pinned behaviorally; the wiring is pinned from
// source, the established pattern for services that cannot be
// imported in Node.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getLocalDateString, withLocalDateIfMissing } from '../src/utils/time.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/* ---- The stamping rule itself ---- */

{
  const today = '2026-12-29';
  // No date (or a null one): stamped with the given local today.
  assert.deepEqual(
    withLocalDateIfMissing({ route_id: 'r1', address: 'Leave PO' }, today),
    { route_id: 'r1', address: 'Leave PO', date: '2026-12-29' },
    'a dateless row gains the local date'
  );
  assert.equal(withLocalDateIfMissing({ date: null }, today).date, today, 'a null date is stamped too');
  // An explicit date is the caller's intent and is never moved,
  // even when it is not today.
  const explicit = { route_id: 'r1', date: '2026-12-25' };
  assert.equal(withLocalDateIfMissing(explicit, today), explicit, 'an explicit date is returned untouched');
  // The input row is not mutated; the stamp lands on a copy.
  const bare = { route_id: 'r1' };
  withLocalDateIfMissing(bare, today);
  assert.equal(bare.date, undefined, 'the caller\'s row is not mutated');
  // No row, no stamp, no throw.
  assert.equal(withLocalDateIfMissing(null, today), null);
  assert.equal(withLocalDateIfMissing(undefined, today), undefined);
  // Defaulted, the stamp is the device's local today, the same
  // string the Waypoints screen loads by.
  assert.equal(withLocalDateIfMissing({}).date, getLocalDateString(), 'the default stamp is the local date string');
}

/* ---- createWaypoint stamps once, before both write paths ---- */

const service = read('src/services/waypointsService.js');
assert.ok(
  service.includes("import { getLocalDateString, withLocalDateIfMissing } from '../utils/time';"),
  'waypointsService imports the stamping helper'
);

const createAt = service.indexOf('export const createWaypoint');
const createBody = service.slice(createAt, service.indexOf('export const updateWaypoint', createAt));
assert.ok(
  createBody.includes('const waypointData = withLocalDateIfMissing(trimAddress(waypointDataRaw));'),
  'createWaypoint stamps the row it was handed'
);
assert.ok(createBody.includes(".insert([waypointData])"), 'the supabase-js insert writes the stamped row');
assert.ok(createBody.includes('body: [waypointData],'), 'the REST fallback writes the same stamped row');
assert.ok(createBody.includes("label: 'REST createWaypoint'"), 'the REST fallback is still the createWaypoint one');

/* ---- The bulk path applies the same rule per row ---- */

const bulkAt = service.indexOf('export const bulkCreateWaypoints');
const bulkBody = service.slice(bulkAt, service.indexOf('export const markWaypointCompleted', bulkAt));
assert.ok(
  bulkBody.includes('.map((row) => withLocalDateIfMissing(row))'),
  'bulkCreateWaypoints stamps any dateless row with the local date'
);

/* ---- Explicit-date paths are respected, unchanged ---- */

const templates = read('src/services/waypointTemplateService.js');
const instantiateAt = templates.indexOf('export const instantiateTemplates');
const instantiateBody = templates.slice(instantiateAt, templates.indexOf('// ---', instantiateAt));
assert.ok(instantiateBody.includes('date: targetDate,'), 'instantiateTemplates still stamps its explicit target date');
assert.ok(!instantiateBody.includes('withLocalDateIfMissing'), 'instantiateTemplates does not route through the today stamp');

const setupModal = read('src/components/shared/RouteWaypointSetupModal.jsx');
assert.ok(setupModal.includes('date: getLocalDateString(),'), 'the setup modal still passes its explicit local date');

const recovery = read('src/services/waypointRecoveryService.js');
assert.ok(recovery.includes('date: today,'), 'the recovery path still stamps its explicit target date on every row');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.111', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.87');
assert.ok(own, 'the 2026.12.87 release entry is still in the list');
const text = own.bullets.join(' ');
assert.ok(text.includes('vanished'), 'the release names the vanishing stop');
assert.ok(text.includes('starter stops'), 'the release names the new-route starter stops');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('waypoint-date-stamp ok: a hand-added stop is stamped with the local date and stays on today\'s list');
