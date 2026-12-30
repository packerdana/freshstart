import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Finish fork at the last waypoint pin (build .84; checklist
 * item 80, revising build .83 / item 79 the same evening, both
 * from the Dec 29, 2026 End-of-Tour completion brainstorm,
 * idea 1).
 *
 * The Doug and Mei accuracy studies (Dec 29, 2026) found the same
 * missing step in both carriers: the morning flow is habitual
 * (721, waypoints, volumes) and only the End of Tour save is
 * skipped — Doug finished 24% of his days, Mei 4%, because the
 * day log, the clock-out, and the frozen morning capture persist
 * only at End of Tour. Build .83 answered with a card at the last
 * stop that said the day was not done, once per day, with a
 * "Got it" that waved it off. Dana redesigned it on the call:
 * a screen comes up whose only two options are Start 744 and
 * End Tour, and 744 is NOT a requirement — some carriers just
 * drop and go and end tour. So .84 replaces the card with the
 * fork, and the once-a-day notification with a state:
 *
 *   - The fork stands on the Office landing whenever today's
 *     final stop is completed, the day is not yet saved, and no
 *     744 is currently running. Back out of the review unsaved
 *     and it is waiting; start 744 and it steps aside (the PM
 *     card carries End Tour then); stop 744 unsaved and it
 *     returns; save the day and it never appears.
 *   - Start 744 runs the plain Start 744 machinery.
 *   - End Tour opens the normal completion flow with PM office
 *     pre-answered as none recorded, so this path never stops
 *     at the "PM Office (744) missing" modal. The bypass is
 *     scoped to the fork's button; the PM card's own End Tour
 *     keeps the modal, and the assistance and Forgot Route
 *     detours still run on the fork path too.
 *
 * These pins replay the trigger definition, the state rule, and
 * the visibility matrix against utils/finishCard and hold the
 * screen wiring and the copy verbatim. Whether the fork lands
 * right on a phone is Dana's phone check.
 *
 * Build .99 addendum (checklist item 101): the fork gained a
 * third door (Sent back out), an "Are you sure?" confirm in
 * front of its End Tour, new body copy naming all three doors,
 * and two more step-aside legs (the Work Off Route modal, a
 * running off-route session). The pins below that touched those
 * surfaces were updated in place; the .99 wiring itself is
 * pinned in scripts/test-finish-fork-three-doors.mjs.
 */

const { isFinalStopCompletion, finalStopCompleted, finishForkVisible } = await import(
  '../src/utils/finishCard.js'
);

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const waypointsScreen = read('../src/components/screens/WaypointsScreen.jsx');
const todayScreen = read('../src/components/screens/TodayScreen.jsx');
const prefs = read('../src/utils/displayPrefs.js');

/* A day shaped like a real route: Leave Post Office (0), three
 * deliveries, Return to Post Office (4). */
const day = [
  { id: 'w0', sequence_number: 0, status: 'completed' },
  { id: 'w1', sequence_number: 1, status: 'completed' },
  { id: 'w2', sequence_number: 2, status: 'completed' },
  { id: 'w3', sequence_number: 3, status: 'pending' },
  { id: 'w4', sequence_number: 4, status: 'pending' },
];

/* The trigger definition is .83's, unchanged: the mark that
 * completes the final stop, and only that mark. */
assert.equal(isFinalStopCompletion(day, 'w4'), true, 'completing the Return to Post Office stop is the final-stop completion');
assert.equal(isFinalStopCompletion(day, 'w3'), false, 'an intermediate stop never fires it');
assert.equal(isFinalStopCompletion(day, 'w0'), false, 'Leave Post Office never fires it');
assert.equal(isFinalStopCompletion(day, 'nope'), false, 'an unknown stop never fires it');
assert.equal(isFinalStopCompletion([], 'w4'), false, 'an empty day never fires it');
assert.equal(isFinalStopCompletion(null, 'w4'), false, 'a missing list never fires it');

const skippedReturn = [
  { id: 'w0', sequence_number: 0, status: 'completed' },
  { id: 'w1', sequence_number: 1, status: 'pending' },
  { id: 'w4', sequence_number: 4, status: 'skipped' },
];
assert.equal(isFinalStopCompletion(skippedReturn, 'w1'), true, 'with the return stop skipped, the highest live stop is final');
assert.equal(isFinalStopCompletion(skippedReturn, 'w4'), false, 'a skipped stop itself never fires it');

/* The state version of the same rule: is the final stop
 * standing completed right now? */
const dayDone = day.map((w) => (w.id === 'w4' ? { ...w, status: 'completed' } : w));
assert.equal(finalStopCompleted(dayDone), true, 'final stop completed: the fork state holds');
assert.equal(finalStopCompleted(day), false, 'final stop still pending: no fork, however many stops are done');
assert.equal(finalStopCompleted([]), false, 'an empty day never holds the fork state');
assert.equal(finalStopCompleted(null), false, 'a missing list never holds the fork state');
const skippedReturnDone = skippedReturn.map((w) => (w.id === 'w1' ? { ...w, status: 'completed' } : w));
assert.equal(finalStopCompleted(skippedReturnDone), true, 'with the return stop skipped, the highest live stop completed holds the fork state');
assert.equal(finalStopCompleted(skippedReturn), false, 'with the return stop skipped and the highest live stop pending, no fork');

/* The visibility matrix: the fork stands only when the final
 * stop is done, the day is unsaved, no 744 is running, and no
 * part of the completion flow is already open. */
assert.equal(
  finishForkVisible({ finalStopDone: true, daySaved: false, pmOfficeRunning: false, flowOpen: false }),
  true,
  'final stop done, unsaved, no 744, nothing open: fork stands'
);
assert.equal(
  finishForkVisible({ finalStopDone: true, daySaved: true, pmOfficeRunning: false, flowOpen: false }),
  false,
  'once the day is saved, the fork never appears'
);
assert.equal(
  finishForkVisible({ finalStopDone: true, daySaved: false, pmOfficeRunning: true, flowOpen: false }),
  false,
  'while 744 runs, the fork steps aside (the PM card carries End Tour)'
);
assert.equal(
  finishForkVisible({ finalStopDone: true, daySaved: false, pmOfficeRunning: false, flowOpen: true }),
  false,
  'while the completion flow is open, the fork stays out of its way (and returns if he backs out unsaved)'
);
assert.equal(
  finishForkVisible({ finalStopDone: false, daySaved: false, pmOfficeRunning: false, flowOpen: false }),
  false,
  'final stop not done: no fork'
);
assert.equal(finishForkVisible({}), false, 'no facts: no fork');
assert.equal(finishForkVisible(), false, 'no arguments: no fork');

/* The .83 once-a-day memory is gone: displayPrefs no longer
 * carries the finish card day key or its read/write pair. */
assert.ok(!prefs.includes('finishCardDay'), 'displayPrefs no longer carries the finish card day key');
assert.ok(!prefs.includes('rw-finish-card-day'), 'the rw-finish-card-day key is gone');
assert.ok(!prefs.includes('readFinishCardDay'), 'the shown-day reader is gone');
assert.ok(!prefs.includes('writeFinishCardDay'), 'the shown-day writer is gone');

/* WaypointsScreen: the final-stop branch still leaves the
 * rw-focus-744 flag and still switches tabs, and leaves nothing
 * for the fork — the fork reads the state itself. */
assert.ok(
  waypointsScreen.includes("import { isFinalStopCompletion } from '../../utils/finishCard';"),
  'WaypointsScreen imports the shared final-stop definition'
);
assert.ok(
  waypointsScreen.includes('if (isFinalStopCompletion(waypoints, waypointId)) {'),
  'the handoff branch tests the shared final-stop definition'
);
const branchAt = waypointsScreen.indexOf('if (isFinalStopCompletion(waypoints, waypointId)) {');
const branch = waypointsScreen.slice(branchAt, branchAt + 1400);
assert.ok(branch.includes("sessionStorage.setItem('rw-focus-744', '1');"), 'the Start 744 focus flag is still left, unchanged');
assert.ok(branch.includes('onOpenToday();'), 'the tab switch still happens');
assert.ok(!waypointsScreen.includes('rw-finish-card'), 'no finish flag is left for the fork anymore');
assert.ok(!waypointsScreen.includes('finishCardDue'), 'the once-a-day due gate is gone from WaypointsScreen');
assert.ok(!waypointsScreen.includes('readFinishCardDay'), 'the shown-day memory is gone from WaypointsScreen');

/* TodayScreen reads the fork's state itself on landing:
 * today's stops for the final-stop leg, today's history row
 * (a saved day carries its actual clock-out) for the saved leg. */
assert.ok(
  todayScreen.includes("import { finalStopCompleted, finishForkVisible } from '../../utils/finishCard';"),
  'TodayScreen imports the fork decisions'
);
assert.ok(
  todayScreen.includes('const rows = await getWaypointsForRoute(currentRouteId, today);'),
  'the landing reads today\'s stops'
);
assert.ok(
  todayScreen.includes('setFinalStopDone(finalStopCompleted(rows));'),
  'the final-stop leg comes from the shared state rule'
);
assert.ok(
  todayScreen.includes('setDaySaved(!!rh?.actualClockOut);'),
  'the saved leg is today\'s history row carrying its clock-out'
);
assert.ok(
  todayScreen.includes('setDaySaved(true);'),
  'a completed End of Tour save marks the day saved on the spot'
);

/* The fork itself: the .83 heading verbatim, Dana's body copy
 * verbatim, the two buttons, and no way to wave it off. */
const forkAt = todayScreen.indexOf('finishForkVisible({');
assert.ok(forkAt >= 0, 'the fork render is gated on the visibility rule');
const fork = todayScreen.slice(forkAt, forkAt + 2600);
assert.ok(
  fork.includes('pmOfficeRunning: !!pmOfficeSession'),
  'the 744 leg is this screen\'s PM office session'
);
assert.ok(
  fork.includes('flowOpen: showCompletionDialog || showForgotRouteDialog || showAssistancePrompt || showPmOfficePrompt || showEodReport || showWorkOffRouteModal || !!offRouteSession'),
  'the fork stays out of the way of every completion-flow surface (build .99 adds the Work Off Route modal and a running off-route session)'
);
assert.ok(
  fork.includes("That's the last stop. You're not done yet."),
  'the fork heading is the .83 copy, verbatim'
);
assert.ok(
  fork.includes("Your street time is still counting, and it keeps counting until you pick one. <strong>Sent back out</strong> covers being sent to help on another route or run collections. Start your PM office time (744) if you have any. Or end the tour now: <strong>End Tour</strong> is the tap that saves today into your history and your pay, and gets your morning number graded. 744 is optional."),
  'the fork body is the build .99 copy, verbatim (three doors named, street time still counting)'
);
assert.ok(fork.includes('onClick={handleFinishForkStart744}'), 'the first button is Start 744');
assert.ok(fork.includes('>Start 744</Button>') || fork.includes('Start 744\n'), 'the Start 744 label renders');
assert.ok(fork.includes('onClick={handleFinishForkEndTour}'), 'the second button is End Tour');
assert.ok(!todayScreen.includes('showFinishCard'), 'the .83 card state is gone');
assert.ok(!todayScreen.includes('Take me there'), 'the .83 "Take me there" button is gone');
assert.ok(!todayScreen.includes('handleFinishCardTakeMeThere'), 'the .83 focus-target handler is gone');
/* Build .86 (checklist item 83) re-adds today-end-tour, not as
 * the .83 card's button but as the End Tour landing target for
 * Dana's timer-landing rule; the .83 handler stays gone (pinned
 * just above). The landing itself is pinned in
 * scripts/test-timer-landing.mjs. */
assert.ok(todayScreen.includes('id="today-end-tour"'), 'the End Tour landing target is back, as item 83\'s target');
assert.ok(todayScreen.includes("sessionStorage.getItem('rw-focus-end-tour')"), 'the rw-focus-end-tour flag is consumed');
assert.ok(
  todayScreen.includes("document.getElementById('today-start-744')"),
  'the original Start 744 focus target is untouched'
);

/* Start 744 on the fork runs the plain Start 744 machinery —
 * the same handler as the Route In Progress card's button. */
assert.ok(
  todayScreen.includes('const handleFinishForkStart744 = () => {\n    setFinishForkConfirmEndTour(false);\n    handleStartPmOfficeNormal();\n  };'),
  'the fork\'s Start 744 calls handleStartPmOfficeNormal (build .99: after clearing the End Tour confirm face)'
);
assert.ok(
  todayScreen.includes('onClick={handleStartPmOfficeNormal}'),
  'the Route In Progress card\'s Start 744 button is untouched'
);

/* End Tour on the fork: the normal completion flow with PM
 * office pre-answered as none recorded — and only from there.
 * Build .99 (item 101) puts a confirm in front of it: the fork's
 * End Tour button only raises the "Are you sure?" face, and the
 * confirmed handler below is the one that enters the flow. The
 * confirm's own wiring is pinned in
 * scripts/test-finish-fork-three-doors.mjs. */
assert.ok(
  todayScreen.includes('const handleFinishForkEndTourConfirmed = () => {\n    setFinishForkConfirmEndTour(false);\n    handleCompleteRouteClick({ pmOfficePreAnsweredNone: true });\n  };'),
  'the fork\'s confirmed End Tour enters the completion flow with PM office pre-answered'
);
assert.equal(
  todayScreen.split('pmOfficePreAnsweredNone: true').length - 1,
  1,
  'the pre-answer is passed from exactly one place: the fork'
);
assert.ok(
  todayScreen.includes('const pmOfficePreAnsweredNone = opts?.pmOfficePreAnsweredNone === true;'),
  'the completion click reads the pre-answer flag'
);
const missingAt = todayScreen.indexOf('const missingPmOffice = ');
const missingBlock = todayScreen.slice(missingAt, missingAt + 900);
assert.ok(
  missingBlock.includes('if (pmOfficePreAnsweredNone) {'),
  'the missing-PM check branches on the pre-answer'
);
assert.ok(
  missingBlock.includes('pmOfficeManualMinutesRef.current = 0;'),
  'the pre-answered arm records none, the modal\'s Skip value'
);
assert.ok(
  missingBlock.includes('setShowPmOfficePrompt(true);'),
  'the normal arm still stops at the PM Office (744) missing modal'
);
assert.ok(
  todayScreen.includes('End Tour (stop 744)'),
  'the PM card\'s own End Tour button is still there, on the plain handler'
);

/* The fix has its What's New entry. */
assert.ok(read('../src/whatsNew.js').includes("id: '2026.12.84'"), 'What’s New 2026.12.84 is present');

console.log('finish-card ok');
