import { supabase } from '../lib/supabase';
import { fetchRestJSON, getAccessTokenFromStorage, withTimeout } from './supabaseRestFallback';
import { deriveOfficeTimeMinutes, findFirst721 } from '../utils/deriveOfficeTime';
import { carveOfficeMinutes } from '../utils/casing';
import { carveCountingMinutes } from '../utils/countMark';
import { mergeHistoryDays } from '../utils/historySummary';
import { lunchDeduction, grossDayMinutes, clockAnchoredTotal } from '../utils/dayMarks';

/**
 * Street Time History Service
 * Manages operation codes (722, 721, 736, 732, 744) history retrieval
 * Filters by current route ID to show only relevant data
 */

const CODE_NAMES = {
  '722': 'AM Office',
  '721': 'Street Time',
  '736': 'Relay Assistance',
  '732': 'Collections',
  '744': 'PM Office',
  'DCAS': 'Cased Another Route'
};

/** Local ms of a route's configured start on a given date, the
 *  morning span's open edge for the casing carve (build .111). */
function morningSpanStartMs(dateStr, startTimeHHMM) {
  const [h, m] = String(startTimeHHMM || '07:30').split(':').map(Number);
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return NaN;
  d.setHours(Number.isFinite(h) ? h : 7, Number.isFinite(m) ? m : 30, 0, 0);
  return d.getTime();
}

/**
 * Get street time summary grouped by date
 * Filters to current route only
 * @param {string} currentRouteId - UUID of current route
 * @returns {Promise<Array>} Array of date summaries
 */
export async function getStreetTimeSummaryByDate(currentRouteId) {
  if (!currentRouteId) return [];
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const token = getAccessTokenFromStorage();
  let routeStartTime = '07:30';
  let routeLunchDuration = 30;
  try {
    const { data } = await withTimeout(
      supabase.from('routes').select('start_time, lunch_duration').eq('id', currentRouteId).maybeSingle(),
      6000, 'routes start_time query');
    if (data?.start_time) routeStartTime = data.start_time;
    if (Number.isFinite(Number(data?.lunch_duration))) routeLunchDuration = Number(data.lunch_duration);
  } catch { /* defaults are fine */ }

  const rest = (path, query, label) => fetchRestJSON({
    supabaseUrl, anonKey, token, path, timeoutMs: 20000, label, query });

  // route_history is the spine (see utils/historySummary.js). A failure in
  // either table alone must never blank the screen.
  // Volumes: dps pieces, flats/letters FEET, parcels, spurs (= SPRs).
  // Optional columns (boxholder etc.) were added later, so if the full
  // select fails, retry core -- volumes must never blank History again.
  const RH_CORE = 'date,street_time,office_time,actual_office_time,office_722_time,pm_office_time,exclude_from_averages,exclusion_reason,auxiliary_assistance,assistance_minutes,dps,flats,letters,parcels,spurs,day_type,actual_clock_out';
  const RH = RH_CORE + ',has_boxholder,cased_boxholder,curtailed_letters,curtailed_flats,daily_log,boxholder_count,cased_boxholder_count';
  const queryRH = async (cols) => {
    const { data, error } = await withTimeout(
      supabase.from('route_history').select(cols).eq('route_id', currentRouteId)
        .order('date', { ascending: false }).limit(2000),
      20000, 'route_history timeline query');
    if (error) throw error;
    return data || [];
  };
  const loadRouteHistory = async () => {
    try {
      return await queryRH(RH);
    } catch (e) {
      console.warn('[STREET TIME SERVICE] route_history full select failed, core:', e?.message || e);
      try { return await queryRH(RH_CORE); } catch (e2) {
        const rows = await rest('/rest/v1/route_history',
          { select: RH_CORE, route_id: `eq.${currentRouteId}`, order: 'date.desc', limit: 2000 },
          'REST route_history timeline');
        return Array.isArray(rows) ? rows : [];
      }
    }
  };

  const loadCodes = async () => {
    // Paginate: PostgREST caps a response at 1000 rows, and a season of
    // timer + break rows passes that. The old single query silently
    // truncated, on top of an 8s timeout a phone can miss.
    const all = [];
    for (let from = 0; from < 10000; from += 1000) {
      const { data, error } = await withTimeout(
        supabase.from('operation_codes')
          .select('date, code, duration_minutes, start_time, route_id, session_id, end_time, metadata')
          .eq('route_id', currentRouteId).not('end_time', 'is', null)
          .order('date', { ascending: false }).range(from, from + 999),
        20000, 'operation_codes summary query');
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return all;
  };

  const [rhRes, codeRes] = await Promise.allSettled([loadRouteHistory(), loadCodes()]);
  const routeHistory = rhRes.status === 'fulfilled' ? rhRes.value : [];
  const operationCodes = codeRes.status === 'fulfilled' ? codeRes.value : [];
  if (rhRes.status === 'rejected') console.warn('[STREET TIME SERVICE] route_history failed:', rhRes.reason?.message);
  if (codeRes.status === 'rejected') console.warn('[STREET TIME SERVICE] operation_codes failed (timeline still shows route_history):', codeRes.reason?.message);
  if (!routeHistory.length && !operationCodes.length && (rhRes.status === 'rejected' || codeRes.status === 'rejected')) {
    throw rhRes.reason || codeRes.reason;
  }

  let result = mergeHistoryDays({ operationCodes, routeHistory, routeId: currentRouteId,
    lunchByRoute: { [currentRouteId]: routeLunchDuration } });
  // Casing rows by date for the derived-722 carve below (build
  // .111, item 129): minutes spent casing another route sit
  // inside the route-start-to-first-721 span but are not this
  // route's office time, so a derived morning comes back out
  // net of them (a folded block, where he carried the cased
  // route himself, stays in; utils/casing owns the math).
  const casingRowsByDate = {};
  for (const row of operationCodes) {
    if (String(row?.code) !== 'DCAS' || !row?.date) continue;
    (casingRowsByDate[row.date] || (casingRowsByDate[row.date] = [])).push(row);
  }
  result = result.map((r) => {
    if ((r.codes['722'] || 0) <= 0 && r.first_721_start) {
      const rawDerived = deriveOfficeTimeMinutes(routeStartTime, r.first_721_start);
      // Counting carve (build .117, item 134): on an 1838-C
      // marked day the derived morning also comes back net of
      // the day's Line 23 minutes, off the stamp on the day's
      // own log, so History's morning is casing-only like every
      // other surface.
      const derived = rawDerived > 0
        ? carveCountingMinutes(
            carveOfficeMinutes(rawDerived, casingRowsByDate[r.date] || [],
              morningSpanStartMs(r.date, routeStartTime), new Date(r.first_721_start).getTime()),
            r)
        : rawDerived;
      if (derived > 0) {
        // The derived office minutes are part of the day's gross, so
        // the lunch rule runs again on the new gross (a day can cross
        // the 6-hour floor on these minutes). Same single subtraction,
        // and the gross comes from the one shared definition
        // (utils/dayMarks.js grossDayMinutes), the same sum
        // mergeHistoryDays ran before the derived minutes existed.
        const codes = { ...r.codes, '722': derived };
        const gross = grossDayMinutes(codes);
        const lunch = lunchDeduction({ grossMinutes: gross, lunchMinutes: routeLunchDuration, noLunch: r.no_lunch });
        // A clock-anchored day (build .94) keeps its clock total
        // through this recompute: the derived office minutes are
        // inside the begin-to-clock-out span already, so the total
        // is the span minus the recomputed lunch, never the gross
        // sum. Unanchored days take the gross total as before.
        const anchored = clockAnchoredTotal({ beginTime: r.begin_time, clockOutTime: r.actual_clock_out, lunchMinutes: lunch });
        return { ...r, codes, gross_minutes: gross, lunch_minutes: lunch,
                 total_minutes: anchored != null ? anchored : gross - lunch,
                 total_from_clock: anchored != null };
      }
    }
    return r;
  });
  return result;
}

/**
 * Get detailed operation codes for a specific date
 * Filters to current route only
 * @param {string} currentRouteId - UUID of current route
 * @param {string} date - Date in YYYY-MM-DD format
 * @returns {Promise<Array>} Array of operation code records
 */
export async function getOperationCodesForDate(currentRouteId, date) {
  try {
    if (!currentRouteId) {
      console.warn('[STREET TIME SERVICE] No route ID provided for date', date);
      return [];
    }

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    const token = getAccessTokenFromStorage();

    // Route start time (for derived 722 row)
    let routeStartTime = '07:30';
    try {
      const { data: routeRow, error: routeErr } = await withTimeout(
        supabase.from('routes').select('start_time').eq('id', currentRouteId).maybeSingle(),
        6000,
        'routes start_time query'
      );
      if (!routeErr && routeRow?.start_time) routeStartTime = routeRow.start_time;
    } catch (e) {
      // ignore
    }

    let data = [];
    try {
      const { data: rows, error } = await withTimeout(
        supabase
          .from('operation_codes')
          .select('*')
          .eq('route_id', currentRouteId)
          .eq('date', date)
          .order('start_time', { ascending: true }),
        8000,
        'operation_codes day history query'
      );
      if (error) throw error;
      data = rows || [];
    } catch (e) {
      console.warn('[STREET TIME SERVICE] Falling back to REST operation_codes day history:', e?.message || e);
      if (supabaseUrl && anonKey) {
        const rows = await fetchRestJSON({
          supabaseUrl,
          anonKey,
          token,
          path: '/rest/v1/operation_codes',
          timeoutMs: 12000,
          label: 'REST operation_codes day history',
          query: {
            select: '*',
            route_id: `eq.${currentRouteId}`,
            date: `eq.${date}`,
            order: 'start_time.asc',
          },
        });
        data = Array.isArray(rows) ? rows : [];
      } else {
        throw e;
      }
    }

    // Hide noisy 0-minute rows (usually accidental starts/stops).
    let rows = (data || []).filter((record) => (Number(record.duration_minutes) || 0) > 0);

    // If 722 isn't recorded, synthesize it from route start -> first 721 start.
    const has722 = rows.some((r) => r?.code === '722');
    if (!has722) {
      const first721 = findFirst721(rows);
      if (first721?.start_time) {
        const rawDerived = deriveOfficeTimeMinutes(routeStartTime, first721.start_time);
        // Casing carve (build .111): the synthesized morning is
        // net of any casing-another-route minutes inside the
        // span; the DCAS rows themselves stay listed below it.
        // Counting carve (build .117, item 134): on an 1838-C
        // marked day it is also net of the day's Line 23
        // minutes, read off the day's own route_history log,
        // best effort — a failed read leaves the casing-carved
        // figure, never a blank day.
        let derived = rawDerived > 0
          ? carveOfficeMinutes(rawDerived, rows,
              morningSpanStartMs(date, routeStartTime), new Date(first721.start_time).getTime())
          : rawDerived;
        if (derived > 0) {
          try {
            const { data: dayRow } = await withTimeout(
              supabase.from('route_history').select('daily_log')
                .eq('route_id', currentRouteId).eq('date', date).maybeSingle(),
              6000, 'route_history day log query');
            if (dayRow?.daily_log) derived = carveCountingMinutes(derived, dayRow);
          } catch { /* the casing-carved figure stands */ }
        }
        if (derived > 0) {
          const endUtc = new Date(first721.start_time);
          const startUtc = new Date(endUtc.getTime() - derived * 60 * 1000);
          rows = [
            {
              id: `derived-722-${date}`,
              route_id: currentRouteId,
              date,
              code: '722',
              start_time: startUtc.toISOString(),
              end_time: endUtc.toISOString(),
              duration_minutes: derived,
              created_at: null,
              updated_at: null,
            },
            ...rows,
          ].sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
        }
      }
    }

    return rows.map((record) => ({
      ...record,
      code_name: record.code_name || CODE_NAMES[record.code] || 'Unknown',
      duration_formatted: formatDuration(record.duration_minutes),
    }));
  } catch (error) {
    console.error('Failed to load operation codes for date:', error);
    throw error;
  }
}

/**
 * Raw operation-code rows for one date, exactly as recorded: no
 * derived 722 synthesis, no duration filter, running rows included.
 * The End of Day Review timeline reads this (utils/splitDay
 * buildTimeline shapes the rows for display).
 */
export async function getOperationCodeRowsForDate(currentRouteId, date) {
  if (!currentRouteId || !date) return [];
  const { data, error } = await withTimeout(
    supabase
      .from('operation_codes')
      .select('date, code, code_name, start_time, end_time, duration_minutes, route_id, session_id')
      .eq('route_id', currentRouteId)
      .eq('date', date)
      .order('start_time', { ascending: true }),
    8000,
    'operation_codes raw day rows query'
  );
  if (error) throw error;
  return data || [];
}

/**
 * Format duration minutes to hours and minutes
 * @param {number} minutes - Duration in minutes
 * @returns {string} Formatted string like "2:45"
 */
function formatDuration(minutes) {
  if (!minutes) return '0:00';
  
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  
  return `${hours}:${mins.toString().padStart(2, '0')}`;
}

export { CODE_NAMES, formatDuration };
