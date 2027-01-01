#!/usr/bin/env node
// Pins for the route-day donut on the per-route Stats panel
// (checklist item 107, build .104). Dana asked Dec 30, 2026 for a
// colored pie on the Route Stats panel showing average AM office,
// street time, PM office, and overtime. The catch was named
// before he chose: overtime is not a fourth part of the day, it
// is time past eight hours already inside the street and PM
// minutes, so a fourth slice would double-count. Dana's ruling:
// a DONUT of the three real parts (the exact figures the .100
// panel already computes), with AVERAGE OVERTIME in the center.
//
// What is pinned:
//  1. The slices ARE the composition figures: on the panel test's
//     pinned 12-day history, routeDayDonutSlices hands back
//     am722 / street721 / pm744Used in order, with the legend
//     labels, and shares that sum to the whole day.
//  2. The center figure IS the pay path's average overtime:
//     computeAverageOvertime over the same fixture equals the
//     hand average of max(0, paidHoursMinutesOfDay - 480) over
//     the usable paid days, figured here day by day from
//     utils/routeStats.js itself. Fifty minutes on this fixture:
//     eight days paid 520 (40 over) and four paid 550 (70 over).
//  3. The wiring, by source read: the panel runs both helpers on
//     its loaded rows, the donut card sits under the header and
//     above the tiles, the center reads Avg overtime, the legend
//     renders the helper's labels, the still-learning gate is on
//     the chart, and the tiles below are untouched.
//  4. What's New 2026.12.104 entry present, no em dashes in its text.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { computeAverageTimes, computeAverageOvertime, routeDayDonutSlices } from '../src/utils/routePanelStats.js';
import { paidHoursMinutesOfDay, PAID_DAY_MINUTES } from '../src/utils/routeStats.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// The pinned 12-day history from test-route-stats-panel.mjs:
// 722 = 60, 721 = 480, PM office eight days at 10 and four at 40.
// Each day's own 30-minute lunch comes out of its street time in
// the composition: street = 450, route time = 60 + 450 + 10 = 520.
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

// --- 1. The slices are the composition figures ---------------------
{
  const times = computeAverageTimes(pinnedDays, { lunchMinutes: 30, offRouteMap: {} });
  const slices = routeDayDonutSlices(times);
  assert.ok(Array.isArray(slices), 'the donut has slices on a full history');
  assert.deepEqual(slices.map((s) => s.key), ['office', 'street', 'pm'],
    'the slices are office, street, PM, in that order');
  assert.deepEqual(slices.map((s) => s.label), ['AM office', 'Street time', 'PM office'],
    'the legend names the three parts the way Dana asked for them');
  assert.equal(slices[0].minutes, times.am722, 'the office slice is the composition 722 mean');
  assert.equal(slices[0].minutes, 60, 'office slice replays by hand: 60');
  assert.equal(slices[1].minutes, times.street721, 'the street slice is the help-adjusted street, lunch out');
  assert.equal(slices[1].minutes, 450, 'street slice replays by hand: 480 - 30 = 450');
  assert.equal(slices[2].minutes, times.pm744Used, 'the PM slice is the typical (median) PM office');
  assert.equal(slices[2].minutes, 10, 'PM slice replays by hand: the median of eight 10s and four 40s is 10');
  const shareSum = slices.reduce((s, p) => s + p.share, 0);
  assert.ok(Math.abs(shareSum - 1) < 1e-9, 'the shares sum to the whole day');
  assert.equal(slices[1].share, 450 / 520, 'a share is its minutes over the composition total');

  // No composition, no street figure, no chart.
  assert.equal(routeDayDonutSlices(null), null, 'no composition, no slices');
  assert.equal(routeDayDonutSlices({ ...times, street721: null }), null,
    'a changed route with no post-change street day draws no donut');
}
console.log('route day donut slices ok');

// --- 2. The center is the pay path's average overtime --------------
{
  const ot = computeAverageOvertime(pinnedDays, { lunchMinutes: 30, offRouteMap: {} });
  assert.ok(ot, 'the center figure computes on the fixture');
  assert.equal(ot.days, 12, 'all 12 fixture days are usable paid days');
  // By hand: a PM-10 day pays 60 + 480 + 10 - 30 lunch = 520 (40
  // over eight); a PM-40 day pays 550 (70 over). Eight of the
  // first and four of the second: (8*40 + 4*70) / 12 = 50.
  assert.equal(ot.avgOvertime, 50, 'average overtime replays by hand: 50 minutes a day');
  // And it equals the pay path figured directly, day by day.
  const perDay = pinnedDays.map((d) => Math.max(0, paidHoursMinutesOfDay(d, 30, 0) - PAID_DAY_MINUTES));
  const byHand = Math.round(perDay.reduce((s, n) => s + n, 0) / perDay.length);
  assert.equal(ot.avgOvertime, byHand, 'the center equals the workweek path\'s per-day overtime, averaged');
  assert.equal(ot.days, perDay.filter((v) => v != null).length, 'the day count is the usable paid days');

  assert.equal(computeAverageOvertime([], {}), null, 'no rows, no center figure');
  assert.equal(computeAverageOvertime([{ date: '2026-12-01' }], {}), null,
    'rows with no usable paid day give no center figure');
}
console.log('route day donut overtime ok');

// --- 3. The wiring ---------------------------------------------------
{
  const panel = read('src/components/screens/RouteStatsScreen.jsx');
  assert.ok(panel.includes('routeDayDonutSlices(times)'),
    'the panel draws its slices from the composition it already computed');
  assert.ok(panel.includes('computeAverageOvertime(rows, {'),
    'the panel figures the center from its loaded rows');
  assert.ok(panel.includes('Your route day'), 'the donut card carries its heading');
  assert.ok(panel.includes('Avg overtime'), 'the center names what it is');
  assert.ok(panel.includes('per day'), 'the center says the figure is per day');
  assert.ok(panel.includes('donutLearning'), 'the chart has its still-learning gate');
  assert.ok(panel.includes('still learning, {Math.min(times.days, times.streetDays)} of {MIN_DAYS_FOR_MODEL} days'),
    'the chart\'s still-learning line names the smaller of the counts it stands on');
  assert.ok(panel.includes('Overtime is part of the street and PM office time'),
    'the card says on its face why overtime is not a slice');
  assert.ok(panel.indexOf('Your route day') < panel.indexOf('grid grid-cols-2 gap-3'),
    'the donut card sits above the tiles');
  assert.ok(panel.indexOf('Your route day') > panel.indexOf('Your days on this route.'),
    'the donut card sits under the panel header');
  // The tiles below are untouched.
  for (const label of ['Average street time', 'Average office time', 'Average PM office', 'Average Route Time']) {
    assert.ok(panel.includes(label), `the ${label} tile is still on the panel`);
  }
}
console.log('route day donut wiring ok');

// --- 4. What's New ---------------------------------------------------
{
  assert.equal(RELEASES[0].id, '2026.12.118', "What's New entry for the current build is on top");
  const own = RELEASES.find((r) => r.id === '2026.12.104');
  const text = [own.title, ...own.bullets].join('\n');
  assert.ok(!text.includes('—'), "the .104 What's New text carries no em dashes");
}
console.log('route day donut whats-new ok');
