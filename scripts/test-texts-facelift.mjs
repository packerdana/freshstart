import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  THREAD_GROUP_GAP_MS,
  buildThreadBlocks,
  dayDividerLabel,
  inboxWhenLabel,
  initialsForName,
} from '../src/utils/messaging.js';

/**
 * Texts facelift, Concept 1 "Clean Modern" (Dana picked the
 * concept and authorized the build Dec 27, 2026; Design's brief is
 * routewise-team/design/texting-facelift-concepts-2026-12-27.md).
 * Presentation only: the pure display math (initials, day
 * dividers, inbox time labels, message grouping, the read mark)
 * lives in utils/messaging.js and is pinned here; MessagesScreen
 * only styles what it returns. Nothing about sending, storage, or
 * read-state writes changed.
 */

const NOW = new Date(2026, 11, 27, 12, 0, 0); // Sun Dec 27, 2026, noon local
const at = (day, h, min) => new Date(2026, 11, day, h, min, 0);
const msg = (id, senderId, when, readAt = null) => ({
  id,
  conversationId: 'c1',
  senderId,
  body: `message ${id}`,
  createdAt: when.toISOString(),
  readAt: readAt ? readAt.toISOString() : null,
});
const groupsOf = (blocks) => blocks.filter((b) => b.type === 'group');
const daysOf = (blocks) => blocks.filter((b) => b.type === 'day');

/* ---------- Initials ---------- */
assert.equal(initialsForName('Doug Wilson'), 'DW');
assert.equal(initialsForName('Mei'), 'M');
assert.equal(initialsForName('  becky   lotz '), 'BL');
assert.equal(initialsForName('Mary Ann Smith'), 'MS', 'first and last words only');
assert.equal(initialsForName(''), '?');
assert.equal(initialsForName(null), '?');
assert.equal(initialsForName(undefined), '?');

/* ---------- Day divider + inbox labels ---------- */
assert.equal(dayDividerLabel(at(27, 7, 0).toISOString(), NOW), 'Today');
assert.equal(dayDividerLabel(at(26, 23, 30).toISOString(), NOW), 'Yesterday');
assert.equal(dayDividerLabel(at(24, 9, 0).toISOString(), NOW), 'Thu, Dec 24');
assert.equal(dayDividerLabel('not a date', NOW), '');

assert.match(inboxWhenLabel(at(27, 7, 12).toISOString(), NOW), /^\d{1,2}:\d{2}\s[AP]M$/);
assert.equal(inboxWhenLabel(at(26, 18, 45).toISOString(), NOW), 'Yesterday');
assert.equal(inboxWhenLabel(at(24, 9, 0).toISOString(), NOW), 'Dec 24');
assert.equal(inboxWhenLabel(null, NOW), '');

/* ---------- Grouping ---------- */
assert.deepEqual(buildThreadBlocks([], { myUserId: 'me' }), [], 'no messages, no blocks');

{
  // One message: one divider (Today), one group, stamp is its time.
  const blocks = buildThreadBlocks([msg('1', 'them', at(27, 7, 12))], { myUserId: 'me', now: NOW });
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'day');
  assert.equal(blocks[0].label, 'Today');
  assert.equal(blocks[1].type, 'group');
  assert.equal(blocks[1].messages.length, 1);
  assert.equal(blocks[1].stampAt, at(27, 7, 12).toISOString());
  assert.equal(blocks[1].readAt, null);
}

{
  // The mockup's morning: two back to back from Doug share one
  // group and one stamp (the second message's time); my two share
  // another; Doug again starts a third.
  const blocks = buildThreadBlocks([
    msg('1', 'doug', at(27, 7, 5)),
    msg('2', 'doug', at(27, 7, 12)),
    msg('3', 'me', at(27, 7, 18)),
    msg('4', 'me', at(27, 7, 20)),
    msg('5', 'doug', at(27, 10, 12)),
  ], { myUserId: 'me', now: NOW });
  assert.equal(daysOf(blocks).length, 1);
  const groups = groupsOf(blocks);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((g) => g.messages.length), [2, 2, 1]);
  assert.deepEqual(groups.map((g) => g.mine), [false, true, false]);
  assert.equal(groups[0].stampAt, at(27, 7, 12).toISOString());
  assert.equal(groups[1].stampAt, at(27, 7, 20).toISOString());
}

{
  // The gap rule: exactly one quiet hour still groups; past it
  // starts a new group from the same sender.
  const t0 = at(27, 7, 0);
  const exact = new Date(t0.getTime() + THREAD_GROUP_GAP_MS);
  const past = new Date(t0.getTime() + THREAD_GROUP_GAP_MS + 1000);
  assert.equal(groupsOf(buildThreadBlocks(
    [msg('1', 'them', t0), msg('2', 'them', exact)], { myUserId: 'me', now: NOW })).length, 1);
  assert.equal(groupsOf(buildThreadBlocks(
    [msg('1', 'them', t0), msg('2', 'them', past)], { myUserId: 'me', now: NOW })).length, 2);
}

{
  // A new day always breaks the group and earns its own divider,
  // even for the same sender half an hour later across midnight.
  const blocks = buildThreadBlocks([
    msg('1', 'them', at(26, 23, 45)),
    msg('2', 'them', at(27, 0, 15)),
  ], { myUserId: 'me', now: NOW });
  assert.deepEqual(daysOf(blocks).map((d) => d.label), ['Yesterday', 'Today']);
  assert.equal(groupsOf(blocks).length, 2);
}

/* ---------- The read mark ---------- */
{
  // Direct thread, my last message read: the mark rides the last
  // group with the read time.
  const readAt = at(27, 10, 14);
  const blocks = buildThreadBlocks([
    msg('1', 'them', at(27, 10, 12)),
    msg('2', 'me', at(27, 10, 13), readAt),
  ], { myUserId: 'me', now: NOW });
  const groups = groupsOf(blocks);
  assert.equal(groups[groups.length - 1].readAt, readAt.toISOString());
}

{
  // Sent but not read yet: no mark.
  const blocks = buildThreadBlocks([
    msg('1', 'me', at(27, 10, 13)),
  ], { myUserId: 'me', now: NOW });
  assert.equal(groupsOf(blocks)[0].readAt, null);
}

{
  // They replied after my read message: the mark is gone, because
  // the last group is theirs now (the iMessage rule the mockup
  // follows).
  const blocks = buildThreadBlocks([
    msg('1', 'me', at(27, 10, 13), at(27, 10, 14)),
    msg('2', 'them', at(27, 10, 20)),
  ], { myUserId: 'me', now: NOW });
  assert.ok(groupsOf(blocks).every((g) => g.readAt === null));
}

{
  // Group threads never carry the mark: read state there is per
  // member, so a message's read_at cannot say who read it.
  const blocks = buildThreadBlocks([
    msg('1', 'me', at(27, 10, 13), at(27, 10, 14)),
  ], { myUserId: 'me', isGroup: true, now: NOW });
  assert.equal(groupsOf(blocks)[0].readAt, null);
}

/* ---------- Wiring: the screen uses the new pieces ---------- */
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const screen = read('../src/components/screens/MessagesScreen.jsx');
  assert.ok(screen.includes("from '../shared/InitialsAvatar'"), 'screen renders the shared avatar');
  assert.ok(screen.includes('buildThreadBlocks'), 'screen renders grouped blocks');
  assert.ok(screen.includes('border-l-[#1e3a5f]'), 'App Help row carries the navy edge');
  assert.ok(screen.includes('>Support</span>'), 'App Help row carries the Support tag');
  assert.ok(screen.includes('ArrowUp'), 'composer send is the round up-arrow button');
  assert.ok(screen.includes('rounded-full'), 'composer field is a pill');
  assert.ok(screen.includes('DictationButton'), 'dictation button untouched beside the composer');
  assert.ok(!screen.includes('text-blue-100'), 'the in-bubble timestamp styling is gone');
  const avatar = read('../src/components/shared/InitialsAvatar.jsx');
  assert.ok(avatar.includes('initialsForName'), 'avatar draws initials from the shared helper');
  const whatsNew = read('../src/whatsNew.js');
  assert.ok(whatsNew.includes("id: '2026.12.32'"), 'the facelift has its What\u2019s New entry');
}

console.log('texts-facelift ok');
