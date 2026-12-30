import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Finish fork, three doors (build .99; checklist item 101,
 * Dana's design, dictated on the Dec 30, 2026 call: "Build
 * that and then push it").
 *
 * The .84 fork (item 80) met the carrier on the Office landing
 * with two doors, Start 744 and End Tour. Dana's redesign:
 *
 *   - The trigger is the final-stop tap itself. Marking the
 *     last waypoint hands the carrier straight to the fork
 *     (the WaypointsScreen handoff switches tabs at that tap,
 *     and the fork is standing on the landing). The .84 state
 *     rule stays as the return path: leave without choosing
 *     and the fork is there again on the next Office landing.
 *   - Three doors. Sent back out joins Start 744 and End
 *     Tour, because a carrier sent back out after the last
 *     stop had no honest door, and a carrier who came back
 *     early and was never sent out could sit in 744 and make
 *     a short route read as a full day (the item 100 problem).
 *     Sent back out is the street-side Work Off Route flow
 *     itself: the same two setter calls the Route In
 *     Progress card's button makes, the same shared modal,
 *     no second implementation.
 *   - Street time keeps counting until a door is chosen.
 *     Nothing in the completion tap and nothing in the fork
 *     stops or pauses the 721; the tap on a door is what
 *     moves the time into its bucket.
 *   - End Tour on the fork asks "Are you sure?" first. The
 *     fork's button only raises the confirm face; Yes there
 *     runs the .84 path (the completion flow with PM office
 *     pre-answered none), No returns to the fork. The
 *     confirm is scoped to the fork's button: every other
 *     End Tour entry point keeps its single tap.
 *   - The fork steps aside while the Work Off Route modal
 *     is open or an off-route session is running, and
 *     returns when that work ends, so the carrier who was
 *     sent back out meets the fork again on return.
 *
 * These pins hold the trigger wiring, the three doors and
 * their handlers, the street-clock negative space, the
 * confirm gate, and the copy verbatim, mostly by source read
 * (the pattern of scripts/test-finish-card.mjs, whose state
 * rule and matrix pins still stand). Whether the fork lands
 * right on a phone is Dana's phone check.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const waypointsScreen = read('../src/components/screens/WaypointsScreen.jsx');
const todayScreen = read('../src/components/screens/TodayScreen.jsx');
const whatsNew = read('../src/whatsNew.js');

/* The trigger: the final-stop branch in handleMarkCompleted
 * hands off at the tap (focus flag + tab switch), and the
 * completion handler as a whole never touches the street
 * timer, so the 721 is still running when the fork appears. */
const markAt = waypointsScreen.indexOf('const handleMarkCompleted');
const markEnd = waypointsScreen.indexOf('const handleMarkPending');
assert.ok(markAt >= 0 && markEnd > markAt, 'handleMarkCompleted is found');
const markBody = waypointsScreen.slice(markAt, markEnd);
assert.ok(
  markBody.includes('if (isFinalStopCompletion(waypoints, waypointId)) {'),
  'the completion handler tests the shared final-stop definition'
);
const branchAt = markBody.indexOf('if (isFinalStopCompletion(waypoints, waypointId)) {');
const branch = markBody.slice(branchAt, branchAt + 1400);
assert.ok(branch.includes('onOpenToday();'), 'the final-stop tap hands off to the Office screen at the tap');
assert.ok(
  !markBody.includes('endSession'),
  'marking any stop, the last one included, never ends a timer session: street time keeps counting'
);
assert.ok(
  !markBody.includes('streetTimeService.end'),
  'the completion handler never calls the street timer service to stop the 721'
);

/* The fork block, whole: from its visibility gate to the next
 * overlay. */
const forkAt = todayScreen.indexOf('finishForkVisible({');
assert.ok(forkAt >= 0, 'the fork render is gated on the visibility rule');
const forkEnd = todayScreen.indexOf('{startRoutePopup && (', forkAt);
assert.ok(forkEnd > forkAt, 'the fork block is bounded by the next overlay');
const fork = todayScreen.slice(forkAt, forkEnd);
assert.ok(!fork.includes('endSession'), 'the fork itself never ends a timer session before a door is chosen');
assert.ok(!fork.includes('—'), 'no em dash anywhere in the fork copy');

/* The step-aside legs .99 adds: the fork waits while its own
 * third door is in use, and returns when that work ends. */
assert.ok(
  fork.includes('showWorkOffRouteModal || !!offRouteSession'),
  'the fork steps aside for the Work Off Route modal and a running off-route session'
);

/* Copy: the .83 heading verbatim, the .99 body verbatim, the
 * three labels, in Dana's order. */
assert.ok(
  fork.includes("That's the last stop. You're not done yet."),
  'the fork heading is the .83 copy, verbatim'
);
assert.ok(
  fork.includes('Your street time is still counting, and it keeps counting until you pick one.'),
  'the body says street time keeps counting until a door is chosen'
);
assert.ok(
  fork.includes('covers being sent to help on another route or run collections'),
  'the body names what Sent back out covers'
);
assert.ok(
  fork.includes('Start your PM office time (744) if you have any.'),
  'the body names the 744 door'
);
const sentAt = fork.indexOf('onClick={handleFinishForkSentBackOut}');
const startAt = fork.indexOf('onClick={handleFinishForkStart744}');
const endAt = fork.indexOf('onClick={handleFinishForkEndTour}');
assert.ok(sentAt >= 0 && startAt > sentAt && endAt > startAt, 'the three doors render in Dana\'s order: Sent back out, Start 744, End Tour');
assert.ok(fork.includes('Sent back out'), 'the first door is labeled Sent back out');
assert.ok(fork.includes('Start 744'), 'the second door is labeled Start 744');
assert.ok(fork.includes('End Tour'), 'the third door is labeled End Tour');

/* Door one: Sent back out is the street-side Work Off Route
 * flow itself. The handler makes the identical two calls the
 * Route In Progress card's button makes, and the modal is
 * rendered exactly once in the app, shared by every door. */
assert.ok(
  todayScreen.includes("const handleFinishForkSentBackOut = () => {\n    setFinishForkConfirmEndTour(false);\n    setWorkOffRouteTarget('street');\n    setShowWorkOffRouteModal(true);\n  };"),
  'the fork\'s Sent back out opens the street-side Work Off Route flow'
);
assert.ok(
  todayScreen.includes("onClick={() => {\n                  setWorkOffRouteTarget('street');\n                  setShowWorkOffRouteModal(true);\n                }}"),
  'the Route In Progress card\'s Work Off Route button makes the same two calls (one flow, two doors)'
);
assert.equal(
  todayScreen.split('<WorkOffRouteModal').length - 1,
  1,
  'the Work Off Route modal is rendered exactly once: no duplicate implementation'
);
assert.ok(
  !waypointsScreen.includes('WorkOffRouteModal'),
  'WaypointsScreen does not grow its own Work Off Route implementation'
);
assert.ok(
  todayScreen.includes("pauseTarget={workOffRouteTarget}"),
  'the shared modal still takes its pause target from the one state'
);

/* Door three: the confirm gate. The fork's End Tour button
 * only raises the confirm face; Yes runs the .84 completion
 * path; No returns to the fork. The gate is scoped to the
 * fork: it is raised from exactly one place, and the plain
 * End Tour buttons elsewhere keep their single tap. */
assert.ok(
  todayScreen.includes('const [finishForkConfirmEndTour, setFinishForkConfirmEndTour] = useState(false);'),
  'the confirm face is device-side state on the fork'
);
assert.ok(
  todayScreen.includes('const handleFinishForkEndTour = () => {\n    setFinishForkConfirmEndTour(true);\n  };'),
  'the fork\'s End Tour button only raises the confirm, it does not save'
);
assert.equal(
  todayScreen.split('setFinishForkConfirmEndTour(true)').length - 1,
  1,
  'the confirm is raised from exactly one place: the fork\'s End Tour button'
);
assert.ok(
  todayScreen.includes('const handleFinishForkEndTourConfirmed = () => {\n    setFinishForkConfirmEndTour(false);\n    handleCompleteRouteClick({ pmOfficePreAnsweredNone: true });\n  };'),
  'Yes on the confirm runs the completion flow with PM office pre-answered'
);
assert.ok(fork.includes('Are you sure?'), 'the confirm face asks Are you sure?');
assert.ok(
  fork.includes('onClick={handleFinishForkEndTourConfirmed}'),
  'the confirm\'s Yes is wired to the confirmed handler'
);
assert.ok(fork.includes('Yes, end tour'), 'the confirm\'s Yes label renders');
assert.ok(
  fork.includes('onClick={() => setFinishForkConfirmEndTour(false)}'),
  'the confirm\'s No lowers the confirm face, back to the fork'
);
assert.ok(fork.includes('No, go back'), 'the confirm\'s No label renders');
assert.ok(
  todayScreen.includes('onClick={handleCompleteRouteClick}'),
  'the other End Tour entry points still call the plain handler: no confirm was added to them'
);
assert.ok(
  todayScreen.includes('End Tour (stop 744)'),
  'the PM card\'s End Tour keeps its own single tap'
);

/* The build has its What's New entry, on top. */
assert.ok(whatsNew.includes("id: '2026.12.99'"), 'What\'s New 2026.12.99 is present');
const { RELEASES } = await import('../src/whatsNew.js');
assert.equal(RELEASES[0].id, '2026.12.109', "What's New entry for the current build is on top");

console.log('finish-fork-three-doors ok');
