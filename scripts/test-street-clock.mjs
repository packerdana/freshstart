#!/usr/bin/env node
// Pins for the Street page's 721 strip (build .88, checklist
// item 87; team review team-review-721-timer-on-street-page,
// Dec 29, 2026). Dana's first piece: the running street total
// should live at the top of the Street page, above the
// waypoints, because once a carrier is out of the office that
// is the page he lives on. The team's answer, and Dana's
// principle (office stuff on the office tab, street stuff on
// the street tab): a slim one-line strip mirrors the NUMBER,
// and every control stays on the Office page. The math is
// lifted into utils/streetClock, shared by both screens, so
// the two windows can never disagree; the strip's state keys
// off the street session itself, never the waypoint chain
// (comfort stops pause the chain, not the 721).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  streetSegmentSeconds,
  streetBankedSeconds,
  streetAccumulatedSeconds,
  streetDisplaySeconds,
  streetStripState,
} from '../src/utils/streetClock.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const NOW = Date.parse('2026-12-29T15:00:00.000Z');
const openSession = (agoSeconds) => ({
  start_time: new Date(NOW - agoSeconds * 1000).toISOString(),
  end_time: null,
});
const endedSession = (agoSeconds) => ({
  start_time: new Date(NOW - agoSeconds * 1000).toISOString(),
  end_time: new Date(NOW - 60 * 1000).toISOString(),
});

/* ---- The shared math ---- */

assert.equal(streetSegmentSeconds(openSession(600), NOW), 600, 'an open segment counts its elapsed seconds');
assert.equal(streetSegmentSeconds(endedSession(600), NOW), 0, 'an ended session has no running segment');
assert.equal(streetSegmentSeconds(null, NOW), 0, 'no session, no segment');
assert.equal(streetSegmentSeconds(openSession(-5), NOW), 0, 'a future start never goes negative');

assert.equal(streetBankedSeconds(100, 300), 6300, 'banked = segment minutes (open one included) plus the preload');
assert.equal(streetBankedSeconds(0, 900), 900, 'the preload alone banks: load minutes are in the total before the route starts');
assert.equal(streetBankedSeconds(null, null), 0, 'empty inputs bank zero');

// totalMinutes already includes the open segment's elapsed
// (offRouteService.getTotalStreetTimeToday computes it that
// way), so accumulated is the banked total minus the segment,
// and the display total is accumulated plus the live segment:
// the two always meet at the banked figure.
{
  const session = openSession(600);
  const acc = streetAccumulatedSeconds({ totalMinutes: 100, preloadSeconds: 300, session, nowMs: NOW });
  assert.equal(acc, 5700, 'accumulated excludes the running segment');
  assert.equal(
    streetDisplaySeconds({ accumulatedSeconds: acc, session, nowMs: NOW }),
    streetBankedSeconds(100, 300),
    'accumulated plus the live segment is the banked total'
  );
  assert.equal(
    streetAccumulatedSeconds({ totalMinutes: 100, preloadSeconds: 300, session: null, nowMs: NOW }),
    6300,
    'with no open segment, the accumulated figure is the whole total'
  );
  assert.equal(
    streetDisplaySeconds({ accumulatedSeconds: 6300, session: null, nowMs: NOW }),
    6300,
    'with no open segment, the display is the accumulated figure (the paused reading)'
  );
}

/* ---- The strip's state rule ---- */

assert.equal(streetStripState({ session: openSession(60), offRouteSession: null }), 'counting', 'an open session counts');
assert.equal(
  streetStripState({ session: null, offRouteSession: { metadata: { paused_street: true } } }),
  'paused',
  'off-route work holding the 721 pauses the strip'
);
assert.equal(
  streetStripState({ session: null, offRouteSession: { metadata: {} } }),
  'paused',
  'a legacy off-route row with no stamp reads as holding the street timer, the Office card’s own reading'
);
assert.equal(
  streetStripState({ session: null, offRouteSession: { metadata: { paused_pm_office: true } } }),
  'hidden',
  'off-route work holding the 744 leaves the strip hidden: the street session had already ended'
);
assert.equal(
  streetStripState({ session: openSession(60), offRouteSession: { metadata: { paused_pm_office: true } } }),
  'counting',
  'a 744 pause never pauses the street reading'
);
assert.equal(streetStripState({ session: null, offRouteSession: null }), 'hidden', 'no session, no strip');
assert.equal(streetStripState({ session: endedSession(600), offRouteSession: null }), 'hidden', 'an ended session shows no strip');

/* ---- The Office card reads the same math (the lift) ---- */

const today = read('src/components/screens/TodayScreen.jsx');
assert.ok(today.includes('streetAccumulatedSeconds({'), 'the Office session load accumulates through the shared math');
assert.ok(today.includes('streetDisplaySeconds({'), 'the Office tick displays through the shared math');
assert.ok(
  today.includes('streetAccumulatedSeconds({ totalMinutes: priorStreetMinutes, preloadSeconds: carriedPreloadSeconds, session: null'),
  'Start Route seeds its accumulation through the shared math too'
);

/* ---- The strip itself: slim, display-only, above the list ---- */

const street = read('src/components/screens/WaypointsScreen.jsx');
assert.ok(street.includes("import useStreetClock from '../../hooks/useStreetClock';"), 'the Street page reads the clock through the shared hook');
assert.ok(street.includes("id=\"street-time-strip\""), 'the strip has its landing target id');
assert.ok(
  street.includes("viewMode === 'today' && streetClock.state !== 'hidden'"),
  'the strip renders in today’s view only while the clock state is live'
);
assert.ok(street.includes("' • PAUSED'"), 'the paused state is spelled out on the strip');
assert.ok(street.includes('streetTimeService.formatDuration(streetClock.totalSeconds)'), 'the strip shows the shared total in the service’s format');
const stripAt = street.indexOf('id="street-time-strip"');
const stripBlock = street.slice(stripAt, street.indexOf(')}', stripAt));
assert.ok(!stripBlock.includes('onClick') && !stripBlock.includes('<Button'), 'the strip carries no controls: display only, the hands stay on the Office page');
assert.ok(!street.includes('today-street-timer'), 'the full timer card is not duplicated onto the Street page');
assert.ok(street.indexOf('id="street-time-strip"') < street.indexOf('<EndOfTourPredictionCard'), 'the strip sits above the prediction card stack, under the header');
assert.ok(street.includes('ring-4 ring-amber-400'), 'the strip can flash the amber ring for the fork-path landing');
assert.ok(street.includes('FOCUS_STREET_STRIP_FLAG'), 'the Street page consumes the fork-path landing flag');

/* ---- The hook reads the same inputs the Office page reads ---- */

const hook = read('src/hooks/useStreetClock.js');
for (const call of ['streetTimeService.getActiveSession()', 'offRouteService.getTotalStreetTimeToday(routeId)', 'offRouteService.getActiveOffRouteSession()']) {
  assert.ok(hook.includes(call), `the hook reads ${call}, the Office page’s own inputs`);
}
assert.ok(hook.includes('streetAccumulatedSeconds({') && hook.includes('streetDisplaySeconds({'), 'the hook computes through the shared math');

console.log('street-clock ok: one clock, two windows; the strip mirrors the number and carries no controls');
