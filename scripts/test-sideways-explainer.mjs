import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sidewaysExplainerSeenKey,
  hasSidewaysExplainerGotIt,
  markSidewaysExplainerGotIt,
  hasCompletedSidewaysDay,
  sidewaysExplainerStartsCollapsed,
} from '../src/utils/sidewaysExplainer.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

// Expanded by default: neither signal, no explainer state at all.
assert.equal(sidewaysExplainerStartsCollapsed(), false);
assert.equal(sidewaysExplainerStartsCollapsed({}), false);
assert.equal(sidewaysExplainerStartsCollapsed({ gotIt: false, completedSidewaysDay: false }), false);

// Collapsed after Got it.
assert.equal(sidewaysExplainerStartsCollapsed({ gotIt: true }), true);
assert.equal(sidewaysExplainerStartsCollapsed({ gotIt: true, completedSidewaysDay: false }), true);

// Collapsed after a completed sideways day, even without Got it.
assert.equal(sidewaysExplainerStartsCollapsed({ completedSidewaysDay: true }), true);
assert.equal(sidewaysExplainerStartsCollapsed({ gotIt: false, completedSidewaysDay: true }), true);
assert.equal(sidewaysExplainerStartsCollapsed({ gotIt: true, completedSidewaysDay: true }), true);

// Got it is remembered per carrier: one carrier's tap never collapses
// another carrier's explainer, and the key carries the user id.
const s = mem();
assert.equal(hasSidewaysExplainerGotIt(s, 'u1'), false);
markSidewaysExplainerGotIt(s, 'u1');
assert.equal(hasSidewaysExplainerGotIt(s, 'u1'), true);
assert.equal(hasSidewaysExplainerGotIt(s, 'u2'), false);
assert.ok(sidewaysExplainerSeenKey('u1').includes('u1'));
// Missing storage or user fails toward expanded, never toward hidden.
assert.equal(hasSidewaysExplainerGotIt(null, 'u1'), false);
assert.equal(hasSidewaysExplainerGotIt(s, null), false);
assert.equal(hasSidewaysExplainerGotIt(s, undefined), false);
markSidewaysExplainerGotIt(null, 'u1');
markSidewaysExplainerGotIt(s, null);

// A completed sideways day: the sticky marker plus the actual
// clock-out the End Tour save stamps on the history row.
assert.equal(hasCompletedSidewaysDay(null), false);
assert.equal(hasCompletedSidewaysDay([]), false);
// Marker set, day still in progress (no clock-out yet): not completed.
assert.equal(hasCompletedSidewaysDay([{ dailyLog: { sideways: true }, actualClockOut: null }]), false);
assert.equal(hasCompletedSidewaysDay([{ dailyLog: { sideways: true } }]), false);
// Marker set and the day reached End Tour: completed.
assert.equal(hasCompletedSidewaysDay([{ dailyLog: { sideways: true }, actualClockOut: '17:02' }]), true);
// The snake_case row shape reads the same way.
assert.equal(hasCompletedSidewaysDay([{ daily_log: { sideways: true }, actualClockOut: '17:02' }]), true);
// A normal completed day is not a sideways day.
assert.equal(hasCompletedSidewaysDay([{ dailyLog: {}, actualClockOut: '17:02' }]), false);
assert.equal(hasCompletedSidewaysDay([{ actualClockOut: '17:02' }]), false);
// One completed sideways day anywhere in the history is enough.
assert.equal(hasCompletedSidewaysDay([
  { dailyLog: {}, actualClockOut: '16:40' },
  { dailyLog: { sideways: true }, actualClockOut: null },
  { dailyLog: { sideways: true }, actualClockOut: '18:11' },
]), true);

// Wiring at the source level: the header bar, the Got it button, the
// manual reopen override, and the full approved explainer text still
// present word for word (nothing cut by the collapse).
const screen = readFileSync(new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8');
assert.ok(screen.includes('Day went sideways? What this does'), 'header bar carries the approved label');
assert.ok(screen.includes('setExplainerOpenOverride(!explainerExpanded)'), 'the bar toggles the explainer open and closed');
assert.ok(screen.includes('aria-expanded={explainerExpanded}'), 'the bar reports its state');
assert.ok(screen.includes('onClick={handleExplainerGotIt}'), 'Got it button is wired');
assert.ok(screen.includes('>Got it</button>') || screen.includes('Got it\n              </button>'), 'Got it button is rendered');
assert.ok(screen.includes("from '../../utils/sidewaysExplainer';"), 'screen uses the explainer logic module');
assert.ok(screen.includes('hasCompletedSidewaysDay(history)'), 'completed-day signal reads the route history');
for (const line of [
  'Some days are not normal days. Half your DPS shows up, or you have to go back to',
  'route out of order. Marking those stops would screw up your waypoint averages, so',
  'While it is on, every waypoint is dimmed out. There is nothing to mark on this',
  'both on the Office screen, stops your street clock',
  'The day counts like any other day, it just does not teach the app any stop times.',
]) {
  assert.ok(screen.includes(line), `explainer text intact: ${line.slice(0, 40)}...`);
}

console.log('sideways-explainer ok: expanded by default, collapsed on Got it or a completed sideways day, reopenable');
