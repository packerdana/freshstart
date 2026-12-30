import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Finish card at the last waypoint pin (build .83; checklist
 * item 79, from the Dec 29, 2026 End-of-Tour completion
 * brainstorm, idea 1 — the team's first-ranked fix, built on
 * Dana's word the same evening).
 *
 * The Doug and Mei accuracy studies (Dec 29, 2026) found the same
 * missing step in both carriers: the morning flow is habitual
 * (721, waypoints, volumes) and only the End of Tour save is
 * skipped — Doug finished 24% of his days, Mei 4%, because the
 * day log, the clock-out, and the frozen morning capture persist
 * only at End of Tour. The brainstorm's code check found why the
 * belief survives: completing the final stop silently switched
 * the carrier to the Office tab at the Start 744 area, and
 * nothing anywhere said the day was unfinished.
 *
 * The fix: at that same moment, once per day, a card rides on
 * top of the landing and says it in carrier words ("That's the
 * last stop. You're not done yet."), names the remaining tap and
 * why it pays the carrier, and offers a second focus target:
 * "Take me there when I'm back" lands him at the End Tour button
 * area instead of the Start 744 area; "Got it" dismisses for the
 * day. The per-day memory is on the phone only (displayPrefs,
 * rw-finish-card-day, the .80 device-pref pattern); the pure
 * decisions live in utils/finishCard. Nothing else about the
 * completion flow changes: the tab switch and the rw-focus-744
 * landing are exactly as they were. No migration.
 *
 * These pins replay the trigger and the once-a-day rule against
 * the util and hold the screen wiring and the copy verbatim.
 * Whether the card lands right on a phone is Dana's phone check.
 */

const { isFinalStopCompletion, finishCardDue } = await import(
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

/* The card fires on the final stop, and only the final stop. */
assert.equal(isFinalStopCompletion(day, 'w4'), true, 'completing the Return to Post Office stop is the final-stop completion');
assert.equal(isFinalStopCompletion(day, 'w3'), false, 'an intermediate stop never fires it');
assert.equal(isFinalStopCompletion(day, 'w0'), false, 'Leave Post Office never fires it');
assert.equal(isFinalStopCompletion(day, 'nope'), false, 'an unknown stop never fires it');
assert.equal(isFinalStopCompletion([], 'w4'), false, 'an empty day never fires it');
assert.equal(isFinalStopCompletion(null, 'w4'), false, 'a missing list never fires it');

/* A skipped stop is out of the day: if the return stop itself was
 * skipped, the highest remaining stop is the final one (the same
 * non-skipped rule the Dec 23 handoff used). */
const skippedReturn = [
  { id: 'w0', sequence_number: 0, status: 'completed' },
  { id: 'w1', sequence_number: 1, status: 'pending' },
  { id: 'w4', sequence_number: 4, status: 'skipped' },
];
assert.equal(isFinalStopCompletion(skippedReturn, 'w1'), true, 'with the return stop skipped, the highest live stop is final');
assert.equal(isFinalStopCompletion(skippedReturn, 'w4'), false, 'a skipped stop itself never fires it');

/* Once per day: due whenever the stored shown day is not today,
 * never due on the day it already showed, and never due without
 * a today to judge against. */
const TODAY = '2026-12-29';
assert.equal(finishCardDue({ shownDay: null, today: TODAY }), true, 'never shown: due');
assert.equal(finishCardDue({ shownDay: '2026-12-28', today: TODAY }), true, 'shown yesterday: due again today');
assert.equal(finishCardDue({ shownDay: TODAY, today: TODAY }), false, 'shown today: not due again today');
assert.equal(finishCardDue({ shownDay: null, today: '' }), false, 'no today string: not due');
assert.equal(finishCardDue({}), false, 'no arguments: not due');

/* The per-day memory lives in displayPrefs, on the .80 key
 * family, as a date string with its own read/write pair. */
assert.ok(
  prefs.includes("finishCardDay: 'rw-finish-card-day'"),
  'displayPrefs carries the rw-finish-card-day key'
);
assert.ok(prefs.includes('export function readFinishCardDay()'), 'displayPrefs reads the finish card day');
assert.ok(prefs.includes('export function writeFinishCardDay(dateStr)'), 'displayPrefs writes the finish card day');

/* WaypointsScreen: the final-stop branch still leaves the
 * rw-focus-744 flag and still switches tabs, and now also leaves
 * the finish-card flag, gated on the card being due today. */
assert.ok(
  waypointsScreen.includes("import { isFinalStopCompletion, finishCardDue } from '../../utils/finishCard';"),
  'WaypointsScreen imports the finish card decisions'
);
assert.ok(
  waypointsScreen.includes('if (isFinalStopCompletion(waypoints, waypointId)) {'),
  'the handoff branch tests the shared final-stop definition'
);
const branchAt = waypointsScreen.indexOf('if (isFinalStopCompletion(waypoints, waypointId)) {');
const branch = waypointsScreen.slice(branchAt, branchAt + 1400);
assert.ok(branch.includes("sessionStorage.setItem('rw-focus-744', '1');"), 'the Start 744 focus flag is still left, unchanged');
assert.ok(branch.includes("sessionStorage.setItem('rw-finish-card', '1');"), 'the finish card flag is left in the same branch');
assert.ok(branch.includes('finishCardDue({ shownDay: readFinishCardDay(), today: getLocalDateString() })'), 'the flag is gated on the card being due today');
assert.ok(branch.includes('onOpenToday();'), 'the tab switch still happens');

/* TodayScreen: the flag is consumed on landing, the showing is
 * claimed for the day as it opens, and the card renders with the
 * memo's copy verbatim and both buttons. */
assert.ok(
  todayScreen.includes("sessionStorage.getItem('rw-finish-card')"),
  'TodayScreen reads the finish card flag on landing'
);
assert.ok(
  todayScreen.includes("sessionStorage.removeItem('rw-finish-card');"),
  'the flag is consumed, not left to re-fire'
);
assert.ok(
  todayScreen.includes('writeFinishCardDay(todayKey);'),
  'the showing is claimed for the day the moment the card opens'
);
assert.ok(
  todayScreen.includes("That's the last stop. You're not done yet."),
  'the card title is the memo copy, verbatim'
);
assert.ok(
  todayScreen.includes("When you're back at the office, tap <strong>End Tour</strong>. That one tap saves today into your history and your pay, and it's what gets your morning number graded."),
  'the card body is the memo copy, verbatim'
);
assert.ok(todayScreen.includes('Take me there when I\'m back'), 'the first button is the memo copy, verbatim');
assert.ok(todayScreen.includes('Got it'), 'the second button is the memo copy, verbatim');
assert.ok(
  todayScreen.includes('onClick={() => setShowFinishCard(false)}'),
  '"Got it" dismisses the card for the day'
);

/* The second focus target: "Take me there" scrolls to the End
 * Tour button area (its own id and highlight, mirroring the 744
 * target) instead of the Start 744 area. */
assert.ok(
  todayScreen.includes('const handleFinishCardTakeMeThere = () => {'),
  'the Take me there handler exists'
);
assert.ok(
  todayScreen.includes("document.getElementById('today-end-tour')"),
  'Take me there scrolls to the End Tour button area'
);
assert.ok(
  todayScreen.includes('<div id="today-end-tour"'),
  'the End Tour button carries the today-end-tour target id'
);
assert.ok(
  todayScreen.includes("document.getElementById('today-start-744')"),
  'the original Start 744 focus target is untouched'
);

/* The fix has its What's New entry. */
assert.ok(read('../src/whatsNew.js').includes("id: '2026.12.83'"), 'What’s New 2026.12.83 is present');

console.log('finish-card ok');
