// Add-a-route guided setup: the pure logic shared by first-login
// setup and the add-a-route flow (checklist item 55, team proposal
// add-route-setup-flow-proposal-2026-12-27.md; Dana approved
// Dec 27, 2026).
//
// One implementation, on purpose. First-login setup's route steps
// and the add-a-route flow both turn a setup route draft (the
// blankSetupRoute shape from utils/setupProfile) into a createRoute
// call through this module, so the two paths can never drift the
// way the old CreateRouteModal / EditRouteModal / RouteSetupModal
// trio did.
//
// The mapping rules are setup's, unchanged:
// - Route number is the only hard stop; it is trimmed and uppercased.
// - Deliveries go to the routes `stops` column, the count the app
//   reads for cased boxholder credit.
// - Base parcels "Don't know" (baseUnknown) leaves base_parcels null:
//   an average is never a base, and never lands on a 3996.
// - Start time comes from the carrier's setup profile, falling back
//   to 07:30; lunch follows the profile's lunch choice (the setup
//   passes 0 for "No lunch", which routeManagementService normalizes
//   to its 30-minute default, same as first-login setup today).
// - Tour length 8.5 and comfort stop 10, the defaults every path
//   already applies.
// - Evaluated times ride as decimal hours, the shape
//   RouteEvaluationModal writes; null when not provided.

import {
  numVal,
  evalToDecimalHours,
  setupTypeToRouteType,
} from './setupProfile.js';

// The createRoute payload for one setup route draft. `profile` is
// the carrier's setup profile (start time and lunch choice are
// carrier-level answers, asked once in setup, never per route).
export function routeDraftToCreateInput(draft, profile) {
  const d = draft || {};
  const p = profile || {};
  return {
    routeNumber: (d.number || '').trim().toUpperCase(),
    routeType: setupTypeToRouteType(d.type),
    startTime: p.startTime || '07:30',
    stops: numVal(d.deliveries) ? Math.round(numVal(d.deliveries)) : null,
    baseParcels: d.baseUnknown
      ? null
      : (numVal(d.baseParcels) ? Math.round(numVal(d.baseParcels)) : null),
    // SPR handling (Dec 27, 2026): only an explicit 'load' answer
    // loads straight to the truck; blank or 'case' creates as
    // 'case', the behavior the app has always had.
    sprHandling: d.sprHandling === 'load' ? 'load' : 'case',
    tourLength: 8.5,
    lunchDuration: p.lunch === 'none' ? 0 : 30,
    comfortStopDuration: 10,
    evaluatedOfficeTime: evalToDecimalHours(d.evalOfficeH, d.evalOfficeM),
    evaluatedStreetTime: evalToDecimalHours(d.evalStreetH, d.evalStreetM),
  };
}

// The profile routeExtras entry for one draft: the per-route answers
// that have no routes column (collections, pickups, latest collection,
// the "Don't know" base answer, the route ZIP, the Mix split). First-
// login setup records exactly this shape; the add flow records the
// same, with collections and pickups blank because the flow does not
// ask them (nothing reads them per route today).
export function routeDraftExtras(draft) {
  const d = draft || {};
  return {
    collections: d.collections || '',
    pickups: d.pickups || '',
    latestCollection: d.latestCollection || '',
    baseUnknown: !!d.baseUnknown,
    zip: d.zip || '',
    mix: d.type === 'Mix'
      ? { mounted: d.mixMounted || '', walking: d.mixWalking || '', cbu: d.mixCbu || '' }
      : null,
  };
}

// The only hard stop in the flow. Returns the message to show, or ''
// when the draft can be created.
export function routeNumberError(draft) {
  return (draft?.number || '').trim()
    ? ''
    : 'A route number is the one required answer. The rest can be skipped.';
}

// What the new route still needs, for the Done card. Each gap says
// what is missing and where the carrier can add it later. A
// deliberate "Don't know" on base parcels is an answer, not a gap.
// The ZIP gap only counts when there is no office ZIP to fall back
// on either: route weather then has nothing to read.
export function routeDraftGaps(draft, profile) {
  const d = draft || {};
  const gaps = [];
  if (!numVal(d.deliveries)) {
    gaps.push({
      key: 'deliveries',
      text: 'Boxholder credit needs deliveries',
      where: 'Add them any time from the Routes screen, Edit, or in Settings under My Routes.',
    });
  }
  if (!d.baseUnknown && !numVal(d.baseParcels)) {
    gaps.push({
      key: 'baseParcels',
      text: 'No base parcels yet',
      where: 'Add them any time from the Routes screen, Edit. Until then the app judges parcel days by your average, never a base.',
    });
  }
  if (!evalToDecimalHours(d.evalOfficeH, d.evalOfficeM) && !evalToDecimalHours(d.evalStreetH, d.evalStreetM)) {
    gaps.push({
      key: 'evaluated',
      text: 'No evaluated times yet',
      where: 'Add them any time in Settings, under My Routes, with the Evaluation button on the route. Until this route has about ten days of its own, the morning number leans on them.',
    });
  }
  if (!(d.zip || '').trim() && !(profile?.officeZip || '').trim()) {
    gaps.push({
      key: 'zip',
      text: 'No route ZIP yet',
      where: 'Route weather needs a ZIP. Add one in Settings, under Route Weather, once this route is the one you are on.',
    });
  }
  return gaps;
}

// Which Done button is preselected. Switch, except when today is
// already started on another route: then Stay is preselected, so
// adding a route cannot pull a carrier off a live day by accident.
// The carrier always makes the final tap either way.
export function defaultDoneChoice(todayStartedElsewhere) {
  return todayStartedElsewhere ? 'stay' : 'switch';
}
