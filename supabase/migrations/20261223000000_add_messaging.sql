/*
  # In-app messaging (TEST BUILD — branch: per-route-model-test)

  Additive only. No existing table, column, or policy is changed.

  Dana approved the build Dec 23, 2026 (board meeting follow-up): an
  App Help thread per carrier, plus a station directory and one-to-one
  carrier texting. Dana's never-touch rules are the security design:

  - Messages are carrier to carrier only. Nothing here is readable by
    or shareable with management; there is no management role, view,
    or policy in this migration.
  - Messaging carries NO route data: a profile is a display name and
    a station ZIP, nothing else. No times, no history, no numbers.
  - The directory is OPT-IN: `directory_visible` defaults false, and
    the directory read only ever returns same-station, opted-in
    carriers (enforced in the SELECT policy below, not just the UI).

  Tables:
  1. `carrier_profiles` — one row per account: display name, station
     (office) ZIP, directory opt-in. Seeded from the setup profile
     (routewise_setup name / officeZip) by the app on first save.
  2. `carrier_blocks` — blocker/blocked pairs. Blocking is enforced
     in the messages policies: a blocked carrier's messages are not
     readable by the blocker and cannot be inserted at all.
  3. `conversations` — kind 'help' (participant_one is the carrier,
     participant_two NULL; exactly one per carrier) or 'direct'
     (the two carriers; one thread per pair, enforced by a unique
     index on the sorted pair).
  4. `messages` — one thread's messages. `read_at` is set by the
     recipient for unread counts.
  5. `message_reports` — a carrier's report on one message. Only the
     reporter can read their own reports here; working the report
     queue is a support (service-role) job, not an in-app one.

  Security:
  - RLS enabled on every new table. A user can only read a
    conversation they are a party to, and only messages inside such
    a conversation (minus senders they blocked).
  - `current_station_zip()` and `has_blocked()` are SECURITY DEFINER
    helpers: the first lets the carrier_profiles SELECT policy
    compare station ZIPs without a self-referencing policy (which
    Postgres rejects as recursive); the second lets conversation and
    message policies enforce blocks in the direction the caller
    cannot see (a block is silent — carrier_blocks itself only ever
    shows a carrier their own blocks).
  - A trigger keeps conversations.last_message_at current on insert.
  - `messages` joins the supabase_realtime publication so an open
    thread can update live; RLS still applies to realtime reads.
*/

-- ---------- 1. Carrier profiles ----------

CREATE TABLE IF NOT EXISTS carrier_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  station_zip text NOT NULL DEFAULT '',
  directory_visible boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Helper: the caller's own station ZIP (RLS-safe). Defined AFTER the
-- table it reads: a SQL-language function body is validated at
-- creation time, so defining it before carrier_profiles exists
-- fails with "relation does not exist" (hit on the first run,
-- Dec 23, 2026; fixed by this ordering).
CREATE OR REPLACE FUNCTION public.current_station_zip()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT station_zip FROM public.carrier_profiles WHERE user_id = auth.uid()
$$;

ALTER TABLE carrier_profiles ENABLE ROW LEVEL SECURITY;

-- Own row always; another carrier's row only when they opted in AND
-- share the caller's station ZIP. This is the directory rule, held
-- at the database, not just in the app.
CREATE POLICY "Users can view own or same-station visible profiles"
  ON carrier_profiles FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      directory_visible = true
      AND station_zip <> ''
      AND station_zip = public.current_station_zip()
    )
  );

CREATE POLICY "Users can create own carrier profile"
  ON carrier_profiles FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can update own carrier profile"
  ON carrier_profiles FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users can delete own carrier profile"
  ON carrier_profiles FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

-- ---------- 2. Blocks (table first: policies below reference it) ----------

CREATE TABLE IF NOT EXISTS carrier_blocks (
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

ALTER TABLE carrier_blocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own blocks"
  ON carrier_blocks FOR SELECT
  TO authenticated
  USING (blocker_id = auth.uid());

CREATE POLICY "Users can create own blocks"
  ON carrier_blocks FOR INSERT
  TO authenticated
  WITH CHECK (blocker_id = auth.uid());

CREATE POLICY "Users can remove own blocks"
  ON carrier_blocks FOR DELETE
  TO authenticated
  USING (blocker_id = auth.uid());

-- Who has blocked ME is never exposed by a policy here on purpose:
-- a block is silent. The directory and message rules below use the
-- helper next, which does not grant the blocked carrier any read of
-- the block itself.

-- Directional block check for use inside other tables' policies.
-- Those policies need to ask "has carrier A blocked carrier B" for
-- pairs where the caller is B; carrier_blocks' own RLS only ever
-- shows a caller their OWN blocks, so a plain subquery inside
-- another table's policy would be blind to the other direction.
-- This SECURITY DEFINER helper answers the yes/no and nothing more:
-- it never returns the block row itself.
CREATE OR REPLACE FUNCTION public.has_blocked(p_blocker uuid, p_blocked uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.carrier_blocks
    WHERE blocker_id = p_blocker AND blocked_id = p_blocked
  )
$$;

-- ---------- 3. Conversations ----------

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('help', 'direct')),
  participant_one uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  participant_two uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  last_message_at timestamptz DEFAULT now(),
  CHECK (kind <> 'help' OR participant_two IS NULL),
  CHECK (kind <> 'direct' OR (participant_two IS NOT NULL AND participant_two <> participant_one))
);

-- Exactly one App Help thread per carrier.
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_one_help_per_carrier
  ON conversations (participant_one)
  WHERE kind = 'help';

-- Exactly one direct thread per pair, whichever carrier started it.
CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_one_direct_per_pair
  ON conversations (LEAST(participant_one, participant_two), GREATEST(participant_one, participant_two))
  WHERE kind = 'direct';

CREATE INDEX IF NOT EXISTS idx_conversations_participant_one
  ON conversations(participant_one, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_participant_two
  ON conversations(participant_two, last_message_at DESC);

ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can view own conversations"
  ON conversations FOR SELECT
  TO authenticated
  USING (auth.uid() IN (participant_one, participant_two));

-- The creator is always participant_one. A direct thread cannot be
-- started with a carrier who has blocked the creator, or one the
-- creator has blocked (a block ends contact in both directions).
CREATE POLICY "Users can create conversations they start"
  ON conversations FOR INSERT
  TO authenticated
  WITH CHECK (
    participant_one = auth.uid()
    AND created_by = auth.uid()
    AND (
      kind = 'help'
      OR NOT (
        public.has_blocked(auth.uid(), participant_two)
        OR public.has_blocked(participant_two, auth.uid())
      )
    )
  );

-- Participants may update (the app bumps last_message_at; the insert
-- trigger below does the same server-side).
CREATE POLICY "Participants can update own conversations"
  ON conversations FOR UPDATE
  TO authenticated
  USING (auth.uid() IN (participant_one, participant_two))
  WITH CHECK (auth.uid() IN (participant_one, participant_two));

-- ---------- 4. Messages ----------

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) > 0 AND char_length(body) <= 2000),
  created_at timestamptz DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages(conversation_id, created_at);

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Read: parties to the conversation only, and a sender the reader
-- has blocked never arrives in the reader's view.
CREATE POLICY "Participants can view messages not from blocked senders"
  ON messages FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND auth.uid() IN (conversations.participant_one, conversations.participant_two)
    )
    AND NOT public.has_blocked(auth.uid(), messages.sender_id)
  );

-- Send: only as yourself, only into your own conversation, and never
-- into a thread whose other party has blocked you.
CREATE POLICY "Participants can send messages unless blocked"
  ON messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND auth.uid() IN (conversations.participant_one, conversations.participant_two)
    )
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

-- Update: the recipient marking messages read (read_at only, by app
-- convention; the policy scopes rows to other senders' messages in
-- the caller's own conversations).
CREATE POLICY "Recipients can mark messages read"
  ON messages FOR UPDATE
  TO authenticated
  USING (
    sender_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND auth.uid() IN (conversations.participant_one, conversations.participant_two)
    )
  )
  WITH CHECK (
    sender_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND auth.uid() IN (conversations.participant_one, conversations.participant_two)
    )
  );

-- Keep the inbox ordering honest: a new message bumps its thread.
CREATE OR REPLACE FUNCTION public.touch_conversation_last_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.conversations
  SET last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_touch_conversation ON messages;
CREATE TRIGGER trg_messages_touch_conversation
  AFTER INSERT ON messages
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_conversation_last_message();

-- Live delivery to an open thread (RLS still applies to subscribers).
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

-- ---------- 5. Reports ----------

CREATE TABLE IF NOT EXISTS message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 300),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_message_reports_conversation
  ON message_reports(conversation_id, created_at);

ALTER TABLE message_reports ENABLE ROW LEVEL SECURITY;

-- Report: only your own report, only on a message in a conversation
-- you are a party to.
CREATE POLICY "Participants can report messages in own conversations"
  ON message_reports FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = message_reports.conversation_id
      AND auth.uid() IN (conversations.participant_one, conversations.participant_two)
    )
    AND EXISTS (
      SELECT 1 FROM messages
      WHERE messages.id = message_reports.message_id
      AND messages.conversation_id = message_reports.conversation_id
    )
  );

CREATE POLICY "Users can view own reports"
  ON message_reports FOR SELECT
  TO authenticated
  USING (reporter_id = auth.uid());
