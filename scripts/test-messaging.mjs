#!/usr/bin/env node
// Unit tests for in-app messaging pure logic (Dana approved the
// build Dec 23, 2026): App Help thread + opt-in station directory +
// one-to-one carrier texting.
//
// Covered, per the build order and Dana's never-touch rules:
//  - Profiles: opt-in defaults OFF, name/ZIP normalization.
//  - Directory: same station only, opted-in only, never yourself,
//    blocked carriers vanish in BOTH directions, sorted by name.
//  - Conversations: direct pair key is symmetric, peer resolution,
//    help threads have no peer, inbox order pins App Help first.
//  - Messages: body validation (empty / too long / trimmed), block
//    filtering of a thread view, unread counts (own messages and
//    read messages never count), last-message previews.
//  - Blocks: apply/unblock set helpers.
//  - Clear App Help thread: the service function's guard rails
//    (missing caller / missing thread / no database all refuse).
//    The help-only, own-thread rule itself lives in the delete
//    policy of migration 20261223010000_clear_help_thread.sql
//    plus the service's read-back check, which need a live
//    database and are not reachable from here.

import assert from 'node:assert/strict';

import {
  DISPLAY_NAME_MAX,
  HELP_THREAD_TITLE,
  MESSAGE_BODY_MAX,
  UNKNOWN_PEER_NAME,
  applyBlock,
  applyUnblock,
  filterDirectory,
  isDirectoryEligible,
  isParticipant,
  lastMessageByConversation,
  makeDirectKey,
  normalizeCarrierProfile,
  normalizeConversation,
  normalizeMessage,
  normalizeStationZip,
  otherParticipant,
  sortThreads,
  threadTitle,
  unreadCount,
  validateMessageBody,
  validateReportReason,
  visibleMessages,
} from '../src/utils/messaging.js';
import { clearHelpThread } from '../src/services/messagingService.js';

const ME = 'user-me';
const MEI = 'user-mei';
const DOUG = 'user-doug';
const FAR = 'user-far';

/* ---------- Profiles ---------- */

assert.equal(normalizeStationZip('54601'), '54601');
assert.equal(normalizeStationZip('54601-1234'), '54601');
assert.equal(normalizeStationZip(' 54601 '), '54601');
assert.equal(normalizeStationZip('La Crosse'), '');
assert.equal(normalizeStationZip(''), '');
assert.equal(normalizeStationZip(null), '');

// Opt-in defaults OFF, from every source shape.
assert.equal(normalizeCarrierProfile({ user_id: ME }).directoryVisible, false);
assert.equal(normalizeCarrierProfile({ userId: ME, name: 'Dana' }).directoryVisible, false);
// Setup-profile shape (name / officeZip) normalizes too.
assert.deepEqual(
  normalizeCarrierProfile({ id: ME, name: '  Dana   Olson ', officeZip: '54601' }),
  { userId: ME, displayName: 'Dana Olson', stationZip: '54601', directoryVisible: false, updatedAt: null },
);
// Table shape (snake_case) normalizes too.
assert.equal(
  normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '54601', directory_visible: true }).directoryVisible,
  true,
);
assert.equal(normalizeCarrierProfile({ display_name: 'No id' }), null);
assert.equal(normalizeCarrierProfile(null), null);
assert.ok(normalizeCarrierProfile({ user_id: ME, display_name: 'x'.repeat(100) }).displayName.length <= DISPLAY_NAME_MAX);

// Eligibility needs name + ZIP + the carrier's own opt-in.
assert.equal(isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '54601', directory_visible: true })), true);
assert.equal(isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '54601' })), false);
assert.equal(isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: '', station_zip: '54601', directory_visible: true })), false);
assert.equal(isDirectoryEligible(normalizeCarrierProfile({ user_id: ME, display_name: 'Dana', station_zip: '', directory_visible: true })), false);

/* ---------- Directory filtering ---------- */

const PROFILES = [
  { user_id: ME, display_name: 'Dana Olson', station_zip: '54601', directory_visible: true },
  { user_id: MEI, display_name: 'Mei Weng', station_zip: '54601', directory_visible: true },
  { user_id: DOUG, display_name: 'Doug Wilson', station_zip: '54601', directory_visible: true },
  { user_id: FAR, display_name: 'Far Away', station_zip: '90210', directory_visible: true },
  { user_id: 'user-shy', display_name: 'Shy Carrier', station_zip: '54601', directory_visible: false },
  { user_id: 'user-noname', display_name: '', station_zip: '54601', directory_visible: true },
];

const dir = filterDirectory(PROFILES, { myUserId: ME, myStationZip: '54601' });
assert.deepEqual(dir.map((p) => p.userId), [DOUG, MEI], 'same station, opted in, not me, sorted by name');

// No station ZIP of my own -> no directory at all.
assert.deepEqual(filterDirectory(PROFILES, { myUserId: ME, myStationZip: '' }), []);

// I blocked Doug: he leaves my directory.
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZip: '54601', blockedIds: new Set([DOUG]) }).map((p) => p.userId),
  [MEI],
);
// Mei blocked me: she leaves my directory too (a block cannot be probed).
assert.deepEqual(
  filterDirectory(PROFILES, { myUserId: ME, myStationZip: '54601', blockedByIds: new Set([MEI]) }).map((p) => p.userId),
  [DOUG],
);

/* ---------- Conversations ---------- */

assert.equal(makeDirectKey(ME, MEI), makeDirectKey(MEI, ME), 'pair key is symmetric');
assert.equal(makeDirectKey(ME, ME), null);
assert.equal(makeDirectKey(ME, ''), null);

const direct = normalizeConversation(
  { id: 'c1', kind: 'direct', participant_one: MEI, participant_two: ME, created_at: '2026-12-23T10:00:00Z', last_message_at: '2026-12-23T11:00:00Z' },
  ME,
  new Map([[MEI, normalizeCarrierProfile({ user_id: MEI, display_name: 'Mei Weng', station_zip: '54601', directory_visible: true })]]),
);
assert.equal(direct.peerId, MEI);
assert.equal(direct.peerName, 'Mei Weng');
assert.equal(otherParticipant(direct, ME), MEI);
assert.equal(isParticipant(direct, ME), true);
assert.equal(isParticipant(direct, DOUG), false);
assert.equal(threadTitle(direct), 'Mei Weng');

// Peer with no readable profile: thread still works, name falls back.
const anonPeer = normalizeConversation(
  { id: 'c2', kind: 'direct', participant_one: ME, participant_two: DOUG, created_at: '2026-12-23T10:00:00Z' },
  ME,
);
assert.equal(anonPeer.peerName, UNKNOWN_PEER_NAME);

const help = normalizeConversation(
  { id: 'c0', kind: 'help', participant_one: ME, participant_two: null, created_at: '2026-12-23T09:00:00Z', last_message_at: '2026-12-23T09:30:00Z' },
  ME,
);
assert.equal(help.peerId, null);
assert.equal(threadTitle(help), HELP_THREAD_TITLE);
assert.equal(otherParticipant(help, ME), null);

// Inbox order: App Help pinned first even when a direct thread is newer.
const sorted = sortThreads([direct, help]);
assert.equal(sorted[0].id, 'c0');
assert.equal(sorted[1].id, 'c1');

/* ---------- Messages ---------- */

assert.deepEqual(validateMessageBody('  hello  '), { ok: true, body: 'hello', reason: null });
assert.equal(validateMessageBody('   ').ok, false);
assert.equal(validateMessageBody('').reason, 'empty');
assert.equal(validateMessageBody('x'.repeat(MESSAGE_BODY_MAX + 1)).reason, 'too_long');
assert.equal(validateMessageBody('x'.repeat(MESSAGE_BODY_MAX)).ok, true);

const M = (id, sender, body, createdAt, readAt = null, conv = 'c1') => normalizeMessage({
  id, conversation_id: conv, sender_id: sender, body, created_at: createdAt, read_at: readAt,
});
const THREAD = [
  M('m1', MEI, 'Morning', '2026-12-23T11:00:00Z'),
  M('m2', ME, 'Morning!', '2026-12-23T11:01:00Z'),
  M('m3', MEI, 'Supervisor is out on the street', '2026-12-23T11:02:00Z', '2026-12-23T11:03:00Z'),
  M('m4', DOUG, 'Wrong thread sender', '2026-12-23T11:04:00Z', null, 'c2'),
];

// Block filtering: Doug's messages never reach my view of any thread.
assert.deepEqual(visibleMessages(THREAD, new Set([DOUG])).map((m) => m.id), ['m1', 'm2', 'm3']);
assert.deepEqual(visibleMessages(THREAD, new Set()).map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);
assert.deepEqual(visibleMessages(THREAD, new Set([MEI])).map((m) => m.id), ['m2', 'm4']);

// Unread: only other carriers' unread messages in THIS conversation.
assert.equal(unreadCount(THREAD, 'c1', ME), 1, 'm1 unread; m2 is mine; m3 already read');
assert.equal(unreadCount(THREAD, 'c2', ME), 1);
assert.equal(unreadCount(THREAD, 'nope', ME), 0);

// Previews: newest message per conversation.
const lastBy = lastMessageByConversation(THREAD);
assert.equal(lastBy.get('c1').id, 'm3');
assert.equal(lastBy.get('c2').id, 'm4');

/* ---------- Blocks & reports ---------- */

let blocks = applyBlock(new Set(), DOUG);
assert.ok(blocks.has(DOUG));
blocks = applyBlock(blocks, MEI);
assert.deepEqual([...blocks].sort(), [DOUG, MEI].sort());
blocks = applyUnblock(blocks, DOUG);
assert.deepEqual([...blocks], [MEI]);
assert.equal(applyBlock(new Set(), '').size, 0, 'empty id never blocks');

assert.equal(validateReportReason('  spam  ').reason, 'spam');
assert.equal(validateReportReason('x'.repeat(1000)).reason.length, 300);
assert.equal(validateReportReason('').ok, true, 'a report may carry no written reason');

/* ---------- Clear App Help thread (service guard rails) ---------- */

assert.equal(await clearHelpThread(null, 'c1'), false, 'no caller, no clear');
assert.equal(await clearHelpThread({ id: ME }, ''), false, 'no thread id, no clear');
assert.equal(await clearHelpThread({ id: ME }, null), false, 'no thread id, no clear');
assert.equal(
  await clearHelpThread({ id: ME }, 'c1'),
  false,
  'no database in this test env, so the clear refuses instead of claiming success'
);

console.log('messaging ok: profiles, directory, threads, messages, blocks, reports, clear-help guards');
