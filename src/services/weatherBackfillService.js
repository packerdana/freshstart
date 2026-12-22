import { supabase } from '../lib/supabase';
import {
  fetchArchiveWeather,
  fetchRecentForecastWeather,
  getRouteLocation,
} from './weatherService';
import { getLocalDateString } from '../utils/time';

/**
 * weatherBackfillService — TEST BUILD (branch: per-route-model-test)
 *
 * Attaches actual daily weather (Open-Meteo archive) to a route's logged
 * history days AND the calendar day before each one (effective snow is
 * yesterday + the day itself, so the prior day has to be stored even when
 * the carrier did not work it; the table is keyed by route + date, so no
 * schema change is needed), stored in route_day_weather under the signed-in
 * user's own session (RLS scopes every read/write to their own routes).
 *
 * Safe by construction:
 *  - additive only: inserts/updates rows in the new weather table,
 *    never touches route_history rows or any other table;
 *  - real data only: a date the archive has no coverage for is left
 *    untagged (counted as `noCoverage`), never estimated;
 *  - idempotent: re-running only fills dates that are still missing.
 *
 * How a tester triggers it:
 *  - Automatically: opening the Today screen runs a throttled background
 *    pass (maybeAutoBackfillWeather) for the active route.
 *  - Manually: Settings → Route Weather → "Backfill weather history".
 */

const CHUNK_DAYS = 92; // one archive request per ~quarter of history
// v2 (Dec 17, 2026): prior calendar days are now backfilled too, so the
// updated build must not sit out yesterday's 24h throttle.
const AUTO_KEY_PREFIX = 'rw_weather_backfill_auto_v2:';

function shiftDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function rowToWeather(row) {
  return {
    snowfallIn: row.snowfall_in != null ? Number(row.snowfall_in) : null,
    precipIn: row.precip_in != null ? Number(row.precip_in) : null,
    tempMinF: row.temp_min_f != null ? Number(row.temp_min_f) : null,
    tempMaxF: row.temp_max_f != null ? Number(row.temp_max_f) : null,
    windMaxMph: row.wind_max_mph != null ? Number(row.wind_max_mph) : null,
  };
}

/**
 * All weather already stored for a route, as { 'YYYY-MM-DD': weatherDay }.
 * Returns {} when the table is unavailable (migration not applied yet).
 */
export async function getRouteWeatherMap(routeId) {
  if (!routeId || !supabase) return {};
  try {
    const { data, error } = await supabase
      .from('route_day_weather')
      .select('date, snowfall_in, precip_in, temp_min_f, temp_max_f, wind_max_mph')
      .eq('route_id', routeId);
    if (error) return {};
    const map = {};
    for (const row of data || []) {
      map[row.date] = rowToWeather(row);
    }
    return map;
  } catch {
    return {};
  }
}

/**
 * Backfill weather for every logged history date of a route that does
 * not have a weather row yet.
 *
 * @returns { tagged, alreadyTagged, noCoverage, historyDays }
 *   tagged        — dates filled by this run
 *   alreadyTagged — dates that already had weather
 *   noCoverage    — dates the archive had no data for (left untagged)
 *   historyDays   — total distinct history dates considered
 */
export async function backfillWeatherForRoute(routeId) {
  if (!routeId || !supabase) {
    return { tagged: 0, alreadyTagged: 0, noCoverage: 0, historyDays: 0 };
  }

  const location = await getRouteLocation(routeId);

  const { data: historyRows, error: histErr } = await supabase
    .from('route_history')
    .select('date')
    .eq('route_id', routeId)
    .order('date', { ascending: true });
  if (histErr) throw histErr;

  const historyDates = [...new Set((historyRows || []).map((r) => r.date).filter(Boolean))];
  if (!historyDates.length) {
    return { tagged: 0, alreadyTagged: 0, noCoverage: 0, historyDays: 0 };
  }

  const existing = await getRouteWeatherMap(routeId);
  // Logged days plus the calendar day before each logged day.
  const neededDates = [...new Set([
    ...historyDates,
    ...historyDates.map((d) => shiftDateStr(d, -1)),
  ])].sort();
  const historySet = new Set(historyDates);
  const alreadyTagged = historyDates.filter((d) => existing[d]).length;
  const missing = neededDates.filter((d) => !existing[d]);
  if (!missing.length) {
    return {
      tagged: 0, alreadyTagged, noCoverage: 0,
      historyDays: historyDates.length, priorDaysTagged: 0,
    };
  }

  // The archive holds actuals up to a few days before today; never ask
  // it for today/future dates. Recent logged days the archive has not
  // caught up to yet stay untagged until a later backfill.
  const todayStr = getLocalDateString();
  const fetchable = missing.filter((d) => d < todayStr);
  const inserted = new Set();

  // Fetch in contiguous chunks spanning the missing range.
  let chunkStart = fetchable[0];
  const lastDate = fetchable[fetchable.length - 1];
  while (chunkStart && chunkStart <= lastDate) {
    const chunkEnd = shiftDateStr(chunkStart, CHUNK_DAYS - 1);
    const cappedEnd = chunkEnd > lastDate ? lastDate : chunkEnd;
    const byDate = await fetchArchiveWeather(location.lat, location.lon, chunkStart, cappedEnd);

    const rows = [];
    for (const date of fetchable) {
      if (date < chunkStart || date > cappedEnd) continue;
      const w = byDate[date];
      if (!w) continue;
      rows.push({
        route_id: routeId,
        date,
        snowfall_in: w.snowfallIn,
        precip_in: w.precipIn,
        temp_min_f: w.tempMinF,
        temp_max_f: w.tempMaxF,
        wind_max_mph: w.windMaxMph,
        source: 'open-meteo-archive',
        updated_at: new Date().toISOString(),
      });
      inserted.add(date);
    }

    if (rows.length) {
      const { error: upErr } = await supabase
        .from('route_day_weather')
        .upsert(rows, { onConflict: 'route_id,date' });
      if (upErr) throw upErr;
    }

    chunkStart = shiftDateStr(cappedEnd, 1);
  }

  // Headline counts stay about the carrier's logged days, so Settings
  // never claims more tagged days than days actually worked.
  return {
    tagged: historyDates.filter((d) => inserted.has(d)).length,
    alreadyTagged,
    noCoverage: historyDates.filter((d) => !existing[d] && !inserted.has(d)).length,
    historyDays: historyDates.length,
    priorDaysTagged: [...inserted].filter((d) => !historySet.has(d)).length,
  };
}

/**
 * Throttled automatic backfill: at most one attempt per route per 24h
 * per device. Returns the backfill promise when a run is due (so the
 * Today screen can give it a few seconds before reading weather, instead
 * of reading the table just before it fills), otherwise null. Failures
 * are silent (the manual Settings button surfaces errors); the throttle
 * still applies so a missing table does not cause a retry storm.
 */
const autoBackfillInFlight = new Map();

export function maybeAutoBackfillWeather(routeId) {
  if (!routeId || typeof localStorage === 'undefined') return null;
  // A second Today render while the first backfill is still running must
  // wait on the same run, not read (and cache) the table half-filled.
  if (autoBackfillInFlight.has(routeId)) return autoBackfillInFlight.get(routeId);
  const key = `${AUTO_KEY_PREFIX}${routeId}`;
  try {
    const last = Number(localStorage.getItem(key) || 0);
    if (Date.now() - last < 24 * 60 * 60 * 1000) return null;
    localStorage.setItem(key, String(Date.now()));
  } catch {
    return null;
  }
  const run = backfillWeatherForRoute(routeId)
    .catch((e) => {
      console.warn('[Weather] Auto backfill failed:', e?.message || e);
    })
    .finally(() => autoBackfillInFlight.delete(routeId));
  autoBackfillInFlight.set(routeId, run);
  return run;
}

/**
 * Everything the prediction needs for one morning: the route's stored
 * history weather (logged days + prior days) plus yesterday's weather
 * and today's forecast for the route location.
 * Any failure degrades to whatever is available (possibly nothing).
 */
export async function getWeatherContextForPrediction(routeId) {
  if (!routeId) return null;
  try {
    const [historyWeather, location] = await Promise.all([
      getRouteWeatherMap(routeId),
      getRouteLocation(routeId),
    ]);
    let todayWeather = null;
    let yesterdayWeather = null;
    try {
      // Yesterday + today together: snow that fell yesterday or overnight
      // is the road the carrier starts on this morning.
      const recent = await fetchRecentForecastWeather(location.lat, location.lon);
      const todayStr = getLocalDateString();
      todayWeather = recent[todayStr] || null;
      yesterdayWeather = recent[shiftDateStr(todayStr, -1)] || null;
    } catch (e) {
      console.warn('[Weather] Forecast fetch failed:', e?.message || e);
    }
    return { historyWeather, todayWeather, yesterdayWeather, location };
  } catch (e) {
    console.warn('[Weather] Context failed:', e?.message || e);
    return null;
  }
}
