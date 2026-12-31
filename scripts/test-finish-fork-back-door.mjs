import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Finish fork, the back door (build .108; checklist item 111,
 * Dana's word on the Dec 30, 2026 call after he hit it live).
 *
 * The .99 fork is a full-screen overlay (fixed inset-0,
 * z-[60]) standing over the tab bar (BottomNav is z-40), with
 * three doors and no exit. Dana's final stop sits right next
 * to his second-to-last; he tapped it by accident mid-route
 * and was trapped: the only door that freed the tab bar,
 * Start 744, quietly ended and banked his street session and
 * left a 744 running over his remaining street work. The
 * Street screen already had the undo (tap a completed stop,
 * confirm, markWaypointPending), but it lives on the one
 * screen the fork blocks.
 *
 * Build .108 adds a fourth door on the fork's non-confirm
 * face, "That tap was a mistake". Its handler runs the Street
 * undo itself on the final stop: the toggle's confirm wording
 * verbatim (the stop's number, address, and recorded time),
 * then handleMarkPending's two calls in its order
 * (markWaypointPending, then updateWaypoint with the
 * "Estimated (Forgot: ...)" tag stripped from the notes),
 * then lands the carrier on the Street tab via the existing
 * onOpenWaypoints prop, the reverse of the completion
 * handoff's onOpenToday. No new undo machinery, no flag, no
 * stored state: the fork's visibility is the state rule in
 * utils/finishCard, so the fork is gone the moment the stop
 * stands pending again.
 *
 * Untouched, and pinned as untouched below: the three doors
 * and their handlers, the End Tour "Are you sure?" confirm
 * face, finishForkVisible's rule, the Street toggle undo,
 * every pay path.
 *
 * These pins hold the wiring by source read (the pattern of
 * scripts/test-finish-fork-three-doors.mjs) and the state
 * rule by replay against the real utils/finishCard. Whether
 * the door lands right on a phone is Dana's phone check.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const todayScreen = read('../src/components/screens/TodayScreen.jsx');
const waypointsScreen = read('../src/components/screens/WaypointsScreen.jsx');
const finishCard = read('../src/utils/finishCard.js');
const whatsNew = read('../src/whatsNew.js');

const { finalStopOf, finalStopCompleted, finishForkVisible } = await import(
  '../src/utils/finishCard.js'
);

/* ---- The state replay: the fork stands while the final
 * stop stands completed, and is gone the moment the undo
 * returns it to pending. A day shaped like Dana's route:
 * Leave Post Office, street stops, Return to Post Office. */
const stop = (sequence_number, address, status, delivery_time = null) => ({
  id: `wp-${sequence_number}`,
  sequence_number,
  address,
  status,
  delivery_time,
  notes: null,
});
const dayWith = (finalStatus, finalTime = null) => [
  stop(0, 'Leave Post Office', 'completed', '2026-12-30T15:03:01.904+00:00'),
  stop(10, '1254 Heritage Ct', 'completed', '2026-12-30T21:17:33.539+00:00'),
  stop(11, 'Return to Post Office', finalStatus, finalTime),
];

const trapped = dayWith('completed', '2026-12-30T21:18:00.000+00:00');
assert.equal(finalStopCompleted(trapped), true, 'the final stop standing completed is the fork trigger state');
assert.equal(
  finishForkVisible({ finalStopDone: finalStopCompleted(trapped), daySaved: false, pmOfficeRunning: false, flowOpen: false }),
  true,
  'the fork is visible: final stop completed, day unsaved, no 744, no flow open'
);
const finalStop = finalStopOf(trapped);
assert.equal(finalStop.id, 'wp-11', 'finalStopOf selects the highest-sequence non-skipped stop');
assert.equal(finalStop.address, 'Return to Post Office', 'the selected stop is the return stop');
assert.equal(finalStop.delivery_time, '2026-12-30T21:18:00.000+00:00', 'the selected stop carries the accidental tap time the confirm must name');

const freed = dayWith('pending');
assert.equal(finalStopCompleted(freed), false, 'after the undo the final stop no longer stands completed');
assert.equal(
  finishForkVisible({ finalStopDone: finalStopCompleted(freed), daySaved: false, pmOfficeRunning: false, flowOpen: false }),
  false,
  'the fork is gone after the stop returns to pending: no dismissal step, the state rule does it'
);
assert.equal(finalStopOf(freed).id, 'wp-11', 'finalStopOf still selects the return stop while it is pending');
assert.equal(finalStopOf([]), null, 'no stops: no final stop');
assert.equal(finalStopOf(null), null, 'missing stops: no final stop');
const skipDay = [
  stop(10, '1254 Heritage Ct', 'completed', '2026-12-30T21:17:33.539+00:00'),
  stop(11, 'Return to Post Office', 'skipped'),
];
assert.equal(finalStopOf(skipDay).id, 'wp-10', 'a skipped highest stop is not the final stop: the shared rule, unchanged');
assert.equal(finalStopCompleted(skipDay), true, 'finalStopCompleted reads off the same selection');

/* The rule itself is untouched: the two existing functions
 * keep their exact deciding lines. */
assert.ok(
  finishCard.includes("return !!finalStop && finalStop.status === 'completed';"),
  'finalStopCompleted is byte-untouched'
);
assert.ok(
  finishCard.includes('return !!finalStopDone && !daySaved && !pmOfficeRunning && !flowOpen;'),
  'finishForkVisible is byte-untouched'
);

/* ---- The wiring: TodayScreen holds the stop itself, read
 * from the same landing rows as the boolean. */
assert.ok(
  todayScreen.includes("import { finalStopCompleted, finishForkVisible } from '../../utils/finishCard';"),
  'the .84 fork-decisions import line is byte-untouched'
);
assert.ok(
  todayScreen.includes("import { finalStopOf } from '../../utils/finishCard';"),
  'finalStopOf is imported on its own line'
);
assert.ok(
  todayScreen.includes("import { getWaypointsForRoute, markWaypointPending, updateWaypoint } from '../../services/waypointsService';"),
  'the undo path is imported from the same service the Street screen uses'
);
assert.ok(
  todayScreen.includes('const [finalStop, setFinalStop] = useState(null);'),
  'the final stop is held in state on the Office screen'
);
assert.ok(
  todayScreen.includes('setFinalStopDone(finalStopCompleted(rows));'),
  'the boolean leg still comes from the shared state rule'
);
assert.ok(
  todayScreen.includes('const stop = finalStopOf(rows);') && todayScreen.includes('setFinalStop(stop);'),
  'the stop itself comes from the same landing rows (build .110, item 127: held in a local first so the fork dismissal can be read against it)'
);

/* ---- The handler: the Street undo, run from the fork. */
const undoAt = todayScreen.indexOf('const handleFinishForkUndoTap');
assert.ok(undoAt >= 0, 'the fourth door has its handler');
const undoEnd = todayScreen.indexOf('// Hydrate critical inputs', undoAt);
assert.ok(undoEnd > undoAt, 'the handler is bounded by the hydrate section');
const undo = todayScreen.slice(undoAt, undoEnd);
assert.ok(
  undo.includes('`Undo #${finalStop.sequence_number} ${finalStop.address}?`'),
  'the confirm names the stop the way the Street toggle does'
);
assert.ok(
  undo.includes('Its ${when} time comes off and the stop goes back to not delivered.'),
  'the confirm carries the toggle wording verbatim'
);
assert.ok(
  undo.includes("format(new Date(finalStop.delivery_time), 'h:mm a')"),
  'the confirm names the recorded time in the toggle format'
);
const pendingAt = undo.indexOf('await markWaypointPending(finalStop.id);');
const updateAt = undo.indexOf('await updateWaypoint(finalStop.id, {');
assert.ok(pendingAt >= 0 && updateAt > pendingAt, 'the undo runs handleMarkPending\'s two calls in its order');
assert.ok(undo.includes('status: updated.status,'), 'the update writes back the pending status');
assert.ok(undo.includes('delivery_time: updated.delivery_time,'), 'the update writes back the cleared time');
assert.ok(
  undo.includes('Estimated \\(Forgot: [^)]+\\)'),
  'the update strips the Estimated (Forgot: ...) tag from the notes, like handleMarkPending'
);
assert.ok(undo.includes('setFinalStopDone(false);'), 'the screen records the new fact: the final stop no longer stands completed');
assert.ok(
  undo.includes('if (onOpenWaypoints) onOpenWaypoints();'),
  'a successful undo lands the carrier on the Street tab'
);
assert.ok(
  undo.includes("alert('Could not undo that stop. It is still marked done. Check your connection and tap it again.');"),
  'a failed undo says so, in the Street undo\'s words, and the fork stands'
);

/* ---- The door itself: on the non-confirm face only, after
 * End Tour, labeled in plain words. */
const forkAt = todayScreen.indexOf('finishForkVisible({');
assert.ok(forkAt >= 0, 'the fork render is gated on the visibility rule');
const forkEnd = todayScreen.indexOf('{startRoutePopup && (', forkAt);
assert.ok(forkEnd > forkAt, 'the fork block is bounded by the next overlay');
const fork = todayScreen.slice(forkAt, forkEnd);
const sentAt = fork.indexOf('onClick={handleFinishForkSentBackOut}');
const startAt = fork.indexOf('onClick={handleFinishForkStart744}');
const endAt = fork.indexOf('onClick={handleFinishForkEndTour}');
const mistakeAt = fork.indexOf('onClick={handleFinishForkUndoTap}');
assert.ok(
  sentAt >= 0 && startAt > sentAt && endAt > startAt && mistakeAt > endAt,
  'the four doors render in order: Sent back out, Start 744, End Tour, That tap was a mistake'
);
assert.ok(fork.includes('That tap was a mistake'), 'the fourth door is labeled in plain words');
assert.equal(
  todayScreen.split('onClick={handleFinishForkUndoTap}').length - 1,
  1,
  'exactly one button in the app is wired to the undo handler'
);
const confirmFace = fork.slice(fork.indexOf('Are you sure?'), fork.indexOf("That's the last stop."));
assert.ok(!confirmFace.includes('handleFinishForkUndoTap'), 'the mistake door is not on the Are you sure? confirm face');
assert.ok(!confirmFace.includes('That tap was a mistake'), 'the confirm face keeps its two buttons only');

/* The Street screen's own undo is untouched: it still stands
 * on WaypointsScreen with the same two service calls. */
assert.ok(waypointsScreen.includes('const handleMarkPending = async (waypoint) => {'), 'the Street undo handler still stands');
assert.ok(waypointsScreen.includes('const updated = await markWaypointPending(waypointId);'), 'the Street undo still runs markWaypointPending itself');
assert.ok(!waypointsScreen.includes('handleFinishForkUndoTap'), 'no fork machinery leaked into the Street screen');

/* ---- What's New: the build has its entry, on top. */
assert.ok(whatsNew.includes("id: '2026.12.108'"), "What's New 2026.12.108 is present");
const { RELEASES } = await import('../src/whatsNew.js');
assert.equal(RELEASES[0].id, '2026.12.116', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.108');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, 'the .108 entry carries 3-5 bullets');
assert.ok(!JSON.stringify(own).includes('—'), 'the .108 entry has no em dashes');
assert.ok(/mistake/i.test(`${own.title} ${own.bullets.join(' ')}`), 'the .108 entry is about the mistake door');

console.log('finish-fork-back-door ok');
