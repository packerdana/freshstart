import { supabase } from '../lib/supabase';
import { withTimeout } from './supabaseRestFallback';
import { fetchWaypointHistory } from './waypointHistoryService';
import { getWaypointsForRoute, updateWaypoint } from './waypointsService';
import { selectDecemberPool } from './perRouteModelService';
import {
  TOSSED_SEGMENT_TAG,
  isTossedSegment,
  withTossedSegmentTag,
  withoutTossedSegmentTag,
  flagWildSegments,
  tossedSegmentsFromRows,
  tossedCountsByDateFromRows,
} from '../utils/segmentToss';
import { isBeforeRouteChange } from '../utils/routeChange';

/**
 * Segment-sample toss (Dana, Dec 26, 2026; rules in
 * utils/segmentToss.js).
 *
 * Storage: the toss marker is a tag in the tossed stop's waypoint
 * notes, the same pattern the Forgot learning rule uses. It is the
 * smallest store that fits: the marker has to live on the exact
 * delivery it describes, survive reload, and be readable at
 * history-build time, and waypointHistoryService already reads
 * every delivery's notes when it builds segment timings. No new
 * table, no migration. The End of Day review and History find
 * tosses by date and route through the waypoint rows themselves,
 * which is reliable because the tag is ON the row for that date.
 *
 * Flagging judges today against the priors the December pool rule
 * selects for this date (selectDecemberPool in
 * perRouteModelService, the same selection the predictions use):
 * December days only once the route has MIN_DECEMBER_DAYS of its
 * own December days, previous months before that and for the rest
 * of the year. The 30-day window is only where the days come from;
 * the pool rule decides which of them count as "usual", so the
 * median a flag quotes is the pool the model predicts from.
 */

export async function getSegmentReviewForDate(routeId, date, streetResetDate = null) {
  const history = await fetchWaypointHistory(routeId, 30);
  const days = Array.isArray(history) ? history : [];
  const today = days.find((d) => d.date === date) || null;
  // Route change (checklist item 52): priors stop at the route's
  // street_reset_date stamp, so flagging judges a day on the
  // changed route against the same post-change pool the
  // predictions use, never against the old territory's segments.
  const priors = days.filter(
    (d) => d.date !== date && !isBeforeRouteChange(d.date, streetResetDate)
  );

  // Same pool the predictions use for this date, so the 5-sample
  // minimum and the median are figured from that pool only. The raw
  // 30-day mix judged December stretches against November medians
  // and let January bad taps hide behind heavy December days.
  const poolDays = selectDecemberPool(priors, date).daysUsed;

  const flags = today ? flagWildSegments(today, poolDays) : [];
  const tossed = (today?.waypoint_timings || [])
    .filter((t) => t && t.tossed)
    .map((t) => ({ name: t.name, sequence: t.sequence, minutes: t.tossedMinutes }));

  return { flags, tossed };
}

async function findDayRow(routeId, date, sequence) {
  const rows = await getWaypointsForRoute(routeId, date);
  const row = (rows || []).find(
    (r) => Number(r?.sequence_number) === Number(sequence) && r?.status === 'completed'
  );
  if (!row) throw new Error('That stop was not found for this day.');
  return row;
}

/** Carrier tapped toss: stamp the tag on that stop's notes. The
 *  sample (and the next segment's) drop out of learning the next
 *  time history is built, which is every prediction and average. */
export async function tossSegmentSample({ routeId, date, sequence }) {
  const row = await findDayRow(routeId, date, sequence);
  if (isTossedSegment(row.notes)) return row;
  return updateWaypoint(row.id, { notes: withTossedSegmentTag(row.notes) });
}

/** Carrier put it back from the End of Day review: same row
 *  lookup, tag stripped, sample and neighbor count again. */
export async function restoreSegmentSample({ routeId, date, sequence }) {
  const row = await findDayRow(routeId, date, sequence);
  if (!isTossedSegment(row.notes)) return row;
  return updateWaypoint(row.id, { notes: withoutTossedSegmentTag(row.notes) || null });
}

/** Tossed stops on any past day, for the History list. */
export async function getTossedSegmentsForDate(routeId, date) {
  const rows = await getWaypointsForRoute(routeId, date);
  return tossedSegmentsFromRows(rows);
}

/** Put one back from History, where the row id and its notes are
 *  already in hand. */
export async function restoreSegmentSampleById(waypointId, notes) {
  return updateWaypoint(waypointId, { notes: withoutTossedSegmentTag(notes) || null });
}

/** How many tossed samples sit on each date for this route, for
 *  the History day-card badge. Best-effort: a failed read returns
 *  an empty map and the badge just does not show; the per-day
 *  list in the expanded day is the real record. */
export async function getTossedCountsByDate(routeId) {
  if (!routeId) return new Map();
  try {
    const { data, error } = await withTimeout(
      supabase
        .from('waypoints')
        .select('date, notes')
        .eq('route_id', routeId)
        .eq('status', 'completed')
        .ilike('notes', `%${TOSSED_SEGMENT_TAG}%`),
      8000,
      'tossed segment counts'
    );
    if (error) throw error;
    return tossedCountsByDateFromRows(data || []);
  } catch {
    return new Map();
  }
}
