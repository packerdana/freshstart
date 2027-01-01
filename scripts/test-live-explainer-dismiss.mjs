import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * "(live)" explainer auto-dismiss pin (build .79; Dana on route,
 * Dec 29, 2026: "once you hit that first mark can that sign just
 * disappear? Because it's kind of taking up space").
 *
 * The "About (live) expected times" card on the Street screen
 * explains that the schedule will not start adjusting until the
 * first real stop (#1) is complete. Before this build the card
 * only went away when the carrier tapped Hide, and plain
 * useState brought it back on the next screen load, so the
 * explanation outlived its usefulness every day.
 *
 * The fix derives the card's visibility from the day itself: a
 * firstDeliveryDone flag is true once any stop numbered 1 or
 * higher is completed, and the card's render condition includes
 * !firstDeliveryDone. The card therefore disappears the moment
 * the first delivery is tapped done, stays gone for the rest of
 * the day (a completed stop stays completed), and a fresh day
 * starts with it back. The Hide link still works before the
 * first stop. These pins hold that wiring; whether the card is
 * truly gone on a phone after the first tap is Dana's phone
 * check.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const screen = read('../src/components/screens/WaypointsScreen.jsx');

/* The flag is derived from today's stops, not stored anywhere. */
assert.ok(
  screen.includes('const firstDeliveryDone = (waypoints || []).some('),
  'firstDeliveryDone is derived from the waypoints list'
);
assert.ok(
  screen.includes("Number(w.sequence_number) >= 1 && w.status === 'completed'"),
  'the flag turns on at the first completed real stop (#1 or later, never #0)'
);

/* The card's render condition honors the flag. */
assert.ok(
  screen.includes("viewMode === 'today' && !sidewaysOn && !examNoWaypoints && showLiveHelp && !firstDeliveryDone"),
  'the explainer card no longer renders once the first delivery is done'
);

/* The manual Hide path survives for the start of the day. */
assert.ok(screen.includes('onClick={() => setShowLiveHelp(false)}'), 'Hide link still dismisses the card early');
assert.ok(screen.includes('About “(live)” expected times'), 'the explainer card itself is still in the screen');

/* The fix has its What's New entry. */
assert.ok(read('../src/whatsNew.js').includes("id: '2026.12.79'"), 'What’s New 2026.12.79 is present');

console.log('live-explainer-dismiss ok');
