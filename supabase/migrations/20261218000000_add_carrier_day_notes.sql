/*
  # Private carrier day notes (TEST BUILD — branch: per-route-model-test)

  Additive only. No existing table, column, or policy is changed.

  Dana, Dec 18, 2026: a carrier building a case (supervisor harassment,
  an angry customer, a safety problem) needs notes written while it is
  fresh, kept on that day in History. route_history.notes cannot do this:
  one field per day, it rides along in history exports, and a day has no
  row at all until it is finalized. So notes get their own table.

  - Many notes per day, each with its own created_at. A trigger preserves
    user_id and created_at on edit and stamps updated_at, so an edited
    note still shows when it was first written.
  - route_id is nullable and ON DELETE SET NULL: deleting a route must
    never delete a carrier's notes. route_label keeps the route name the
    note was written under.
  - RLS enabled, owner-only (auth.uid() = user_id) for select / insert /
    update / delete. Insert/update also require that a route_id, when
    given, belongs to the same user. No anon access.

  IMPORTANT before real carriers rely on this: RLS does not stop the
  Supabase service-role key. The exposed service-role key rotation
  (Phase 2, deferred by Dana) should be done before harassment notes
  are stored here for real.
*/

CREATE TABLE IF NOT EXISTS carrier_day_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL DEFAULT auth.uid(),
  route_id uuid REFERENCES routes(id) ON DELETE SET NULL,
  route_label text,
  date date NOT NULL,
  tag text NOT NULL DEFAULT 'other'
    CHECK (tag IN ('supervisor', 'customer', 'safety', 'route', 'other')),
  who text,
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  witnesses text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_carrier_day_notes_user_date
  ON carrier_day_notes(user_id, date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_carrier_day_notes_user_tag
  ON carrier_day_notes(user_id, tag, date DESC);

-- Contemporaneous integrity: an edit can never move when a note was
-- first written, or whose note it is.
CREATE OR REPLACE FUNCTION carrier_day_notes_preserve_created()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.user_id := OLD.user_id;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_carrier_day_notes_preserve_created ON carrier_day_notes;
CREATE TRIGGER trg_carrier_day_notes_preserve_created
  BEFORE UPDATE ON carrier_day_notes
  FOR EACH ROW EXECUTE FUNCTION carrier_day_notes_preserve_created();

ALTER TABLE carrier_day_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own day notes" ON carrier_day_notes;
CREATE POLICY "Users can view own day notes"
  ON carrier_day_notes FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can create own day notes" ON carrier_day_notes;
CREATE POLICY "Users can create own day notes"
  ON carrier_day_notes FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (route_id IS NULL OR EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = carrier_day_notes.route_id
      AND routes.user_id = auth.uid()
    ))
  );

DROP POLICY IF EXISTS "Users can update own day notes" ON carrier_day_notes;
CREATE POLICY "Users can update own day notes"
  ON carrier_day_notes FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (route_id IS NULL OR EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = carrier_day_notes.route_id
      AND routes.user_id = auth.uid()
    ))
  );

DROP POLICY IF EXISTS "Users can delete own day notes" ON carrier_day_notes;
CREATE POLICY "Users can delete own day notes"
  ON carrier_day_notes FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
