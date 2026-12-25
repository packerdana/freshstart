/*
  # Day flags (TEST BUILD — branch: per-route-model-test)

  Additive only. No existing table, column, or policy is changed.

  Dana, Dec 22, 2026: a carrier should be able to name a recurring
  extra load on their route (Onalaska's weekly newspaper, ADVO days),
  check it off in the morning next to the boxholder, and have the
  per-route model learn what a flagged day costs in street time.

  1. New table `route_day_flags` — the flag DEFINITIONS, per route.
     - `name` is the carrier's own words ("Newspaper", "ADVO").
     - `usual_weekday` (0=Sunday..6=Saturday) is an optional hint shown
       on Today ("usually today"). It NEVER checks the box by itself.
     - `archived` takes a flag that stopped happening off Today while
       its past days keep their tag in History.
     - History follows the flag's id, not its name, so a rename never
       orphans past days.

  2. New column on `route_history`
     - `day_flags` (jsonb array of flag ids) — the flags checked on
       that day. A flag is a pure day marker, never added volume: no
       footage, no piece count. The app code tolerates the column
       being absent (older DBs) by saving/loading without it, the
       same graceful pattern as has_boxholder / daily_log.

  3. Security
     - RLS enabled on the NEW table only, with owner policies copied
       from the route_day_weather pattern (access via the parent
       route's user_id). No existing policy is touched.
*/

-- Flag definitions per route
CREATE TABLE IF NOT EXISTS route_day_flags (
  id uuid PRIMARY KEY,
  route_id uuid REFERENCES routes(id) ON DELETE CASCADE NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  usual_weekday smallint CHECK (usual_weekday IS NULL OR (usual_weekday >= 0 AND usual_weekday <= 6)),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_route_day_flags_route
  ON route_day_flags(route_id, created_at);

-- Per-day marks ride the day's history row (additive column)
ALTER TABLE route_history ADD COLUMN IF NOT EXISTS day_flags jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Enable RLS on the new table (existing tables/policies untouched)
ALTER TABLE route_day_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own route day flags"
  ON route_day_flags FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_flags.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can create own route day flags"
  ON route_day_flags FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_flags.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own route day flags"
  ON route_day_flags FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_flags.route_id
      AND routes.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_flags.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete own route day flags"
  ON route_day_flags FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_flags.route_id
      AND routes.user_id = auth.uid()
    )
  );
