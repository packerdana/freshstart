#!/usr/bin/env node
// Unit tests for the add-a-route guided setup flow (checklist
// item 55, team proposal add-route-setup-flow-proposal-2026-12-27.md;
// Dana approved Dec 27, 2026).
//
// The build is an extraction, not a fourth route form: first-login
// setup's route steps (Your route, Route numbers) moved into
// components/shared/RouteDraftSteps, both setup and the add flow
// render them, and both create through the one draft mapping in
// utils/addRoute. These tests pin the mapping, the Done card's gap
// list and switch preselection, and the source-level facts that
// keep the extraction singular (no CreateRouteModal, both Add
// buttons open the flow, setup renders the shared steps).

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import {
  routeDraftToCreateInput,
  routeDraftExtras,
  routeNumberError,
  routeDraftGaps,
  defaultDoneChoice,
} from '../src/utils/addRoute.js';
import { blankSetupRoute, blankSetupProfile } from '../src/utils/setupProfile.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const profile = { ...blankSetupProfile(), startTime: '08:00', lunch: '30', officeZip: '54601' };

// --- The draft-to-create mapping (setup's rules, unchanged) -----------

// Full draft: every field lands where setup always put it.
let input = routeDraftToCreateInput({
  ...blankSetupRoute(),
  number: ' c025 ',
  type: 'CBU',
  deliveries: '642',
  baseParcels: '18',
  evalOfficeH: '1', evalOfficeM: '50',
  evalStreetH: '5', evalStreetM: '40',
}, profile);
assert.equal(input.routeNumber, 'C025', 'number trimmed and uppercased');
assert.equal(input.routeType, 'cbu', 'CBU chip maps to its own stored type');
assert.equal(input.startTime, '08:00', 'start time comes from the carrier profile, not a flat default');
assert.equal(input.stops, 642, 'deliveries land in the stops column (boxholder credit)');
assert.equal(input.baseParcels, 18);
assert.equal(input.tourLength, 8.5);
assert.equal(input.lunchDuration, 30);
assert.equal(input.comfortStopDuration, 10);
assert.equal(input.evaluatedOfficeTime, 1.8333, 'evaluated office as decimal hours');
assert.equal(input.evaluatedStreetTime, 5.6667, 'evaluated street as decimal hours');

// "Don't know" leaves base_parcels null: an average is never a base.
input = routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C1', baseParcels: '18', baseUnknown: true }, profile);
assert.equal(input.baseParcels, null, 'baseUnknown wins over a typed value: base stays null');

// Blank draft: only the number is real; everything else is null or a
// silent default, exactly like a setup route with everything skipped.
input = routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C2' }, null);
assert.equal(input.routeType, 'mounted', 'no type chosen falls back to mounted, as setup does');
assert.equal(input.startTime, '07:30', 'no profile start time falls back to 07:30');
assert.equal(input.stops, null);
assert.equal(input.baseParcels, null);
assert.equal(input.evaluatedOfficeTime, null);
assert.equal(input.evaluatedStreetTime, null);

// Type chips: the add form's old dropdown was missing CBU; the shared
// chips carry all four setup types.
assert.equal(routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C3', type: 'Mix' }, profile).routeType, 'mixed');
assert.equal(routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C3', type: 'Walking' }, profile).routeType, 'walking');
assert.equal(routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C3', type: 'Mounted' }, profile).routeType, 'mounted');

// Lunch follows the profile's setup answer: "No lunch" passes 0,
// the same value first-login setup passes.
input = routeDraftToCreateInput({ ...blankSetupRoute(), number: 'C4' }, { ...profile, lunch: 'none' });
assert.equal(input.lunchDuration, 0, 'profile No lunch passes 0, like setup');

// --- The only hard stop -------------------------------------------------

assert.ok(routeNumberError(blankSetupRoute()), 'blank number is blocked');
assert.ok(routeNumberError({ ...blankSetupRoute(), number: '   ' }), 'whitespace number is blocked');
assert.equal(routeNumberError({ ...blankSetupRoute(), number: 'C025' }), '', 'a number passes');

// --- Profile extras (same shape setup records) --------------------------

let extras = routeDraftExtras({
  ...blankSetupRoute(), number: 'C025', zip: '54603', baseUnknown: true,
  type: 'Mix', mixMounted: '60', mixWalking: '25', mixCbu: '15',
});
assert.equal(extras.baseUnknown, true);
assert.equal(extras.zip, '54603');
assert.deepEqual(extras.mix, { mounted: '60', walking: '25', cbu: '15' });
extras = routeDraftExtras({ ...blankSetupRoute(), number: 'C025', type: 'Mounted' });
assert.equal(extras.mix, null, 'mix split only recorded for Mix routes');
assert.equal(extras.collections, '', 'the add flow does not ask collections; the extra stays blank');

// --- Done card gaps -------------------------------------------------------

// A fully answered draft has no gaps.
let gaps = routeDraftGaps({
  ...blankSetupRoute(), number: 'C025', zip: '54601', deliveries: '642',
  baseParcels: '18', evalOfficeH: '1', evalOfficeM: '50',
}, profile);
assert.deepEqual(gaps, [], 'full draft: nothing still needed');

// A number-only draft names each gap and where to add it later.
gaps = routeDraftGaps({ ...blankSetupRoute(), number: 'C025' }, { ...blankSetupProfile() });
assert.deepEqual(gaps.map((g) => g.key), ['deliveries', 'baseParcels', 'evaluated', 'zip']);
for (const g of gaps) {
  assert.ok(g.text && g.where, 'each gap says what is missing and where to add it');
  assert.ok(!g.text.includes('—') && !g.where.includes('—'), 'no em dashes in gap copy');
}

// A deliberate "Don't know" is an answer, not a gap.
gaps = routeDraftGaps({ ...blankSetupRoute(), number: 'C025', baseUnknown: true }, profile);
assert.ok(!gaps.some((g) => g.key === 'baseParcels'), 'baseUnknown is not listed as a gap');

// The ZIP gap only appears when there is no office ZIP either: route
// weather falls back to the office ZIP, so with one on file there is
// nothing missing.
gaps = routeDraftGaps({ ...blankSetupRoute(), number: 'C025', deliveries: '1', baseParcels: '1', evalOfficeH: '1' }, profile);
assert.deepEqual(gaps, [], 'office ZIP on file covers the route ZIP gap');

// --- Done switch preselection --------------------------------------------

assert.equal(defaultDoneChoice(false), 'switch', 'default: offer the switch');
assert.equal(defaultDoneChoice(true), 'stay', 'today started on another route: Stay is preselected');
assert.equal(defaultDoneChoice(undefined), 'switch', 'unknown reads as not started');

// --- Source pins: the extraction stays singular ---------------------------

const setup = read('../src/components/screens/FirstLoginSetup.jsx');
assert.ok(setup.includes("from '../shared/RouteDraftSteps'"), 'setup imports the shared route steps');
assert.ok(setup.includes('<RouteDraftStep'), 'setup renders the shared route step');
assert.ok(setup.includes('<RouteNumbersStep'), 'setup renders the shared numbers step');
assert.ok(setup.includes('routeDraftToCreateInput(r, profile)'), 'setup creates through the shared mapping');
assert.ok(!setup.includes('function BoxholderPayoff'), 'no second copy of the payoff card left in setup');
assert.ok(!setup.includes('function RouteCard'), 'no second copy of the route card left in setup');

const steps = read('../src/components/shared/RouteDraftSteps.jsx');
assert.ok(steps.includes("'Mounted', 'Walking', 'CBU', 'Mix'"), 'type chips include CBU');
assert.ok(steps.includes("Don't know"), 'the numbers step carries the Don\'t know button');

const flow = read('../src/components/shared/AddRouteFlow.jsx');
assert.ok(flow.includes('<RouteDraftStep') && flow.includes('<RouteNumbersStep'), 'the add flow renders the shared steps');
assert.ok(flow.includes('makeCurrent: false'), 'the flow creates without the silent auto-switch');
assert.ok(flow.includes('Switch to this route'), 'Done card offers the switch');
assert.ok(flow.includes('Stay on'), 'Done card offers staying');
assert.ok(flow.includes('What route are you adding?'), 'step 1 title as shipped');
assert.ok(flow.includes('Numbers that pay off'), 'step names as shipped');
assert.ok(flow.includes('What it still needs'), 'Done card names what the route still needs');
assert.ok(!/—/.test(flow), 'no em dashes in the flow');

const routesScreen = read('../src/components/screens/RoutesScreen.jsx');
assert.ok(routesScreen.includes('<AddRouteFlow'), 'Routes screen Add opens the flow');
assert.ok(!routesScreen.includes('<CreateRouteModal') && !routesScreen.includes("shared/CreateRouteModal'"), 'Routes screen no longer renders or imports the old create form');

const settings = read('../src/components/screens/SettingsScreen.jsx');
assert.ok(settings.includes('<AddRouteFlow'), 'Settings renders the flow');
assert.ok(settings.includes('setShowAddRouteFlow(true)'), 'Settings Add Route opens the flow');
assert.ok(!settings.includes('handleCreateRoute'), 'Settings create side of RouteSetupModal is retired');

assert.ok(!existsSync(new URL('../src/components/shared/CreateRouteModal.jsx', import.meta.url)),
  'CreateRouteModal is deleted, not left as a fourth form');

const store = read('../src/stores/routeStore.js');
assert.ok(store.includes('makeCurrent = true'), 'store createRoute defaults to the old switch behavior');
assert.ok(store.includes('makeCurrent ? {'), 'store only switches when asked');

console.log('add-route-flow ok');
