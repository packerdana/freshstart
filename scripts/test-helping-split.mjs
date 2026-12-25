import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  helpingRouteOf,
  helpingRoutesOf,
  helpingSuffix,
  helpingSegmentLabel,
  offRouteMinutes,
} from '../src/utils/offRoute.js';
import { formatMinutesAsTime } from '../src/utils/time.js';

/**
 * Helping shown as its own number (Dana, Dec 25, 2026). The day and
 * the week read two-sided: assistance received on your route (the day
 * row's own field, untouched) and assistance given on other routes,
 * which is the recorded 736 Relay Assistance / 732 Collections time
 * and nothing else. These tests pin the label helpers and the wiring;
 * the money invariant (the two lines sum to the existing total) is
 * pinned in test-route-stats.mjs.
 */

// helpingRouteOf: only off-route rows carry a helped route; the
// value comes back trimmed, from an object or a JSON string.
{
  assert.equal(helpingRouteOf({ code: '736', metadata: { helping_route: ' 26 ' } }), '26');
  assert.equal(helpingRouteOf({ code: '736', metadata: '{"helping_route":"31"}' }), '31');
  assert.equal(helpingRouteOf({ code: '732', metadata: { helping_route: '26' } }), '26');
  assert.equal(helpingRouteOf({ code: '736', metadata: { helping_route: '   ' } }), null, 'blank stays blank');
  assert.equal(helpingRouteOf({ code: '736' }), null, 'no metadata at all');
  assert.equal(helpingRouteOf({ code: '736', metadata: 'not json' }), null, 'junk metadata reads as blank');
  // Dana's Dec 21, 2026 ruling: 721 street time (the Other timer, own
  // route out of order) is never helping time, even if a stray route
  // string rides on the row.
  assert.equal(helpingRouteOf({ code: '721', metadata: { helping_route: '26' } }), null, '721 is never helping');
  assert.equal(helpingSegmentLabel({ code: '721', metadata: { helping_route: '26' } }), null);
}

// helpingRoutesOf + helpingSuffix: distinct routes, first-helped
// order, no doubled "Route Route", blank rows name nothing.
{
  const rows = [
    { code: '736', metadata: { helping_route: '26' } },
    { code: '736', metadata: { helping_route: 'Route 26' } }, // same route, typed with the word
    { code: '736', metadata: {} }, // blank: time counts, no name
    { code: '736', metadata: { helping_route: '31' } },
    { code: '732', metadata: { location: 'Depot' } }, // collections, no route
  ];
  assert.deepEqual(helpingRoutesOf(rows), ['Route 26', 'Route 31']);
  assert.equal(helpingSuffix([]), '');
  assert.equal(helpingSuffix(['Route 26']), ' (Route 26)');
  assert.equal(helpingSuffix(['Route 26', 'Route 31']), ' (Routes 26 and 31)');
  assert.equal(helpingSuffix(['Route 26', 'Route 31', 'Route 44']), ' (Routes 26, 31 and 44)');
}

// The End of Day line, composed the way EndOfDayReport composes it:
// several segments sum into one line; the route rides along only
// when one was recorded.
{
  const rows = [
    { code: '736', duration_minutes: 65, end_time: 'done', metadata: { helping_route: '26' } },
    { code: '736', duration_minutes: 20, end_time: 'done', metadata: {} },
  ];
  const line = `Helping other routes: ${formatMinutesAsTime(offRouteMinutes(rows))}${helpingSuffix(helpingRoutesOf(rows))}`;
  assert.equal(line, 'Helping other routes: 1:25 (Route 26)');
  const blank = `Helping other routes: ${formatMinutesAsTime(offRouteMinutes(rows.slice(1)))}${helpingSuffix(helpingRoutesOf(rows.slice(1)))}`;
  assert.equal(blank, 'Helping other routes: 0:20', 'blank route: no suffix at all');
}

// helpingSegmentLabel (History day detail): relay names its route or
// reads "another route"; collections without a route gets no label.
{
  assert.equal(helpingSegmentLabel({ code: '736', metadata: { helping_route: '26' } }), 'Helping Route 26');
  assert.equal(helpingSegmentLabel({ code: '736', metadata: { helping_route: 'Route 26' } }), 'Helping Route 26', 'no doubled Route');
  assert.equal(helpingSegmentLabel({ code: '736', metadata: {} }), 'Helping another route');
  assert.equal(helpingSegmentLabel({ code: '736' }), 'Helping another route');
  assert.equal(helpingSegmentLabel({ code: '732', metadata: { helping_route: '26' } }), 'Helping Route 26');
  assert.equal(helpingSegmentLabel({ code: '732', metadata: { location: 'Depot' } }), null, 'plain collections is not route help');
  assert.equal(helpingSegmentLabel({ code: '722', metadata: {} }), null);
}

// Wiring: every surface renders from these helpers, and the fetch
// that feeds the End of Day Review actually selects the metadata.
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const eod = read('../src/components/shared/EndOfDayReport.jsx');
  assert.ok(eod.includes('Helping other routes: '), 'EOD shows the helping line');
  assert.ok(eod.includes('helpingSuffix(helpingRoutes)'), 'EOD names the route from report data');
  assert.ok(eod.includes('Received auxiliary assistance'), 'assistance received display unchanged');

  const today = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(today.includes('helpingRoutes: todayHelpingRoutes'), 'TodayScreen passes the routes helped today');
  assert.ok(today.includes('helpingRoutesOf('), 'TodayScreen reads them off the off-route rows');

  const svc = read('../src/services/offRouteService.js');
  assert.ok(svc.includes('duration_minutes, metadata'), 'off-route fetch selects metadata (helping_route lives there)');

  const stats = read('../src/components/screens/StatsScreen.jsx');
  assert.ok(stats.includes('On your route') && stats.includes('Helping other routes'), 'Stats shows the two lines');
  assert.ok(stats.includes('weekHours.routePaidMinutes'), 'workweek card reads the own-route line');
  assert.ok(stats.includes('w.routePaidMinutes'), 'Hours by week reads the own-route line');
  assert.ok(stats.includes('splits two ways'), 'fine print says the total splits, both paid');

  const hist = read('../src/components/screens/StreetTimeHistoryScreen.jsx');
  assert.ok(hist.includes('helpingSegmentLabel(code)'), 'History day detail labels each helping segment');
}

console.log('helping-split tests passed');
