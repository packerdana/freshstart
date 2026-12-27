// In-app messaging (board meeting Dec 23, 2026; Dana approved the
// build the same day): an App Help thread per carrier plus station
// directory and one-to-one carrier texting.
//
// Dana's never-touch rules shape everything here:
// - Messages are carrier to carrier only. Nothing in messaging is
//   visible to, or shareable with, management, ever.
// - Messaging never exposes a carrier's times, history, or numbers.
//   A profile is a display name and a station ZIP, nothing else.
// - The directory covers the carrier's whole OFFICE (tier 1, Dec 27,
//   2026): an office can span several ZIPs, and the curated
//   station_groups table says which ZIPs form one office. Inside the
//   office a carrier is listed by default; an explicit opt-out still
//   stands. The Hide switch is the absolute way out: a hidden carrier
//   is in no directory, and their direct threads freeze. The database
//   half is migration 20261227010000_add_station_groups_and_hide.sql.
//
// Group texting (Dana ordered it Dec 23, 2026, the same day) adds
// kind 'group': several carriers in one thread, membership in
// conversation_participants, and per-member read state (lastReadAt
// on the membership row) instead of read_at on each message. The
// database half is migration 20261223020000_add_group_texting.sql.
//
// This module is the pure, dependency-free half (normalizing, directory
// filtering, block filtering, thread helpers) so it can be unit-tested
// in Node. Storage lives in services/messagingService.js; the database
// half (with row-level security) is migration
// 20261223000000_add_messaging.sql.

export const MESSAGE_BODY_MAX = 2000;
export const DISPLAY_NAME_MAX = 40;
export const REPORT_REASON_MAX = 300;
export const GROUP_TITLE_MAX = 60;
// A group needs at least this many OTHER carriers besides the
// creator; a group of two people total is just a direct thread.
export const GROUP_MIN_OTHERS = 2;

export const HELP_THREAD_TITLE = 'App Help';
export const UNKNOWN_PEER_NAME = 'A carrier at your station';
export const DEFAULT_GROUP_TITLE = 'Group text';

/* ---------- Profiles ---------- */

// A station ZIP is the 5-digit office ZIP from setup. Anything else
// (a station name, a 9-digit ZIP+4) normalizes down to its first five
// digits when it starts with five digits, else to empty.
export function normalizeStationZip(v) {
  const digits = String(v ?? '').replace(/\D/g, '');
  return digits.length >= 5 ? digits.slice(0, 5) : '';
}

export function normalizeDisplayName(v) {
  return String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, DISPLAY_NAME_MAX);
}

/**
 * Normalize one carrier profile, wherever it came from (the
 * carrier_profiles table, the setup profile's name/officeZip, a form).
 * Returns null without a user id. directoryVisible defaults to FALSE
 * here on purpose: a missing field on a fetched row must never read
 * as listed. The listed-by-default rule for new carriers lives at
 * creation (the database default and the setup blank), not in this
 * normalizer. hidden defaults to FALSE: a row from before the Hide
 * switch existed is simply not hidden.
 */
export function normalizeCarrierProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const userId = raw.userId ?? raw.user_id ?? raw.id ?? null;
  if (!userId) return null;
  return {
    userId: String(userId),
    displayName: normalizeDisplayName(raw.displayName ?? raw.display_name ?? raw.name ?? ''),
    stationZip: normalizeStationZip(raw.stationZip ?? raw.station_zip ?? raw.officeZip ?? ''),
    directoryVisible: !!(raw.directoryVisible ?? raw.directory_visible ?? false),
    hidden: !!(raw.hidden ?? raw.is_hidden ?? false),
    updatedAt: raw.updatedAt ?? raw.updated_at ?? null,
  };
}

export function normalizeCarrierProfiles(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const p = normalizeCarrierProfile(raw);
    if (!p || seen.has(p.userId)) continue;
    seen.add(p.userId);
    out.push(p);
  }
  return out;
}

// A profile can be listed (and can browse the directory) only when it
// has a name, a station ZIP, and is listed, and the carrier has not
// hidden: Hide beats every other answer, always.
export function isDirectoryEligible(profile) {
  return !!(profile && profile.directoryVisible && !profile.hidden && profile.displayName && profile.stationZip);
}

/* ---------- Directory ---------- */

/**
 * The office directory as one carrier sees it: other listed carriers
 * at any ZIP in the carrier's office, minus hidden carriers (Hide is
 * absolute: they are in no roster, ever), minus anyone blocked in
 * either direction (you do not see carriers you blocked, and a
 * carrier who blocked you does not see you — and you do not see them,
 * so a block can never be probed from the directory). Sorted by
 * display name.
 *
 * myStationZips: the office ZIP set (from station_groups). When it
 * is absent, myStationZip alone forms a set of one, which is both
 * the pre-tier-1 behavior and exactly how an ungrouped ZIP behaves.
 * blockedIds: ids this carrier blocked. blockedByIds: ids that
 * blocked this carrier. Both are plain iterables of user ids.
 */
export function filterDirectory(profiles, { myUserId, myStationZip, myStationZips, blockedIds, blockedByIds } = {}) {
  const zipSet = new Set();
  for (const z of myStationZips || []) {
    const n = normalizeStationZip(z);
    if (n) zipSet.add(n);
  }
  const single = normalizeStationZip(myStationZip);
  if (single) zipSet.add(single);
  if (zipSet.size === 0 || !myUserId) return [];
  const blocked = new Set(blockedIds || []);
  const blockedBy = new Set(blockedByIds || []);
  return normalizeCarrierProfiles(profiles)
    .filter((p) =>
      p.userId !== myUserId &&
      p.directoryVisible &&
      !p.hidden &&
      p.displayName &&
      zipSet.has(p.stationZip) &&
      !blocked.has(p.userId) &&
      !blockedBy.has(p.userId))
    .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.userId.localeCompare(b.userId));
}

/* ---------- Conversations ---------- */

// The stable key for a one-to-one conversation between two carriers:
// the two ids sorted, so A->B and B->A land on the same thread.
export function makeDirectKey(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y || x === y) return null;
  return x < y ? `${x}:${y}` : `${y}:${x}`;
}

export function otherParticipant(conversation, myUserId) {
  if (!conversation || conversation.kind !== 'direct') return null;
  if (conversation.participantOne === myUserId) return conversation.participantTwo;
  if (conversation.participantTwo === myUserId) return conversation.participantOne;
  return null;
}

export function isParticipant(conversation, userId) {
  if (!conversation || !userId) return false;
  return conversation.participantOne === userId || conversation.participantTwo === userId;
}

/**
 * Normalize one conversation row. profilesById (optional Map or plain
 * object of normalized profiles) resolves the peer's display name for
 * direct threads; a peer who never set a name, or opted out after the
 * thread started, reads as UNKNOWN_PEER_NAME — the thread still works.
 */
export function normalizeGroupTitle(v) {
  return String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, GROUP_TITLE_MAX);
}

export function normalizeConversation(raw, myUserId, profilesById) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id != null ? String(raw.id) : '';
  if (!id) return null;
  const kind = raw.kind === 'help' ? 'help' : raw.kind === 'group' ? 'group' : 'direct';
  const participantOne = raw.participantOne ?? raw.participant_one ?? null;
  const participantTwo = raw.participantTwo ?? raw.participant_two ?? null;
  const conv = {
    id,
    kind,
    participantOne: participantOne ? String(participantOne) : null,
    participantTwo: participantTwo ? String(participantTwo) : null,
    createdAt: raw.createdAt ?? raw.created_at ?? null,
    lastMessageAt: raw.lastMessageAt ?? raw.last_message_at ?? raw.createdAt ?? raw.created_at ?? null,
    peerId: null,
    peerName: kind === 'help' ? HELP_THREAD_TITLE : UNKNOWN_PEER_NAME,
    // Group threads: the optional name set at creation, and the
    // OTHER members' display names (the service attaches them from
    // conversation_participants + profiles; the title falls back to
    // those names when the group has no name of its own).
    groupName: kind === 'group' ? normalizeGroupTitle(raw.title ?? raw.groupName ?? raw.group_name ?? '') : '',
    memberNames: Array.isArray(raw.memberNames)
      ? raw.memberNames.map((n) => normalizeDisplayName(n)).filter(Boolean)
      : [],
  };
  if (kind === 'direct' && myUserId) {
    conv.peerId = otherParticipant(conv, myUserId);
    const peer = conv.peerId ? lookupProfile(profilesById, conv.peerId) : null;
    if (peer && peer.displayName) conv.peerName = peer.displayName;
  }
  return conv;
}

function lookupProfile(profilesById, userId) {
  if (!profilesById || !userId) return null;
  if (typeof profilesById.get === 'function') return profilesById.get(userId) || null;
  return profilesById[userId] || null;
}

export function normalizeConversations(list, myUserId, profilesById) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const c = normalizeConversation(raw, myUserId, profilesById);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

// Inbox order: App Help pinned first, then most recent activity.
export function sortThreads(conversations) {
  return [...(conversations || [])].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'help' ? -1 : 1;
    const ta = Date.parse(a.lastMessageAt || a.createdAt || '') || 0;
    const tb = Date.parse(b.lastMessageAt || b.createdAt || '') || 0;
    return tb - ta;
  });
}

// A group reads by its own name when it has one, else by the
// members' names, else plainly as a group text.
export function groupTitle(conversation) {
  if (conversation?.groupName) return conversation.groupName;
  const names = (conversation?.memberNames || []).filter(Boolean);
  if (names.length) return names.join(', ');
  return DEFAULT_GROUP_TITLE;
}

export function threadTitle(conversation) {
  if (!conversation) return '';
  if (conversation.kind === 'help') return HELP_THREAD_TITLE;
  if (conversation.kind === 'group') return groupTitle(conversation);
  return conversation.peerName || UNKNOWN_PEER_NAME;
}

/* ---------- Messages ---------- */

export function validateMessageBody(body) {
  const text = String(body ?? '').trim();
  if (!text) return { ok: false, body: '', reason: 'empty' };
  if (text.length > MESSAGE_BODY_MAX) return { ok: false, body: text, reason: 'too_long' };
  return { ok: true, body: text, reason: null };
}

export function normalizeMessage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id != null ? String(raw.id) : '';
  const conversationId = raw.conversationId ?? raw.conversation_id ?? null;
  const senderId = raw.senderId ?? raw.sender_id ?? null;
  const body = String(raw.body ?? '');
  if (!id || !conversationId || !senderId || !body) return null;
  return {
    id,
    conversationId: String(conversationId),
    senderId: String(senderId),
    body,
    createdAt: raw.createdAt ?? raw.created_at ?? null,
    readAt: raw.readAt ?? raw.read_at ?? null,
  };
}

export function normalizeMessages(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const m = normalizeMessage(raw);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out.sort((a, b) => (Date.parse(a.createdAt || '') || 0) - (Date.parse(b.createdAt || '') || 0));
}

// What a carrier actually sees in a thread: messages from carriers
// they blocked never arrive in their view. (The database enforces
// this too; this is the same rule applied to whatever was fetched.)
export function visibleMessages(messages, blockedIds) {
  const blocked = new Set(blockedIds || []);
  return (messages || []).filter((m) => !blocked.has(m.senderId));
}

// Unread = somebody else's messages in this conversation that I have
// not marked read yet. My own messages never count.
export function unreadCount(messages, conversationId, myUserId) {
  let n = 0;
  for (const m of messages || []) {
    if (m.conversationId === conversationId && m.senderId !== myUserId && !m.readAt) n++;
  }
  return n;
}

// The newest message per conversation, for inbox previews.
export function lastMessageByConversation(messages) {
  const out = new Map();
  for (const m of messages || []) {
    const cur = out.get(m.conversationId);
    if (!cur || (Date.parse(m.createdAt || '') || 0) >= (Date.parse(cur.createdAt || '') || 0)) {
      out.set(m.conversationId, m);
    }
  }
  return out;
}

/* ---------- Thread display (Texts facelift, Concept 1 "Clean Modern") ---------- */

// Dana asked for Texts to look modern (Dec 27, 2026) and picked
// Design's Concept 1, Clean Modern: soft bubbles, initials avatars,
// timestamps out of the bubbles, messages grouped by sender, a day
// divider, and a read mark under your last message. The pure display
// math lives here so it can be unit-tested; MessagesScreen.jsx only
// styles what these helpers hand it. Nothing here changes what is
// stored or sent, only how a thread is drawn.

// Up to two initials: the first letters of the first and last words
// of a display name. One word gives one letter; no usable name
// gives '?', in the same spirit as UNKNOWN_PEER_NAME.
export function initialsForName(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

// A pause longer than this between two messages from the same
// carrier starts a new group (and earns the new group its own time
// stamp). Back to back messages inside the gap share one stamp.
export const THREAD_GROUP_GAP_MS = 60 * 60 * 1000;

function localDayKey(iso) {
  const d = new Date(iso || '');
  if (isNaN(d)) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

// The pill at the top of a day in a thread: Today, Yesterday, or
// the date itself ("Sat, Dec 26").
export function dayDividerLabel(iso, now = new Date()) {
  const d = new Date(iso || '');
  if (isNaN(d)) return '';
  if (localDayKey(iso) === localDayKey(now.toISOString())) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (localDayKey(iso) === localDayKey(yesterday.toISOString())) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// The time at the right of an inbox row: the time today, the word
// Yesterday, or the date for anything older.
export function inboxWhenLabel(iso, now = new Date()) {
  const d = new Date(iso || '');
  if (isNaN(d)) return '';
  if (localDayKey(iso) === localDayKey(now.toISOString())) {
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (localDayKey(iso) === localDayKey(yesterday.toISOString())) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Lay a thread's messages out for the Clean Modern view: a day
 * divider before the first group of each day, then groups of
 * consecutive messages from one sender (a sender change, a new
 * day, or a gap past THREAD_GROUP_GAP_MS starts a new group). Each
 * group carries stampAt, the time of its last message, which the
 * screen prints as a quiet stamp under the group.
 *
 * The read mark: in a one-reader thread (direct or App Help), when
 * the LAST group is mine and its last message has been read, that
 * group carries readAt and the screen prints "Read ..." under it.
 * Group threads never carry a read mark here: their read state is
 * per member (lastReadAt on each membership row), so no single
 * read_at on a message could say who read it.
 *
 * Expects messages oldest first, the order listMessages returns.
 */
export function buildThreadBlocks(messages, { myUserId, isGroup = false, now = new Date() } = {}) {
  const blocks = [];
  let lastDay = null;
  let group = null;
  const flush = () => { if (group) { blocks.push(group); group = null; } };
  for (const m of messages || []) {
    const day = localDayKey(m.createdAt);
    const ts = Date.parse(m.createdAt || '') || 0;
    const continues = !!group && day === lastDay && group.senderId === m.senderId &&
      ts - group.lastTs <= THREAD_GROUP_GAP_MS;
    if (!continues) {
      flush();
      if (day !== lastDay) {
        blocks.push({ type: 'day', key: `day-${day || m.id}`, label: dayDividerLabel(m.createdAt, now) });
        lastDay = day;
      }
      group = {
        type: 'group',
        key: `grp-${m.id}`,
        senderId: m.senderId,
        mine: m.senderId === myUserId,
        messages: [],
        stampAt: m.createdAt,
        lastTs: ts,
        readAt: null,
      };
    }
    group.messages.push(m);
    group.stampAt = m.createdAt;
    group.lastTs = ts;
  }
  flush();
  if (!isGroup) {
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (b.type !== 'group') continue;
      if (b.mine) {
        const last = b.messages[b.messages.length - 1];
        if (last && last.readAt) b.readAt = last.readAt;
      }
      break;
    }
  }
  return blocks;
}

/* ---------- Group membership (Dana ordered group texting Dec 23, 2026) ---------- */

/**
 * Normalize one conversation_participants row. lastReadAt is the
 * member's own read marker (null = never opened the thread);
 * leftAt set means the member left and the thread is gone for them.
 */
export function normalizeGroupParticipant(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const conversationId = raw.conversationId ?? raw.conversation_id ?? null;
  const userId = raw.userId ?? raw.user_id ?? null;
  if (!conversationId || !userId) return null;
  return {
    conversationId: String(conversationId),
    userId: String(userId),
    joinedAt: raw.joinedAt ?? raw.joined_at ?? null,
    lastReadAt: raw.lastReadAt ?? raw.last_read_at ?? null,
    leftAt: raw.leftAt ?? raw.left_at ?? null,
  };
}

export function normalizeGroupParticipants(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const p = normalizeGroupParticipant(raw);
    if (!p) continue;
    const key = `${p.conversationId}:${p.userId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

/**
 * The roster a carrier picked for a new group, cleaned up: no
 * blanks, no duplicates, never themselves (the creator is added
 * separately). A group needs at least GROUP_MIN_OTHERS other
 * carriers; fewer than that is a direct thread wearing a costume.
 */
export function validateGroupSelection(memberIds, myUserId) {
  const seen = new Set();
  const ids = [];
  for (const raw of memberIds || []) {
    const id = raw ? String(raw) : '';
    if (!id || id === myUserId || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length < GROUP_MIN_OTHERS) {
    return { ok: false, memberIds: ids, reason: 'too_few' };
  }
  return { ok: true, memberIds: ids, reason: null };
}

/**
 * Group unread, per member: other carriers' messages in this
 * conversation newer than MY lastReadAt. There is no read_at on a
 * group message that could mean anything (three readers, three
 * answers), so the membership row carries the marker instead.
 * A null marker means I have never opened the thread, so every
 * message from somebody else is unread. My own messages never
 * count, the same rule as everywhere else.
 */
export function groupUnreadCount(messages, conversationId, myUserId, myLastReadAt) {
  const readTs = Date.parse(myLastReadAt || '') || 0;
  let n = 0;
  for (const m of messages || []) {
    if (m.conversationId !== conversationId || m.senderId === myUserId) continue;
    const ts = Date.parse(m.createdAt || '') || 0;
    if (ts > readTs) n++;
  }
  return n;
}

/* ---------- Blocks & reports ---------- */

// A block is mutual invisibility in practice: the blocked carrier's
// messages stop arriving, they leave the blocker's directory, and
// (enforced in the database policy) they cannot send into the thread.
export function applyBlock(blockedIds, userId) {
  const next = new Set(blockedIds || []);
  if (userId) next.add(String(userId));
  return next;
}

export function applyUnblock(blockedIds, userId) {
  const next = new Set(blockedIds || []);
  next.delete(String(userId));
  return next;
}

export function validateReportReason(reason) {
  const text = String(reason ?? '').trim().slice(0, REPORT_REASON_MAX);
  return { ok: true, reason: text };
}
