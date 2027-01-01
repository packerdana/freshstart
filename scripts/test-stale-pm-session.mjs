// Checklist item 97 (build .98): a forgotten 744 (PM office)
// session could run all night, and Cancel Route did not stop
// it. Dana's catch, Dec 30, 2026, 3:29 AM: a test session
// started Dec 29 at 8:20 PM CT was still open the next
// morning at over seven hours; his Cancel Route tap never
// closed it (handleCancelRoute never touched the PM session),
// and loadActiveSession re-adopted the open row on every load
// and marked the route started, so only a hand delete on the
// server stopped it. Team review:
// team-review-runaway-744-timer-2026-12-30.md.
//
// The build, two parts, nothing ever closed by a clock:
// (1) Cancel Route deletes any open PM session (the adopted
// one, or a stale one waiting on the morning card) through
// pmOfficeService.deleteSession, a verified hard delete, and
// the confirm line gains the 744 when one is open.
// (2) The morning card: an open session whose local start
// date is before today is NOT adopted as today's timer and
// does NOT set routeStarted; StalePmOfficeCard asks, Throw it
// away (the same delete) or Keep it running (a per-session
// on-device dismiss, after which the session adopts exactly
// as before). Same-day endSession math is deliberately
// untouched: a long same-day 744 is the carrier's real day.
//
// The pure decisions are pinned behaviorally here by
// replaying Dana's Dec 30 shape; the service and screen
// wiring is pinned by source read, the established pattern
// (the row-level delete itself is exercised by the phone
// check: the deleted row stays gone across a reopen, and the
// week total does not move).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  pmSessionStartKey,
  isStalePmSession,
  stalePmKeepKey,
  formatStalePmElapsed,
  stalePmStartDayLabel,
} from '../src/utils/pmOfficeStale.js';
import { RELEASES } from '../src/whatsNew.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const between = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `span found: ${from} .. ${to}`);
  return src.slice(a, b);
};

/* ---- Dana's shape, behaviorally ---- */

// Started Tuesday Dec 29, 2026, 8:20 PM local; the morning in
// question is Wednesday Dec 30.
const danaSession = { id: 'bb11ec9c', started_at: new Date(2026, 11, 29, 20, 20).toISOString() };
assert.equal(pmSessionStartKey(danaSession), '2026-12-29', 'the start key is the local start date');
assert.equal(isStalePmSession(danaSession, '2026-12-30'), true, 'a session from before today is stale the next morning');
assert.equal(isStalePmSession(danaSession, '2026-12-29'), false, 'the same session is not stale on its own day');
assert.equal(stalePmStartDayLabel(danaSession, '2026-12-30'), 'yesterday', 'the card calls Dec 29 yesterday on Dec 30');
// The memo's body figure: 8:20 PM to 3:32 AM is 7 hours 12
// minutes of running.
assert.equal(formatStalePmElapsed(7 * 3600 + 12 * 60), '7 hours 12 minutes', 'the elapsed words match the memo shape');
console.log('stale pm: Dana replay ok');

// A same-day session is never stale, however long it runs:
// nothing is closed or questioned by a clock.
const todaySession = { id: 'sameday', started_at: new Date(2026, 11, 30, 6, 0).toISOString() };
assert.equal(isStalePmSession(todaySession, '2026-12-30'), false, 'a session started today is not stale');
// Started just after midnight today: still today's session.
const afterMidnight = { id: 'am', started_at: new Date(2026, 11, 30, 0, 5).toISOString() };
assert.equal(isStalePmSession(afterMidnight, '2026-12-30'), false, 'a session started after midnight today is not stale');
// Started just before midnight yesterday: stale, and the card
// must not call it anything but yesterday.
const beforeMidnight = { id: 'bm', started_at: new Date(2026, 11, 29, 23, 55).toISOString() };
assert.equal(isStalePmSession(beforeMidnight, '2026-12-30'), true, 'a session started before midnight is stale the next morning');
assert.equal(stalePmStartDayLabel(beforeMidnight, '2026-12-30'), 'yesterday');
// Older than yesterday: the day is spelled out, never claimed
// as yesterday. Dec 28, 2026 was a Monday.
const older = { id: 'old', started_at: new Date(2026, 11, 28, 20, 20).toISOString() };
assert.equal(isStalePmSession(older, '2026-12-30'), true);
assert.equal(stalePmStartDayLabel(older, '2026-12-30'), 'on Monday, Dec 28', 'an older start is spelled out');
// No usable start: never stale, no guessing about a live timer.
assert.equal(pmSessionStartKey({ id: 'x' }), null);
assert.equal(pmSessionStartKey({ id: 'x', started_at: 'not a date' }), null);
assert.equal(isStalePmSession({ id: 'x' }, '2026-12-30'), false);
assert.equal(isStalePmSession(null, '2026-12-30'), false);
console.log('stale pm: staleness edges ok');

// The dismiss is per session: the key carries the session id,
// so one kept session never silences the next forgotten one.
assert.ok(stalePmKeepKey('abc').includes('abc'), 'the keep dismiss is keyed by session id');
assert.notEqual(stalePmKeepKey('abc'), stalePmKeepKey('def'), 'each session asks its own question');
console.log('stale pm: dismiss key ok');

// Elapsed words: singulars, whole hours, sub-minute floor.
assert.equal(formatStalePmElapsed(0), '0 minutes');
assert.equal(formatStalePmElapsed(59), '0 minutes');
assert.equal(formatStalePmElapsed(60), '1 minute');
assert.equal(formatStalePmElapsed(3600), '1 hour');
assert.equal(formatStalePmElapsed(3660), '1 hour 1 minute');
assert.equal(formatStalePmElapsed(7200), '2 hours');
assert.equal(formatStalePmElapsed(-50), '0 minutes', 'a negative span floors at zero');
console.log('stale pm: elapsed words ok');

/* ---- the service: a verified hard delete ---- */

const service = read('src/services/pmOfficeService.js');
const deleteSpan = between(service, 'async deleteSession(sessionId)', 'async pauseSession');
assert.ok(deleteSpan.includes(".from('pm_office_sessions')"), 'deleteSession deletes from pm_office_sessions');
assert.ok(deleteSpan.includes('.delete()'), 'deleteSession hard-deletes');
assert.ok(deleteSpan.includes(".eq('id', sessionId)"), 'deleteSession deletes by id');
assert.ok(deleteSpan.includes('getSessionById(sessionId)'), 'deleteSession reads the row back to verify');
assert.ok(deleteSpan.includes('stillThere'), 'a surviving row is an error, never silent');
assert.ok(!deleteSpan.includes('duration_seconds'), 'deleteSession writes no duration anywhere');
// Same-day endSession math is deliberately untouched by this
// build: it still ends with its own duration computation and
// never calls the delete.
const endSpan = between(service, 'async endSession(sessionId', 'async deleteSession');
assert.ok(endSpan.includes('duration_seconds: totalSeconds'), 'endSession still writes its computed duration');
assert.ok(!endSpan.includes('deleteSession'), 'endSession never deletes');
console.log('stale pm: deleteSession wiring ok');

/* ---- Cancel Route takes the 744 with it ---- */

const today = read('src/components/screens/TodayScreen.jsx');
const cancelSpan = between(today, 'const handleCancelRoute = async () => {', 'const totalStreetMinutesFromEnded');
assert.ok(cancelSpan.includes('pmOfficeSession || stalePmSession'), 'cancel considers both the adopted and the stale session');
assert.ok(
  cancelSpan.includes("'Cancel route start? This will stop the 721 and 744 timers. Your mail volume data will be kept.'"),
  'the confirm line gains the 744 when a PM session is open',
);
assert.ok(
  cancelSpan.includes("'Cancel route start? This will stop the 721 timer. Your mail volume data will be kept.'"),
  'the confirm keeps its old form when no 744 is open',
);
assert.ok(cancelSpan.includes('await pmOfficeService.deleteSession(pmOpen.id)'), 'cancel deletes the open PM session');
assert.ok(cancelSpan.includes('setPmOfficeSession(null)'), 'cancel clears the adopted session state');
assert.ok(cancelSpan.includes('setStalePmSession(null)'), 'cancel clears the stale session state');
assert.ok(cancelSpan.includes('pmDeleteFailed'), 'a failed delete is tracked, not swallowed');
assert.ok(
  cancelSpan.includes('The route is cancelled, but the PM office timer is still on the server.'),
  'a failed delete is said out loud to the carrier',
);
assert.ok(!cancelSpan.includes('endSession(pmOpen'), 'cancel never ends the PM session into a day or a total');
console.log('stale pm: cancel route wiring ok');

/* ---- adoption: a stale session waits for the card ---- */

const loadSpan = between(today, 'const loadActiveSession = async () => {', 'const handleStalePmThrownAway');
assert.ok(loadSpan.includes('isStalePmSession(session)'), 'the load checks staleness');
assert.ok(loadSpan.includes('stalePmKeepKey(session.id)'), 'the load honors the per-session keep dismiss');
assert.ok(loadSpan.includes('setStalePmSession(session)'), 'a stale unkept session is held for the card');
// The hold comes before any adoption in the same function:
// the stale branch returns ahead of the adoption lines.
assert.ok(
  loadSpan.indexOf('setStalePmSession(session)') < loadSpan.indexOf('setPmOfficeSession(session)'),
  'the stale hold is decided before adoption',
);
const staleBranch = between(loadSpan, 'if (session && isStalePmSession(session))', 'setStalePmSession(null)');
assert.ok(staleBranch.includes('return;'), 'an unanswered stale session returns without adopting');
assert.ok(!staleBranch.includes('setRouteStarted(true)'), 'a stale session never sets route started before the answer');
// Keep it running: the dismiss is recorded for the session,
// then the session adopts exactly as a same-day load does.
const keepSpan = between(today, 'const handleStalePmKeepRunning = () => {', 'const loadAmOfficeSession');
assert.ok(keepSpan.includes('window.localStorage.setItem(stalePmKeepKey(stalePmSession.id)'), 'keep running records the per-session dismiss');
assert.ok(keepSpan.includes('setPmOfficeSession(session)'), 'keep running adopts the session');
assert.ok(keepSpan.includes('setRouteStarted(true)'), 'keep running restores the old adoption whole');
console.log('stale pm: adoption wiring ok');

/* ---- the morning card ---- */

const card = read('src/components/shared/StalePmOfficeCard.jsx');
assert.ok(card.includes('Your PM office timer is still running.'), 'the card heading matches the memo');
assert.ok(card.includes('Throw it away'), 'the card offers Throw it away');
assert.ok(card.includes('Keep it running'), 'the card offers Keep it running');
assert.ok(card.includes('Thrown away. Today starts clean.'), 'the card confirms the throw in the memo words');
assert.ok(card.includes('Still on the server. Try again when you have signal.'), 'a failed delete stays on the card in plain words');
assert.ok(card.includes('none of it goes into today unless you end it into today'), 'the body carries the memo promise');
assert.ok(card.includes('await pmOfficeService.deleteSession(session.id)'), 'throw it away runs the same verified delete as Cancel Route');
assert.ok(!card.includes('—'), 'no em dashes in the card copy');
// The card renders on the Office screen, gated on the held
// stale session, beside the Close Yesterday card.
const orphanAt = today.indexOf('<CloseYesterdayCard');
const staleAt = today.indexOf('<StalePmOfficeCard');
assert.ok(orphanAt >= 0 && staleAt > orphanAt, 'the stale card renders beside Close Yesterday at the top of the morning');
assert.ok(today.includes('{stalePmSession ? ('), 'the stale card is gated on the held session');
console.log('stale pm: morning card ok');

assert.equal(RELEASES[0].id, '2026.12.118', "What's New entry for the current build is on top");
console.log('stale pm session pins ok');
