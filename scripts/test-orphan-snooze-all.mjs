// Checklist item 108 (build .105): "Not now" on the Close
// Yesterday card snoozed only the day on the card, so the
// next orphaned day took its place and a carrier with a deep
// backlog was chained through every one of them in the
// morning. Dana's report, Dec 30, 2026: tester Doug Wilson
// faced about a hundred at the time clock. Dana's ruling the
// same morning: Not now puts off ALL of them until tomorrow,
// and there has to be a way back in off the clock, because a
// snoozed backlog had no other door that day (the card is
// the only surface findOrphanedStreetDays feeds).
//
// The build, two parts:
// (1) handleOrphanSnooze stamps today's snooze key for every
// orphan in the full found list, all routes and dates.
// Closing, salvaging or deleting a day still advances to the
// next orphan exactly as before, so a carrier who wants to
// grind through the backlog in one sitting still can.
// (2) TodayScreen keeps the full found list, snoozed or not.
// While no card is showing and the list is non-empty, a quiet
// line where the card sits names the count and offers
// "Finish one now"; tapping it sets a session-level override
// that shows the oldest orphan despite its stamp. The stamps
// are never cleared, so a fresh app open the same day still
// starts snoozed with just the line.
//
// The pure decisions are pinned behaviorally here by
// replaying a Doug-shaped backlog against a fake storage;
// the screen wiring is pinned by source read, the established
// pattern.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  orphanSnoozeKey,
  isOrphanSnoozed,
  orphanSnoozeStamps,
  unfinishedDaysLine,
  unfinishedLineVisible,
} from '../src/utils/recoveredDay.js';
import { RELEASES } from '../src/whatsNew.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const between = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `span found: ${from} .. ${to}`);
  return src.slice(a, b);
};

// A localStorage stand-in with the same shape: string values,
// null for a missing key.
const fakeStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    size: () => map.size,
  };
};

/* ---- the whole backlog snoozes, behaviorally ---- */

// Doug's shape, shrunk: a backlog across two routes, oldest
// first, the way findOrphanedStreetDays returns them.
const TODAY = '2026-12-30';
const TOMORROW = '2026-12-31';
const backlog = [
  { routeId: 'route-26', date: '2026-09-14' },
  { routeId: 'route-26', date: '2026-09-15' },
  { routeId: 'route-26', date: '2026-10-02' },
  { routeId: 'route-31', date: '2026-11-20' },
  { routeId: 'route-26', date: '2026-12-29' },
];

const stamps = orphanSnoozeStamps(backlog, TODAY);
assert.equal(stamps.length, backlog.length, 'one stamp per orphan in the found list, not just the shown one');
assert.deepEqual(
  stamps.map((s) => s.key),
  backlog.map((o) => orphanSnoozeKey(o.routeId, o.date)),
  'the stamps are the established per-day snooze keys, one per route and date',
);
assert.ok(stamps.every((s) => s.value === TODAY), 'every stamp is valued today');

// Apply them the way the handler does, then read the morning
// filter's own test back: every orphan in the list is snoozed
// for the rest of today, and none of them is snoozed tomorrow.
const storage = fakeStorage();
for (const s of stamps) storage.setItem(s.key, s.value);
assert.equal(storage.size(), backlog.length, 'the storage holds exactly the backlog stamps');
for (const o of backlog) {
  assert.equal(
    isOrphanSnoozed(storage.getItem(orphanSnoozeKey(o.routeId, o.date)), TODAY),
    true,
    `orphan ${o.date} on ${o.routeId} is snoozed today`,
  );
  assert.equal(
    isOrphanSnoozed(storage.getItem(orphanSnoozeKey(o.routeId, o.date)), TOMORROW),
    false,
    `orphan ${o.date} on ${o.routeId} returns tomorrow`,
  );
}
// A day outside the found list was never stamped.
assert.equal(storage.getItem(orphanSnoozeKey('route-26', '2026-12-30')), null, 'today itself is never an orphan stamp');
// Empty and missing lists stamp nothing.
assert.deepEqual(orphanSnoozeStamps([], TODAY), [], 'an empty backlog stamps nothing');
assert.deepEqual(orphanSnoozeStamps(null, TODAY), [], 'a missing list stamps nothing');
console.log('orphan snooze-all: whole backlog ok');

/* ---- the entry line: words and visibility ---- */

assert.equal(unfinishedDaysLine(1), 'You have 1 unfinished day.', 'one day reads singular');
assert.equal(unfinishedDaysLine(3), 'You have 3 unfinished days.', 'the count is named plainly');
assert.equal(unfinishedDaysLine(100), 'You have 100 unfinished days.', "Doug's scale reads the same way");
assert.ok(!unfinishedDaysLine(3).includes('—'), 'no em dash in the line');

assert.equal(unfinishedLineVisible(3, false), true, 'a snoozed backlog with no card up shows the line');
assert.equal(unfinishedLineVisible(1, false), true, 'even one snoozed day keeps its way back in');
assert.equal(unfinishedLineVisible(3, true), false, 'while a card is showing, the line stays out of the way');
assert.equal(unfinishedLineVisible(0, false), false, 'an empty backlog shows nothing');
assert.equal(unfinishedLineVisible(0, true), false, 'nothing to finish, nothing shown');
console.log('orphan snooze-all: entry line ok');

/* ---- the screen wiring, by source read ---- */

const today = read('src/components/screens/TodayScreen.jsx');
assert.ok(
  today.includes("orphanSnoozeStamps, unfinishedDaysLine, unfinishedLineVisible } from '../../utils/recoveredDay'"),
  'the screen imports the three new helpers',
);

// The load keeps the full found list, not just the filtered one.
const loadSpan = between(today, 'const found = await findOrphanedStreetDays();', '}, [orphanReload]);');
assert.ok(loadSpan.includes('setAllOrphanDays(found || [])'), 'the full found list is retained, snoozed or not');
assert.ok(loadSpan.includes('return !isOrphanSnoozed(snoozedOn, todayKey);'), 'the card list still filters on the snooze stamp');

// Not now stamps the whole backlog and drops the override.
const snoozeSpan = between(today, 'const handleOrphanSnooze = (orphan) => {', 'const handleOrphanClosed');
assert.ok(
  snoozeSpan.includes('allOrphanDays.length > 0 ? allOrphanDays : [orphan]'),
  'the snooze works from the full found list, with the shown day as fallback',
);
assert.ok(
  snoozeSpan.includes('orphanSnoozeStamps(backlog, getLocalDateString())'),
  'every orphan in the list gets today\'s stamp',
);
assert.ok(snoozeSpan.includes('window.localStorage.setItem(stamp.key, stamp.value)'), 'the stamps are written to storage');
assert.ok(snoozeSpan.includes('setOrphanReopen(false)'), 'snoozing drops the reopen override, so the card hides again');
assert.ok(snoozeSpan.includes('setOrphanDays([])'), 'snoozing clears the card list for this visit');
assert.ok(
  !snoozeSpan.includes('setItem(orphanSnoozeKey(orphan.routeId, orphan.date)'),
  'the old one-day stamp is gone from the handler',
);
assert.ok(!snoozeSpan.includes('removeItem'), 'snoozing never clears a stamp');

// The card's orphan: next unsnoozed in the morning flow, or
// the oldest of the full list behind the reopen override.
assert.ok(
  today.includes('const shownOrphan = orphanDays[0] || (orphanReopen ? allOrphanDays[0] : null) || null;'),
  'the reopen override shows the oldest orphan despite its snooze stamp',
);
assert.ok(
  !today.includes('localStorage.removeItem(orphanSnoozeKey'),
  'the reopen override never clears a snooze stamp, so a fresh open today still starts snoozed',
);
const cardAt = today.indexOf('<CloseYesterdayCard');
const cardSpan = today.slice(cardAt, today.indexOf('<StalePmOfficeCard'));
assert.ok(cardSpan.includes('orphan={shownOrphan}'), 'the card renders the shown orphan');
assert.ok(cardSpan.includes('routes?.[shownOrphan.routeId]?.routeNumber'), 'the per-orphan route label still resolves in both flows');
assert.ok(cardSpan.includes('onSnooze={handleOrphanSnooze}'), 'the card keeps the same snooze door');
assert.ok(cardSpan.includes('onClosed={handleOrphanClosed}'), 'closing still advances through the same reload');

// The entry line: same spot as the card, gated on the pure
// visibility rule, carrying the count and the way in.
const lineSpan = between(today, '{unfinishedLineVisible(allOrphanDays.length, !!shownOrphan) ? (', '{stalePmSession ? (');
assert.ok(lineSpan.includes('{unfinishedDaysLine(allOrphanDays.length)}'), 'the line names the count from the full list');
assert.ok(lineSpan.includes('Finish one now'), 'the line offers the way back in');
assert.ok(lineSpan.includes('onClick={() => setOrphanReopen(true)}'), 'the tap sets the session override, nothing more');
assert.ok(!lineSpan.includes('—'), 'no em dash in the entry line copy');
assert.ok(cardAt >= 0 && today.indexOf('{unfinishedLineVisible(') > cardAt, 'the line sits with the card, above the morning prediction');
console.log('orphan snooze-all: screen wiring ok');

/* ---- What's New ---- */

assert.equal(RELEASES[0].id, '2026.12.109', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.105');
assert.ok(own.bullets.length >= 3 && own.bullets.length <= 5, "the .105 entry carries 3 to 5 bullets");
const ownText = [own.title, ...own.bullets].join('\n');
assert.ok(!ownText.includes('—'), "the .105 What's New text carries no em dashes");
console.log('orphan snooze-all: whats-new ok');

console.log('orphan snooze-all pins ok');
