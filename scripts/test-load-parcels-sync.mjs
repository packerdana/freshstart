#!/usr/bin/env node
// Pins for the load count -> Morning Inputs parcels sync
// (build .90, checklist item 90; Dana, Dec 29, 2026: "in
// the Load Truck timer, when you put in the package count,
// that also updates the packages on the scanner total
// under morning inputs"). The count typed at the truck IS
// the Parcels number under Morning Inputs, so a load start
// writes it there too: one entry instead of two, from
// either door (the Timers card or the .88 Office card).
// The scanner total is a different number (parcels + SPRs
// off the scanner) and is never written by this path; SPRs
// keep deriving from it. The sync is one-way and hangs off
// the two start-tap handlers only, so a hand edit in
// Morning Inputs stands, and a recovered load (restored
// state, no start tap) never re-writes parcels.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  parcelsPatchForLoadCount,
  splitSourceFor,
} from '../src/utils/sprSplit.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');
const breaks = read('src/components/screens/BreaksScreen.jsx');
const store = read('src/stores/breakStore.js');
const volumesService = read('src/services/todayVolumesService.js');

const bodyOf = (src, marker) => {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `marker found: ${marker}`);
  return src.slice(at, src.indexOf('};', at));
};

const between = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `span found: ${from} .. ${to}`);
  return src.slice(a, b);
};

/* ---- The patch, behaviorally: the Parcels field's own patch ---- */

// With a scanner total on the day: parcels take the count,
// SPRs take the remainder, and the split is marked entered.
assert.deepEqual(
  parcelsPatchForLoadCount({ scannerTotal: 103, parcels: 40, sprs: 63 }, 55),
  { parcels: 55, sprs: 48, packagesManuallyUpdated: true },
  'with a scanner total, the count becomes parcels and SPRs take the remainder',
);

// A count past the total floors SPRs at zero; parcels are
// NOT clamped to the total (the field never clamps either).
assert.deepEqual(
  parcelsPatchForLoadCount({ scannerTotal: 50 }, 62),
  { parcels: 62, sprs: 0, packagesManuallyUpdated: true },
  'a count past the total floors SPRs at zero and never clamps parcels',
);

// With no scanner total yet, only parcels moves: no SPRs
// key, no manual mark, exactly a parcels-only field entry.
const noTotal = parcelsPatchForLoadCount({ scannerTotal: 0, sprs: 0 }, 30);
assert.deepEqual(noTotal, { parcels: 30 }, 'with no scanner total, only parcels is patched');
assert.ok(!('sprs' in noTotal) && !('packagesManuallyUpdated' in noTotal), 'the no-total patch carries nothing else');

// The count REPLACES, never adds (the .69 latest-total
// rule): patching a day that already carries parcels yields
// the new count, not a sum.
assert.equal(
  parcelsPatchForLoadCount({ scannerTotal: 200, parcels: 90, sprs: 110 }, 120).parcels,
  120,
  'a second load replaces parcels with the new total',
);

// The scanner total is never in the patch, in any shape.
for (const inputs of [{ scannerTotal: 103 }, { scannerTotal: 0 }, {}, null, undefined]) {
  assert.ok(!('scannerTotal' in parcelsPatchForLoadCount(inputs, 25)), 'the patch never writes scannerTotal');
}

// The saved split source reads entered either way, the
// same as a hand-typed parcels entry.
assert.equal(
  splitSourceFor({ scannerTotal: 103, ...parcelsPatchForLoadCount({ scannerTotal: 103 }, 55) }),
  'entered',
  'with a total, the load-count split saves as entered',
);
assert.equal(
  splitSourceFor({ scannerTotal: 0, ...parcelsPatchForLoadCount({}, 30) }),
  'entered',
  'a parcels-only load count saves as entered, like a parcels-only field entry',
);

/* ---- The field the helper mirrors (TodayScreen Parcels input) ---- */

const fieldBlock = between(today, 'id="today-parcels-input"', 'Safety/Training (min)');
assert.ok(fieldBlock.includes('const newSprs = Math.max(0, scannerTotal - numValue);'), 'the Parcels field still computes SPRs as the remainder of the total');
assert.ok(fieldBlock.includes('parcels: numValue') && fieldBlock.includes('sprs: newSprs') && fieldBlock.includes('packagesManuallyUpdated: true'), 'the Parcels field patch shape the helper mirrors is unchanged');
assert.ok(fieldBlock.includes("handleInputChange('parcels', e.target.value)"), 'with no scanner total the field still routes through the plain input change');

/* ---- The shared payload builder carries every autosave field ---- */

const autosavePayload = between(today, 'const payload = {', 'pendingVolumesPayloadRef.current = payload;');
const autosaveKeys = [...autosavePayload.matchAll(/^\s{6}([a-zA-Z]+):/gm)].map((m) => m[1]).sort();
const builderBody = between(volumesService, 'export function todayVolumesPayload', '\n}\n');
const builderKeys = [...builderBody.matchAll(/^\s{4}([a-zA-Z]+)(?::|,)/gm)].map((m) => m[1]).sort();
assert.deepEqual(builderKeys, autosaveKeys, 'todayVolumesPayload builds exactly the field list the volumes autosave sends');
assert.ok(builderBody.includes('scannerTotal: inputs.scannerTotal || 0'), 'the builder carries the scanner total through from the inputs, unchanged');
assert.ok(builderBody.includes('parcels: inputs.parcels || 0'), 'the builder takes parcels from the merged inputs');

/* ---- The Office door: the field's own save path ---- */

const officeStart = bodyOf(today, 'const handleOfficeStartLoadTruck');
assert.ok(officeStart.includes('await startLoadTruck(count)'), 'the Office start awaits the store start, so a refused count syncs nothing');
assert.ok(officeStart.includes('parcelsPatchForLoadCount(todayInputs, count)'), 'the Office door patches parcels from its own inputs');
assert.ok(officeStart.includes('updateTodayInputs(patch)'), 'the Office door updates the store like the field does');
assert.ok(officeStart.includes('scheduleVolumesAutosave({ ...todayInputs, ...patch })'), 'the Office door rides the volumes autosave like the field does');

/* ---- The Timers door: store update plus a full write-through ---- */

const breaksStart = bodyOf(breaks, 'const handleStartLoadTruck');
assert.ok(breaksStart.includes('await startLoadTruck(count)'), 'the Timers start awaits the store start, so a refused count syncs nothing');
assert.ok(breaksStart.includes('syncLoadCountToParcels(count)'), 'the Timers door runs the parcels sync on a successful start');

const syncBody = between(breaks, 'const syncLoadCountToParcels', 'const handleStartLoadTruck');
assert.ok(syncBody.includes('parcelsPatchForLoadCount(effective, count)'), 'the Timers sync uses the same shared patch');
assert.ok(syncBody.includes('routeState.updateTodayInputs(nextInputs)'), 'the Timers sync updates the store at once');
assert.ok(syncBody.includes('upsertTodayVolumes(todayVolumesPayload(routeId, todayKey, nextInputs))'), 'the Timers sync writes the full volumes row through at once');
assert.ok(syncBody.includes('getTodayRouteHistory(routeId, todayKey)'), 'an empty store merges over the saved row before writing');
assert.ok(syncBody.includes("rh.splitSource === 'entered'"), 'the saved-row merge restores the entered-split mark');

/* ---- One-way, start-tap only ---- */

// Exactly one patch call per door, and none in the store:
// the store never writes Morning Inputs, end paths never
// touch parcels, and a restored load (no start tap) has
// no path to the patch at all.
assert.equal(today.split('parcelsPatchForLoadCount(').length - 1, 1, 'TodayScreen calls the patch exactly once, at the Office load start');
assert.equal(breaks.split('parcelsPatchForLoadCount(').length - 1, 1, 'BreaksScreen calls the patch exactly once, inside the Timers sync');
assert.ok(!store.includes('parcelsPatchForLoadCount'), 'breakStore never builds the parcels patch');
assert.ok(!store.includes('updateTodayInputs'), 'breakStore never writes todayInputs');
const storeEnd = between(store, 'endLoadTruck: async', '=== PACKAGE PICKUP TIMER');
assert.ok(!storeEnd.includes('parcels'), 'ending a load never touches parcels');
assert.ok(!bodyOf(today, 'const handleOfficeEndLoadTruck').includes('parcels'), 'the Office end handler never touches parcels');
assert.ok(!bodyOf(breaks, 'const handleEndLoadTruck').includes('parcelsPatch'), 'the Timers end handler never touches the patch');

// A refused count starts nothing and syncs nothing: the
// store's own refusal is intact, and both doors gate on
// its awaited result (asserted above).
const storeStart = between(store, 'startLoadTruck: async', 'endLoadTruck: async');
assert.ok(storeStart.includes('if (!packageCount || packageCount <= 0)'), 'the store still refuses a missing or zero count');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.90', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.90');
assert.ok(own, 'the 2026.12.90 release entry is in the list');
assert.ok(own.bullets.some((b) => b.includes('Parcels')), 'the release notes name the Parcels fill-in');

console.log('load-parcels-sync ok');
