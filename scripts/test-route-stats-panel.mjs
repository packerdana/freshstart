#!/usr/bin/env node
// Pins for the per-route Stats panel (checklist item 102, Build 1,
// build .100). Team memo: team-review-route-stats-and-history-tab-
// 2026-12-30.md. Dana's word Dec 30, 2026: "On the route stat in
// history idea, yeah, let's start building." Build 1: a Stats
// button on every route card opening that route's own stats screen
// WITHOUT switching the active route.
// Build 2 (2026.12.101) then made this panel the ONLY home of the
// route-level cards: the History tab (the renamed Stats tab) no
// longer runs the shared summary or composition at all, so the
// panel-to-tab agreement Build 1 pinned is now guaranteed by there
// being exactly one surface that computes them.
//
// What is pinned:
//  1. The panel's figures ARE the established computations. The two
//     computations live in utils/routePanelStats.js; a pinned
//     12-day history replays the
//     figures by hand (722 mean, help-adjusted street with the
//     day's lunch out, 744 median as the typical with the plain
//     mean beside it, and the composition total as their sum).
//  2. The wiring, by source read: the Stats button sits on the
//     route card beside Edit/Delete and opens the panel from local
//     state; the panel never touches the route store (no
//     switchToRoute, no store history load), loads the route's
//     latest 90 rows, carries the standing
//     line "Your days on this route.", labels the PM typical and
//     its average, puts a day count on every figure, and reads
//     "still learning, N of 10 days" under MIN_DAYS_FOR_MODEL.
//  3. What's New 2026.12.102 on top.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { computeRouteStatsSummary, computeAverageTimes } from '../src/utils/routePanelStats.js';
import { MIN_DAYS_FOR_MODEL } from '../src/services/perRouteModelService.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// --- 1. The pinned history replays the panel's figures ------------
// Twelve clean days: 722 = 60, 721 = 480, DPS 1000, flats 10 feet.
// PM office: eight days at 10 and four at 40, so the typical
// (median) is 10 while the plain average is 20; the two must never
// collapse into one bare number. Every day runs over six hours, so
// each day's own 30-minute lunch comes out of its street time:
// street = 480 - 30 = 450. Route time = 60 + 450 + 10 = 520.
const pmValues = [10, 10, 10, 10, 10, 10, 10, 10, 40, 40, 40, 40];
const pinnedDays = pmValues.map((p, i) => ({
  date: `2026-12-${String(i + 1).padStart(2, '0')}`,
  officeTime: 60,
  streetTime: 480,
  pmOfficeTime: p,
  dps: 1000,
  flats: 10,
  parcels: 50,
}));

{
  const summary = computeRouteStatsSummary(pinnedDays, { tourMinutes: 510 });
  assert.equal(summary.totalDays, 12, 'the summary counts every loaded day');
  assert.equal(summary.avgDPS, 1000, 'average DPS is the straight mean over the loaded rows');
  assert.equal(summary.avgFlats, 10, 'average flats is the straight mean, in feet');
  assert.equal(summary.avgStreetTime, 480, 'the stats street mean is help-adjusted, lunch in');

  const times = computeAverageTimes(pinnedDays, { lunchMinutes: 30, offRouteMap: {} });
  assert.equal(times.days, 12, 'the composition stands on all 12 days');
  assert.equal(times.streetDays, 12, 'no route change: every day is a street day');
  assert.equal(times.am722, 60, 'average office is the composition 722 mean');
  assert.equal(times.street721, 450, 'the composition street is help-adjusted with lunch out (480 - 30)');
  assert.equal(times.pm744Used, 10, 'the PM figure the composition builds on is the median (typical)');
  assert.equal(times.pm744, 20, 'the plain PM average is kept beside the typical');
  assert.equal(times.total, 520, 'average route time is the composition sum: 60 + 450 + 10');
  assert.equal(times.total, times.am722 + times.street721 + times.pm744Used,
    'the panel figures compose: office + street + typical PM = route time');

  // Thin data still computes underneath (the panel, not the math,
  // owns the still-learning wording), and empty data is null.
  const thin = computeAverageTimes(pinnedDays.slice(0, 3), { lunchMinutes: 30, offRouteMap: {} });
  assert.equal(thin.days, 3, 'a 3-day history still returns its day count for the panel to gate on');
  assert.ok(thin.days < MIN_DAYS_FOR_MODEL, 'the thin fixture really is under the model floor');
  assert.equal(computeAverageTimes([], {}), null, 'no days, no composition');
  assert.equal(computeRouteStatsSummary([], {}), null, 'no days, no summary');
}
console.log('route stats panel figures ok');

// --- 2. The wiring --------------------------------------------------
{
  const routesScreen = read('src/components/screens/RoutesScreen.jsx');
  assert.ok(routesScreen.includes("title=\"Route stats\""),
    'every route card carries a Stats button');
  assert.ok(routesScreen.includes('onClick={() => setStatsRoute(route)}'),
    'the Stats button opens the panel for that route from local state');
  assert.ok(routesScreen.includes('<RouteStatsScreen'),
    'RoutesScreen renders the per-route panel');
  const cardButtons = routesScreen.slice(routesScreen.indexOf('title="Route stats"'));
  assert.ok(cardButtons.indexOf('title="Route stats"') < cardButtons.indexOf('handleEditClick'),
    'the Stats button sits beside Edit on the card');

  const panel = read('src/components/screens/RouteStatsScreen.jsx');
  assert.ok(!panel.includes('useRouteStore'), 'the panel never touches the route store');
  assert.ok(!panel.includes('switchToRoute'), 'the panel cannot switch the active route');
  assert.ok(!panel.includes('loadRouteHistory'), 'the panel never runs the store history load');
  assert.ok(panel.includes('getRouteHistory(route.id, 90)'),
    'the panel loads the route\'s latest 90 rows, the established load');
  assert.ok(panel.includes('computeRouteStatsSummary(rows, {'),
    'the panel runs the shared stats summary');
  assert.ok(panel.includes('computeAverageTimes(rows, {'),
    'the panel runs the shared Average Times composition');
  assert.ok(panel.includes('Your days on this route.'),
    'the standing T6 line is on the panel');
  assert.ok(panel.includes('Your last {rows.length} logged'),
    'the header states the window: your last N logged days on this route');
  assert.ok(panel.includes('Typical day (median). Average: {times.pm744}m'),
    'the PM line names the typical as the median and labels the plain average beside it');
  assert.ok(panel.includes('still learning, {times.streetDays} of {MIN_DAYS_FOR_MODEL} days'),
    'the street figure reads still learning below the floor, with its own day count');
  assert.ok(panel.includes('still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days'),
    'the office, PM, and route time figures read still learning below the floor');
  assert.ok(panel.includes('Average Route Time'),
    'the composition total is on the panel as Average Route Time');
  assert.ok(panel.includes('Item 100 (not yet approved)'),
    'item 100\'s landing spot under Average Route Time is marked, and none of it is built');

  const statsScreen = read('src/components/screens/StatsScreen.jsx');
  assert.ok(!statsScreen.includes('computeRouteStatsSummary'),
    'the History tab no longer runs the shared summary (Build 2: the panel is its only home)');
  assert.ok(!statsScreen.includes('computeAverageTimes'),
    'the History tab no longer runs the shared composition (Build 2)');
}
console.log('route stats panel wiring ok');

// --- 3. What's New ---------------------------------------------------
assert.equal(RELEASES[0].id, '2026.12.107', "What's New entry for the current build is on top");
console.log('route stats panel whats-new ok');
