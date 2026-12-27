import {
  filterDirectory,
  groupUnreadCount,
  lastMessageByConversation,
  normalizeCarrierProfile,
  normalizeCarrierProfiles,
  normalizeConversation,
  normalizeConversations,
  normalizeGroupParticipants,
  normalizeGroupTitle,
  normalizeMessage,
  normalizeMessages,
  sortThreads,
  threadTitle,
  unreadCount,
  validateGroupSelection,
  validateMessageBody,
  validateReportReason,
  visibleMessages,
} from '../utils/messaging.js';
import { loadSetupProfile, saveSetupProfile } from '../utils/setupProfile.js';

/**
 * In-app messaging (board meeting Dec 23, 2026; Dana approved the
 * build the same day).
 *
 * Two halves, in build order:
 * 1. App Help — one support thread per carrier, tied to their
 *    account. RouteWise Support works that inbox from outside the app and may
 *    answer app help questions directly (Dana's standing
 *    authorization); feature suggestions get passed up to Dana.
 * 2. Station texting — a directory of carriers across the whole
 *    OFFICE, and one-to-one threads between them. The directory was
 *    an opt-in, single-station list when it shipped Dec 23, 2026;
 *    tier 1 (Dec 27, 2026) made it office-wide and listed by
 *    default: an office can span several ZIPs and the curated
 *    station_groups table says which ones form an office. The Hide
 *    switch (same build) is the absolute way out: a hidden carrier
 *    is in no directory, their group memberships end, and their
 *    direct threads freeze for both sides. App Help never ran on
 *    the directory and is untouched by all of it. The database half
 *    is migration 20261227010000_add_station_groups_and_hide.sql;
 *    until it is applied every read here fails safe to the old
 *    single-ZIP behavior (profile reads retry without the hidden
 *    column, the directory falls back to the carrier's own ZIP).
 *
 * Storage: the tables from migration 20261223000000_add_messaging.sql
 * (carrier_profiles, carrier_blocks, conversations, messages,
 * message_reports), all behind row-level security: a carrier can
 * only read conversations they are a party to, and the directory
 * rule (same office, listed, not hidden) is enforced by policy, not
 * just here. The profile also mirrors into the setup profile
 * (routewise_setup name / officeZip / directoryVisible / hidden),
 * the same account home the rest of setup uses.
 *
 * Group texting (Dana ordered it Dec 23, 2026) rides on migration
 * 20261223020000_add_group_texting.sql: kind 'group' conversations,
 * membership in conversation_participants, and per-member read
 * state (last_read_at on my membership row) instead of read_at on
 * messages. Until that migration is applied every group read here
 * fails soft (no groups in the inbox, creation refused) and
 * one-to-one texting and App Help work exactly as before; the
 * conversation selects below retry without the group `title`
 * column so a missing column can never take the whole inbox down.
 *
 * Every function is total: on any failure (including a database that
 * has not been migrated yet) reads return empty/null and writes
 * return a failure marker, so the Messages screen can say
 * "messaging is not available yet" instead of crashing. Nothing here
 * ever touches route data: messaging has no access to times,
 * history, or numbers, by design.
 */

async function getSupabase() {
  // Lazy import: pure helpers around this module are unit-tested in
  // Node, where the app's extensionless supabase import does not
  // resolve (same reason setupProfile.js imports lazily).
  const { supabase } = await import('../lib/supabase');
  return supabase;
}

const PROFILE_COLUMNS = 'user_id, display_name, station_zip, directory_visible, hidden, updated_at';
const LEGACY_PROFILE_COLUMNS = 'user_id, display_name, station_zip, directory_visible, updated_at';

/**
 * Run one carrier_profiles read, retrying without the hidden column
 * when the full select fails: before migration
 * 20261227010000_add_station_groups_and_hide.sql is applied the
 * column does not exist, and a missing column must never take
 * messaging down (the conversations title-column pattern). build
 * receives the column list and returns the query to await. On a
 * legacy row the normalizer reads hidden as false, which is the
 * truth for every carrier until the migration lands.
 */
async function selectProfileRows(build) {
  const full = await build(PROFILE_COLUMNS);
  if (!full.error) return full;
  return build(LEGACY_PROFILE_COLUMNS);
}

/* ---------- Profile ---------- */

/**
 * My messaging profile. The carrier_profiles row is the truth when
 * it exists; until a carrier saves one, the setup profile's name /
 * officeZip / directoryVisible / hidden stand in.
 */
export async function getMyCarrierProfile(user) {
  if (!user?.id) return null;
  const fallback = () => {
    const setup = loadSetupProfile(user);
    return normalizeCarrierProfile({
      userId: user.id,
      displayName: setup?.name || '',
      stationZip: setup?.officeZip || '',
      directoryVisible: setup?.directoryVisible ?? false,
      hidden: setup?.hidden ?? false,
    });
  };
  try {
    const supabase = await getSupabase();
    if (!supabase) return fallback();
    const { data, error } = await selectProfileRows((cols) => supabase
      .from('carrier_profiles')
      .select(cols)
      .eq('user_id', user.id)
      .maybeSingle());
    if (error || !data) return fallback();
    return normalizeCarrierProfile(data) || fallback();
  } catch {
    return fallback();
  }
}

/**
 * Save my messaging profile: upsert the carrier_profiles row, and
 * mirror name / officeZip / directoryVisible / hidden back into the
 * setup profile so setup and Settings never disagree. Returns the
 * saved profile, or null when the database write failed (the setup
 * mirror is still attempted, so the answer is not lost). Before the
 * Hide migration is applied the upsert retries without the hidden
 * column (and reads back without it), so saving still works and
 * only the hide answer waits for the migration.
 */
export async function saveMyCarrierProfile(user, { displayName, stationZip, directoryVisible, hidden }) {
  if (!user?.id) return null;
  const profile = normalizeCarrierProfile({
    userId: user.id,
    displayName,
    stationZip,
    directoryVisible: !!directoryVisible,
    hidden: !!hidden,
  });
  try {
    const setup = loadSetupProfile(user) || {};
    await saveSetupProfile({
      ...setup,
      name: profile.displayName || setup.name || '',
      officeZip: profile.stationZip || setup.officeZip || '',
      directoryVisible: profile.directoryVisible,
      hidden: profile.hidden,
    }, user.id);
  } catch {}
  try {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const row = {
      user_id: profile.userId,
      display_name: profile.displayName,
      station_zip: profile.stationZip,
      directory_visible: profile.directoryVisible,
      updated_at: new Date().toISOString(),
    };
    let res = await supabase
      .from('carrier_profiles')
      .upsert({ ...row, hidden: profile.hidden }, { onConflict: 'user_id' })
      .select(PROFILE_COLUMNS)
      .single();
    if (res.error) {
      res = await supabase
        .from('carrier_profiles')
        .upsert(row, { onConflict: 'user_id' })
        .select(LEGACY_PROFILE_COLUMNS)
        .single();
    }
    if (res.error || !res.data) return null;
    return normalizeCarrierProfile(res.data);
  } catch {
    return null;
  }
}

/* ---------- Blocks ---------- */

/** Ids I have blocked (a Set of user ids). */
export async function listMyBlockedIds(user) {
  if (!user?.id) return new Set();
  try {
    const supabase = await getSupabase();
    if (!supabase) return new Set();
    const { data, error } = await supabase
      .from('carrier_blocks')
      .select('blocked_id')
      .eq('blocker_id', user.id);
    if (error || !data) return new Set();
    return new Set(data.map((r) => String(r.blocked_id)));
  } catch {
    return new Set();
  }
}

/**
 * Ids that have blocked me. The database deliberately exposes NO
 * policy for reading other carriers' blocks (a block is silent), so
 * this always returns an empty set in the app: the directory filter
 * accepts the parameter so the rule is complete in one place, and
 * the database policies enforce the hidden direction server-side
 * (a carrier who blocked me simply cannot be sent messages by me —
 * their sends to me are what stop, and my sends fail at the policy).
 */
export async function listBlockedByIds(_user) {
  return new Set();
}

export async function blockCarrier(user, otherUserId) {
  if (!user?.id || !otherUserId || otherUserId === user.id) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('carrier_blocks')
      .upsert({ blocker_id: user.id, blocked_id: otherUserId }, { onConflict: 'blocker_id,blocked_id' });
    return !error;
  } catch {
    return false;
  }
}

export async function unblockCarrier(user, otherUserId) {
  if (!user?.id || !otherUserId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('carrier_blocks')
      .delete()
      .eq('blocker_id', user.id)
      .eq('blocked_id', otherUserId);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Profiles for a set of user ids, as far as RLS lets me read them
 * (own row, plus same-station opted-in carriers). Used to put names
 * on conversation peers and on the blocked list; a carrier whose
 * profile is not readable simply has no entry here.
 */
export async function getProfilesByIds(user, ids) {
  if (!user?.id) return new Map();
  try {
    const supabase = await getSupabase();
    if (!supabase) return new Map();
    return await fetchProfilesById(supabase, ids);
  } catch {
    return new Map();
  }
}

/* ---------- Directory ---------- */

/**
 * My office's ZIP set, from the curated station_groups table: every
 * ZIP that shares my ZIP's group name, plus always my own ZIP. Any
 * failure (the table is not there yet, my ZIP is in no group, the
 * read errors) falls back to my ZIP alone, which is exactly the
 * pre-tier-1 behavior and exactly how an ungrouped station behaves.
 */
async function listMyOfficeZips(supabase, myStationZip) {
  const fallback = myStationZip ? [myStationZip] : [];
  try {
    const { data, error } = await supabase.from('station_groups').select('name, zip');
    if (error || !data) return fallback;
    const mine = data.find((r) => r.zip === myStationZip);
    if (!mine) return fallback;
    const zips = [...new Set(data.filter((r) => r.name === mine.name).map((r) => String(r.zip)))];
    if (!zips.includes(myStationZip)) zips.push(myStationZip);
    return zips;
  } catch {
    return fallback;
  }
}

/**
 * The office directory for this carrier: listed carriers at any ZIP
 * in my office, not me, not hidden, not blocked in either direction.
 * RLS already restricts the rows this query can return to own +
 * same-office visible and not hidden; the pure filter applies the
 * full rule again on whatever came back.
 */
export async function listStationDirectory(user, myProfile) {
  if (!user?.id || !myProfile?.stationZip) return [];
  try {
    const supabase = await getSupabase();
    if (!supabase) return [];
    const officeZips = await listMyOfficeZips(supabase, myProfile.stationZip);
    const { data, error } = await selectProfileRows((cols) => supabase
      .from('carrier_profiles')
      .select(cols)
      .eq('directory_visible', true)
      .in('station_zip', officeZips));
    if (error || !data) return [];
    const [blockedIds, blockedByIds] = await Promise.all([
      listMyBlockedIds(user),
      listBlockedByIds(user),
    ]);
    return filterDirectory(normalizeCarrierProfiles(data), {
      myUserId: user.id,
      myStationZip: myProfile.stationZip,
      myStationZips: officeZips,
      blockedIds,
      blockedByIds,
    });
  } catch {
    return [];
  }
}

/**
 * Is the other party of one of my direct threads hidden right now?
 * The conversation_peer_hidden helper answers yes/no only, and only
 * for a conversation I am a party to, which is exactly what the
 * frozen composer in the thread view needs. False on any error:
 * before the Hide migration is applied the function does not exist,
 * and no thread freezes.
 */
export async function getDirectPeerHidden(user, conversationId) {
  if (!user?.id || !conversationId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { data, error } = await supabase.rpc('conversation_peer_hidden', { p_conversation: conversationId });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/* ---------- Conversations & messages ---------- */

async function fetchProfilesById(supabase, ids) {
  const out = new Map();
  const wanted = [...new Set((ids || []).filter(Boolean))];
  if (!supabase || wanted.length === 0) return out;
  try {
    const { data, error } = await selectProfileRows((cols) => supabase
      .from('carrier_profiles')
      .select(cols)
      .in('user_id', wanted));
    if (error || !data) return out;
    for (const p of normalizeCarrierProfiles(data)) out.set(p.userId, p);
  } catch {}
  return out;
}

const CONVERSATION_COLUMNS = 'id, kind, participant_one, participant_two, title, created_at, last_message_at';
const LEGACY_CONVERSATION_COLUMNS = 'id, kind, participant_one, participant_two, created_at, last_message_at';
const PARTICIPANT_COLUMNS = 'conversation_id, user_id, joined_at, last_read_at, left_at';

/**
 * My rows in conversation_participants, by conversation id. Empty
 * on any failure: before the group migration is applied the table
 * does not exist, and the inbox must work without it.
 */
async function fetchMyParticipantRows(supabase, userId) {
  const byConversation = new Map();
  try {
    const { data, error } = await supabase
      .from('conversation_participants')
      .select(PARTICIPANT_COLUMNS)
      .eq('user_id', userId);
    if (error || !data) return byConversation;
    for (const p of normalizeGroupParticipants(data)) byConversation.set(p.conversationId, p);
  } catch {}
  return byConversation;
}

/** Every membership row for a set of group conversations. */
async function fetchParticipantsForConversations(supabase, conversationIds) {
  const byConversation = new Map();
  const wanted = [...new Set((conversationIds || []).filter(Boolean))];
  if (wanted.length === 0) return byConversation;
  try {
    const { data, error } = await supabase
      .from('conversation_participants')
      .select(PARTICIPANT_COLUMNS)
      .in('conversation_id', wanted);
    if (error || !data) return byConversation;
    for (const p of normalizeGroupParticipants(data)) {
      if (!byConversation.has(p.conversationId)) byConversation.set(p.conversationId, []);
      byConversation.get(p.conversationId).push(p);
    }
  } catch {}
  return byConversation;
}

/**
 * My inbox: my conversations (App Help first after sorting), each
 * with its peer's display name, last message preview, and my unread
 * count. Group threads carry their member names and my own read
 * marker, and their unread count runs on that marker. Blocked
 * senders' messages are excluded from previews and unread counts
 * by the same rule the thread view applies.
 */
export async function listInbox(user) {
  if (!user?.id) return { available: false, threads: [] };
  try {
    const supabase = await getSupabase();
    if (!supabase) return { available: false, threads: [] };

    // Groups I actively belong to (a group I left is gone for me,
    // even when I created it: membership, not participant_one, is
    // what makes a group mine).
    const myRows = await fetchMyParticipantRows(supabase, user.id);
    const myGroupIds = [...myRows.values()].filter((p) => !p.leftAt).map((p) => p.conversationId);
    const orFilter =
      `participant_one.eq.${user.id},participant_two.eq.${user.id}` +
      (myGroupIds.length > 0 ? `,id.in.(${myGroupIds.join(',')})` : '');
    let convRows = null;
    {
      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_COLUMNS)
        .or(orFilter)
        .order('last_message_at', { ascending: false });
      if (!error) {
        convRows = data;
      } else {
        // Pre-group-migration database: the title column is not
        // there yet. Retry without it so messaging as a whole
        // keeps working until the migration is applied.
        const retry = await supabase
          .from('conversations')
          .select(LEGACY_CONVERSATION_COLUMNS)
          .or(orFilter)
          .order('last_message_at', { ascending: false });
        if (retry.error) return { available: false, threads: [] };
        convRows = retry.data;
      }
    }

    const groupIds = (convRows || []).filter((r) => r.kind === 'group').map((r) => r.id);
    const membersByConversation = await fetchParticipantsForConversations(supabase, groupIds);

    const blockedIds = await listMyBlockedIds(user);
    const peerIds = (convRows || []).map((r) =>
      r.participant_one === user.id ? r.participant_two : r.participant_one);
    const memberIds = [];
    for (const rows of membersByConversation.values()) {
      for (const p of rows) if (!p.leftAt) memberIds.push(p.userId);
    }
    const profilesById = await fetchProfilesById(supabase, [...peerIds, ...memberIds]);

    let conversations = normalizeConversations(convRows, user.id, profilesById);
    conversations = conversations.filter((c) => {
      if (c.kind !== 'group') return true;
      // A group is mine only through an active membership row.
      const mine = myRows.get(c.id);
      return !!mine && !mine.leftAt;
    });
    for (const c of conversations) {
      if (c.kind !== 'group') continue;
      const members = (membersByConversation.get(c.id) || []).filter((p) => !p.leftAt);
      c.members = members.map((p) => ({
        userId: p.userId,
        displayName: profilesById.get(p.userId)?.displayName || '',
      }));
      c.memberNames = c.members
        .filter((m) => m.userId !== user.id && m.displayName)
        .map((m) => m.displayName);
      c.myLastReadAt = myRows.get(c.id)?.lastReadAt || null;
    }

    let messages = [];
    if (conversations.length > 0) {
      const { data: msgRows } = await supabase
        .from('messages')
        .select('id, conversation_id, sender_id, body, created_at, read_at')
        .in('conversation_id', conversations.map((c) => c.id))
        .order('created_at', { ascending: false })
        .limit(500);
      messages = visibleMessages(normalizeMessages(msgRows), blockedIds);
    }
    const lastBy = lastMessageByConversation(messages);
    const threads = sortThreads(conversations).map((c) => ({
      ...c,
      title: threadTitle(c),
      lastMessage: lastBy.get(c.id) || null,
      unread: c.kind === 'group'
        ? groupUnreadCount(messages, c.id, user.id, c.myLastReadAt)
        : unreadCount(messages, c.id, user.id),
    }));
    return { available: true, threads };
  } catch {
    return { available: false, threads: [] };
  }
}

/** My App Help thread, created on first use. Null when unavailable. */
export async function getOrCreateHelpConversation(user) {
  if (!user?.id) return null;
  try {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data: existing } = await supabase
      .from('conversations')
      .select('id, kind, participant_one, participant_two, created_at, last_message_at')
      .eq('kind', 'help')
      .eq('participant_one', user.id)
      .maybeSingle();
    if (existing) return normalizeConversation(existing, user.id);
    const { data, error } = await supabase
      .from('conversations')
      .insert({ kind: 'help', participant_one: user.id, participant_two: null, created_by: user.id })
      .select('id, kind, participant_one, participant_two, created_at, last_message_at')
      .single();
    if (error || !data) {
      // Lost a create race (unique index): read the winner back.
      const { data: retry } = await supabase
        .from('conversations')
        .select('id, kind, participant_one, participant_two, created_at, last_message_at')
        .eq('kind', 'help')
        .eq('participant_one', user.id)
        .maybeSingle();
      return retry ? normalizeConversation(retry, user.id) : null;
    }
    return normalizeConversation(data, user.id);
  } catch {
    return null;
  }
}

/** The direct thread with one carrier, created on first use. */
export async function getOrCreateDirectConversation(user, peerId) {
  if (!user?.id || !peerId || peerId === user.id) return null;
  try {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const findExisting = async () => {
      const { data } = await supabase
        .from('conversations')
        .select('id, kind, participant_one, participant_two, created_at, last_message_at')
        .eq('kind', 'direct')
        .or(
          `and(participant_one.eq.${user.id},participant_two.eq.${peerId}),` +
          `and(participant_one.eq.${peerId},participant_two.eq.${user.id})`
        )
        .maybeSingle();
      return data;
    };
    const existing = await findExisting();
    if (existing) return normalizeConversation(existing, user.id);
    const { data, error } = await supabase
      .from('conversations')
      .insert({ kind: 'direct', participant_one: user.id, participant_two: peerId, created_by: user.id })
      .select('id, kind, participant_one, participant_two, created_at, last_message_at')
      .single();
    if (error || !data) {
      const retry = await findExisting();
      return retry ? normalizeConversation(retry, user.id) : null;
    }
    return normalizeConversation(data, user.id);
  } catch {
    return null;
  }
}

/**
 * Start a group thread with two or more carriers from my station
 * directory. The roster lands in conversation_participants in one
 * insert right after the conversation; the database policy only
 * lets the creator add carriers who are in their directory (opted
 * in, same station, named, not blocked either way), so a roster
 * the directory would not show cannot be forced in from here
 * either. My own membership row starts read-up-to-now; everyone
 * else's starts empty, so the first messages count as unread for
 * them. Returns the conversation, or null on any failure (before
 * the group migration is applied the kind check refuses the
 * insert, and this returns null like every other failure here).
 */
export async function createGroupConversation(user, memberIds, title) {
  const check = validateGroupSelection(memberIds, user?.id);
  if (!user?.id || !check.ok) return null;
  const groupName = normalizeGroupTitle(title);
  try {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('conversations')
      .insert({
        kind: 'group',
        participant_one: user.id,
        participant_two: null,
        created_by: user.id,
        title: groupName || null,
      })
      .select(CONVERSATION_COLUMNS)
      .single();
    if (error || !data) {
      // Lost the title column race (migration not applied yet):
      // retry without it. The kind check will still refuse on a
      // pre-group database, which is the honest failure.
      const retry = await supabase
        .from('conversations')
        .insert({
          kind: 'group',
          participant_one: user.id,
          participant_two: null,
          created_by: user.id,
        })
        .select(LEGACY_CONVERSATION_COLUMNS)
        .single();
      if (retry.error || !retry.data) return null;
      return finishGroupCreate(supabase, user, retry.data, check.memberIds);
    }
    return finishGroupCreate(supabase, user, data, check.memberIds);
  } catch {
    return null;
  }
}

async function finishGroupCreate(supabase, user, convRow, memberIds) {
  const now = new Date().toISOString();
  const rows = [user.id, ...memberIds].map((uid) => ({
    conversation_id: convRow.id,
    user_id: uid,
    last_read_at: uid === user.id ? now : null,
  }));
  const { error } = await supabase.from('conversation_participants').insert(rows);
  if (error) return null;
  return normalizeConversation(convRow, user.id);
}

/**
 * Mark a group thread read for me: move MY membership row's
 * last_read_at to now. Group messages themselves are never
 * touched (their read_at belongs to no one reader).
 */
export async function markGroupConversationRead(user, conversationId) {
  if (!user?.id || !conversationId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('conversation_participants')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .is('left_at', null);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Leave a group: set left_at on my membership row. The thread
 * leaves my inbox, its messages stop being readable by me, and
 * v1 has no way back in (nobody can add members after creation,
 * not even the creator). Other members are not notified by the
 * app; the member list simply loses my name.
 */
export async function leaveGroupConversation(user, conversationId) {
  if (!user?.id || !conversationId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('conversation_participants')
      .update({ left_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id)
      .is('left_at', null);
    return !error;
  } catch {
    return false;
  }
}

/** One thread's messages, oldest first, minus blocked senders. */
export async function listMessages(user, conversationId) {
  if (!user?.id || !conversationId) return [];
  try {
    const supabase = await getSupabase();
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('messages')
      .select('id, conversation_id, sender_id, body, created_at, read_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(500);
    if (error || !data) return [];
    const blockedIds = await listMyBlockedIds(user);
    return visibleMessages(normalizeMessages(data), blockedIds);
  } catch {
    return [];
  }
}

/** Send a message. Returns the stored message, or null on failure. */
export async function sendMessage(user, conversationId, body) {
  const check = validateMessageBody(body);
  if (!user?.id || !conversationId || !check.ok) return null;
  try {
    const supabase = await getSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('messages')
      .insert({ conversation_id: conversationId, sender_id: user.id, body: check.body })
      .select('id, conversation_id, sender_id, body, created_at, read_at')
      .single();
    if (error || !data) return null;
    return normalizeMessage(data);
  } catch {
    return null;
  }
}

/** Mark everything the other party sent in this thread as read. */
export async function markConversationRead(user, conversationId) {
  if (!user?.id || !conversationId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .neq('sender_id', user.id)
      .is('read_at', null);
    return !error;
  } catch {
    return false;
  }
}

/**
 * Clear my App Help thread: delete every message in it, mine and
 * RouteWise Support's alike (Design recommendation, Dana approved
 * Dec 23, 2026: a carrier who pastes something personal into their
 * help thread can remove it without deleting their account). The
 * conversation row stays, empty and ready for the next question.
 *
 * Help threads only, and only my own: the conversation is read
 * back and checked (kind 'help', participant_one is me) before
 * anything is deleted, and the database delete policy from
 * migration 20261223010000_clear_help_thread.sql enforces the
 * same rule server-side. Direct threads can never be cleared
 * through here. Returns true only when the delete went through;
 * until that migration is applied the delete is refused and this
 * returns false, so the screen can say so instead of pretending.
 */
export async function clearHelpThread(user, conversationId) {
  if (!user?.id || !conversationId) return false;
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { data: conv, error: convError } = await supabase
      .from('conversations')
      .select('id, kind, participant_one')
      .eq('id', conversationId)
      .maybeSingle();
    if (convError || !conv || conv.kind !== 'help' || conv.participant_one !== user.id) {
      return false;
    }
    const { error } = await supabase
      .from('messages')
      .delete()
      .eq('conversation_id', conversationId);
    return !error;
  } catch {
    return false;
  }
}

/** Report one message. The report is mine alone to read back. */
export async function reportMessage(user, message, reason) {
  if (!user?.id || !message?.id || !message?.conversationId) return false;
  const check = validateReportReason(reason);
  try {
    const supabase = await getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from('message_reports')
      .insert({
        message_id: message.id,
        conversation_id: message.conversationId,
        reporter_id: user.id,
        reason: check.reason,
      });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Live delivery for an open thread: calls onMessage with each new
 * normalized message inserted into the conversation. Realtime reads
 * still pass through RLS. Returns an unsubscribe function; safe to
 * call on a database without the publication (it simply never
 * fires, and the screen's refresh-on-open covers the gap).
 */
/**
 * Live delivery for the app-wide new-message alert: calls onMessage
 * with each new normalized message inserted into ANY conversation.
 * There is deliberately no conversation filter on the channel:
 * realtime passes through the same RLS as a select, so a carrier
 * only ever receives inserts for conversations they are a party to
 * (their direct threads, their group threads, and their own App
 * Help thread, where RouteWise Support's replies arrive as the
 * other party). The
 * caller still re-checks every event against a fresh inbox read
 * before announcing anything, so a stray event can never surface a
 * message the inbox would not show. Returns an unsubscribe
 * function; safe on a database without the publication (it simply
 * never fires, and refresh-on-open covers the gap).
 */
export async function subscribeToAllMessages(onMessage) {
  try {
    const supabase = await getSupabase();
    if (!supabase) return () => {};
    const channel = supabase
      .channel('messages:inbox-alerts')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const msg = normalizeMessage(payload?.new);
          if (msg) onMessage(msg);
        }
      )
      .subscribe();
    return () => {
      try { supabase.removeChannel(channel); } catch {}
    };
  } catch {
    return () => {};
  }
}

export async function subscribeToConversation(conversationId, onMessage) {
  try {
    const supabase = await getSupabase();
    if (!supabase || !conversationId) return () => {};
    const channel = supabase
      .channel(`messages:${conversationId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const msg = normalizeMessage(payload?.new);
          if (msg) onMessage(msg);
        }
      )
      .subscribe();
    return () => {
      try { supabase.removeChannel(channel); } catch {}
    };
  } catch {
    return () => {};
  }
}
