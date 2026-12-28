import { toLocalDateKey } from '../utils/dateKey';
import { isReturnToOfficeWaypoint } from '../utils/recoveredDay';
import { activeAnchorSegments, recordedPauseSlots } from '../utils/usualPauses';
import { fetchWaypointHistory, calculateWaypointAveragesFromDeliveries } from './waypointHistoryService';
import {
  rankSimilarDays,
  buildSegmentDurations,
  buildPredictionChain,
  computeLivePace,
  describeSimilarWaypointInfo,
  trimStopName,
  volumesOf,
  MAX_SIMILAR_DAYS,
  MIN_POOL_DAYS_WITH_TIMINGS,
} from './similarWaypointService';

export async function calculateWaypointAverages(routeId, waypointName = null, dateFilter = null) {
  const history = await fetchWaypointHistory(routeId, 30, dateFilter);

  if (!history || history.length === 0) {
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

  // Route change (checklist item 52): the route's street_reset_date
  // stamp rides in on the options; segment sampling never reaches
  // across it, including on the widened retry below.
  const streetResetDate = options?.streetResetDate ?? null;
  let ranking = rankSimilarDays({ todayMail, history, targetDateStr: target, weights, streetResetDate });
  if (!ranking) return null;
  let days = await withTimings(ranking.ranked);

  if (days.length < MIN_POOL_DAYS_WITH_TIMINGS && !ranking.poolInfo.widened) {
    const widened = rankSimilarDays({
      todayMail, history, targetDateStr: target, weights, forceWiden: true, streetResetDate,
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

  // History-average fallback (build .70): the fetched pools above
  // only ever see the ranked candidate dates (~30 days). A segment
  // timed only in older history read as "no history" and broke the
  // chain. Fetch the route's FULL waypoint history for the fallback
  // map — one extra query, only on this path — never reaching
  // across a route change, same as every other pool here.
  let fullHistory = [];
  try {
    const fetched = await fetchWaypointHistory(routeId, 3650);
    fullHistory = (fetched || []).filter(
      (d) => !streetResetDate || (d.date && d.date >= streetResetDate)
    );
  } catch (e) {
    console.warn('[WAYPOINTS] Full-history fallback fetch unavailable:', e?.message || e);
  }

  const selected = days.slice(0, MAX_SIMILAR_DAYS);
  const segments = buildSegmentDurations(names, selected, days.slice(MAX_SIMILAR_DAYS), {
    fullHistory,
    routeHistoryDays: history?.length || 0,
  });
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
      historySegments: segments.filter((s) => s.source === 'history-average').length,
      standinSegments: segments.filter((s) => s.source === 'route-median').length,
      missingSegments: segments.filter((s) => s.source === 'none').length,
    },
  };
}

/**
 * Same chain, plus `info`: which days the segments came from, whether
 * the pool widened, and the live pace — so screens can say it plainly
 * (describeSimilarWaypointInfo) instead of the number just moving.
 *
 * options: { todayMail, history, targetDateStr, breakEvents, weights,
 *   usualPauses } — usualPauses is the route's anchored usual breaks
 *   and lunch (utils/usualPauses); it only ever takes segments OUT
 *   of the live pace evidence, never adds time.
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

  // Today's stop names are matched trimmed everywhere (build .70):
  // a name carrying a stray trailing space is the same stop as its
  // trimmed history. The waypoint rows themselves keep their saved
  // spelling; only the matching keys are normalized.
  const names = input.map((w) => trimStopName(w.address || w.name));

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
      const avg = allAverages.find((a) => trimStopName(a.name) === name);
      return avg?.averageDuration != null
        ? { name, minutes: avg.averageDuration, source: 'recent-average', sampleSize: avg.sampleSize }
        : { name, minutes: null, source: 'none', sampleSize: 0 };
    });
    info = {
      method: 'recent-average',
      daysUsed: [],
      broaderSegments: 0,
      historySegments: 0,
      standinSegments: 0,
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
        endIndex: i,
        predictedMinutes: segments[i].minutes,
        startMs: actualMs[i - 1],
        endMs: actualMs[i],
      });
    }
  }
  // Usual breaks and lunch (Dec 27, 2026): the carrier's anchored
  // marks resolve to segment positions whose pace evidence is set
  // aside, the same as a recorded pause. A slot recorded with the
  // timer today replaces its anchor (the recorded event's own
  // timestamps do the work through breakEvents above). Anchors are
  // positions only: nothing here touches waypointPauseMinutes, so an
  // anchor can never stack a second pause on top of the one already
  // inside the learned segment times. A mark before the first stop
  // resolves to no segment end (that stretch is never pace evidence)
  // and only shows up in the resolution's active/replaced slots.
  const anchors = activeAnchorSegments({
    anchors: options?.usualPauses ?? null,
    recordedSlots: recordedPauseSlots(options?.breakEvents || []),
    waypoints: input,
  });
  const pace = computeLivePace(
    completedSegments, options?.breakEvents || [], waypointPauseMinutes,
    anchors.segmentEnds
  );
  info = { ...info, pace, usualPauses: anchors, lines: null };
  info.lines = describeSimilarWaypointInfo(info);

  // Waypoint predictions should pause for breaks/lunch.
  // We do NOT alter the between-waypoint duration logic; we just shift future predicted clock times.
  // Restored verbatim Dec 17, 2026 at Dana's direction ("not mess with
  // the lunch"): the whole day's recorded pause, exactly as before
  // 8eda846. The Waypoints live offset that pairs with this is restored
  // too. Do not "fix" this without Dana.
  const pauseMs = Math.max(0, Math.round(Number(waypointPauseMinutes) || 0)) * 60 * 1000;

  // The chain itself is pure logic in similarWaypointService
  // (buildPredictionChain): a segment priced null gets NO
  // prediction and stops the chain until an actual completion
  // re-anchors it (Dana's rule, Dec 23/26, 2026 — better silent
  // than wrong). Since build .70 the segment builder prices a
  // segment from the route's full history first, with a labeled
  // stand-in only on established routes, so a null reaches the
  // chain only when there is genuinely nothing to price from.
  const predictions = buildPredictionChain({
    input, segments, actualMs, baseStartTime,
    paceFactor: pace.factor, pauseMs,
  });

  return { predictions, info };
}

export function estimateReturnTime(waypoints, predictions, startTime) {
  // The one Return to Office finder (utils/recoveredDay, shared with
  // the Street screen and the recovered-day close): sequence 99, or a
  // name carrying both "return" and "post office". The loose
  // name-contains-"return" match that used to live here could anchor
  // the headline clock-out to a mid-route return-to-sender stop
  // (checklist item 8, Dec 27, 2026). No match keeps the old answer:
  // null, no return estimate, rather than a guess.
  const returnWaypoint = predictions.find(p => isReturnToOfficeWaypoint(p));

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
