#!/usr/bin/env node
// Unit tests for the End of Day "Work Off Route" fold-in
// (Dana, Dec 27, 2026; What's New 2026.12.50).
// .24 (Dec 25, 2026) added the "Helping other routes" line to the
// Special Conditions card, but the old operation-code table row
// labeled "Work Off Route" kept rendering the same workOffRouteTime
// minutes a second time. This build removes the table row so the
// helping minutes show in exactly one place. Display only: no math
// changed, and the street screen entry button/modal keep the
// "Work Off Route" name on purpose (they are how the time gets
// recorded, not a second display of it).
// Pins below read the component source, matching the house style of
// test-settings-pages.mjs and test-helping-split.mjs.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const eod = read('src/components/shared/EndOfDayReport.jsx');

/* The old table row is gone: label, sublabel, and blue row markup. */
assert.ok(!eod.includes('>Work Off Route</div>'), 'EOD still renders a Work Off Route row label');
assert.ok(!eod.includes('Additional assignments'), 'EOD still renders the old row sublabel');
assert.ok(!eod.includes('border-b border-gray-200 bg-blue-50'), 'EOD still renders the old blue table row');

/* The Helping line is the one place the minutes render. */
assert.ok(
  eod.includes('Helping other routes: {formatMinutesAsTime(workOffRouteTime)}'),
  'EOD lost the Helping other routes line'
);
const renders = eod.split('formatMinutesAsTime(workOffRouteTime)').length - 1;
assert.equal(renders, 1, `workOffRouteTime renders ${renders} times on the EOD report, expected 1`);

/* The fold is documented in the source where the row used to be. */
assert.ok(eod.includes('Display fold, no math changed'), 'EOD fold comment missing');

/* The value still gates the Special Conditions card (display only,
   the prop and its math upstream are untouched). */
assert.ok(eod.includes('workOffRouteTime > 0'), 'EOD no longer gates Special Conditions on workOffRouteTime');

/* Entry points keep the name: the street screen button and the
   modal are how helping time is recorded, not a duplicate display. */
const today = read('src/components/screens/TodayScreen.jsx');
assert.ok(today.includes('Work Off Route'), 'TodayScreen lost the Work Off Route entry button');
const modal = read('src/components/shared/WorkOffRouteModal.jsx');
assert.ok(modal.includes('Work Off Route'), 'WorkOffRouteModal lost its title');

/* What's New carries the fold as its own release entry. (Pinned by
   id, not by position, so later releases landing on top do not break
   this script; adjusted when 2026.12.51 shipped.) */
const foldRelease = RELEASES.find((r) => r.id === '2026.12.50');
assert.ok(foldRelease, 'What\'s New lost the 2026.12.50 entry');
assert.ok(foldRelease.bullets.some((b) => b.includes('Helping other routes')));

console.log('work-off-route-fold ok: EOD renders helping minutes once, as Helping other routes');
