#!/usr/bin/env node
// Pins for the load count -> Morning Inputs SCANNER TOTAL
// sync (build .93, checklist item 94). Dana phone-checked
// build .90, which wrote the load count into parcels, and
// corrected what the count IS, verbatim substance: "I want
// to be able to put my total package number into the load
// truck timer. And then have that total packages go into
// the scanner total because those are all just packages,
// parcels and SPRs. So it's not going to screw up the
// manual split."
//
// He is right, and the mechanism is the pin: the load start
// writes today's scannerTotal through the Scanner Total
// field's OWN patch (scannerTotalPatchForValue in
// utils/sprSplit), the same computation the field's change
// handler runs, so the downstream parcels/sprs are whatever
// manual total entry produces today, in each split mode.
// The .90 parcels patch (parcelsPatchForLoadCount) is
// retired: removed from sprSplit, no call sites, and the
// load path names neither parcels nor sprs itself.
//
// The reverse half: when the Office card's count box is
// shown, it comes up pre-filled, the latest load count
// entered today winning over today's scanner total (the .69
// latest-total rule), and starting the load uses the number
// the box shows.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  scannerTotalPatchForValue,
  splitSourceFor,
} from '../src/utils/sprSplit.js';
import { loadCountPrefill } from '../src/utils/loadDay.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');
const breaks = read('src/components/screens/BreaksScreen.jsx');
const store = read('src/stores/breakStore.js');
const sprSplit = read('src/utils/sprSplit.js');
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

/* ---- The field's own patch, behaviorally, in each split mode ---- */

// Estimated mode (no parcels entered yet): the total lands
// and auto-splits at the given share; the mark stays
// estimated. 103 at a 50 percent share: SPRs round to 52,
// parcels take the remainder 51, and the two add back to
// the total typed.
assert.deepEqual(
  scannerTotalPatchForValue({ scannerTotal: 0, parcels: 0, sprs: 0, packagesManuallyUpdated: false }, 103, 0.5),
  { scannerTotal: 103, sprs: 52, parcels: 51, packagesManuallyUpdated: false },
  'estimated mode: the total auto-splits at the learned share',
);

// Entered mode (the carrier typed parcels by hand): the
// manual parcels are KEPT and SPRs recompute as the
// remainder of the new total. The manual split is never
// re-estimated: this is the whole of Dana's claim.
assert.deepEqual(
  scannerTotalPatchForValue({ scannerTotal: 90, parcels: 40, sprs: 50, packagesManuallyUpdated: true }, 103, 0.5),
  { scannerTotal: 103, parcels: 40, sprs: 63, packagesManuallyUpdated: true },
  'entered mode: parcels kept, SPRs take the remainder of the new total',
);

// Entered mode with parcels past the new total: parcels
// clamp to the total and SPRs floor at zero, exactly as
// the field's own entry clamps.
assert.deepEqual(
  scannerTotalPatchForValue({ scannerTotal: 130, parcels: 120, sprs: 10, packagesManuallyUpdated: true }, 100, 0.5),
  { scannerTotal: 100, parcels: 100, sprs: 0, packagesManuallyUpdated: true },
  'entered mode: parcels clamp to the new total, SPRs floor at zero',
);

// A second load REPLACES the total, never adds (the .69
// rule), and an estimated day re-splits at the share.
const replaced = scannerTotalPatchForValue({ scannerTotal: 90, parcels: 45, sprs: 45, packagesManuallyUpdated: false }, 120, 0.5);
assert.equal(replaced.scannerTotal, 120, 'a second load replaces the scanner total, never adds');
assert.deepEqual([replaced.parcels, replaced.sprs], [60, 60], 'the replaced total re-splits at the share');

// The zero branch is the field's own clear. The load path
// never reaches it (the store refuses a count of zero or
// less and the handler gates on the awaited boolean).
assert.deepEqual(
  scannerTotalPatchForValue({ scannerTotal: 90, parcels: 40, sprs: 50, packagesManuallyUpdated: true }, 0, 0.5),
  { scannerTotal: 0, parcels: 0, sprs: 0, packagesManuallyUpdated: false },
  'a zero total clears the split, the field\'s own behavior',
);

// The saved split source follows the patch, as it follows
// a typed total: estimated stays estimated, entered stays
// entered.
assert.equal(
  splitSourceFor(scannerTotalPatchForValue({}, 103, 0.5)),
  'estimated',
  'a load count on an untouched day saves as estimated, like a typed total',
);
assert.equal(
  splitSourceFor(scannerTotalPatchForValue({ parcels: 40, packagesManuallyUpdated: true }, 103, 0.5)),
  'entered',
  'a load count on a manual-split day saves as entered, like a typed total',
);

/* ---- The .90 parcels patch is retired ---- */

assert.ok(!sprSplit.includes('export function parcelsPatchForLoadCount'), 'parcelsPatchForLoadCount is removed from sprSplit');
assert.ok(!today.includes('parcelsPatchForLoadCount'), 'TodayScreen no longer imports or calls the parcels patch');
assert.ok(!breaks.includes('parcelsPatchForLoadCount'), 'the Breaks tab never had it and still does not');

/* ---- Both writers run the one patch ---- */

assert.ok(
  today.includes('scannerTotalPatchForValue(todayInputs, parseInt(e.target.value) || 0, sprShare.share)'),
  'the Scanner Total field runs the shared patch',
);
const officeStart = bodyOf(today, 'const handleOfficeStartLoadTruck');
assert.ok(officeStart.includes('scannerTotalPatchForValue(todayInputs, count, sprShare.share)'), 'the load start runs the same shared patch');
assert.ok(officeStart.includes('await startLoadTruck(count)'), 'the load start awaits the store start, so a refused count syncs nothing');
assert.ok(officeStart.includes('updateTodayInputs(patch)'), 'the load start updates the store like the field does');
assert.ok(officeStart.includes('scheduleVolumesAutosave({ ...todayInputs, ...patch })'), 'the load start rides the volumes autosave like the field does');

// The load path names neither parcels nor sprs as patch
// keys: every parcels/sprs figure downstream comes out of
// the shared patch, never out of the handler.
assert.ok(!officeStart.includes('parcels:') && !officeStart.includes('sprs:'), 'the load handler builds no parcels or sprs patch keys itself');
assert.ok(!officeStart.includes('dailyLog'), 'the load handler never names the frozen capture');

/* ---- The shared payload builder still mirrors the autosave ---- */

const autosavePayload = between(today, 'const payload = {', 'pendingVolumesPayloadRef.current = payload;');
const autosaveKeys = [...autosavePayload.matchAll(/^\s{6}([a-zA-Z]+):/gm)].map((m) => m[1]).sort();
const builderBody = between(volumesService, 'export function todayVolumesPayload', '\n}\n');
const builderKeys = [...builderBody.matchAll(/^\s{4}([a-zA-Z]+)(?::|,)/gm)].map((m) => m[1]).sort();
assert.deepEqual(builderKeys, autosaveKeys, 'todayVolumesPayload builds exactly the field list the volumes autosave sends');
assert.ok(builderBody.includes('scannerTotal: inputs.scannerTotal || 0'), 'the builder carries the scanner total through from the inputs');

/* ---- One-way, start-tap only ---- */

assert.equal(today.split('scannerTotalPatchForValue(').length - 1, 2, 'the patch runs exactly twice in TodayScreen: the field and the load start');
assert.ok(!store.includes('scannerTotalPatchForValue') && !store.includes('parcelsPatchForLoadCount'), 'breakStore builds no Morning Inputs patch');
assert.ok(!store.includes('updateTodayInputs'), 'breakStore never writes todayInputs');
const storeEnd = between(store, 'endLoadTruck: async', '=== PACKAGE PICKUP TIMER');
assert.ok(!storeEnd.includes('scannerTotal') && !storeEnd.includes('parcels'), 'ending a load never touches the scanner total or parcels');
assert.ok(!bodyOf(today, 'const handleOfficeEndLoadTruck').includes('scannerTotalPatch'), 'the Office end handler never runs the patch');
const storeStart = between(store, 'startLoadTruck: async', 'endLoadTruck: async');
assert.ok(storeStart.includes('if (!packageCount || packageCount <= 0)'), 'the store still refuses a missing or zero count, so an invalid count syncs nothing');

/* ---- The reverse prefill, behaviorally ---- */

const TODAY = '2026-12-29';
const loadDay = (over = {}) => ({ date: TODAY, packageCount: 87, totalSeconds: 600, totalMinutes: 10, sessions: 1, ...over });

// A load count entered today wins over the scanner total:
// the .69 latest-total rule, so a second load starts from
// the day's standing total.
assert.equal(loadCountPrefill(loadDay(), TODAY, 103), 87, 'a load count entered today wins the box');
// No load today: the typed scanner total fills the box.
assert.equal(loadCountPrefill(null, TODAY, 103), 103, 'with no load today, the scanner total fills the box');
// Yesterday's load is not today's prefill.
assert.equal(loadCountPrefill(loadDay({ date: '2026-12-28' }), TODAY, 103), 103, 'a load from another day does not prefill');
// Nothing entered anywhere: the box comes up empty.
assert.equal(loadCountPrefill(null, TODAY, 0), 0, 'with nothing entered, there is no prefill');
assert.equal(loadCountPrefill(loadDay(), TODAY, 0), 87, 'the load count prefills even with no scanner total yet');

/* ---- The prefill wiring ---- */

assert.ok(today.includes('const officeCountPrefill = loadCountPrefill(loadDay, getLocalDateString(), todayInputs.scannerTotal);'), 'the card derives its prefill from the day\'s load record and scanner total');
assert.ok(today.includes('const officeCountShown = officeCountEdited'), 'the box shows the carrier\'s typing once they type');
assert.ok(today.includes('value={officeCountShown}'), 'the count box renders the shown number');
assert.ok(today.includes('setOfficeCountEdited(true);'), 'typing in the box marks it edited');
assert.ok(officeStart.includes('const count = parseInt(officeCountShown, 10);'), 'starting the load uses the number the box shows');
assert.ok(officeStart.includes("setOfficePackageCount('');") && officeStart.includes('setOfficeCountEdited(false);'), 'a successful start resets the box to derive afresh');
assert.ok(today.includes('disabled={!officeCountShown || parseInt(officeCountShown, 10) <= 0}'), 'the Start button gates on the shown number');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.115', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.93');
assert.ok(own, 'the 2026.12.93 release entry is in the list');
assert.ok(own.bullets.some((b) => b.includes('Scanner Total')), 'the release notes name the Scanner Total fill-in');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('load-scanner-sync ok: the load count writes the scanner total through the field\'s own patch in both split modes, replaces never adds, and the count box pre-fills with the load count first, then the scanner total');
