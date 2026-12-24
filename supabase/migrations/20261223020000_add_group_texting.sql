/*
  # Group texting (TEST BUILD — branch: per-route-model-test)

  Dana ordered group texting Dec 23, 2026, the same day station
  texting shipped: one message to several carriers in the same
  thread. Additive in spirit, but group threads need two things the
  one-to-one design cannot give them, so this migration widens two
  checks and replaces the messaging policies with member-aware
  versions of the same rules:

  1. `conversations.kind` gains 'group', and conversations gain a
     nullable `title` (the optional group name set at creation).
     A group conversation keeps participant_one = the creator and
     participant_two NULL; the real membership lives in the new
     table below.
  2. `conversation_participants` — one row per member: joined_at,
     last_read_at (THIS member's read marker), left_at (set when
     the member leaves). Per-user read state is the point: the
     direct-thread rule (read_at on each message) cannot work when
     three carriers read the same message at different times, so a
     group message is unread for a member until that member's
     last_read_at passes it. Direct and help threads keep the old
     rule untouched.

  Membership rule, held at the database the same way the directory
  rule is: the creator of a group can only add carriers who appear
  in their station directory (opted in, same station ZIP, has a
  display name, not blocked in either direction). That check is in
  the conversation_participants INSERT policy below. v1 limits, by
  design: no admin roles, nobody can add or remove another member
  after creation, and a member who leaves cannot be re-added (they
  set their own left_at; there is no un-leave).

  Security:
  - RLS on the new table. Group messages are readable by active
    members only: `is_conversation_party()` is the one helper every
    policy now asks, and for kind 'group' it means an active
    membership row (participant_one/two do NOT count for a group,
    so a creator who leaves is really out). Both helpers are
    SECURITY DEFINER so policies never recurse into each other.
  - Blocks keep working inside groups the same way they work in
    direct threads: a blocked sender's messages never arrive in
    the blocker's view (messages SELECT policy), and the group
    creator cannot add a carrier blocked in either direction.
  - App Help is untouched: kind 'help' still means participant_one
    is the carrier, participant_two NULL, one thread per carrier,
    and the clear-thread delete policy still matches help only.

  APPLICATION: this migration ships with the build but is applied
  to the database separately, the same as
  20261223000000_add_messaging.sql was. Until it is applied, the
  app fails safe: group creation is refused by the old kind check,
  the participants reads come back empty, and one-to-one texting
  and App Help work exactly as before.
*/

-- ---------- 1. Conversations: kind 'group' + optional title ----------

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_kind_check;
ALTER TABLE conversations
  ADD CONSTRAINT conversations_kind_check
  CHECK (kind IN ('help', 'direct', 'group'));

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_title_length;
ALTER TABLE conversations
  ADD CONSTRAINT conversations_title_length
  CHECK (title IS NULL OR char_length(title) <= 60);

-- ---------- 2. Group membership ----------

CREATE TABLE IF NOT EXISTS conversation_participants (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at timestamptz DEFAULT now(),
  last_read_at timestamptz,
  left_at timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_conversation_participants_user
  ON conversation_participants(user_id, conversation_id);

-- Active membership in one group conversation. SECURITY DEFINER:
-- policies on conversations, messages, and this table all ask it,
-- and a plain subquery would recurse through this table's own RLS.
CREATE OR REPLACE FUNCTION public.is_group_member(p_conversation uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE conversation_id = p_conversation
    AND user_id = p_user
    AND left_at IS NULL
  )
$$;

-- The one party check every messaging policy uses. Direct and help
-- threads: the two participant columns, exactly as before. Group
-- threads: an active membership row, and nothing else (a creator
-- who left their own group is out, participant_one or not).
CREATE OR REPLACE FUNCTION public.is_conversation_party(p_conversation uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = p_conversation
    AND (
      (c.kind <> 'group' AND p_user IN (c.participant_one, c.participant_two))
      OR (c.kind = 'group' AND EXISTS (
        SELECT 1 FROM public.conversation_participants cp
        WHERE cp.conversation_id = c.id
        AND cp.user_id = p_user
        AND cp.left_at IS NULL
      ))
    )
  )
$$;

ALTER TABLE conversation_participants ENABLE ROW LEVEL SECURITY;

-- Read: my own row, plus the member list of a group I belong to
-- (a thread needs the names, and membership is not a secret inside
-- the group).
CREATE POLICY "Members can view group membership"
  ON conversation_participants FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_group_member(conversation_id, auth.uid())
  );

-- Add: only the group's creator adds members, and only at the
-- start (the app inserts the whole roster in one go right after
-- creating the conversation). The creator adds themselves freely;
-- anyone else must be in the creator's station directory: opted
-- in, named, same station ZIP, and not blocked in either
-- direction. The carrier_profiles subquery runs under the
-- creator's own RLS, which only ever exposes own + same-station
-- opted-in profiles, so the directory rule is the same one the
-- directory screen enforces.
CREATE POLICY "Group creators can add directory members"
  ON conversation_participants FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = conversation_participants.conversation_id
      AND c.kind = 'group'
      AND c.created_by = auth.uid()
    )
    AND (
      user_id = auth.uid()
      OR (
        EXISTS (
          SELECT 1 FROM public.carrier_profiles p
          WHERE p.user_id = conversation_participants.user_id
          AND p.directory_visible = true
          AND p.display_name <> ''
          AND p.station_zip <> ''
          AND p.station_zip = public.current_station_zip()
        )
        AND NOT public.has_blocked(auth.uid(), conversation_participants.user_id)
        AND NOT public.has_blocked(conversation_participants.user_id, auth.uid())
      )
    )
  );

-- Update: my own row only. That is the whole v1 write surface for
-- membership: marking the group read (last_read_at) and leaving
-- (left_at). Nobody can touch another member's row, so nobody can
-- remove or mute anyone else.
CREATE POLICY "Members can update own membership row"
  ON conversation_participants FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- No DELETE policy on purpose: leaving is left_at, not a delete.

-- ---------- 3. Conversations policies, member-aware ----------

DROP POLICY IF EXISTS "Participants can view own conversations" ON conversations;
CREATE POLICY "Participants can view own conversations"
  ON conversations FOR SELECT
  TO authenticated
  USING (
    (kind <> 'group' AND auth.uid() IN (participant_one, participant_two))
    OR (kind = 'group' AND public.is_group_member(id, auth.uid()))
  );

-- The creator is always participant_one. A group starts with
-- participant_two NULL; its roster lands in
-- conversation_participants under the policy above. The direct
-- block rule is unchanged.
DROP POLICY IF EXISTS "Users can create conversations they start" ON conversations;
CREATE POLICY "Users can create conversations they start"
  ON conversations FOR INSERT
  TO authenticated
  WITH CHECK (
    participant_one = auth.uid()
    AND created_by = auth.uid()
    AND (
      kind IN ('help', 'group')
      OR NOT (
        public.has_blocked(auth.uid(), participant_two)
        OR public.has_blocked(participant_two, auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "Participants can update own conversations" ON conversations;
CREATE POLICY "Participants can update own conversations"
  ON conversations FOR UPDATE
  TO authenticated
  USING (public.is_conversation_party(id, auth.uid()))
  WITH CHECK (public.is_conversation_party(id, auth.uid()));

-- ---------- 4. Messages policies, member-aware ----------

-- Read: parties (or active group members) only, minus senders the
-- reader has blocked. Same rule as before, one helper wider.
DROP POLICY IF EXISTS "Participants can view messages not from blocked senders" ON messages;
CREATE POLICY "Participants can view messages not from blocked senders"
  ON messages FOR SELECT
  TO authenticated
  USING (
    public.is_conversation_party(messages.conversation_id, auth.uid())
    AND NOT public.has_blocked(auth.uid(), messages.sender_id)
  );

-- Send: only as yourself, only into a conversation you belong to,
-- and (the direct-thread rule, kept as written) never into a
-- thread whose other party has blocked you. In a group that last
-- clause reads against participant_one, the creator: a creator
-- who blocked a member keeps that member from posting, which is
-- the same silent end of contact a block means everywhere else.
DROP POLICY IF EXISTS "Participants can send messages unless blocked" ON messages;
CREATE POLICY "Participants can send messages unless blocked"
  ON messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_conversation_party(messages.conversation_id, auth.uid())
    AND NOT EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND public.has_blocked(
        CASE WHEN conversations.participant_one = auth.uid()
             THEN conversations.participant_two
             ELSE conversations.participant_one END,
        auth.uid())
    )
  );

-- Update: the recipient marking messages read. Direct and help
-- threads use this; group threads mark their own membership row
-- instead and never touch a message's read_at (it is not theirs
-- to set for the other readers).
DROP POLICY IF EXISTS "Recipients can mark messages read" ON messages;
CREATE POLICY "Recipients can mark messages read"
  ON messages FOR UPDATE
  TO authenticated
  USING (
    sender_id <> auth.uid()
    AND public.is_conversation_party(messages.conversation_id, auth.uid())
  )
  WITH CHECK (
    sender_id <> auth.uid()
    AND public.is_conversation_party(messages.conversation_id, auth.uid())
  );

-- ---------- 5. Reports: group members can report too ----------

DROP POLICY IF EXISTS "Participants can report messages in own conversations" ON message_reports;
CREATE POLICY "Participants can report messages in own conversations"
  ON message_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND public.is_conversation_party(message_reports.conversation_id, auth.uid())
    AND EXISTS (
      SELECT 1 FROM messages
      WHERE messages.id = message_reports.message_id
      AND messages.conversation_id = message_reports.conversation_id
    )
  );
