import { supabase } from '../lib/supabase';
import { fetchRestJSON, getAccessTokenFromStorage, withTimeout } from './supabaseRestFallback';
import { toLocalDateKey } from '../utils/dateKey';
import { getDayType, getDayTypeLabel, isSameDecemberPool } from '../utils/holidays';
import { carveOutByDate, offRouteOverlapMinutes, OFF_ROUTE_CODES, PICKUP_CODES } from '../utils/offRoute';
import { trimStopName } from './similarWaypointService';
import { isNoEstimateForgot } from '../utils/forgotLearning';
import { isTossedSegment, segmentSampleExcluded } from '../utils/segmentToss';
import { isSidewaysDay } from '../utils/sideways';
import { isSplitDay } from '../utils/splitDay';
import { isExaminationDay } from '../utils/examinationDay';

export async function fetchWaypointHistory(routeId, daysBack = 30, dateFilter = null) {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysBack);
    const cutoffDateStr = toLocalDateKey(cutoffDate);

    const usingFilter = Array.isArray(dateFilter) && dateFilter.length > 0;

    // Fetch route_history flags: excluded days, assistance days AND
    // sideways days are out of waypoint timing. Help days are
    // help-adjusted in the street model (utils/assistance.js), but
    // stops were skipped, so their segment times are not the route's
    // times (Dana, Dec 17, 2026). Sideways days (utils/sideways.js)
    // ran out of order, so their segment times are not the route's
    // times either; the marker rides the daily_log JSON. Split days
    // (utils/splitDay.js) are out for the same reason: the segment
    // chain has an office-sized hole in the middle of it.
    // Examination days (build .118, item 132) are out as well: a
    // 3999 day's segments were run under an examiner, and a
    // no-waypoints one recorded none at all.
    let excludedDates = new Set();
    try {
      const runFlagsQuery = (cols) => {
        let q = supabase.from('route_history').select(cols).eq('route_id', routeId);
        q = usingFilter ? q.in('date', dateFilter) : q.gte('date', cutoffDateStr);
        return withTimeout(q, 5000, 'route_history exclusion lookup');
      };

      let { data: excludedRows, error: historyError } = await runFlagsQuery(
        'date, exclude_from_averages, auxiliary_assistance, assistance_minutes, daily_log'
      );

      // Older DB without daily_log: retry without it rather than lose
      // every exclusion (the sideways check just finds no markers).
      if (historyError && String(historyError.message || historyError).includes('daily_log')) {
        ({ data: excludedRows, error: historyError } = await runFlagsQuery(
          'date, exclude_from_averages, auxiliary_assistance, assistance_minutes'
        ));
      }

      if (!historyError && excludedRows && excludedRows.length > 0) {
        excludedDates = new Set(excludedRows
          .filter(r => r.exclude_from_averages || r.auxiliary_assistance || Number(r.assistance_minutes) > 0 || isSidewaysDay(r) || isSplitDay(r) || isExaminationDay(r))
          .map(r => r.date));
      }
    } catch (e) {
      console.warn('[WAYPOINT HISTORY] Failed to fetch exclusion flags, continuing without them:', e?.message);
    }

    // Work off route between two marks is not this route's segment
    // time (Dana, Dec 18 2026). Package pickup time (build .71) is
    // not segment time either: a timed pickup's overlap comes out
    // of the segment it fell inside, or twelve minutes loading a
    // pickup would teach the model the drive takes twelve minutes
    // longer. carveOutByDate merges both code sets for THIS
    // derivation only; the pickup minutes stay in the day's street
    // time, pay, and accuracy, which never read this map.
    // Best-effort: no rows = old behavior.
    let offRouteMap = {};
    try {
      let oq = supabase.from('operation_codes')
        .select('date, code, start_time, end_time, duration_minutes')
        .eq('route_id', routeId).in('code', [...OFF_ROUTE_CODES, ...PICKUP_CODES]);
      oq = usingFilter ? oq.in('date', dateFilter) : oq.gte('date', cutoffDateStr);
      const { data: offRows } = await withTimeout(oq, 5000, 'off-route lookup');
      offRouteMap = carveOutByDate(offRows || []);
    } catch { /* keep {} */ }

    let query = supabase
      .from('waypoints')
      .select('date, address, delivery_time, sequence_number, notes')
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
        return [];
      }

      // Filter out waypoints from excluded days
      const filteredDeliveries = deliveries.filter(d => !excludedDates.has(d.date));

      const historyByDate = groupDeliveriesByDate(filteredDeliveries, offRouteMap);

      // Sort newest → oldest
      historyByDate.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

      return historyByDate;
    } catch (e) {
      console.warn('[WAYPOINT HISTORY] Falling back to REST:', e?.message || e);

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
      const token = getAccessTokenFromStorage();
      if (!supabaseUrl || !anonKey) return [];

      const queryParams = {
        select: 'date,address,delivery_time,sequence_number,notes',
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
    // Forgot learning rule (board meeting Dec 23, 2026): a Forgot mark
    // made when its segment had no planned estimate (tag carries
    // "no estimate", see utils/forgotLearning.js) teaches nothing.
    // Its timing entry is left out entirely, and the NEXT stop's
    // segment gets durationFromPrevious null: its true start point is
    // the unrecorded real arrival, so that segment has no honest
    // sample from this day either. The chain clock still advances
    // through the mark so later stops keep true cumulative times.
    let previousWasNoEstimate = false;
    // Tossed segment samples (Dana, Dec 26, 2026, see
    // utils/segmentToss.js): when the carrier tosses a wild segment
    // at End of Day, the tag rides that stop's notes. The stop's own
    // entry stays (its arrival really happened, cumulative times
    // stay true) but its durationFromPrevious is null, so no
    // learning or averaging path counts it, and the NEXT stop's
    // segment is null too: it started from the same bad tap. The
    // would-be duration rides along as tossedMinutes so the review
    // screens can still show the number the carrier tossed.
    let previousWasTossed = false;

    completedDeliveries.forEach((delivery, index) => {
      const deliveryTime = new Date(delivery.delivery_time);
      const noEstimate = isNoEstimateForgot(delivery.notes);
      const tossed = isTossedSegment(delivery.notes);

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

      if (!noEstimate) {
        const excluded = segmentSampleExcluded({
          tossed,
          previousTossed: previousWasTossed,
          previousNoEstimate: previousWasNoEstimate,
        });
        waypoint_timings.push({
          name: delivery.address,
          durationFromPrevious: excluded ? null : safeSegment, // ← DURATION!
          cumulativeFromStart: Math.max(0, cumulativeMinutes), // ← For reference
          timestamp: delivery.delivery_time,
          sequence: delivery.sequence_number,
          isStart: index === 0,
          ...(tossed ? { tossed: true, tossedMinutes: safeSegment } : {})
        });
      }

      previousWasNoEstimate = noEstimate;
      previousWasTossed = tossed;

      // Update previous time for next waypoint
      previousTime = deliveryTime;
    });

    result.push({
      date,
      waypoint_timings
    });
  });

  return result;
}

export function calculateWaypointAveragesFromDeliveries(history, waypointName = null) {
  if (!history || history.length === 0) {
    return null;
  }

  if (waypointName) {
    // Calculate average for single waypoint
    const waypointData = [];

    history.forEach(day => {
      const waypoint = day.waypoint_timings?.find(w => trimStopName(w.name) === trimStopName(waypointName));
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
      // Group on the trimmed name (build .70): rows saved with a
      // stray trailing space and rows saved trimmed are one stop.
      const key = trimStopName(waypoint.name);
      if (!waypointMap.has(key)) {
        waypointMap.set(key, []);
      }
      if (typeof waypoint.durationFromPrevious === 'number') {
        waypointMap.get(key).push(waypoint.durationFromPrevious);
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

