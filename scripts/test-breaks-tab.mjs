#!/usr/bin/env node
// Pins for the Timers tab slimming into the Breaks tab
// (build .92, checklist item 93; team review
// team-review-start-popup-and-timers-screen, Item 2, Dec 29,
// 2026; Dana approved the same night: "Yeah I like that",
// adding that he likes that the tab lists the breaks taken).
// The old Timers screen had grown a second copy of almost
// every timer in the app. The slimmed tab keeps exactly the
// four things that live nowhere else: the Today's Breaks
// list with the .82 Void buttons (the piece Dana named
// twice), the timer-finished alarm card, the USPS Break
// Allocation marks, and the BREAK TIMERS count-up card
// (Vehicle, Phone, Customer, Other). Everything duplicated
// is removed, the tab is renamed Breaks, and App.tsx's two
// nudges stop pointing at a Timers tab: the forgotten-break
// nudge keeps only End + Correct, and the forgotten-load
// nudge points at the Office page, the load card's home.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const breaks = read('src/components/screens/BreaksScreen.jsx');
const app = read('src/App.tsx');
const nav = read('src/components/layout/BottomNav.jsx');
const today = read('src/components/screens/TodayScreen.jsx');

/* ---- The kept set: what lives only on this tab ---- */

assert.ok(breaks.includes("Today's Breaks"), 'the list of the day\'s breaks stays');
assert.ok(breaks.includes('handleVoidEntry') && breaks.includes('onClick={() => handleVoidEntry(breakItem, voidEvent)}'), 'the .82 Void buttons stay on the list rows');
assert.ok(breaks.includes('will finish removing from the record when you have signal'), 'the pending-void retry note stays');

assert.ok(breaks.includes('acknowledgeAlarm'), 'the timer-finished alarm card stays (its only home)');
assert.ok(breaks.includes('USPS Break Allocation'), 'the Break Allocation card stays');
for (const mark of ['takeLunch', 'takeBreak1', 'takeBreak2', 'undoLunch', 'undoBreak1', 'undoBreak2']) {
  assert.ok(breaks.includes(mark), `the allocation mark ${mark} stays (its only home)`);
}
assert.ok(breaks.includes('Comfort Stop') && breaks.includes('voidComfortStop'), 'the comfort-stop log and its voids stay with the allocation card');

assert.ok(breaks.includes('BREAK TIMERS'), 'the count-up timers card stays');
for (const tile of ["id: 'vehicle'", "id: 'phone'", "id: 'customer'", "id: 'other'", "label: 'Vehicle'", "label: 'Phone'", "label: 'Customer'", "label: 'Other'"]) {
  assert.ok(breaks.includes(tile), `the BREAK TIMERS tile stays: ${tile}`);
}
assert.ok(breaks.includes("prompt('Describe this break (required):"), 'the Other tile still asks for its label');

/* ---- The removed set: every duplicate, gone ---- */

assert.ok(!breaks.includes('Load Truck Timer'), 'the Load Truck card is gone (Office card is its home)');
assert.ok(!breaks.includes('LoadForkModal'), 'the Timers-door fork mount is gone');
assert.ok(!breaks.includes('Package Pickup Timer'), 'the Pickup card is gone (Street bar toggle)');
assert.ok(!breaks.includes('LUNCH BREAK (LEGACY)'), 'the legacy lunch card is gone (Street bar)');
assert.ok(!breaks.includes('Loading Truck'), 'the loading full-screen takeover is gone');
assert.ok(!breaks.includes('FINISH LOADING'), 'no load finish control remains on this tab');
assert.ok(!breaks.includes('onOpenToday'), 'the screen no longer takes a road to the Office tab');

/* ---- The rename ---- */

assert.ok(nav.includes("{ id: 'timers', label: 'Breaks'"), 'the tab reads Breaks and keeps its internal id');
assert.ok(!nav.includes("label: 'Timers'"), 'no tab is labeled Timers anymore');
assert.ok(breaks.includes('>Breaks<'), 'the screen header reads Breaks');

/* ---- App.tsx knock-ons ---- */

assert.ok(!app.includes("setActiveTab('timers')"), 'no App nudge sends the carrier to the Breaks tab anymore');
assert.ok(!/>\s*Open Timers\s*</.test(app), 'the forgotten-break nudge no longer offers an Open Timers button');
assert.ok(app.includes('End + Correct'), 'the forgotten-break nudge keeps End + Correct');
const loadNudgeAt = app.indexOf('Open Load Truck Timer');
assert.ok(loadNudgeAt > 0, 'the forgotten-load nudge keeps its button');
assert.ok(app.slice(loadNudgeAt - 300, loadNudgeAt + 100).includes("setActiveTab('today')"), 'the load nudge points at the Office page now');
assert.ok(app.includes('return <BreaksScreen />;'), 'App renders the Breaks screen bare, no tab-switch prop');

/* ---- The fork keeps its one whole door ---- */

assert.ok(today.includes('const handleOfficeEndLoadTruck'), 'the Office fork door handler stands');
assert.ok(today.includes('<LoadForkModal'), 'the Office page still mounts the fork');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.119', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.92');
assert.ok(own.title.includes('Breaks'), 'the release names the Breaks tab');
assert.ok(own.bullets.some((b) => b.includes('Vehicle') && b.includes('Other')), 'the release names the kept count-up timers');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('breaks-tab ok: kept list+voids, alarm, allocation marks, BREAK TIMERS card; duplicates gone; tab renamed Breaks; nudges repointed');
