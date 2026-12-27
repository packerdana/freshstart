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
  DEFAULT_GROUP_TITLE,
  DISPLAY_NAME_MAX,
  GROUP_MIN_OTHERS,
  HELP_THREAD_TITLE,
  MESSAGE_BODY_MAX,
  UNKNOWN_PEER_NAME,
  applyBlock,
  applyUnblock,
  filterDirectory,
  groupTitle,
  groupUnreadCount,
  isDirectoryEligible,
  isParticipant,
  lastMessageByConversation,
  makeDirectKey,
  normalizeCarrierProfile,
  normalizeConversation,
  normalizeGroupParticipant,
  normalizeGroupTitle,
  normalizeMessage,
  normalizeStationZip,
  otherParticipant,
  sortThreads,
  threadTitle,
  unreadCount,
  validateGroupSelection,
  validateMessageBody,
  validateReportReason,
  visibleMessages,
} from '../src/utils/messaging.js';
import { clearHelpThread, createGroupConversation, leaveGroupConversation, markGroupConversationRead } from '../src/services/messagingService.js';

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
// Setup-profile shape (name / officeZip) normalizes too. (The
// expected shape gained `hidden: false` with the Hide switch,
// 2026.12.47: a row with no hidden field is simply not hidden.)
assert.deepEqual(
  normalizeCarrierProfile({ id: ME, name: '  Dana   Olson ', officeZip: '54601' }),
  { userId: ME, displayName: 'Dana Olson', stationZip: '54601', directoryVisible: false, hidden: false, updatedAt: null },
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

/* ---------- Group texting (Dana ordered it Dec 23, 2026) ---------- */

// The kind survives normalization as 'group' (it used to coerce
// everything non-help to 'direct'), the optional name rides along,
// and a group has no single peer.
const group = normalizeConversation(
  { id: 'g1', kind: 'group', participant_one: ME, participant_two: null, title: '  Weekend   Crew ', created_at: '2026-12-23T12:00:00Z', last_message_at: '2026-12-23T12:30:00Z' },
  ME,
);
assert.equal(group.kind, 'group');
assert.equal(group.groupName, 'Weekend Crew');
assert.equal(group.peerId, null);
assert.equal(otherParticipant(group, ME), null);
assert.equal(threadTitle(group), 'Weekend Crew');
assert.equal(groupTitle(group), 'Weekend Crew');

// No name of its own: the members' names are the title.
const unnamedGroup = normalizeConversation(
  { id: 'g2', kind: 'group', participant_one: MEI, participant_two: null, title: null, created_at: '2026-12-23T12:00:00Z' },
  ME,
);
unnamedGroup.memberNames = ['Mei Weng', 'Doug Wilson'];
assert.equal(threadTitle(unnamedGroup), 'Mei Weng, Doug Wilson');
// No name and no names yet: the plain fallback.
assert.equal(threadTitle(normalizeConversation(
  { id: 'g3', kind: 'group', participant_one: MEI, participant_two: null, created_at: '2026-12-23T12:00:00Z' },
  ME,
)), DEFAULT_GROUP_TITLE);
assert.equal(normalizeGroupTitle('x'.repeat(100)).length, 60);

// Roster rules: dedupe, drop blanks and myself, need at least
// GROUP_MIN_OTHERS other carriers.
assert.deepEqual(validateGroupSelection([MEI, DOUG], ME), { ok: true, memberIds: [MEI, DOUG], reason: null });
assert.deepEqual(validateGroupSelection([MEI, MEI, '', null], ME).memberIds, [MEI]);
assert.equal(validateGroupSelection([MEI, MEI, '', null], ME).ok, false);
assert.equal(validateGroupSelection([MEI], ME).reason, 'too_few');
assert.equal(validateGroupSelection([ME, MEI, DOUG], ME).ok, true, 'I am never my own group member');
assert.deepEqual(validateGroupSelection([ME, MEI, DOUG], ME).memberIds, [MEI, DOUG]);
assert.equal(validateGroupSelection([], ME).ok, false);
assert.ok(GROUP_MIN_OTHERS >= 2);

// Membership rows normalize from the table shape.
assert.deepEqual(
  normalizeGroupParticipant({ conversation_id: 'g1', user_id: MEI, joined_at: '2026-12-23T12:00:00Z', last_read_at: null, left_at: null }),
  { conversationId: 'g1', userId: MEI, joinedAt: '2026-12-23T12:00:00Z', lastReadAt: null, leftAt: null },
);
assert.equal(normalizeGroupParticipant({ conversation_id: 'g1' }), null);
assert.equal(normalizeGroupParticipant(null), null);

// Group unread runs on MY read marker, not on message read_at:
// a message counts until my lastReadAt passes it, whoever read it
// on their own phone in the meantime.
const GM = (id, sender, createdAt, conv = 'g1') => normalizeMessage({
  id, conversation_id: conv, sender_id: sender, body: 'x', created_at: createdAt, read_at: null,
});
const GROUP_THREAD = [
  GM('gm1', MEI, '2026-12-23T12:00:00Z'),
  GM('gm2', DOUG, '2026-12-23T12:05:00Z'),
  GM('gm3', ME, '2026-12-23T12:06:00Z'),
  GM('gm4', MEI, '2026-12-23T12:10:00Z'),
  GM('gm5', DOUG, '2026-12-23T12:11:00Z', 'g2'),
];
assert.equal(groupUnreadCount(GROUP_THREAD, 'g1', ME, null), 3, 'never opened: every other-carrier message counts, mine never does');
assert.equal(groupUnreadCount(GROUP_THREAD, 'g1', ME, '2026-12-23T12:05:00Z'), 1, 'marker at gm2: only gm4 is newer');
assert.equal(groupUnreadCount(GROUP_THREAD, 'g1', ME, '2026-12-23T12:10:00Z'), 0);
assert.equal(groupUnreadCount(GROUP_THREAD, 'g2', ME, null), 1, 'other conversation counts separately');
assert.equal(groupUnreadCount(GROUP_THREAD, 'g1', MEI, null), 2, 'for Mei: Doug\u2019s and Dana\u2019s messages, not her own');

// Group service guard rails (same total-function contract as the
// rest of the service: no caller / bad roster / no database all
// refuse instead of claiming success).
assert.equal(await createGroupConversation(null, [MEI, DOUG], 'Crew'), null, 'no caller, no group');
assert.equal(await createGroupConversation({ id: ME }, [MEI], 'Crew'), null, 'one other carrier is a direct thread, not a group');
assert.equal(
  await createGroupConversation({ id: ME }, [MEI, DOUG], 'Crew'),
  null,
  'no database in this test env, so creation refuses instead of claiming success'
);
assert.equal(await markGroupConversationRead(null, 'g1'), false);
assert.equal(await markGroupConversationRead({ id: ME }, ''), false);
assert.equal(await markGroupConversationRead({ id: ME }, 'g1'), false, 'no database: refuses');
assert.equal(await leaveGroupConversation(null, 'g1'), false);
assert.equal(await leaveGroupConversation({ id: ME }, 'g1'), false, 'no database: refuses');

/* ---------- Clear App Help thread (service guard rails) ---------- */

assert.equal(await clearHelpThread(null, 'c1'), false, 'no caller, no clear');
assert.equal(await clearHelpThread({ id: ME }, ''), false, 'no thread id, no clear');
assert.equal(await clearHelpThread({ id: ME }, null), false, 'no thread id, no clear');
assert.equal(
  await clearHelpThread({ id: ME }, 'c1'),
  false,
  'no database in this test env, so the clear refuses instead of claiming success'
);

console.log('messaging ok: profiles, directory, threads, messages, blocks, reports, groups, clear-help guards');
