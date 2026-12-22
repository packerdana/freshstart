/*
  # Route weather (TEST BUILD — branch: per-route-model-test)

  Additive only. No existing table, column, or policy is changed.

  1. New columns on `routes`
     - `weather_zip` (text) — ZIP the carrier entered for weather lookups
     - `weather_lat` / `weather_lon` (numeric) — resolved coordinates used
       for Open-Meteo queries (defaults applied in app code when null:
       La Crosse, WI 43.80, -91.24)

  2. New table `route_day_weather`
     - One row per (route_id, date): the actual daily weather for that
       route's location, backfilled from the Open-Meteo archive.
     - `snowfall_in` / `precip_in` in inches, `temp_min_f` / `temp_max_f`
       in °F, `wind_max_mph` in mph.
     - `source` records where the row came from ('open-meteo-archive').
     - A date with no archive coverage simply has no row — the app never
       estimates weather.

  3. Security
     - RLS enabled on the NEW table only, with owner policies copied from
       the route_history pattern (access via the parent route's user_id).
       No existing policy is touched.
*/

-- Route weather location (additive columns)
ALTER TABLE routes ADD COLUMN IF NOT EXISTS weather_zip text;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS weather_lat numeric;
ALTER TABLE routes ADD COLUMN IF NOT EXISTS weather_lon numeric;

-- Daily weather per route
CREATE TABLE IF NOT EXISTS route_day_weather (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid REFERENCES routes(id) ON DELETE CASCADE NOT NULL,
  date date NOT NULL,
  snowfall_in numeric,
  precip_in numeric,
  temp_min_f numeric,
  temp_max_f numeric,
  wind_max_mph numeric,
  source text NOT NULL DEFAULT 'open-meteo-archive',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(route_id, date)
);

CREATE INDEX IF NOT EXISTS idx_route_day_weather_route_date
  ON route_day_weather(route_id, date DESC);

-- Enable RLS on the new table (existing tables/policies untouched)
ALTER TABLE route_day_weather ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own route weather"
  ON route_day_weather FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_weather.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can create own route weather"
  ON route_day_weather FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_weather.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own route weather"
  ON route_day_weather FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_weather.route_id
      AND routes.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_weather.route_id
      AND routes.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can delete own route weather"
  ON route_day_weather FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM routes
      WHERE routes.id = route_day_weather.route_id
      AND routes.user_id = auth.uid()
    )
  );
