import { supabase } from '../lib/supabase';
import { fetchRestJSON, getAccessTokenFromStorage, withTimeout } from './supabaseRestFallback';
import { toLocalDateKey } from '../utils/dateKey';
import { getDayType, getDayTypeLabel, isSameDecemberPool } from '../utils/holidays';
import { offRouteByDate, offRouteOverlapMinutes, OFF_ROUTE_CODES } from '../utils/offRoute';

export async function fetchWaypointHistory(routeId, daysBack = 30, dateFilter = null) {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);
    const cutoffDateStr = toLocalDateKey(cutoffDate);

    const usingFilter = Array.isArray(dateFilter) && dateFilter.length > 0;
    console.log(
      usingFilter
        ? `[WAYPOINT HISTORY] Fetching deliveries for route ${routeId} for ${dateFilter.length} similar day(s)`
        : `[WAYPOINT HISTORY] Fetching deliveries for route ${routeId} since ${cutoffDateStr}`
    );

    // Fetch route_history flags: excluded days AND assistance days are
    // out of waypoint timing. Help days are help-adjusted in the street
    // model (utils/assistance.js), but stops were skipped, so their
    // segment times are not the route's times (Dana, Dec 17, 2026).
    let excludedDates = new Set();
    try {
      let historyQuery = supabase
        .from('route_history')
        .select('date, exclude_from_averages, auxiliary_assistance, assistance_minutes')
        .eq('route_id', routeId);

      if (usingFilter) {
        historyQuery = historyQuery.in('date', dateFilter);
      } else {
        historyQuery = historyQuery.gte('date', cutoffDateStr);
      }

      const { data: excludedRows, error: historyError } = await withTimeout(
        historyQuery,
        5000,
        'route_history exclusion lookup'
      );

      if (!historyError && excludedRows && excludedRows.length > 0) {
        excludedDates = new Set(excludedRows
          .filter(r => r.exclude_from_averages || r.auxiliary_assistance || Number(r.assistance_minutes) > 0)
          .map(r => r.date));
        console.log(`[WAYPOINT HISTORY] Found ${excludedDates.size} excluded days to filter out`);
      }
    } catch (e) {
      console.warn('[WAYPOINT HISTORY] Failed to fetch exclusion flags, continuing without them:', e?.message);
    }

    // Work off route between two marks is not this route's segment
    // time (Dana, Dec 18 2026). Best-effort: no rows = old behavior.
    let offRouteMap = {};
    try {
      let oq = supabase.from('operation_codes')
        .select('date, code, start_time, end_time, duration_minutes')
        .eq('route_id', routeId).in('code', OFF_ROUTE_CODES);
      oq = usingFilter ? oq.in('date', dateFilter) : oq.gte('date', cutoffDateStr);
      const { data: offRows } = await withTimeout(oq, 5000, 'off-route lookup');
      offRouteMap = offRouteByDate(offRows || []);
    } catch { /* keep {} */ }

    let query = supabase
      .from('waypoints')
      .select('date, address, delivery_time, sequence_number')
      .eq('route_id', routeId)
      .eq('status', 'completed');

    if (usingFilter) {
      query = query.in('date', dateFilter);
    } else {
      query = query.gte('date', cutoffDateStr);
    }

    try {
      const { data: deliveries, error } = await withTimeout(
        query
          .order('date', { ascending: false })
          .order('sequence_number', { ascending: true }),
        8000,
        'waypoint history query'
      );

      if (error) {
        console.error('[WAYPOINT HISTORY] Error fetching deliveries:', error);
        return [];
      }

      if (!deliveries || deliveries.length === 0) {
        console.log('[WAYPOINT HISTORY] No historical delivery data found for this route');
        return [];
      }

      // Filter out waypoints from excluded days
      const filteredDeliveries = deliveries.filter(d => !excludedDates.has(d.date));
      console.log(`[WAYPOINT HISTORY] Found ${deliveries.length} delivery records, ${filteredDeliveries.length} after exclusion filter`);

      const historyByDate = groupDeliveriesByDate(filteredDeliveries, offRouteMap);

      // Sort newest → oldest
      historyByDate.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

      console.log(`[WAYPOINT HISTORY] Processed ${historyByDate.length} days of data`);

      return historyByDate;
    } catch (e) {
      console.warn('[WAYPOINT HISTORY] Falling back to REST:', e?.message || e);

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
      const token = getAccessTokenFromStorage();
      if (!supabaseUrl || !anonKey) return [];

      const queryParams = {
        select: 'date,address,delivery_time,sequence_number',
        route_id: `eq.${routeId}`,
        status: 'eq.completed',
        order: 'date.desc,sequence_number.asc',
      };

      if (usingFilter) {
        // Supabase REST supports in() via "in.(a,b,c)"
        queryParams.date = `in.(${dateFilter.join(',')})`;
      } else {
        queryParams.date = `gte.${cutoffDateStr}`;
      }

      const deliveries = await fetchRestJSON({
        supabaseUrl,
        anonKey,
        token,
        path: '/rest/v1/waypoints',
        query: queryParams,
        timeoutMs: 12000,
        label: 'REST waypoint history',
      });

      const list = Array.isArray(deliveries) ? deliveries : [];
      if (!list.length) return [];

      // Filter out waypoints from excluded days (using exclusion set fetched above)
      const filteredList = list.filter(d => !excludedDates.has(d.date));
      console.log(`[WAYPOINT HISTORY] REST fallback: ${list.length} deliveries, ${filteredList.length} after exclusion filter`);

      const historyByDate = groupDeliveriesByDate(filteredList, offRouteMap);
      historyByDate.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      return historyByDate;
    }
  } catch (error) {
    console.error('[WAYPOINT HISTORY] Unexpected error:', error);
    return [];
  }
}

function groupDeliveriesByDate(deliveries, offRouteMap = {}) {
  const dateGroups = {};

  deliveries.forEach(delivery => {
    if (!dateGroups[delivery.date]) {
      dateGroups[delivery.date] = [];
    }
    dateGroups[delivery.date].push(delivery);
  });

  const result = [];

  Object.entries(dateGroups).forEach(([date, dayDeliveries]) => {
    // Sort by sequence number to ensure proper order
    dayDeliveries.sort((a, b) => a.sequence_number - b.sequence_number);

    // Filter to only completed deliveries with valid times
    const completedDeliveries = dayDeliveries.filter(d => d.delivery_time);

    if (completedDeliveries.length === 0) {
      console.warn(`[WAYPOINT HISTORY] No completed deliveries for ${date}, skipping`);
      return;
    }

    // Find the start waypoint (sequence 0 or first with "leave"/"post office")
    const startDelivery = completedDeliveries.find(d =>
      d.sequence_number === 0 ||
      d.address.toLowerCase().includes('leave') ||
      d.address.toLowerCase().includes('post office')
    ) || completedDeliveries[0];

    if (!startDelivery || !startDelivery.delivery_time) {
      console.warn(`[WAYPOINT HISTORY] No valid start time for ${date}, skipping`);
      return;
    }

    const startTime = new Date(startDelivery.delivery_time);

    // ✅ FIX: Calculate duration FROM PREVIOUS WAYPOINT, not from start
    const waypoint_timings = [];
    let previousTime = startTime;

    completedDeliveries.forEach((delivery, index) => {
      const deliveryTime = new Date(delivery.delivery_time);
      
      // Calculate duration from PREVIOUS waypoint (not from start!)
      const durationFromPreviousMs = deliveryTime - previousTime;
      const intervals = offRouteMap[date]?.intervals || [];
      const durationFromPreviousMinutes = Math.round(durationFromPreviousMs / (1000 * 60)
        - offRouteOverlapMinutes(previousTime.getTime(), deliveryTime.getTime(), intervals));

      // Guardrail: ignore obviously bad segment durations (usually caused by forgetting to end a day
      // or a bad timestamp). Cap to keep predictions sane.
      const SAFE_MAX_SEGMENT_MINUTES = 180;
      
      // Also calculate cumulative time from start (for reference/debugging)
      const cumulativeMs = deliveryTime - startTime;
      const cumulativeMinutes = Math.round(cumulativeMs / (1000 * 60)
        - offRouteOverlapMinutes(startTime.getTime(), deliveryTime.getTime(), intervals));

      const safeSegment = Math.max(0, Math.min(SAFE_MAX_SEGMENT_MINUTES, durationFromPreviousMinutes));

      waypoint_timings.push({
        name: delivery.address,
        durationFromPrevious: safeSegment, // ← DURATION!
        cumulativeFromStart: Math.max(0, cumulativeMinutes), // ← For reference
        timestamp: delivery.delivery_time,
        sequence: delivery.sequence_number,
        isStart: index === 0
      });

      // Update previous time for next waypoint
      previousTime = deliveryTime;
    });

    console.log(`[WAYPOINT HISTORY] ${date}: Calculated durations for ${waypoint_timings.length} waypoints`);

    result.push({
      date,
      waypoint_timings
    });
  });

  return result;
}

export function calculateWaypointAveragesFromDeliveries(history, waypointName = null) {
  if (!history || history.length === 0) {
    console.log('[WAYPOINT HISTORY] No history data to calculate averages from');
    return null;
  }

  console.log(`[WAYPOINT HISTORY] Calculating duration averages from ${history.length} days of data`);

  if (waypointName) {
    // Calculate average for single waypoint
    const waypointData = [];

    history.forEach(day => {
      const waypoint = day.waypoint_timings?.find(w => w.name === waypointName);
      if (waypoint && typeof waypoint.durationFromPrevious === 'number') {
        waypointData.push(waypoint.durationFromPrevious);
      }
    });

    if (waypointData.length === 0) {
      return null;
    }

    const avgDuration = waypointData.reduce((sum, time) => sum + time, 0) / waypointData.length;

    return {
      name: waypointName,
      averageDuration: Math.round(avgDuration), // ← DURATION FROM PREVIOUS!
      sampleSize: waypointData.length,
      confidence: waypointData.length >= 10 ? 'high' : waypointData.length >= 5 ? 'medium' : 'low'
    };
  }

  // Calculate averages for all waypoints
  const waypointMap = new Map();

  history.forEach(day => {
    if (!day.waypoint_timings) return;

    day.waypoint_timings.forEach(waypoint => {
      if (!waypointMap.has(waypoint.name)) {
        waypointMap.set(waypoint.name, []);
      }
      if (typeof waypoint.durationFromPrevious === 'number') {
        waypointMap.get(waypoint.name).push(waypoint.durationFromPrevious);
      }
    });
  });

  const averages = [];
  waypointMap.forEach((durations, name) => {
    if (durations.length === 0) return;

    const avgDuration = durations.reduce((sum, time) => sum + time, 0) / durations.length;
    
    averages.push({
      name,
      averageDuration: Math.round(avgDuration), // ← DURATION FROM PREVIOUS!
      sampleSize: durations.length,
      confidence: durations.length >= 10 ? 'high' : durations.length >= 5 ? 'medium' : 'low'
    });
  });

  console.log(`[WAYPOINT HISTORY] Calculated duration averages for ${averages.length} waypoints:`,
    averages.map(a => `${a.name}: ${a.averageDuration}min from prev (n=${a.sampleSize})`).join(', '));

  return averages;
}

export function calculatePaceBaselineBySequence(historyDays) {
  // historyDays: [{date, waypoint_timings: [{sequence, cumulativeFromStart}]}]
  const bySequence = new Map();

  historyDays.forEach(day => {
    day.waypoint_timings?.forEach(wp => {
      if (typeof wp.sequence !== 'number') return;
      if (typeof wp.cumulativeFromStart !== 'number') return;
      if (!bySequence.has(wp.sequence)) bySequence.set(wp.sequence, []);
      bySequence.get(wp.sequence).push(wp.cumulativeFromStart);
    });
  });

  const avgBySequence = new Map();
  bySequence.forEach((values, seq) => {
    if (!values.length) return;
    const avg = values.reduce((s, v) => s + v, 0) / values.length;
    avgBySequence.set(seq, Math.round(avg));
  });

  return avgBySequence;
}

export async function fetchPaceBaselineForDate(routeId, targetDateStr, daysNeeded = 10, daysBack = 180) {
  const targetDayType = getDayType(targetDateStr);
  const history = await fetchWaypointHistory(routeId, daysBack);

  // Filter to same day type (day-after-holiday overrides Monday per Dana)
  const sameTypeDays = history.filter(day => getDayType(day.date) === targetDayType);

  // Dana's December rule (Dec 12, 2026): December pace baselines come from
  // December days only, and December days don't feed other months. Fall back
  // to all same-type days when December history is still too thin.
  const decemberScopedDays = sameTypeDays.filter(day => isSameDecemberPool(day.date, targetDateStr));
  const poolDays = decemberScopedDays.length >= 3 ? decemberScopedDays : sameTypeDays;

  // Newest → oldest; keep last N days
  const picked = poolDays.slice(0, daysNeeded);
  const avgBySequence = calculatePaceBaselineBySequence(picked);

  return {
    dayType: getDayTypeLabel(targetDayType),
    dayTypeId: targetDayType,
    decemberPool: poolDays === decemberScopedDays,
    sampleSize: picked.length,
    avgBySequence
  };
}

