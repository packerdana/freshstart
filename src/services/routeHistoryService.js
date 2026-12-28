import { supabase } from '../lib/supabase';
import { fetchRestJSON, getAccessTokenFromStorage, restUpsert, restWrite, safeGetSession, withTimeout } from './supabaseRestFallback';

import { calculatePenaltyOT, getWorkweekStart, getWorkweekEnd } from '../utils/uspsConstants';
import { toLocalDateKey } from '../utils/dateKey';
import { getDayType } from '../utils/holidays';
import { splitSourceFor, normalizeSprHandling } from '../utils/sprSplit';
import { effectiveBoxholderCount } from '../utils/boxholderCounts';

/**
 * Convert snake_case database fields to camelCase for prediction service
 * This ensures historical data works with calculateSmartPrediction()
 */
function convertHistoryFieldNames(dbRecord) {
  if (!dbRecord) return null;
  
  return {
    id: dbRecord.id,
    routeId: dbRecord.route_id,
    date: dbRecord.date,
    dps: dbRecord.dps,
    flats: dbRecord.flats,
    letters: dbRecord.letters,
    parcels: dbRecord.parcels,
    sprs: dbRecord.spurs, // Note: database uses 'spurs', code uses 'sprs'
    // Scanner total + split source (Dec 27, 2026): what the scanner
    // actually said that day, and whether the saved split came from
    // the estimate or from entered parcels. Rows saved before
    // migration 20261227050000 (or on a DB without it) read null.
    scannerTotal: dbRecord.scanner_total ?? null,
    splitSource: dbRecord.split_source ?? null,
    curtailed: dbRecord.curtailed,
    curtailedLetters: dbRecord.curtailed_letters,
    curtailedFlats: dbRecord.curtailed_flats,
    safetyTalk: dbRecord.safety_talk,
    streetTime: dbRecord.street_time,
    streetTimeNormalized: dbRecord.street_time_normalized,
    officeTime: dbRecord.office_time,
    dayType: dbRecord.day_type,
    overtime: dbRecord.overtime,
    auxiliaryAssistance: dbRecord.auxiliary_assistance,
    mailNotDelivered: dbRecord.mail_not_delivered,
    notes: dbRecord.notes,
    pmOfficeTime: dbRecord.pm_office_time,
    waypointTimings: dbRecord.waypoint_timings,
    penaltyOvertime: dbRecord.penalty_overtime,
    isNsDay: dbRecord.is_ns_day,
    weeklyHours: dbRecord.weekly_hours,
    predictedLeaveTime: dbRecord.predicted_leave_time,
    actualLeaveTime: dbRecord.actual_leave_time,
    predictedOfficeTime: dbRecord.predicted_office_time,
    actualOfficeTime: dbRecord.actual_office_time,
    casingWithdrawalMinutes: dbRecord.casing_withdrawal_minutes,
    dailyLog: dbRecord.daily_log,
    hasBoxholder: !!dbRecord.has_boxholder,  // G5 fix: coerce to boolean (DB may return null/string)
    // Day flags checked that day (flag ids). Older rows / DBs without
    // the column simply have none.
    dayFlags: Array.isArray(dbRecord.day_flags) ? dbRecord.day_flags.filter((id) => typeof id === 'string') : [],
    casedBoxholder: dbRecord.cased_boxholder,
    casedBoxholderType: dbRecord.cased_boxholder_type,
    // Boxholder counts (Dec 27, 2026, migration 20261227060000):
    // how many of each kind the day carried. Rows saved before
    // the migration (or on a DB without the columns) read null,
    // and consumers resolve the effective count from the boolean
    // (utils/boxholderCounts), so an old boxholder day reads as
    // exactly one, as it always has.
    boxholderCount: dbRecord.boxholder_count ?? null,
    casedBoxholderCount: dbRecord.cased_boxholder_count ?? null,
    predictedReturnTime: dbRecord.predicted_return_time,
    predictedClockOut: dbRecord.predicted_clock_out,
    actualClockOut: dbRecord.actual_clock_out,
    assistanceMinutes: dbRecord.assistance_minutes,
    excludeFromAverages: !!dbRecord.exclude_from_averages,
    createdAt: dbRecord.created_at,
    updatedAt: dbRecord.updated_at,
  };
}

export async function saveRouteHistory(routeId, historyData, waypoints = null) {
  const { session } = await safeGetSession(supabase, 5000);
  if (!session?.access_token) {
    throw new Error('Not authenticated (cannot save route history). Please sign in again.');
  }

  if (!routeId || routeId === 'temp-route-id') {
    console.warn('No valid route ID - route history not saved to database');
    return null;
  }

  let waypointTimings = [];
  if (waypoints && waypoints.length > 0) {
    // Choose a reliable "leave office" timestamp to compute waypoint elapsed minutes.
    // Prefer ISO timestamps when available.
    const startTime =
      historyData.startTime ||
      historyData.leaveOfficeTime ||
      historyData.actualLeaveTime ||
      historyData.streetTimerStartTime;
    waypointTimings = waypoints
      .filter(wp => wp.status === 'completed' && wp.completedAt)
      .map(wp => {
        const elapsedMinutes = startTime
          ? Math.round((new Date(wp.completedAt) - new Date(startTime)) / (1000 * 60))
          : 0;

        return {
          id: wp.id,
          name: wp.name,
          order: wp.order,
          completedAt: wp.completedAt,
          elapsedMinutes
        };
      });
  }

  const { data: route } = await supabase
    .from('routes')
    .select('tour_length')
    .eq('id', routeId)
    .maybeSingle();

  const tourLength = route?.tour_length || 8.5;
  const officeTime = (historyData.officeTime || 0) + (historyData.pmOfficeTime || 0);
  const streetTime = historyData.streetTime || 0;
  const totalHours = (officeTime + streetTime) / 60;

  const weekStart = getWorkweekStart(new Date(historyData.date));
  const weekEnd = getWorkweekEnd(new Date(historyData.date));

  const { data: weekHistory } = await supabase
    .from('route_history')
    .select('office_time, pm_office_time, street_time, street_time_normalized')
    .eq('route_id', routeId)
    .gte('date', toLocalDateKey(weekStart))
    .lt('date', toLocalDateKey(weekEnd))
    .neq('date', historyData.date);

  let weeklyHours = totalHours;
  if (weekHistory && weekHistory.length > 0) {
    weeklyHours += weekHistory.reduce((sum, day) => {
      const dayOffice = (day.office_time || 0) + (day.pm_office_time || 0);
      const dayStreet = day.street_time_normalized || day.street_time || 0;
      return sum + (dayOffice + dayStreet) / 60;
    }, 0);
  }

  const isNSDay = historyData.isNSDay || false;
  const penaltyCalc = calculatePenaltyOT(totalHours, tourLength, weeklyHours, isNSDay);
  const penaltyOvertimeMinutes = Math.round(penaltyCalc.penaltyOT * 60);

  const basePayload = {
    route_id: routeId,
    date: historyData.date,
    dps: historyData.dps || 0,
    flats: historyData.flats || 0,
    letters: historyData.letters || 0,
    parcels: historyData.parcels || 0,
    spurs: historyData.sprs || 0,
    curtailed: historyData.curtailed || 0,
    curtailed_letters: Number(historyData.curtailedLetters || 0) || 0,
    curtailed_flats: Number(historyData.curtailedFlats || 0) || 0,
    safety_talk: historyData.safetyTalk || 0,
    street_time: Math.round(historyData.streetTime || 0),
    street_time_normalized: historyData.streetTimeNormalized ? Math.round(historyData.streetTimeNormalized) : null,
    office_time: Math.round(historyData.officeTime || 0),
    // Day type is a pure function of the date (utils/holidays), so it
    // is always stamped computed here. A caller-passed dayType must
    // never be able to record a wrong label: a save path that passed
    // none used to stamp 'normal', which is how 2026-12-26 (a
    // day-after-holiday) got recorded as a normal day.
    day_type: getDayType(historyData.date),
    overtime: Math.round(historyData.overtime || 0),
    auxiliary_assistance: historyData.auxiliaryAssistance || false,
    mail_not_delivered: historyData.mailNotDelivered || false,
    notes: historyData.notes || null,
    pm_office_time: Math.round(historyData.pmOfficeTime || 0),
    has_boxholder: !!historyData.hasBoxholder,
    cased_boxholder: !!historyData.casedBoxholder,
    cased_boxholder_type: historyData.casedBoxholderType || null,
    waypoint_timings: waypointTimings,
    penalty_overtime: penaltyOvertimeMinutes,
    is_ns_day: isNSDay,
    weekly_hours: weeklyHours,
    predicted_leave_time: historyData.predictedLeaveTime || null,
    actual_leave_time: historyData.actualLeaveTime || null,
    predicted_office_time: historyData.predictedOfficeTime ? Math.round(historyData.predictedOfficeTime) : null,
    actual_office_time: historyData.actualOfficeTime ? Math.round(historyData.actualOfficeTime) : null,

    // Prediction accuracy chart support (stored as HH:MM)
    predicted_return_time: historyData.predictedReturnTime || null,
    predicted_clock_out: historyData.predictedClockOut || null,
    actual_clock_out: historyData.actualClockOut || null,

    // Assistance tracking
    assistance_minutes: historyData.assistanceMinutes != null ? Math.round(Number(historyData.assistanceMinutes) || 0) : null,
  };

  const extendedPayload = {
    ...basePayload,
    casing_withdrawal_minutes: historyData.casingWithdrawalMinutes != null ? Math.round(historyData.casingWithdrawalMinutes) : null,
    daily_log: historyData.dailyLog ?? null,
    day_flags: Array.isArray(historyData.dayFlags) ? historyData.dayFlags.filter((id) => typeof id === 'string') : [],
    // Scanner total + split source (Dec 27, 2026, migration
    // 20261227050000): the day's last entered scanner total, and
    // whether the split was still the estimate when the day
    // saved. Extended-payload only, so a DB without the columns
    // strips them through the same retry path as daily_log.
    scanner_total: historyData.scannerTotal != null && Number(historyData.scannerTotal) > 0
      ? Math.round(Number(historyData.scannerTotal))
      : null,
    // Boxholder counts (Dec 27, 2026, migration 20261227060000):
    // written synced with their booleans through the one resolver,
    // so a row this save writes can never carry a count that
    // disagrees with its boolean. Extended-payload only, so a DB
    // without the columns strips them through the same retry
    // path as scanner_total.
    boxholder_count: effectiveBoxholderCount(historyData.boxholderCount, historyData.hasBoxholder),
    cased_boxholder_count: effectiveBoxholderCount(historyData.casedBoxholderCount, historyData.casedBoxholder),
    split_source: splitSourceFor({
      scannerTotal: historyData.scannerTotal,
      parcels: historyData.parcels,
      sprs: historyData.sprs,
      packagesManuallyUpdated: historyData.packagesManuallyUpdated,
    }),
  };

  const tryUpsert = async (payload) => {
    return supabase
      .from('route_history')
      .upsert(payload, { onConflict: 'route_id,date' })
      .select()
      .maybeSingle();
  };

  let data;
  let error;

  // First try with extended columns.
  try {
    ({ data, error } = await withTimeout(tryUpsert(extendedPayload), 10000, 'saveRouteHistory upsert'));
  } catch (e) {
    // if supabase-js hangs, error will be thrown and handled below via REST fallback
    data = null;
    error = e;
  }

  const stripCols = (payload, cols) => {
    const p = { ...payload };
    (cols || []).forEach((c) => {
      try { delete p[c]; } catch {}
    });
    return p;
  };

  // If the DB schema hasn't been migrated yet (common in early testing), retry without missing columns.
  if (error) {
    const msg = String(error.message || error);

    const missingCasingCol = msg.includes('casing_withdrawal_minutes') && msg.includes('does not exist');
    const missingDailyLogCol = msg.includes('daily_log') && msg.includes('does not exist');
    const missingDayFlagsCol = msg.includes('day_flags') && (msg.includes('does not exist') || msg.includes('schema cache'));
    const missingScannerTotalCol = msg.includes('scanner_total') && (msg.includes('does not exist') || msg.includes('schema cache'));
    const missingSplitSourceCol = msg.includes('split_source') && (msg.includes('does not exist') || msg.includes('schema cache'));
    // boxholder_count and cased_boxholder_count arrive in the
    // same migration (20261227060000); an error naming either
    // strips both, same as the scanner pair.
    const missingBoxholderCounts = (msg.includes('boxholder_count') || msg.includes('cased_boxholder_count')) && (msg.includes('does not exist') || msg.includes('schema cache'));

    // Boxholder columns were added later; tolerate older DBs.
    const missingHasBoxholder = msg.includes('has_boxholder') && msg.includes('schema cache');
    const missingCasedBoxholder = msg.includes('cased_boxholder') && msg.includes('schema cache');
    const missingCasedBoxholderType = msg.includes('cased_boxholder_type') && msg.includes('schema cache');

    const colsToStrip = [];
    if (missingCasingCol) colsToStrip.push('casing_withdrawal_minutes');
    if (missingDailyLogCol) colsToStrip.push('daily_log');
    if (missingDayFlagsCol) colsToStrip.push('day_flags');
    // scanner_total and split_source arrive in the same migration;
    // PostgREST names only the first missing column, so strip both.
    if (missingScannerTotalCol || missingSplitSourceCol) colsToStrip.push('scanner_total', 'split_source');
    if (missingBoxholderCounts) colsToStrip.push('boxholder_count', 'cased_boxholder_count');
    if (missingHasBoxholder) colsToStrip.push('has_boxholder');
    if (missingCasedBoxholder) colsToStrip.push('cased_boxholder');
    if (missingCasedBoxholderType) colsToStrip.push('cased_boxholder_type');

    if (colsToStrip.length) {
      console.warn('Route history save: DB missing column(s); retrying without them. Missing:', colsToStrip.join(', '));
      const fallbackPayload = stripCols(extendedPayload, colsToStrip);
      const fallbackBase = stripCols(basePayload, colsToStrip);

      try {
        // Prefer the extended payload unless we stripped both extended-only fields.
        ({ data, error } = await withTimeout(tryUpsert(fallbackPayload), 10000, 'saveRouteHistory upsert (fallback)'));
      } catch (e) {
        data = null;
        error = e;
      }

      // If that still fails (e.g. multiple missing columns), fall back to base.
      if (error) {
        try {
          ({ data, error } = await withTimeout(tryUpsert(fallbackBase), 10000, 'saveRouteHistory upsert (fallback base)'));
        } catch (e) {
          data = null;
          error = e;
        }
      }
    }
  }

  if (error) {
    console.warn('[saveRouteHistory] Falling back to REST:', error?.message || error);

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      console.error('Error saving route history:', error);
      throw error;
    }

    const token = session?.access_token || getAccessTokenFromStorage();

    // Try extended payload first, then base payload if columns missing.
    const tryRest = async (payload, label) => {
      const rows = await restUpsert({
        supabaseUrl,
        anonKey: supabaseAnonKey,
        token,
        path: '/rest/v1/route_history',
        onConflict: 'route_id,date',
        body: [payload],
        timeoutMs: 12000,
        label,
      });
      if (Array.isArray(rows)) return rows[0] || null;
      return rows;
    };

    const stripCols = (payload, cols) => {
      const p = { ...payload };
      (cols || []).forEach((c) => {
        try { delete p[c]; } catch {}
      });
      return p;
    };

    try {
      const row = await tryRest(extendedPayload, 'REST saveRouteHistory (extended)');
      return convertHistoryFieldNames(row);
    } catch (e) {
      const msg = String(e?.message || e);

      const missingCasingCol = msg.includes('casing_withdrawal_minutes') && msg.includes('schema cache');
      const missingDailyLogCol = msg.includes('daily_log') && msg.includes('schema cache');
      const missingDayFlagsCol = msg.includes('day_flags') && msg.includes('schema cache');
      const missingScannerTotalCol = msg.includes('scanner_total') && msg.includes('schema cache');
      const missingSplitSourceCol = msg.includes('split_source') && msg.includes('schema cache');
      const missingBoxholderCounts = (msg.includes('boxholder_count') || msg.includes('cased_boxholder_count')) && msg.includes('schema cache');
      const missingHasBoxholder = msg.includes('has_boxholder') && msg.includes('schema cache');
      const missingCasedBoxholder = msg.includes('cased_boxholder') && msg.includes('schema cache');
      const missingCasedBoxholderType = msg.includes('cased_boxholder_type') && msg.includes('schema cache');

      const colsToStrip = [];
      if (missingCasingCol) colsToStrip.push('casing_withdrawal_minutes');
      if (missingDailyLogCol) colsToStrip.push('daily_log');
      if (missingDayFlagsCol) colsToStrip.push('day_flags');
      if (missingScannerTotalCol || missingSplitSourceCol) colsToStrip.push('scanner_total', 'split_source');
      if (missingBoxholderCounts) colsToStrip.push('boxholder_count', 'cased_boxholder_count');
      if (missingHasBoxholder) colsToStrip.push('has_boxholder');
      if (missingCasedBoxholder) colsToStrip.push('cased_boxholder');
      if (missingCasedBoxholderType) colsToStrip.push('cased_boxholder_type');

      if (colsToStrip.length) {
        const fallbackExtended = stripCols(extendedPayload, colsToStrip);
        const fallbackBase = stripCols(basePayload, colsToStrip);

        try {
          const row = await tryRest(fallbackExtended, 'REST saveRouteHistory (fallback)');
          return convertHistoryFieldNames(row);
        } catch {
          const row = await tryRest(fallbackBase, 'REST saveRouteHistory (fallback base)');
          return convertHistoryFieldNames(row);
        }
      }

      throw e;
    }
  }

  return convertHistoryFieldNames(data);
}

export async function moveDayToRoute({ fromRouteId, toRouteId, date, overwrite = false }) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  const { session } = await safeGetSession(supabase, 5000);
  const token = session?.access_token || getAccessTokenFromStorage();
  if (!token) {
    throw new Error('Not authenticated (cannot move day). Please sign in again.');
  }

  if (!fromRouteId || !toRouteId) throw new Error('Missing route');
  if (!date) throw new Error('Missing date');
  if (fromRouteId === toRouteId) return { moved: false, reason: 'same-route' };

  const selectSource = async () => {
    return withTimeout(
      supabase
        .from('route_history')
        .select('*')
        .eq('route_id', fromRouteId)
        .eq('date', date)
        .maybeSingle(),
      10000,
      'moveDayToRoute source select'
    );
  };

  let src;
  try {
    const { data, error } = await selectSource();
    if (error) throw error;
    src = data;
  } catch (e) {
    console.warn('[moveDayToRoute] Falling back to REST source select:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;
    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      timeoutMs: 12000,
      label: 'REST moveDayToRoute source select',
      query: { select: '*', route_id: `eq.${fromRouteId}`, date: `eq.${date}`, limit: '1' },
    });
    src = Array.isArray(rows) ? rows[0] : rows;
  }

  if (!src) throw new Error('No saved day found to move for that date on the current route.');

  // Check destination existence
  const destExists = async () => {
    const { data, error } = await withTimeout(
      supabase
        .from('route_history')
        .select('id')
        .eq('route_id', toRouteId)
        .eq('date', date)
        .maybeSingle(),
      8000,
      'moveDayToRoute dest select'
    );
    if (error) throw error;
    return !!data;
  };

  let hasDest = false;
  try {
    hasDest = await destExists();
  } catch (e) {
    // REST fallback
    if (supabaseUrl && supabaseAnonKey) {
      const rows = await fetchRestJSON({
        supabaseUrl,
        anonKey: supabaseAnonKey,
        token,
        path: '/rest/v1/route_history',
        timeoutMs: 12000,
        label: 'REST moveDayToRoute dest select',
        query: { select: 'id', route_id: `eq.${toRouteId}`, date: `eq.${date}`, limit: '1' },
      });
      hasDest = Array.isArray(rows) ? rows.length > 0 : !!rows;
    }
  }

  if (hasDest && !overwrite) {
    throw new Error('That destination route already has a saved record for this date. Choose overwrite to replace it.');
  }

  // Prepare destination payload (clone src, swap route_id, drop id)
  const destPayload = { ...src };
  delete destPayload.id;
  destPayload.route_id = toRouteId;
  // Same date, so the computed type is the same; stamping it also
  // repairs a wrong stored label the source row may carry.
  destPayload.day_type = getDayType(date);
  destPayload.updated_at = new Date().toISOString();

  // Overwrite destination if needed
  if (hasDest && overwrite) {
    try {
      await withTimeout(
        supabase.from('route_history').delete().eq('route_id', toRouteId).eq('date', date),
        10000,
        'moveDayToRoute dest delete'
      );
    } catch (e) {
      if (!supabaseUrl || !supabaseAnonKey) throw e;
      await restWrite({
        supabaseUrl,
        anonKey: supabaseAnonKey,
        token,
        path: '/rest/v1/route_history',
        method: 'DELETE',
        query: { route_id: `eq.${toRouteId}`, date: `eq.${date}` },
        timeoutMs: 12000,
        label: 'REST moveDayToRoute dest delete',
      });
    }
  }

  // Upsert destination
  try {
    await withTimeout(
      supabase.from('route_history').upsert(destPayload, { onConflict: 'route_id,date' }),
      12000,
      'moveDayToRoute dest upsert'
    );
  } catch (e) {
    if (!supabaseUrl || !supabaseAnonKey) throw e;
    await restUpsert({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      onConflict: 'route_id,date',
      body: [destPayload],
      timeoutMs: 12000,
      label: 'REST moveDayToRoute dest upsert',
    });
  }

  // Move operation_codes rows (best-effort)
  try {
    await withTimeout(
      supabase.from('operation_codes').update({ route_id: toRouteId, updated_at: new Date().toISOString() }).eq('route_id', fromRouteId).eq('date', date),
      12000,
      'moveDayToRoute operation_codes update'
    );
  } catch (e) {
    if (supabaseUrl && supabaseAnonKey) {
      try {
        await restWrite({
          supabaseUrl,
          anonKey: supabaseAnonKey,
          token,
          path: '/rest/v1/operation_codes',
          method: 'PATCH',
          body: { route_id: toRouteId, updated_at: new Date().toISOString() },
          query: { route_id: `eq.${fromRouteId}`, date: `eq.${date}` },
          timeoutMs: 12000,
          label: 'REST moveDayToRoute operation_codes update',
        });
      } catch (e2) {
        console.warn('[moveDayToRoute] operation_codes move failed:', e2?.message || e2);
      }
    }
  }

  // Delete source route_history row
  try {
    await withTimeout(
      supabase.from('route_history').delete().eq('route_id', fromRouteId).eq('date', date),
      10000,
      'moveDayToRoute source delete'
    );
  } catch (e) {
    if (!supabaseUrl || !supabaseAnonKey) throw e;
    await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      method: 'DELETE',
      query: { route_id: `eq.${fromRouteId}`, date: `eq.${date}` },
      timeoutMs: 12000,
      label: 'REST moveDayToRoute source delete',
    });
  }

  return { moved: true };
}

export async function updateRouteHistory(id, updates) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  const payload = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  try {
    const { data, error } = await withTimeout(
      supabase.from('route_history').update(payload).eq('id', id).select().maybeSingle(),
      10000,
      'updateRouteHistory'
    );

    if (error) throw error;
    return convertHistoryFieldNames(data);
  } catch (e) {
    console.warn('[updateRouteHistory] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      method: 'PATCH',
      body: payload,
      query: { id: `eq.${id}` },
      timeoutMs: 12000,
      label: 'REST updateRouteHistory',
    });

    const row = Array.isArray(rows) ? rows[0] : rows;
    return convertHistoryFieldNames(row);
  }
}

export async function getRouteHistory(routeId, limit = 90) {
  // supabase-js can hang in some browsers; use a timeout + REST fallback.
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { data, error } = await withTimeout(
      supabase
        .from('route_history')
        .select('*')
        .eq('route_id', routeId)
        .order('date', { ascending: false })
        .limit(limit),
      8000,
      'route_history query'
    );

    if (error) throw error;
    return (data || []).map(convertHistoryFieldNames);
  } catch (e) {
    console.warn('[getRouteHistory] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      path: '/rest/v1/route_history',
      token,
      timeoutMs: 12000,
      label: 'REST route_history fetch',
      query: {
        select: '*',
        route_id: `eq.${routeId}`,
        order: 'date.desc',
        limit: String(limit),
      },
    });

    return (Array.isArray(rows) ? rows : []).map(convertHistoryFieldNames);
  }
}

export async function getTodayRouteHistory(routeId, date) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { data, error } = await withTimeout(
      supabase.from('route_history').select('*').eq('route_id', routeId).eq('date', date).maybeSingle(),
      8000,
      'getTodayRouteHistory'
    );

    if (error) throw error;
    return convertHistoryFieldNames(data);
  } catch (e) {
    console.warn('[getTodayRouteHistory] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      timeoutMs: 12000,
      label: 'REST getTodayRouteHistory',
      query: {
        select: '*',
        route_id: `eq.${routeId}`,
        date: `eq.${date}`,
        limit: '1',
      },
    });

    const row = Array.isArray(rows) ? rows[0] : rows;
    return convertHistoryFieldNames(row);
  }
}

export async function ensureRouteHistoryDay(routeId, date) {
  if (!routeId || !date) throw new Error('Missing routeId/date');

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  // Create a minimal record so Fix-a-Day works even if End Tour never ran.
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('route_history')
        .upsert(
          {
            route_id: routeId,
            date,
            day_type: getDayType(date),
          },
          { onConflict: 'route_id,date' }
        )
        .select()
        .maybeSingle(),
      10000,
      'ensureRouteHistoryDay'
    );

    if (error) throw error;
    return convertHistoryFieldNames(data);
  } catch (e) {
    console.warn('[ensureRouteHistoryDay] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const rows = await restUpsert({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      onConflict: 'route_id,date',
      body: [{ route_id: routeId, date, day_type: getDayType(date) }],
      timeoutMs: 12000,
      label: 'REST ensureRouteHistoryDay',
    });

    const row = Array.isArray(rows) ? rows[0] : rows;
    return convertHistoryFieldNames(row);
  }
}

export async function deleteRouteHistory(id) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { error } = await withTimeout(
      supabase.from('route_history').delete().eq('id', id),
      10000,
      'deleteRouteHistory'
    );

    if (error) throw error;
    return true;
  } catch (e) {
    console.warn('[deleteRouteHistory] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/route_history',
      method: 'DELETE',
      query: { id: `eq.${id}` },
      timeoutMs: 12000,
      label: 'REST deleteRouteHistory',
      prefer: null,
    });

    return true;
  }
}

export async function createRoute(routeData) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  const { session, user } = await safeGetSession(supabase, 5000);
  if (!session?.access_token || !user?.id) {
    throw new Error('User must be authenticated to create a route');
  }

  const payload = {
    user_id: user.id,
    route_number: routeData.routeNumber,
    start_time: routeData.startTime || '07:30',
    tour_length: parseFloat(routeData.tourLength) || 8.5,
    lunch_duration: parseInt(routeData.lunchDuration) || 30,
    comfort_stop_duration: parseInt(routeData.comfortStopDuration) || 10,
    manual_street_time: routeData.manualStreetTime ? parseInt(routeData.manualStreetTime) : null,
  };

  try {
    const { data, error } = await withTimeout(
      supabase.from('routes').insert(payload).select().maybeSingle(),
      10000,
      'createRoute'
    );

    if (error) throw error;
    return data;
  } catch (e) {
    console.warn('[createRoute] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = session.access_token;
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/routes',
      method: 'POST',
      body: [payload],
      timeoutMs: 12000,
      label: 'REST createRoute',
    });

    return Array.isArray(rows) ? rows[0] : rows;
  }
}

export async function getUserRoutes(explicitUserId = null) {
  // IMPORTANT: Do not block route loading on supabase.auth.getSession().
  // On some devices/browsers, getSession can hang or time out.
  // Use getUser() (local) to get the user id, then query routes.

  const withTimeoutUser = (p, ms) => withTimeout(p, ms, 'getUser');

  let userId = explicitUserId || null;

  if (!userId) {
    try {
      const res = await withTimeoutUser(supabase.auth.getUser(), 6000);
      userId = res?.data?.user?.id || null;
    } catch {
      userId = null;
    }
  }

  if (!userId) {
    console.warn('[getUserRoutes] No userId available; returning empty routes');
    return [];
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  // Prefer supabase-js, but it has been hanging for some users even while REST works.
  const withTimeoutRoutes = (p, ms) => withTimeout(p, ms, 'routes query');

  try {
    const { data, error, status } = await withTimeoutRoutes(
      supabase
        .from('routes')
        .select('*')
        .eq('user_id', userId)
        .order('is_active', { ascending: false })
        .order('created_at', { ascending: false }),
      8000
    );

    if (error) throw error;
    return data || [];
  } catch (e) {
    // Fallback to direct REST fetch using the stored access token.
    console.warn('[getUserRoutes] Falling back to REST:', e?.message || e);

    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      path: '/rest/v1/routes',
      token,
      timeoutMs: 12000,
      label: 'REST routes fetch',
      query: {
        select: '*',
        user_id: `eq.${userId}`,
        order: 'is_active.desc,created_at.desc',
      },
    });
    return Array.isArray(rows) ? rows : [];
  }
}

export async function updateRoute(routeId, updates) {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  const updateData = {
    updated_at: new Date().toISOString(),
  };

  if (updates.routeNumber !== undefined) updateData.route_number = updates.routeNumber;
  if (updates.startTime !== undefined) updateData.start_time = updates.startTime;
  if (updates.tourLength !== undefined) updateData.tour_length = parseFloat(updates.tourLength);
  if (updates.lunchDuration !== undefined) updateData.lunch_duration = parseInt(updates.lunchDuration);
  if (updates.comfortStopDuration !== undefined) updateData.comfort_stop_duration = parseInt(updates.comfortStopDuration);
  if (updates.manualStreetTime !== undefined) updateData.manual_street_time = updates.manualStreetTime ? parseInt(updates.manualStreetTime) : null;
  // SPR handling (Dec 27, 2026): the Settings edit path writes it
  // too, normalized; until migration 20261227040000 lands, a write
  // that names the missing column retries without it.
  if (updates.sprHandling !== undefined) updateData.spr_handling = normalizeSprHandling(updates.sprHandling);

  const stripSprHandling = (data) => {
    const copy = { ...data };
    delete copy.spr_handling;
    return copy;
  };

  try {
    const { data, error } = await withTimeout(
      supabase.from('routes').update(updateData).eq('id', routeId).select().maybeSingle(),
      10000,
      'updateRoute'
    );

    if (error) throw error;
    return data;
  } catch (e) {
    const msg = String(e?.message || e);
    if (updateData.spr_handling !== undefined && msg.includes('spr_handling')) {
      const { data, error } = await withTimeout(
        supabase.from('routes').update(stripSprHandling(updateData)).eq('id', routeId).select().maybeSingle(),
        10000,
        'updateRoute (no spr_handling)'
      );
      if (error) throw error;
      return data;
    }

    console.warn('[updateRoute] Falling back to REST:', e?.message || e);
    if (!supabaseUrl || !supabaseAnonKey) throw e;

    const token = getAccessTokenFromStorage();
    const tryRest = async (body) => {
      const rows = await restWrite({
        supabaseUrl,
        anonKey: supabaseAnonKey,
        token,
        path: '/rest/v1/routes',
        method: 'PATCH',
        body,
        query: { id: `eq.${routeId}` },
        timeoutMs: 12000,
        label: 'REST updateRoute',
      });
      return Array.isArray(rows) ? rows[0] : rows;
    };

    try {
      return await tryRest(updateData);
    } catch (e2) {
      const msg2 = String(e2?.message || e2);
      if (updateData.spr_handling !== undefined && msg2.includes('spr_handling')) {
        return tryRest(stripSprHandling(updateData));
      }
      throw e2;
    }
  }
}

// Route deletion deliberately does NOT live here anymore: the
// one shared implementation is services/routeDeleteService.js
// (checklist item 51). This file's bare deleteRoute was the
// second, divergent implementation Settings used to run; it is
// gone so the two entry points can never drift apart again.

export async function getWeekTotalMinutes() {
  // SECURITY/Correctness: must filter by the user's route(s).
  const { user } = await safeGetSession(supabase, 5000);
  if (!user?.id) return 0;

  const today = new Date();
  const weekStart = getWorkweekStart(today);
  const weekEnd = getWorkweekEnd(today);

  const startDateStr = toLocalDateKey(weekStart);
  const endDateStr = toLocalDateKey(weekEnd);

  // Get this user's routes
  let routeIds = [];
  try {
    const { data: routes, error: routesErr } = await withTimeout(
      supabase.from('routes').select('id').eq('user_id', user.id),
      8000,
      'getWeekTotalMinutes routes'
    );
    if (!routesErr && Array.isArray(routes)) routeIds = routes.map((r) => r.id).filter(Boolean);
  } catch (e) {
    console.warn('[getWeekTotalMinutes] Could not load routes:', e?.message || e);
  }

  if (!routeIds.length) return 0;

  const { data, error } = await withTimeout(
    supabase
      .from('route_history')
      .select('office_time, street_time, pm_office_time, route_id')
      .in('route_id', routeIds)
      .gte('date', startDateStr)
      .lt('date', endDateStr),
    8000,
    'getWeekTotalMinutes route_history'
  );

  if (error) {
    console.error('Error fetching week total:', error);
    return 0;
  }

  const totalMinutes = (data || []).reduce((sum, day) => {
    const officeTime = day.office_time || 0;
    const streetTime = day.street_time || 0;
    const pmOfficeTime = day.pm_office_time || 0;
    return sum + officeTime + streetTime + pmOfficeTime;
  }, 0);

  return totalMinutes;
}
