#!/usr/bin/env node
// Pins for the Stop Loading fork and the Office-page Load
// Truck card (build .88, checklist items 86 and 88; team
// review team-review-721-timer-on-street-page, Dec 29, 2026).
// Ending a load used to ask nothing and send the carrier
// nowhere. The fork asks the morning's real question at the
// moment it becomes true: back to casing (722), or out to the
// street (721). The casing arm is the load end that already
// happened and nothing more; the street arm runs the existing
// Start Route machinery whole, snapshot pop-up kept (Dana's
// ruling), and lands on the Street page (his scoped exception
// to .86's Office-timer landing). The 721 clock does NOT
// start at the Load Truck tap: its start time is the
// office/street boundary everything reads, and load minutes
// already count through the preload folded in at Start Route.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  LOAD_FORK_HEADING,
  LOAD_FORK_BODY,
  LOAD_FORK_CASING_LABEL,
  LOAD_FORK_STREET_LABEL,
  FORK_START_ROUTE_FLAG,
  FORK_START_ROUTE_MAX_AGE_MS,
  FOCUS_STREET_STRIP_FLAG,
} from '../src/utils/loadFork.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');
const breaks = read('src/components/screens/BreaksScreen.jsx');
const app = read('src/App.tsx');
const store = read('src/stores/breakStore.js');
const modal = read('src/components/shared/LoadForkModal.jsx');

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

/* ---- The fork's words, verbatim, in one place ---- */

assert.equal(LOAD_FORK_HEADING, 'Done loading');
assert.equal(LOAD_FORK_BODY, 'Your load time counts in your 721 street time either way. What are you doing next?');
assert.equal(LOAD_FORK_CASING_LABEL, 'Back to casing (722)');
assert.equal(LOAD_FORK_STREET_LABEL, 'Out to the street (721)');
assert.ok(modal.includes('{LOAD_FORK_HEADING}') && modal.includes('{LOAD_FORK_BODY}'), 'the modal speaks the shared words');
assert.ok(modal.includes('{LOAD_FORK_CASING_LABEL}') && modal.includes('{LOAD_FORK_STREET_LABEL}'), 'the modal’s two doors carry the shared labels');
assert.equal((modal.match(/<Button/g) || []).length, 2, 'the fork has exactly two buttons and no dismiss');

/* ---- Both doors ask it when a load ends by the carrier's tap ---- */

const breaksEnd = bodyOf(breaks, 'const handleEndLoadTruck');
assert.ok(breaksEnd.includes('await endLoadTruck(user?.id, useRouteStore);'), 'the Timers door ends the load through the store, as before');
assert.ok(breaksEnd.includes('setShowLoadFork(true);'), 'the Timers door asks the fork after the load ends');
assert.ok(!breaksEnd.includes('if ('), 'the Timers door asks at every stop, first load or second (the two-hamper morning)');
assert.ok(breaks.includes('open={showLoadFork}'), 'the Timers screen renders the fork');

const officeEnd = bodyOf(today, 'const handleOfficeEndLoadTruck');
assert.ok(officeEnd.includes('await endLoadTruck(authUser?.id, useRouteStore);'), 'the Office door ends the load through the same store call');
assert.ok(officeEnd.includes('setShowLoadFork(true);'), 'the Office door asks the fork after the load ends');
assert.ok(!officeEnd.includes('if ('), 'the Office door asks at every stop too');
assert.ok(today.includes('open={showLoadFork}'), 'the Office page renders the fork');

/* ---- The casing arm is the load end and nothing more ---- */

for (const [name, body] of [
  ['Timers', bodyOf(breaks, 'const handleLoadForkCasing')],
  ['Office', bodyOf(today, 'const handleLoadForkCasing')],
]) {
  assert.ok(body.includes('setShowLoadFork(false);'), `the ${name} casing arm closes the fork`);
  assert.ok(
    !body.includes('handleStartRoute') && !body.includes('sessionStorage') && !body.includes('startSession'),
    `the ${name} casing arm starts nothing and navigates nowhere: morning office time is derived`
  );
}

/* ---- The street arm runs Start Route whole, pop-up kept ---- */

const officeStreet = bodyOf(today, 'const handleLoadForkStreet');
assert.ok(!officeStreet.includes('streetLandingArmedRef'), 'the Office street arm arms nothing (build .91: the Street landing is the default)');
assert.ok(officeStreet.includes('handleStartRoute();'), 'the Office street arm runs the existing Start Route machinery');
assert.ok(!officeStreet.includes('setStartRoutePopup'), 'the Office street arm does not touch the snapshot pop-up: it is kept, not skipped');

const startBody = between(today, 'const handleStartRoute =', 'const handleStartRoutePopupOk');
assert.ok(startBody.includes('setStartRoutePopup(buildStartRouteSnapshot('), 'Start Route still raises the snapshot pop-up, fork path included');
assert.ok(startBody.includes('streetTimeService.startSession('), 'the 721 session starts inside Start Route, at the leave moment');

// The Timers street arm hands the start to the Office page,
// which owns the machinery, through the timed flag.
const timersStreet = bodyOf(breaks, 'const handleLoadForkStreet');
assert.ok(timersStreet.includes('sessionStorage.setItem(FORK_START_ROUTE_FLAG, String(Date.now()))'), 'the Timers street arm leaves the timed handoff flag');
assert.ok(timersStreet.includes('onOpenToday()'), 'the Timers street arm switches to the Office tab');
assert.ok(app.includes('<BreaksScreen onOpenToday={() => setActiveTab(\'today\')} />'), 'App wires the Timers screen’s road to the Office tab');
assert.equal(FORK_START_ROUTE_FLAG, 'rw-fork-start-route');
assert.ok(FORK_START_ROUTE_MAX_AGE_MS > 0 && FORK_START_ROUTE_MAX_AGE_MS <= 300000, 'the handoff flag is honored only while fresh');

// The Office page consumes the flag once and runs the same
// machinery. (Build .91 deleted the landing arming this block
// used to pin: every Start Route lands on the Street page.)
const consumeAt = today.indexOf('sessionStorage.getItem(FORK_START_ROUTE_FLAG)');
assert.ok(consumeAt > 0, 'the Office page consumes the handoff flag on mount');
const consumeBlock = today.slice(consumeAt, consumeAt + 700);
assert.ok(consumeBlock.includes('FORK_START_ROUTE_MAX_AGE_MS'), 'a stale flag is dropped, never acted on');
assert.ok(!consumeBlock.includes('streetLandingArmedRef'), 'the consumed handoff arms nothing (build .91)');
assert.ok(consumeBlock.includes('handleStartRoute();'), 'the consumed handoff runs Start Route');

// The landing leaves the strip flag for the Street page.
const landingAt = today.indexOf('const landFromStartRoute');
const landingBody = today.slice(landingAt, today.indexOf('};', landingAt));
assert.ok(landingBody.includes('sessionStorage.setItem(FOCUS_STREET_STRIP_FLAG, \'1\')'), 'the landing leaves the strip flag');
assert.equal(FOCUS_STREET_STRIP_FLAG, 'rw-focus-street-strip');

/* ---- The 721 does NOT start at the Load Truck tap ---- */

const startLoadBody = between(store, 'startLoadTruck: async', 'endLoadTruck: async');
assert.ok(!startLoadBody.includes('streetTimeService') && !startLoadBody.includes('startSession'), 'starting a load touches no street session');
const endLoadBody = between(store, 'endLoadTruck: async', '// === PACKAGE PICKUP TIMER');
assert.ok(!endLoadBody.includes('startSession') && !endLoadBody.includes('streetTimeService'), 'ending a load starts no street session either: the fork’s street arm is the only road to Start Route');
const officeStart = bodyOf(today, 'const handleOfficeStartLoadTruck');
assert.ok(officeStart.includes('startLoadTruck(count)') && !officeStart.includes('handleStartRoute'), 'the Office card’s start starts the load and only the load');

/* ---- The Office Load Truck card: the Timers card's twin ---- */

const cardAt = today.indexOf('Load Truck Timer');
assert.ok(cardAt > 0, 'the Office page has a Load Truck card');
const cardBlock = today.slice(cardAt - 1200, cardAt + 2600);
assert.ok(cardBlock.includes('{!routeStarted && ('), 'the Office card is gated to before Start Route, exactly as the Timers card is');
assert.ok(cardBlock.includes('Start Loading Timer') && cardBlock.includes('FINISH LOADING'), 'the Office card starts and finishes a load');
assert.ok(cardBlock.includes('handleOfficeStartLoadTruck') && cardBlock.includes('handleOfficeEndLoadTruck'), 'the Office card runs the shared load handlers');
assert.ok(cardBlock.includes('Time will be included in 721 street time'), 'the Office card says what the Timers card says');
assert.ok(cardAt < today.indexOf("routeStarted ? 'Route In Progress' : 'Route Start'"), 'the load card sits before the Route Start card');
assert.ok(breaks.includes('Load Truck Timer') && breaks.includes('Start Loading Timer'), 'the Timers-tab card stays as it was');

/* ---- The stale backdate copy is gone ---- */

assert.ok(!breaks.includes('backdate'), 'no screen still promises a backdated 721 start');
assert.ok(breaks.includes('Load time folds into your 721 total; the street clock starts when you tap'), 'the loading screen now says what the code does');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.91', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.88');
const text = own.bullets.join(' ');
assert.ok(text.includes('back to casing') && text.includes('out to the street'), 'the release names the fork');
assert.ok(text.includes('Street page'), 'the release names the strip’s page');
assert.ok(text.includes('Office page'), 'the release names the load card’s page');
for (const b of own.bullets) {
  assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
}

console.log('load-fork ok: Stop Loading asks casing or street; street runs Start Route whole and lands on the Street page; the 721 never starts at the load tap');
