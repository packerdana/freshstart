/*
  # Fix group creation (Dec 26, 2026)

  Dana's first real group test (Dec 26, 2026, Doug + Mei, station
  54601) failed with "That group did not start." Reproduced from the
  server side with throwaway accounts: help and direct conversation
  inserts pass, kind 'group' is refused (42501), and even with the
  conversation created by the service role, the roster insert is
  refused and the creator cannot SELECT his own new group.

  Root causes, all in the live policies left by the Dec 24 dashboard
  application of 20261223020000_add_group_texting.sql:

  1. The live conversations INSERT policy is not the group-aware
     version in that file: it rejects kind 'group' outright.
  2. The conversations SELECT policy IS the member-aware version,
     so a brand-new group is invisible to its own creator until a
     membership row exists. That breaks two things: the app's
     insert-then-read-back (PostgREST only returns rows the SELECT
     policy can see), and the participants INSERT policy below.
  3. The participants INSERT policy checks "is this my group" with
     a raw EXISTS on conversations, which runs under the caller's
     RLS, hits cause 2, and refuses every roster row, including the
     creator's own.

  Fixes:
  1. Replace the conversations INSERT policy with the group-aware
     version the group migration intended.
  2. Widen the group branch of the conversations SELECT policy to
     also let the group's creator see the conversation row.
     Tradeoff, accepted: a creator who later leaves can still see
     the conversation's metadata row at the database level. Message
     reads stay member-gated through is_conversation_party, and
     the app only lists groups with an active membership row, so
     a left group still never appears in the inbox.
  3. Add is_group_creator(), a SECURITY DEFINER helper in the same
     style as is_group_member(), and point the participants INSERT
     policy at it instead of the raw EXISTS. The directory and
     block checks are unchanged.

  Apply in the Supabase dashboard SQL editor (project
  tkmvirdyshxlegzmhrse), same as the other messaging migrations.
  After applying, re-run the authenticated reproduction: create a
  group as one test account with two same-station directory members,
  send a message, read it back as a member.
*/

-- ---------- 1. Conversations INSERT: group-aware ----------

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

-- ---------- 2. Conversations SELECT: creator can see own group ----------

DROP POLICY IF EXISTS "Participants can view own conversations" ON conversations;
CREATE POLICY "Participants can view own conversations"
  ON conversations FOR SELECT
  TO authenticated
  USING (
    (kind <> 'group' AND auth.uid() IN (participant_one, participant_two))
    OR (kind = 'group' AND (public.is_group_member(id, auth.uid()) OR created_by = auth.uid()))
  );

-- ---------- 3. Roster INSERT: creator check via definer helper ----------

CREATE OR REPLACE FUNCTION public.is_group_creator(p_conversation uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = p_conversation
    AND c.kind = 'group'
    AND c.created_by = p_user
  )
$$;

DROP POLICY IF EXISTS "Group creators can add directory members" ON conversation_participants;
CREATE POLICY "Group creators can add directory members"
  ON conversation_participants FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_group_creator(conversation_participants.conversation_id, auth.uid())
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
