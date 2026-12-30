#!/usr/bin/env node
// Pins for the timer landing (build .86, checklist item 83;
// Dana, Dec 29, 2026 evening call: "when we hit Start Route or
// End Tour or Start 744, if you hit that button I want it to go
// right to the timer on the office page"). TodayScreen IS the
// Office page, so an in-page tap lands by scrolling the timer
// card into view and flashing the amber ring, the rw-focus-744
// treatment; a tap that starts on another screen leaves the
// matching sessionStorage flag and the mount effect consumes
// it, the same handoff pattern. What the buttons DO is
// unchanged — only where the carrier lands afterward. This
// supersedes the Start Route pop-up's Dec 27 landing (OK went
// to the Street screen through build .85); the pop-up's own
// pins were updated in test-start-route-popup.mjs. Source
// pins, house style.
//
// Build .91 (checklist item 92) note: Dana reversed the
// Start Route half of this on the Dec 29, 2026 night call —
// every Start Route now lands on the Street page through
// landFromStartRoute, and that landing is pinned in
// test-start-route-landing.mjs. What remains pinned HERE is
// the Office half that did not move: Start 744's and End
// Tour's timer landings and the cross-screen flags.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');

/* ---- The three landing targets exist, ringed like 744's ---- */

for (const id of ['today-street-timer', 'today-pm-office-timer', 'today-end-tour']) {
  assert.ok(today.includes(`id="${id}"`), `the ${id} landing target exists`);
  assert.ok(today.includes(`document.getElementById('${id}')`) || today.includes('focusTimerTarget('), `the ${id} target is scrolled to`);
}
assert.ok(today.includes("const focusTimerTarget = (id, setHighlight) => {"), 'one landing helper drives all three targets');
assert.ok(today.includes("focusTimerTarget('today-street-timer', setHighlightStreet)"), 'the street landing uses the helper');
assert.ok(today.includes("focusTimerTarget('today-pm-office-timer', setHighlightPmOffice)"), 'the PM office landing uses the helper');
assert.ok(today.includes("focusTimerTarget('today-end-tour', setHighlightEndTour)"), 'the End Tour landing uses the helper');
assert.ok(today.includes('highlightStreet ? \'rounded-lg ring-4 ring-amber-400'), 'the street target flashes the amber ring');
assert.ok(today.includes('highlightPmOffice ? \'rounded-lg ring-4 ring-amber-400'), 'the PM office target flashes the amber ring');
assert.ok(today.includes('highlightEndTour ? \'rounded-lg ring-4 ring-amber-400'), 'the End Tour target flashes the amber ring');

/* ---- The cross-screen flags are consumed, 744's untouched ---- */

for (const flag of ['rw-focus-street', 'rw-focus-pm-office', 'rw-focus-end-tour', 'rw-focus-744']) {
  assert.ok(today.includes(`sessionStorage.getItem('${flag}')`), `the ${flag} flag is consumed on landing`);
  assert.ok(today.includes(`sessionStorage.removeItem('${flag}')`), `the ${flag} flag is cleared on landing`);
}

/* ---- Start Route lands through the helper (Street since .91) ---- */

const startAt = today.indexOf('const handleStartRoute');
const startBody = today.slice(startAt, today.indexOf('const handleStartRoutePopupOk', startAt));
assert.ok(startBody.includes('landFromStartRoute();'), 'a Start Route restart lands through the landing helper');
const guardAt = startBody.indexOf('if (todayInputs.streetTimerStartTime)');
assert.ok(startBody.indexOf('landFromStartRoute();') > guardAt, 'the restart landing sits in the split-day guard branch, past the pop-up path');

const okAt = today.indexOf('const handleStartRoutePopupOk');
const okBody = today.slice(okAt, today.indexOf('};', okAt));
assert.ok(okBody.includes('landFromStartRoute();'), 'the pop-up OK lands through the landing helper');
assert.ok(!okBody.includes('onOpenWaypoints'), 'the pop-up OK itself does not switch tabs: the helper owns the landing');

// Build .91 (checklist item 92): the landing helper's one
// behavior is the Street page (strip flag + tab switch), the
// .88 fork exception made the rule; the arming is deleted.
// The full pin set for the flip lives in
// test-start-route-landing.mjs; here, the negative space:
// the helper no longer carries the .86 Office default.
const landingAt = today.indexOf('const landFromStartRoute');
const landingBody = today.slice(landingAt, today.indexOf('};', landingAt));
assert.ok(landingBody.includes('onOpenWaypoints()'), 'the landing helper takes every Start Route to the Street page');
assert.ok(!landingBody.includes('focusStreetTimer();'), 'the landing helper no longer defaults to the .86 Office landing');
assert.ok(!today.includes('streetLandingArmedRef'), 'the fork arming is deleted, not left as a no-op');

/* ---- Start 744 lands on the 744 timer, fork included ---- */

const pmAt = today.indexOf('const handleStartPmOffice = async');
const pmBody = today.slice(pmAt, today.indexOf('// --- Back to Office', pmAt));
assert.ok(pmBody.includes('setPmOfficeSession(session);'), 'Start 744 still starts the session');
assert.ok(pmBody.includes('focusPmOfficeTimer();'), 'Start 744 lands on the 744 timer');
assert.ok(
  today.includes('const handleFinishForkStart744 = () => {\n    setFinishForkConfirmEndTour(false);\n    handleStartPmOfficeNormal();\n  };'),
  'the fork\'s Start 744 still runs the plain Start 744 machinery, so it lands too (build .99: after clearing the End Tour confirm face)'
);

/* ---- End Tour keeps its flow; the target is the landing ---- */

const endTourAt = today.indexOf('id="today-end-tour"');
const endTourArea = today.slice(endTourAt, endTourAt + 300);
assert.ok(endTourArea.includes('onClick={handleCompleteRouteClick}'), 'the End Tour target wraps the real End Tour button');
assert.ok(today.includes('const handleCompleteRouteClick = async (opts = {}) => {'), 'the completion flow entry is unchanged');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.107', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.86');
assert.ok(own, 'the 2026.12.86 release entry is still in the list');
const text = own.bullets.join(' ');
assert.ok(text.includes('Work Off Route'), 'the release names Work Off Route in the 744 section');
assert.ok(text.includes('Start Route'), 'the release names the timer landing');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('timer-landing ok: Start Route, Start 744, and End Tour land on the timer with the amber ring');
