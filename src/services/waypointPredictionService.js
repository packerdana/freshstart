import { timeDifference } from '../utils/time';
import { toLocalDateKey } from '../utils/dateKey';
import { fetchWaypointHistory, calculateWaypointAveragesFromDeliveries } from './waypointHistoryService';
import {
  rankSimilarDays,
  buildSegmentDurations,
  computeLivePace,
  describeSimilarWaypointInfo,
  volumesOf,
  MAX_SIMILAR_DAYS,
  MIN_POOL_DAYS_WITH_TIMINGS,
} from './similarWaypointService';

export async function calculateWaypointAverages(routeId, waypointName = null, dateFilter = null) {
  const history = await fetchWaypointHistory(routeId, 30, dateFilter);

  if (!history || history.length === 0) {
    console.log('No waypoint history available for this route');
    return null;
  }

  return calculateWaypointAveragesFromDeliveries(history, waypointName);
}

const SIMILAR_FETCH_DAYS = 30; // closest candidates fetched; segments use the closest 8 with timings

/**
 * Similar-volume segments for today's stops (Dana, Dec 17, 2026), or
 * null when there is not enough to match on — the caller then keeps
 * the recent-average chain, labeled. All the rules live in the pure
 * similarWaypointService; this only fetches waypoint timings for the
 * closest candidate dates (one query, same shape as the old
 * similar-dates fetch; a second only when the pool turns out to have
 * too few days with waypoint times and has to widen).
 */
async function similarSegments(names, routeId, options) {
  const { todayMail, history, targetDateStr, weights } = options || {};
  const volumes = volumesOf(todayMail);
  if (!todayMail || (volumes.dps <= 0 && volumes.pieces <= 0) || !history?.length) {
    return null;
  }
  const target = targetDateStr || toLocalDateKey();

  const withTimings = async (ranked) => {
    const candidates = ranked.slice(0, SIMILAR_FETCH_DAYS);
    if (!candidates.length) return [];
    const fetched = await fetchWaypointHistory(
      routeId, 30, candidates.map((d) => d.date)
    );
    const byDate = new Map((fetched || []).map((d) => [d.date, d.waypoint_timings]));
    return candidates
      .map((d) => ({ ...d, waypoint_timings: byDate.get(d.date) }))
      .filter((d) => (d.waypoint_timings?.length || 0) >= 2);
  };

  let ranking = rankSimilarDays({ todayMail, history, targetDateStr: target, weights });
  if (!ranking) return null;
  let days = await withTimings(ranking.ranked);

  if (days.length < MIN_POOL_DAYS_WITH_TIMINGS && !ranking.poolInfo.widened) {
    const widened = rankSimilarDays({
      todayMail, history, targetDateStr: target, weights, forceWiden: true,
    });
    if (widened) {
      const widenedDays = await withTimings(widened.ranked);
      if (widenedDays.length > days.length) {
        ranking = widened;
        days = widenedDays;
      }
    }
  }
  if (!days.length) return null;

  const selected = days.slice(0, MAX_SIMILAR_DAYS);
  const segments = buildSegmentDurations(names, selected, days.slice(MAX_SIMILAR_DAYS));
  return {
    segments,
    info: {
      method: 'similar-days',
      poolInfo: ranking.poolInfo,
      matchingWeights: ranking.matchingWeights,
      daysUsed: selected.map((d) => ({
        date: d.date,
        distance: Math.round(d.distance),
        dps: d.dps,
        pieces: d.pieces,
        hasBoxholder: d.hasBoxholder,
      })),
      broaderSegments: segments.filter((s) => s.source === 'broader-average').length,
      missingSegments: segments.filter((s) => s.source === 'none').length,
    },
  };
}

export async function predictWaypointTimes(waypoints, startTime, routeId, waypointPauseMinutes = 0, similarDates = null, options = null) {
  const { predictions } = await predictWaypointTimesDetailed(
    waypoints, startTime, routeId, waypointPauseMinutes, similarDates, options
  );
  return predictions;
}

/**
 * Same chain, plus `info`: which days the segments came from, whether
 * the pool widened, and the live pace — so screens can say it plainly
 * (describeSimilarWaypointInfo) instead of the number just moving.
 *
 * options: { todayMail, history, targetDateStr, breakEvents, weights }
 * Without today's volumes and the route's history the chain keeps the
 * old recent-average segments; every current caller passes them.
 */
export async function predictWaypointTimesDetailed(waypoints, startTime, routeId, waypointPauseMinutes = 0, similarDates = null, options = null) {
  // Skip waypoints that are explicitly skipped (e.g., route assistance / gave away portion).
  const input = (waypoints || []).filter((w) => w?.status !== 'skipped');
  const empty = (confidence = 'none') => ({
    predictions: input.map((wp) => ({
      ...wp, predictedTime: null, predictedMinutes: null, confidence,
    })),
    info: null,
  });

  if (!input.length) return { predictions: [], info: null };
  if (!startTime) return empty();

  let baseStartTime = new Date(startTime);
  if (isNaN(baseStartTime.getTime())) {
    const timeMatch = String(startTime).match(/^(\d{1,2}):(\d{2})$/);
    if (!timeMatch) {
      console.error('Invalid start time format:', startTime);
      return empty();
    }
    baseStartTime = new Date();
    baseStartTime.setHours(parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), 0, 0);
  }

  const names = input.map((w) => w.address || w.name);

  let similar = null;
  try {
    similar = await similarSegments(names, routeId, options);
  } catch (e) {
    console.warn('[WAYPOINTS] Similar-day segments unavailable, using recent average:', e?.message || e);
  }

  let segments;
  let info;
  if (similar) {
    segments = similar.segments;
    info = similar.info;
  } else {
    const allAverages = await calculateWaypointAverages(routeId, null, similarDates);
    if (!allAverages?.length) return empty();
    segments = names.map((name, index) => {
      if (index === 0) return { name, minutes: 0, source: 'recent-average', sampleSize: 0 };
      const avg = allAverages.find((a) => a.name === name);
      return avg?.averageDuration != null
        ? { name, minutes: avg.averageDuration, source: 'recent-average', sampleSize: avg.sampleSize }
        : { name, minutes: null, source: 'none', sampleSize: 0 };
    });
    info = {
      method: 'recent-average',
      daysUsed: [],
      broaderSegments: 0,
      missingSegments: segments.filter((s) => s.source === 'none').length,
    };
  }

  // Live pace: only segments with BOTH ends actually completed are
  // evidence (a projected depart is not an actual). Breaks/lunch are
  // handled inside computeLivePace — a segment one fell in is dropped,
  // never counted as slow.
  const actualMs = input.map((w) =>
    w.status === 'completed' && w.delivery_time
      ? new Date(w.delivery_time).getTime()
      : null
  );
  const completedSegments = [];
  for (let i = 1; i < input.length; i++) {
    if (actualMs[i] && actualMs[i - 1] && segments[i]?.minutes != null) {
      completedSegments.push({
        name: names[i],
        predictedMinutes: segments[i].minutes,
        startMs: actualMs[i - 1],
        endMs: actualMs[i],
      });
    }
  }
  const pace = computeLivePace(
    completedSegments, options?.breakEvents || [], waypointPauseMinutes
  );
  info = { ...info, pace, lines: null };
  info.lines = describeSimilarWaypointInfo(info);

  // Waypoint predictions should pause for breaks/lunch.
  // We do NOT alter the between-waypoint duration logic; we just shift future predicted clock times.
  // Restored verbatim Dec 17, 2026 at Dana's direction ("not mess with
  // the lunch"): the whole day's recorded pause, exactly as before
  // 8eda846. The Waypoints live offset that pairs with this is restored
  // too. Do not "fix" this without Dana.
  const pauseMs = Math.max(0, Math.round(Number(waypointPauseMinutes) || 0)) * 60 * 1000;

  let previousWaypointTime = baseStartTime;
  const predictions = input.map((waypoint, index) => {
    if (actualMs[index]) {
      const deliveryTime = new Date(actualMs[index]);
      previousWaypointTime = deliveryTime;
      const elapsed = timeDifference(baseStartTime, deliveryTime);
      return {
        ...waypoint,
        predictedTime: deliveryTime,
        predictedMinutes: elapsed,
        actualMinutes: elapsed,
        confidence: 'actual',
        variance: 0,
      };
    }

    const segment = segments[index];
    // No history for this stop at all: the old flat 6 minutes, now
    // counted in info so the screen can say a stand-in is in there.
    // A 0-minute segment IS data (waypoint #0 is the anchor itself;
    // Dec 17, 2026 anchor audit) and never gets the default.
    const baseMinutes = segment?.minutes ?? 6;
    const durationFromPrevious = baseMinutes * pace.factor;
    const unpaused = new Date(previousWaypointTime.getTime() + durationFromPrevious * 60 * 1000);
    const predictedTime = pauseMs > 0 ? new Date(unpaused.getTime() + pauseMs) : unpaused;
    previousWaypointTime = unpaused;

    return {
      ...waypoint,
      predictedTime,
      predictedMinutes: timeDifference(baseStartTime, predictedTime),
      durationFromPrevious,
      segmentSource: segment?.source || 'none',
      confidence:
        segment?.source === 'similar-days' && segment.sampleSize >= 5
          ? 'high'
          : segment?.minutes != null && segment.sampleSize >= 3
            ? 'medium'
            : 'low',
      sampleSize: segment?.sampleSize || 0,
    };
  });

  return { predictions, info };
}


export function calculateProgressStatus(waypoints, predictions, currentTime) {
  const lastCompleted = waypoints
    .filter(wp => wp.status === 'completed')
    .sort((a, b) => b.order - a.order)[0];

  if (!lastCompleted) {
    return {
      status: 'on-schedule',
      variance: 0,
      message: 'Not started'
    };
  }

  const prediction = predictions.find(p => p.id === lastCompleted.id);

  if (!prediction || !prediction.predictedTime || !lastCompleted.delivery_time) {
    return {
      status: 'on-schedule',
      variance: 0,
      message: 'No prediction data'
    };
  }

  const completedTime = new Date(lastCompleted.delivery_time);
  const variance = timeDifference(prediction.predictedTime, completedTime);

  let status, message;
  if (variance <= -10) {
    status = 'ahead';
    message = `${Math.abs(variance)} min ahead`;
  } else if (variance >= 10) {
    status = 'behind';
    message = `${variance} min behind`;
  } else {
    status = 'on-schedule';
    message = 'On schedule';
  }

  return {
    status,
    variance,
    message,
    lastWaypoint: lastCompleted.address || lastCompleted.name,
    completedAt: completedTime
  };
}

export function estimateReturnTime(waypoints, predictions, startTime) {
  const returnWaypoint = predictions.find(p => {
    const name = p.address || p.name;
    const lower = name?.toLowerCase?.() || '';
    return name === 'Return to PO' || name === 'Return to Post Office' || lower.includes('return');
  });

  if (!returnWaypoint || !returnWaypoint.predictedTime) {
    return null;
  }

  const lastCompleted = waypoints
    .filter(wp => wp.status === 'completed')
    .sort((a, b) => b.order - a.order)[0];

  if (!lastCompleted) {
    return {
      predictedReturnTime: returnWaypoint.predictedTime,
      confidence: returnWaypoint.confidence
    };
  }

  const completedCount = waypoints.filter(wp => wp.status === 'completed').length;
  const totalCount = waypoints.length;
  const progressRatio = completedCount / totalCount;

  let adjustedConfidence = returnWaypoint.confidence;
  if (progressRatio >= 0.75) {
    adjustedConfidence = 'high';
  } else if (progressRatio >= 0.5) {
    adjustedConfidence = 'medium';
  }

  return {
    predictedReturnTime: returnWaypoint.predictedTime,
    confidence: adjustedConfidence,
    progress: Math.round(progressRatio * 100)
  };
}
