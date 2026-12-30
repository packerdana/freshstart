#!/usr/bin/env node
// Pins for the Start Route landing flip (build .91, checklist
// item 92; Dana, Dec 29, 2026 night call, team review
// team-review-start-popup-and-timers-screen-2026-12-29.md
// Item 1). EVERY Start Route now lands on the Street page:
// the tap means "I am now on the street," so the carrier's
// eyes go to the street tab, with the rw-focus-street-strip
// flag left for the .88 slim strip's amber ring. Build .88
// shipped this landing as the Stop Loading fork's scoped
// exception, armed one start at a time; .91 makes the
// exception the rule and deletes the arming, so the fork
// path and the regular path land identically through the
// one helper, landFromStartRoute. The snapshot pop-up's
// contents are NOT touched (Projected leave beside Actual
// leave since .61, deliberately no difference line and no
// ahead/behind wording), and Start 744's and End Tour's
// Office landings are NOT touched. Source pins plus one
// behavioral block on the snapshot builder, house style.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { RELEASES } from '../src/whatsNew.js';
import { buildStartRouteSnapshot } from '../src/utils/startRouteSnapshot.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');
const bodyOf = (src, marker) => {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `marker found: ${marker}`);
  return src.slice(at, src.indexOf('};', at));
};
const between = (src, a, b) => {
  const at = src.indexOf(a);
  const to = src.indexOf(b, at);
  assert.ok(at >= 0 && to > at, `span found: ${a} .. ${b}`);
  return src.slice(at, to);
};

/* ---- The landing helper: Street is the only default ---- */

const landingBody = bodyOf(today, 'const landFromStartRoute');
assert.ok(
  landingBody.includes("sessionStorage.setItem(FOCUS_STREET_STRIP_FLAG, '1')"),
  'the landing leaves the strip flag, so the .88 strip rings on arrival'
);
assert.ok(landingBody.includes('onOpenWaypoints()'), 'the landing switches to the Street page');
assert.ok(!landingBody.includes('focusStreetTimer'), 'the landing no longer falls back to the Office street timer');
assert.ok(!landingBody.includes('Armed'), 'the landing has no armed arm left: one behavior for every start');
assert.ok(!today.includes('streetLandingArmedRef'), 'the .88 arming ref is deleted from TodayScreen entirely');

/* ---- Both Start Route call sites land through the helper ---- */

const startBody = between(today, 'const handleStartRoute =', 'const handleStartRoutePopupOk');
const guardAt = startBody.indexOf('if (todayInputs.streetTimerStartTime)');
assert.ok(guardAt >= 0, 'the split-day restart guard is still in handleStartRoute');
assert.ok(
  startBody.indexOf('landFromStartRoute();') > guardAt,
  'the restart branch lands through the helper, so a split day\u2019s second start lands on Street too'
);

const okBody = bodyOf(today, 'const handleStartRoutePopupOk');
assert.ok(okBody.includes('setStartRoutePopup(null)'), 'the pop-up OK still closes the pop-up first');
assert.ok(okBody.includes('landFromStartRoute();'), 'the pop-up OK lands through the helper');

/* ---- The fork path takes the same default, unmarked ---- */

const officeStreet = bodyOf(today, 'const handleLoadForkStreet');
assert.ok(officeStreet.includes('handleStartRoute();'), 'the Office fork street arm still runs Start Route whole');
assert.ok(!officeStreet.includes('Armed'), 'the Office fork street arm no longer arms anything');

const consumeAt = today.indexOf('sessionStorage.getItem(FORK_START_ROUTE_FLAG)');
assert.ok(consumeAt > 0, 'the Timers fork handoff is still consumed on the Office page');
const consumeBlock = today.slice(consumeAt, consumeAt + 700);
assert.ok(consumeBlock.includes('handleStartRoute();'), 'the consumed handoff still runs Start Route');
assert.ok(!consumeBlock.includes('Armed'), 'the consumed handoff no longer arms anything');

/* ---- Start 744 and End Tour keep their Office landings ---- */

const pmBody = between(today, 'const handleStartPmOffice = async', '// --- Back to Office');
assert.ok(pmBody.includes('focusPmOfficeTimer();'), 'Start 744 still lands on the 744 timer on the Office page');
assert.ok(today.includes("focusTimerTarget('today-end-tour', setHighlightEndTour)"), 'the End Tour landing helper is untouched');
assert.ok(today.includes('id="today-end-tour"'), 'the End Tour landing target still exists');

/* ---- The pop-up's contents are unchanged ---- */

assert.deepEqual(
  buildStartRouteSnapshot({ projectedDepartTime: '09:12' }, '2026-12-29T09:15:00.000Z'),
  { projectedLeave: '09:12', actualLeave: '2026-12-29T09:15:00.000Z' },
  'the snapshot still freezes projected leave beside actual leave'
);
assert.deepEqual(
  buildStartRouteSnapshot(null, '2026-12-29T09:15:00.000Z'),
  { projectedLeave: null, actualLeave: '2026-12-29T09:15:00.000Z' },
  'no prediction that morning still shows actual leave alone'
);
assert.equal(buildStartRouteSnapshot({ projectedDepartTime: '09:12' }, null), null, 'no tap, no snapshot');

const popAt = today.indexOf('Route started');
assert.ok(popAt > 0, 'the snapshot pop-up still renders');
const popBlock = today.slice(popAt, popAt + 1600);
assert.ok(popBlock.includes('Projected leave'), 'the pop-up still labels Projected leave');
assert.ok(popBlock.includes('Actual leave'), 'the pop-up still labels Actual leave');
assert.ok(
  !/behind|ahead of schedule|running late/i.test(popBlock),
  'the pop-up still carries no difference line and no ahead/behind wording (never push pace)'
);

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.105', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.91');
assert.ok(own, 'the 2026.12.91 release entry exists');
const text = own.bullets.join(' ');
assert.ok(text.includes('Street page'), 'the release names the Street page landing');
assert.ok(text.includes('Start 744'), 'the release names the landing that did not move');
for (const b of own.bullets) {
  assert.ok(!b.includes('\u2014'), 'no em dashes in the release bullets');
}

console.log('start-route-landing ok: every Start Route lands on the Street page; 744, End Tour, and the pop-up are unchanged');
