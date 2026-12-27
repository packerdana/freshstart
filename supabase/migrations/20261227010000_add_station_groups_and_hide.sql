/*
  # Station groups (office directory across ZIPs) + the Hide switch
  (TEST BUILD — branch: per-route-model-test)

  Team proposal station-directory-multi-zip-proposal-2026-12-27.md,
  Dana approved Dec 27, 2026. Checklist item 54.

  Tier 1: one office can span several ZIPs (La Crosse: 54601 +
  54603 + the Onalaska satellite 54650). A curated station_groups
  table says which ZIPs form one office; only Dana and RouteWise
  Support maintain it (no policy grants carriers any write; writes
  are service-role / dashboard only). Carriers still enter ONE
  station ZIP, the side they work out of. The directory and the
  group roster then work on the caller's whole ZIP set.

  Visibility: directory_visible now defaults TRUE (Dana's rule:
  inside your office you are listed by default). The default only
  greets new rows; existing rows keep the answer each carrier
  already saved. An explicit opt-out still stands.

  The Hide switch (Dana's hard requirement, same day): one boolean,
  absolute scope. A hidden carrier is off the office roster, out of
  every search, unreachable by request, and their existing direct
  threads freeze (the message-send policy below refuses sends in a
  direct thread when either party is hidden, so nothing is
  delivered and the app closes the composer with a neutral line).
  Hiding ends the carrier's active group memberships (trigger
  below, the same left_at mechanic as leaving). Contacts and
  history are NOT deleted; unhiding restores them. App Help never
  ran on the directory and is untouched by every rule here.

  APPLICATION: ships with the build, applied to the database
  separately in the dashboard, same as the other messaging
  migrations. Until it is applied the app fails safe: profile reads
  retry without the hidden column, the directory falls back to the
  single-ZIP query, and texting behaves exactly as before.
*/

-- ---------- 1. Station groups (curated by Support) ----------

CREATE TABLE IF NOT EXISTS station_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  zip text NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE (zip)
);

ALTER TABLE station_groups ENABLE ROW LEVEL SECURITY;

-- The group list is not a secret (it names offices, not carriers),
-- so any signed-in carrier may read it; the app uses it to label
-- the office directory. NO insert/update/delete policy exists on
-- purpose: only the service role (Support, dashboard) can change
-- which ZIPs form an office. A carrier cannot create a link.
CREATE POLICY "Authenticated can view station groups"
  ON station_groups FOR SELECT
  TO authenticated
  USING (true);

-- La Crosse: south side 54601, north side 54603, Onalaska
-- satellite 54650. One office, per Dana, Dec 27, 2026.
INSERT INTO station_groups (name, zip) VALUES
  ('La Crosse', '54601'),
  ('La Crosse', '54603'),
  ('La Crosse', '54650')
ON CONFLICT (zip) DO NOTHING;

-- The caller's whole office ZIP set: every ZIP sharing their
-- ZIP's group name, plus always their own ZIP. A ZIP in no group
-- returns just itself, so ungrouped stations behave exactly as
-- the single-ZIP rule did. SECURITY DEFINER like the other
-- messaging helpers, so policies never recurse.
CREATE OR REPLACE FUNCTION public.current_station_zips()
RETURNS SETOF text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.zip FROM public.station_groups g
  WHERE g.name = (
    SELECT s.name FROM public.station_groups s
    WHERE s.zip = public.current_station_zip()
  )
  UNION
  SELECT public.current_station_zip()
$$;

-- ---------- 2. The Hide switch on the profile ----------

ALTER TABLE carrier_profiles
  ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;

-- Listed for your office by default from here on (new rows only;
-- saved answers are not rewritten).
ALTER TABLE carrier_profiles
  ALTER COLUMN directory_visible SET DEFAULT true;

-- Yes/no only, like has_blocked(): policies need to ask about a
-- carrier whose profile row the caller may not read (a hidden
-- carrier's row is exactly that), and the answer never exposes
-- the row itself.
CREATE OR REPLACE FUNCTION public.is_carrier_hidden(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.carrier_profiles
    WHERE user_id = p_user AND hidden = true
  )
$$;

-- For the app's thread view: is the OTHER party of one of MY
-- direct threads hidden? Answers only for a conversation the
-- caller is a party to, and only the yes/no, which is exactly
-- what the frozen composer would tell them anyway. This is what
-- lets the app close the composer with the neutral line instead
-- of letting a send fail unexplained.
CREATE OR REPLACE FUNCTION public.conversation_peer_hidden(p_conversation uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = p_conversation
    AND c.kind = 'direct'
    AND auth.uid() IN (c.participant_one, c.participant_two)
    AND public.is_carrier_hidden(
      CASE WHEN c.participant_one = auth.uid()
           THEN c.participant_two
           ELSE c.participant_one END)
  )
$$;

-- ---------- 3. Directory policy: ZIP set + hidden ----------

DROP POLICY IF EXISTS "Users can view own or same-station visible profiles" ON carrier_profiles;
CREATE POLICY "Users can view own or same-station visible profiles"
  ON carrier_profiles FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      directory_visible = true
      AND hidden = false
      AND station_zip <> ''
      AND station_zip IN (SELECT public.current_station_zips())
    )
  );

-- ---------- 4. Group roster policy: ZIP set + hidden ----------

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
          AND p.hidden = false
          AND p.display_name <> ''
          AND p.station_zip <> ''
          AND p.station_zip IN (SELECT public.current_station_zips())
        )
        AND NOT public.has_blocked(auth.uid(), conversation_participants.user_id)
        AND NOT public.has_blocked(conversation_participants.user_id, auth.uid())
      )
    )
  );

-- ---------- 5. Hiding ends group memberships ----------

-- The same left_at mechanic as leaving a group: the member list
-- simply loses the name, nobody is notified, and there is no way
-- back into that group (v1 has no re-add), exactly as a leave
-- behaves today. Guarded so the function is harmless on a
-- database where the group table somehow is not there.
CREATE OR REPLACE FUNCTION public.end_groups_when_hidden()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.hidden = true AND OLD.hidden = false
     AND to_regclass('public.conversation_participants') IS NOT NULL THEN
    UPDATE public.conversation_participants
    SET left_at = now()
    WHERE user_id = NEW.user_id AND left_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_end_groups_when_hidden ON carrier_profiles;
CREATE TRIGGER trg_profiles_end_groups_when_hidden
  AFTER UPDATE OF hidden ON carrier_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.end_groups_when_hidden();

-- ---------- 6. Direct threads freeze when a party hides ----------

-- The block clauses are unchanged; what is new is the hidden
-- clause: in a direct thread, a send fails while EITHER party is
-- hidden, so nothing is delivered to a hidden carrier and a
-- hidden carrier's own sends pause too (a one-way freeze would
-- let the hidden carrier keep texting into a thread the other
-- side cannot answer, which is not "not be texted by anybody"
-- in any honest reading). Help threads (participant_two NULL)
-- and group threads (membership-gated) are untouched: App Help
-- always stays reachable.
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
    AND NOT EXISTS (
      SELECT 1 FROM conversations
      WHERE conversations.id = messages.conversation_id
      AND conversations.kind = 'direct'
      AND (
        public.is_carrier_hidden(conversations.participant_one)
        OR public.is_carrier_hidden(conversations.participant_two)
      )
    )
  );
