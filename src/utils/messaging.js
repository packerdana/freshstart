// In-app messaging (board meeting Dec 23, 2026; Dana approved the
// build the same day): an App Help thread per carrier plus station
// directory and one-to-one carrier texting.
//
// Dana's never-touch rules shape everything here:
// - Messages are carrier to carrier only. Nothing in messaging is
//   visible to, or shareable with, management, ever.
// - Messaging never exposes a carrier's times, history, or numbers.
//   A profile is a display name and a station ZIP, nothing else.
// - The directory is OPT-IN. Default is not visible. A carrier shows
//   up only at their own station, only after they turn it on.
//
// This module is the pure, dependency-free half (normalizing, directory
// filtering, block filtering, thread helpers) so it can be unit-tested
// in Node. Storage lives in services/messagingService.js; the database
// half (with row-level security) is migration
// 20261223000000_add_messaging.sql.

export const MESSAGE_BODY_MAX = 2000;
export const DISPLAY_NAME_MAX = 40;
export const REPORT_REASON_MAX = 300;

export const HELP_THREAD_TITLE = 'App Help';
export const UNKNOWN_PEER_NAME = 'A carrier at your station';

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
 * Returns null without a user id. directoryVisible defaults to FALSE:
 * nobody is listed until they opt in themselves.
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
// has a name, a station ZIP, and the carrier's own opt-in.
export function isDirectoryEligible(profile) {
  return !!(profile && profile.directoryVisible && profile.displayName && profile.stationZip);
}

/* ---------- Directory ---------- */

/**
 * The station directory as one carrier sees it: other carriers at the
 * SAME station ZIP who opted in, minus anyone blocked in either
 * direction (you do not see carriers you blocked, and a carrier who
 * blocked you does not see you — and you do not see them, so a block
 * can never be probed from the directory). Sorted by display name.
 *
 * blockedIds: ids this carrier blocked. blockedByIds: ids that
 * blocked this carrier. Both are plain iterables of user ids.
 */
export function filterDirectory(profiles, { myUserId, myStationZip, blockedIds, blockedByIds } = {}) {
  const zip = normalizeStationZip(myStationZip);
  if (!zip || !myUserId) return [];
  const blocked = new Set(blockedIds || []);
  const blockedBy = new Set(blockedByIds || []);
  return normalizeCarrierProfiles(profiles)
    .filter((p) =>
      p.userId !== myUserId &&
      p.directoryVisible &&
      p.displayName &&
      p.stationZip === zip &&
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
  if (!conversation || conversation.kind === 'help') return null;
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
export function normalizeConversation(raw, myUserId, profilesById) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id != null ? String(raw.id) : '';
  if (!id) return null;
  const kind = raw.kind === 'help' ? 'help' : 'direct';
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

export function threadTitle(conversation) {
  if (!conversation) return '';
  return conversation.kind === 'help' ? HELP_THREAD_TITLE : (conversation.peerName || UNKNOWN_PEER_NAME);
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
