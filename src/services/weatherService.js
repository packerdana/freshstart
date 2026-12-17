import { supabase } from '../lib/supabase';

/**
 * weatherService — TEST BUILD (branch: per-route-model-test)
 *
 * Daily weather for a route's location, from Open-Meteo (no API key):
 *  - Archive API  (archive-api.open-meteo.com)  — actual past weather,
 *    used to backfill a route's logged history days.
 *  - Forecast API (api.open-meteo.com)         — yesterday + today's
 *    forecast, used by the morning prediction (snow already on the road
 *    this morning counts, not just snow still to fall).
 *  - Geocoding API                              — resolves a ZIP to
 *    coordinates for the per-route location setting.
 *
 * Rules: real data only. If Open-Meteo has no coverage for a date, the
 * fetch returns no entry for that date and callers leave the day
 * untagged — weather is never estimated or invented here.
 *
 * Units: snowfall / precipitation in inches, temperatures in °F,
 * wind in mph (requested explicitly from the API).
 */

export const DEFAULT_LOCATION = {
  label: 'La Crosse, WI',
  zip: '',
  lat: 43.80,
  lon: -91.24,
};

const DAILY_VARS = [
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'snowfall_sum',
  'wind_speed_10m_max',
].join(',');

const UNIT_PARAMS =
  'temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch';

function numOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseDaily(json) {
  // Open-Meteo daily response -> { 'YYYY-MM-DD': weatherDay }
  const out = {};
  const daily = json?.daily;
  if (!daily || !Array.isArray(daily.time)) return out;
  for (let i = 0; i < daily.time.length; i++) {
    const date = daily.time[i];
    const w = {
      snowfallIn: numOrNull(daily.snowfall_sum?.[i]),
      precipIn: numOrNull(daily.precipitation_sum?.[i]),
      tempMinF: numOrNull(daily.temperature_2m_min?.[i]),
      tempMaxF: numOrNull(daily.temperature_2m_max?.[i]),
      windMaxMph: numOrNull(daily.wind_speed_10m_max?.[i]),
    };
    // A day only counts as covered when the API actually reported values.
    if (w.tempMinF == null && w.tempMaxF == null && w.snowfallIn == null && w.precipIn == null) {
      continue;
    }
    out[date] = w;
  }
  return out;
}

/**
 * Actual daily weather for a date range from the Open-Meteo archive.
 * Returns { 'YYYY-MM-DD': weatherDay } — dates with no coverage are
 * simply absent. Throws on network/HTTP failure so callers can retry.
 */
export async function fetchArchiveWeather(lat, lon, startDate, endDate) {
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${startDate}&end_date=${endDate}&daily=${DAILY_VARS}` +
    `&${UNIT_PARAMS}&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo archive failed: HTTP ${res.status}`);
  return parseDaily(await res.json());
}

/**
 * Forecast daily weather for one date (today, for the morning
 * prediction). Returns a weatherDay or null when unavailable.
 */
export async function fetchForecastWeather(lat, lon, dateStr) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=${DAILY_VARS}&${UNIT_PARAMS}&timezone=auto` +
    `&start_date=${dateStr}&end_date=${dateStr}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo forecast failed: HTTP ${res.status}`);
  const byDate = parseDaily(await res.json());
  return byDate[dateStr] || null;
}

/**
 * Yesterday and today in one forecast request (past_days=1). The archive
 * lags several days, so yesterday comes from the forecast API's recent
 * past, not the archive. Returns { 'YYYY-MM-DD': weatherDay }; callers
 * pick the dates they need and treat a missing date as unavailable.
 */
export async function fetchRecentForecastWeather(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&daily=${DAILY_VARS}&${UNIT_PARAMS}&timezone=auto` +
    `&past_days=1&forecast_days=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo forecast failed: HTTP ${res.status}`);
  return parseDaily(await res.json());
}

/**
 * Resolve a US ZIP code to coordinates via the Open-Meteo geocoding API.
 * Returns { lat, lon, label } or null when the ZIP is not found.
 */
export async function resolveZip(zip) {
  const clean = String(zip || '').trim();
  if (!/^\d{5}$/.test(clean)) return null;
  const url =
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}` +
    `&count=5&language=en&format=json&country_code=US`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo geocoding failed: HTTP ${res.status}`);
  const json = await res.json();
  const results = json?.results || [];
  if (!results.length) return null;
  // Prefer a result whose postcode list actually contains the ZIP.
  const match =
    results.find((r) => Array.isArray(r.postcodes) && r.postcodes.includes(clean)) ||
    results[0];
  return {
    lat: match.latitude,
    lon: match.longitude,
    label: [match.name, match.admin1].filter(Boolean).join(', '),
  };
}

// ── Per-route location setting ──────────────────────────────────────────────
// Stored on the routes row (weather_zip / weather_lat / weather_lon,
// added by migration 20261216000000). Until that migration is applied
// the DB write fails; in that case the setting is kept in localStorage
// on this device so the feature still works, and getRouteLocation
// falls back the same way. Default: La Crosse, WI.

const localKey = (routeId) => `rw_route_weather_location_v1:${routeId}`;

function readLocalLocation(routeId) {
  try {
    const raw = localStorage.getItem(localKey(routeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Number.isFinite(parsed?.lat) && Number.isFinite(parsed?.lon)) return parsed;
  } catch {}
  return null;
}

function writeLocalLocation(routeId, loc) {
  try {
    localStorage.setItem(localKey(routeId), JSON.stringify(loc));
  } catch {}
}

/**
 * The weather location for a route: { zip, lat, lon, label, source }
 * where source is 'route' (saved setting), 'device' (localStorage
 * fallback), or 'default' (La Crosse).
 */
export async function getRouteLocation(routeId) {
  if (routeId && supabase) {
    try {
      const { data, error } = await supabase
        .from('routes')
        .select('weather_zip, weather_lat, weather_lon')
        .eq('id', routeId)
        .maybeSingle();
      if (!error && data && data.weather_lat != null && data.weather_lon != null) {
        return {
          zip: data.weather_zip || '',
          lat: Number(data.weather_lat),
          lon: Number(data.weather_lon),
          label: data.weather_zip ? `ZIP ${data.weather_zip}` : 'Saved location',
          source: 'route',
        };
      }
    } catch {
      // Columns may not exist yet (migration pending) — fall through.
    }
  }
  if (routeId) {
    const local = readLocalLocation(routeId);
    if (local) return { ...local, source: 'device' };
  }
  return { ...DEFAULT_LOCATION, source: 'default' };
}

/**
 * Save a route's weather location. Accepts { zip } (resolved to
 * coordinates here) or explicit { lat, lon }. Returns the saved
 * location plus `savedTo: 'database' | 'device'` so the UI can say
 * honestly where it landed.
 */
export async function saveRouteLocation(routeId, input) {
  let loc = null;
  if (input?.zip) {
    const resolved = await resolveZip(input.zip);
    if (!resolved) throw new Error(`Could not find ZIP ${input.zip}`);
    loc = { zip: String(input.zip).trim(), lat: resolved.lat, lon: resolved.lon, label: resolved.label };
  } else if (Number.isFinite(input?.lat) && Number.isFinite(input?.lon)) {
    loc = { zip: '', lat: input.lat, lon: input.lon, label: `${input.lat}, ${input.lon}` };
  }
  if (!loc) throw new Error('Provide a ZIP code or coordinates');

  if (routeId && supabase) {
    try {
      const { error } = await supabase
        .from('routes')
        .update({
          weather_zip: loc.zip || null,
          weather_lat: loc.lat,
          weather_lon: loc.lon,
        })
        .eq('id', routeId);
      if (!error) {
        writeLocalLocation(routeId, loc);
        return { ...loc, savedTo: 'database' };
      }
    } catch {
      // fall through to device storage
    }
  }
  if (routeId) writeLocalLocation(routeId, loc);
  return { ...loc, savedTo: 'device' };
}
