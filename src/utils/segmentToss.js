/**
 * Segment-sample toss rules (Dana, Dec 26, 2026).
 *
 * A time between two stops can be wild because of a bad tap: the
 * carrier forgot to tap a stop until much later (super long), or
 * double-tapped (super short, even zero). Today the only guardrail
 * is the 180-minute clamp when history is built, and a capped 180
 * in a stretch that usually takes 8 minutes still bends every
 * average it lands in. There is no per-sample exclusion.
 *
 * Dana's design, exactly:
 * - The app FLAGS a wild sample automatically. It never tosses
 *   one on its own. A genuinely hard day looks just like a bad
 *   tap, and only the carrier knows which it was.
 * - At End of Day the carrier sees the flagged stretches and can
 *   toss one with a tap. Only a tap excludes.
 * - Tossing excludes that day's sample for the segment AND the
 *   next segment's sample from the same day: the next stretch
 *   started from the same bad tap, so its time is not honest
 *   either. Same chain principle as the no-estimate Forgot rule
 *   in utils/forgotLearning.js.
 * - Tossed samples stay visible (History lists them) and can be
 *   put back. Nothing vanishes silently.
 *
 * The marker rides the waypoint's notes tag, the same pattern the
 * Forgot rule uses: the write side (segmentTossService) stamps the
 * tag on the stop whose segment was tossed; the read side
 * (waypointHistoryService.groupDeliveriesByDate) honors it when it
 * turns past days into segment timings, so every learning and
 * averaging path sees the same samples.
 */

export const TOSSED_SEGMENT_TAG = 'Tossed segment sample';

export function isTossedSegment(notes) {
  return typeof notes === 'string' && notes.includes(TOSSED_SEGMENT_TAG);
}

/** Notes with the toss tag appended (once), separator style
 *  matching the Forgot tags ('note • tag'). */
export function withTossedSegmentTag(notes) {
  const base = typeof notes === 'string' ? notes.trim() : '';
  if (isTossedSegment(base)) return base;
  return base ? `${base} • ${TOSSED_SEGMENT_TAG}` : TOSSED_SEGMENT_TAG;
}

/** Notes with the toss tag removed; the rest of the note is kept. */
export function withoutTossedSegmentTag(notes) {
  if (typeof notes !== 'string') return notes ?? null;
  const cleaned = notes
    .replace(new RegExp(`\\s*•?\\s*${TOSSED_SEGMENT_TAG}`, 'g'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Does this stop's segment sample stay out of learning?
 * - Its own sample is out when the carrier tossed it.
 * - The next stop's sample is out when the previous stop was
 *   tossed (its start point was the bad tap) or was a no-estimate
 *   Forgot mark (same chain principle, pre-existing rule).
 */
export function segmentSampleExcluded({ tossed = false, previousTossed = false, previousNoEstimate = false } = {}) {
  return Boolean(tossed || previousTossed || previousNoEstimate);
}

// --- Flagging ------------------------------------------------------

/** Prior timed samples a segment needs before the app may judge
 *  one of its times as wild. Below this there is no "usual" yet,
 *  so nothing is flagged, the same honesty bar as elsewhere. */
export const OUTLIER_MIN_SAMPLES = 5;

/** A sample is wild when it runs past 3x the segment's usual
 *  (median) time, or under a third of it. */
export const OUTLIER_HIGH_FACTOR = 3;
export const OUTLIER_LOW_DIVISOR = 3;

/** A segment whose usual time is under a minute cannot be judged
 *  by ratios honestly (rounding alone swings it), so it is never
 *  flagged. */
export const OUTLIER_MIN_MEDIAN_MINUTES = 1;

export function medianOf(values) {
  const sorted = (values || []).filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Prior samples per segment name from history days, in the shape
 * fetchWaypointHistory returns ({ waypoint_timings: [...] }).
 * Only real numbers count; a null durationFromPrevious is a sample
 * already out (tossed, or downstream of one) and teaches nothing.
 */
export function segmentSamplesByName(historyDays) {
  const byName = new Map();
  for (const day of historyDays || []) {
    for (const t of day?.waypoint_timings || []) {
      const v = t?.durationFromPrevious;
      if (typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (!byName.has(t.name)) byName.set(t.name, []);
      byName.get(t.name).push(v);
    }
  }
  return byName;
}

/**
 * Today's wild segments: [{ name, sequence, minutes,
 * medianMinutes, sampleSize }]. Judged against PRIOR days only
 * (the caller passes them separately); today never judges itself.
 * The anchor stop, untimed entries, segments with too few prior
 * samples, and sub-minute segments are never flagged.
 */
export function flagWildSegments(todayDay, priorDays) {
  const samples = segmentSamplesByName(priorDays);
  const flags = [];
  (todayDay?.waypoint_timings || []).forEach((t, index) => {
    if (!t || index === 0 || t.isStart) return;
    const minutes = t.durationFromPrevious;
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return;
    const prior = samples.get(t.name) || [];
    if (prior.length < OUTLIER_MIN_SAMPLES) return;
    const median = medianOf(prior);
    if (median == null || median < OUTLIER_MIN_MEDIAN_MINUTES) return;
    if (minutes > median * OUTLIER_HIGH_FACTOR || minutes * OUTLIER_LOW_DIVISOR < median) {
      flags.push({
        name: t.name,
        sequence: t.sequence,
        minutes,
        medianMinutes: Math.round(median),
        sampleSize: prior.length,
      });
    }
  });
  return flags;
}

/**
 * Tossed counts per date from raw waypoint rows ({ date, notes }),
 * for the History day-card badge: Map<date, count>.
 */
export function tossedCountsByDateFromRows(rows) {
  const map = new Map();
  for (const r of rows || []) {
    if (!r?.date || !isTossedSegment(r.notes)) continue;
    map.set(r.date, (map.get(r.date) || 0) + 1);
  }
  return map;
}

/**
 * The tossed stops on one day's raw waypoint rows, for the History
 * list and its Put it back button: [{ waypointId, name, sequence,
 * minutes, notes }]. Minutes are display only, figured from the
 * recorded tap times with the same 0..180 guardrail history uses;
 * the learned sample itself is nulled back in
 * waypointHistoryService, which is the number that matters.
 */
export function tossedSegmentsFromRows(rows) {
  const completed = (rows || [])
    .filter((r) => r && r.status === 'completed' && r.delivery_time)
    .slice()
    .sort((a, b) => (a.sequence_number || 0) - (b.sequence_number || 0));
  const tossed = [];
  let previousTime = null;
  for (const row of completed) {
    const time = new Date(row.delivery_time).getTime();
    let minutes = null;
    if (previousTime != null && Number.isFinite(time)) {
      minutes = Math.max(0, Math.min(180, Math.round((time - previousTime) / 60000)));
    }
    if (isTossedSegment(row.notes)) {
      tossed.push({
        waypointId: row.id,
        name: row.address,
        sequence: row.sequence_number,
        minutes,
        notes: row.notes || null,
      });
    }
    if (Number.isFinite(time)) previousTime = time;
  }
  return tossed;
}
