import { getDayType } from '../utils/holidays.js';
import { timeDifference } from '../utils/time.js';
import { isBeforeRouteChange } from '../utils/routeChange.js';
import { countDecemberExaminationDays } from '../utils/examinationDay.js';
import {
  cleanHistoryForModel,
  fitRouteModel,
  POOLED_WEIGHTS,
  selectDecemberPool,
} from './perRouteModelService.js';

/**
 * similarWaypointService — TEST BUILD (branch: per-route-model-test)
 *
 * Similar-volume waypoint durations, per route, plus live pace
 * (Dana's design, Dec 17, 2026). Pure logic only: no Supabase, no
 * clock of its own — callers fetch the data and pass it in, so every
 * rule here is unit-testable (scripts/test-similar-waypoints.mjs).
 *
 * Why: waypoint predictions used the last 30 days' average segment
 * durations, whatever the mail was. On a heavy or boxholder day the
 * morning model knew, but the moment a waypoint was completed the
 * chain took over with average segments and the day "jumped". Now the
 * segments come from THIS route's own closest days by volume.
 *
 * The matching weights are the route's OWN fitted street-time weights
 * (perRouteModelService: DPS, parcels+SPRs pieces, boxholder, day
 * type, already shrunk toward the pooled all-routes weights when the
 * route is thin). Every route is different: if door-to-doors slow a
 * route by 45 minutes, a boxholder mismatch counts 45 minutes in its
 * distance; if they cost Dana's route 5, it counts 5. Distance is in
 * predicted street minutes per factor, combined root-sum-square, so
 * units (thousands of DPS vs one boxholder) never dominate and one
 * huge mismatch cannot hide inside a sum.
 *
 * Flats and letters: the per-route fit gives them NO street weight
 * (Dec 12, 2026 analysis: they are office time on every route with
 * enough data). They are kept here only as a light tie-break, labeled
 * as such, never dressed up as fitted weights.
 *
 * December: same rule as the street model — December days only once
 * this route has MIN_DECEMBER_DAYS of its own December days, then
 * December only; before that, previous months. The selection itself
 * is selectDecemberPool in perRouteModelService, the ONE place the
 * rule lives, shared with the street model and the segment flagging.
 * The one honest
 * exception: if the pool has too few days WITH waypoint times to build
 * segments from, the pool widens and the UI says so plainly instead
 * of pretending.
 *
 * Live pace: once enough of today is done, actual segment time vs the
 * similar days' segments, eased in (shrunk toward 1 by how much of
 * the route the evidence covers) and clamped, applied to the segments
 * still to come. A segment a break or lunch fell inside is dropped
 * from the pace evidence entirely, both sides: breaks are not slow
 * pace, and the historical segment may itself contain that day's
 * lunch, so neither side of it is clean evidence. A segment holding
 * one of the carrier's USUAL pauses (the anchored marks in
 * utils/usualPauses, Dec 27, 2026) is dropped the same way: the
 * anchor supplies the overlap knowledge without a timer tap, and it
 * never adds a minute anywhere, because the pause is already inside
 * the learned segment times.
 */

export const MAX_SIMILAR_DAYS = 8; // closest days segments are built from
export const MIN_POOL_DAYS_WITH_TIMINGS = 3; // below this the pool widens, labeled
export const CLOSE_DISTANCE_MINUTES = 35; // median distance past this = "no really close days"
export const FLATS_TIEBREAK_MIN_PER_FOOT = 1.0; // tie-break only, NOT a fitted street weight
export const LETTERS_TIEBREAK_MIN_PER_FOOT = 0.5;

// Live pace evidence and guardrails.
export const PACE_MIN_SEGMENTS = 3;
export const PACE_MIN_PREDICTED_MINUTES = 45; // 2 long segments can qualify on minutes alone
export const PACE_SHRINKAGE_MINUTES = 60; // evidence weight = predicted / (predicted + this)
export const PACE_FACTOR_LIMITS = [0.8, 1.35]; // never promise a sprint, never panic

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Stop-name identity (build .70, Dec 28, 2026). Names are matched
 * TRIMMED everywhere segments are keyed: a stop saved for most of a
 * year as "1254 Heritage Ct " (trailing space) and re-saved trimmed
 * on Dec 27 is the same stop, and its 47 timed samples belong to it.
 * Before this, exact-string matching found zero of them, the
 * segment nulled, the chain broke, and the End of Tour card
 * vanished. Historical rows are never rewritten; matching bridges
 * the spellings on its own.
 */
export function trimStopName(v) {
  return String(v ?? '').trim();
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Guardrails on the fitted weights before they are used as distances.
 * The fit already shrinks toward the pooled weights by sample size;
 * this only stops an unstable thin fit from saying parcels speed a
 * route up, or swinging the matching by hours. A boxholder weight at
 * or under zero is KEPT near zero on purpose: some routes genuinely
 * absorb door-to-doors, and forcing the pooled 31.5 minutes on them
 * would be the universal-weights mistake this design rejects.
 */
export function sanitizeMatchingWeights(weights) {
  const w = weights || {};
  const positiveOrPooled = (v, pooled) =>
    Number.isFinite(v) && v > 0 ? v : pooled;
  const finiteOrPooled = (v, pooled) => (Number.isFinite(v) ? v : pooled);
  return {
    dpsPer100: clamp(positiveOrPooled(w.dpsPer100, POOLED_WEIGHTS.dpsPer100), 0.5, 10),
    piecesPerPiece: clamp(
      positiveOrPooled(w.piecesPerPiece, POOLED_WEIGHTS.piecesPerPiece), 0.03, 0.8
    ),
    boxholderMin: clamp(finiteOrPooled(w.boxholderMin, POOLED_WEIGHTS.boxholderMin), 0, 90),
    mondayMin: clamp(finiteOrPooled(w.mondayMin, POOLED_WEIGHTS.mondayMin), -30, 90),
    saturdayMin: clamp(finiteOrPooled(w.saturdayMin, POOLED_WEIGHTS.saturdayMin), -60, 60),
    dayAfterHolidayMin: clamp(
      finiteOrPooled(w.dayAfterHolidayMin, POOLED_WEIGHTS.dayAfterHolidayMin), 0, 120
    ),
  };
}

function dayTypeEffect(weights, dayType) {
  if (dayType === 'monday') return weights.mondayMin;
  if (dayType === 'saturday') return weights.saturdayMin;
  if (dayType === 'day-after-holiday') return weights.dayAfterHolidayMin;
  return 0;
}

export function volumesOf(mail) {
  const parcels = num(mail?.parcels);
  const sprs = num(mail?.sprs ?? mail?.spurs);
  return {
    dps: num(mail?.dps),
    parcels,
    sprs,
    pieces: mail?.pieces != null ? num(mail.pieces) : parcels + sprs,
    flats: num(mail?.flats),
    letters: num(mail?.letters),
    hasBoxholder: !!mail?.hasBoxholder,
  };
}

/**
 * Distance between today and one past day, in predicted street
 * minutes on THIS route. Returns { distance, parts } where parts are
 * the per-factor minute mismatches (for tests and honest display).
 */
export function volumeDistance(todayMail, todayDayType, day, weights) {
  const w = sanitizeMatchingWeights(weights);
  const today = volumesOf(todayMail);
  const past = volumesOf(day);
  const parts = {
    pieces: w.piecesPerPiece * Math.abs(today.pieces - past.pieces),
    dps: w.dpsPer100 * (Math.abs(today.dps - past.dps) / 100),
    boxholder: today.hasBoxholder === past.hasBoxholder ? 0 : w.boxholderMin,
    dayType: Math.abs(dayTypeEffect(w, todayDayType) - dayTypeEffect(w, day.dayType)),
    flats: FLATS_TIEBREAK_MIN_PER_FOOT * Math.abs(today.flats - past.flats),
    letters: LETTERS_TIEBREAK_MIN_PER_FOOT * Math.abs(today.letters - past.letters),
  };
  const distance = Math.sqrt(
    Object.values(parts).reduce((s, v) => s + v * v, 0)
  );
  return { distance, parts };
}

/**
 * Clean candidate days for matching: the street model's own cleaning
 * (excluded days out, broken rows out, and assistance/help days out
 * HERE even though the street model now includes them help-adjusted:
 * stops were skipped, so segment times are not the route's),
 * never the target date itself, and only days that actually recorded
 * volumes (a day with no DPS and no pieces was not logged, it was not
 * an empty route). Flats/letters are joined back from the raw history,
 * which the model cleaning strips.
 */
export function cleanDaysForMatching(history, targetDateStr, streetResetDate = null) {
  const rawByDate = new Map((history || []).map((d) => [d?.date, d]));
  return cleanHistoryForModel(history, { includeAssistance: false })
    .filter((d) => d.date !== targetDateStr && (d.dps > 0 || d.pieces > 0))
    // Route change (checklist item 52): days on the old territory
    // never teach segments on the changed route. The filter sits
    // here, before any pool selection or widening, so a widened
    // search widens only within the post-change days.
    .filter((d) => !isBeforeRouteChange(d.date, streetResetDate))
    .map((d) => ({
      ...d,
      flats: num(rawByDate.get(d.date)?.flats),
      letters: num(rawByDate.get(d.date)?.letters),
    }));
}

/**
 * Rank this route's clean days by volume distance to today, December
 * rule applied. `forceWiden` is for the caller discovering the pool
 * has too few days with waypoint times: the pool becomes all clean
 * days and poolInfo.widened says so, so the UI can be honest.
 *
 * Weights: the caller's fitted model weights when supplied (the Today
 * path already has them), else fitted here from the same pool the
 * street model would use, shrinkage and all. A route too thin to fit
 * anything still gets the pooled weights through the sanitizer.
 */
export function rankSimilarDays({
  todayMail,
  history,
  targetDateStr,
  weights = null,
  forceWiden = false,
  streetResetDate = null,
}) {
  const clean = cleanDaysForMatching(history, targetDateStr, streetResetDate);
  if (!clean.length) return null;

  // The pool is the shared selection (selectDecemberPool, the one
  // place the December rule lives): December days once this route
  // has MIN_DECEMBER_DAYS of its own, previous months otherwise.
  // Examination days (build .118, item 132) are out of the clean
  // set (their segments are not the route's), but a December one
  // still counts toward the gate, counted off the raw history.
  const selection = selectDecemberPool(clean, targetDateStr, {
    extraDecemberDays: countDecemberExaminationDays(history, { streetResetDate }),
  });
  const pool = selection.daysUsed;
  const usingDecember = selection.usingDecember;

  // A pool with nothing in it (e.g. December target, December minimum
  // not met, and no previous-months days either) widens rather than
  // giving up — labeled the same way.
  const widened = forceWiden || pool.length === 0;
  const candidates = widened ? clean : pool;

  // Same fit the street model would run for this pool, target date
  // included, so the fallback weights carry the same recency weighting
  // as the morning fit instead of quietly being a different fit.
  const fitWeights =
    weights || fitRouteModel(pool.length ? pool : clean, [], targetDateStr)?.weights || null;
  const matchingWeights = sanitizeMatchingWeights(fitWeights);
  const todayDayType = getDayType(targetDateStr);

  const ranked = candidates
    .map((day) => {
      const { distance, parts } = volumeDistance(
        todayMail, todayDayType, day, matchingWeights
      );
      return { ...day, distance, distanceParts: parts };
    })
    .sort((a, b) => a.distance - b.distance || (a.date < b.date ? 1 : -1));

  return {
    ranked,
    matchingWeights,
    poolInfo: {
      poolName: selection.poolInfo.poolName,
      usingDecember,
      decemberDays: selection.decemberDays.length,
      minDecemberDays: selection.poolInfo.minDecemberDays,
      decemberFallback: selection.poolInfo.decemberFallback,
      widened,
      candidateDays: candidates.length,
    },
  };
}

/** Distance weight for one matched day: closer days count more. */
export function distanceWeight(distance) {
  return 1 / (5 + Math.max(0, num(distance)));
}

/**
 * One day's duration for the segment ending at names[index], or null.
 * Strict: the day's previous timed stop must be the same stop as
 * today's previous one. A day that skipped a stop has the NEXT
 * segment swallowing two segments' time; using it as-is is how an
 * average quietly inflates. Index 0 is the departure anchor itself.
 */
function strictSegment(day, names, index) {
  const timings = day.waypoint_timings || [];
  const at = timings.findIndex((t) => trimStopName(t.name) === trimStopName(names[index]));
  if (at < 0) return null;
  if (index === 0) return 0;
  if (at === 0 || trimStopName(timings[at - 1].name) !== trimStopName(names[index - 1])) return null;
  const v = timings[at].durationFromPrevious;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function nameOnlySegment(day, name) {
  const t = (day.waypoint_timings || []).find((x) => trimStopName(x.name) === trimStopName(name));
  const v = t?.durationFromPrevious;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function medianOf(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Every timed segment duration in a set of history days (stand-in pool). */
function allSegmentDurations(days) {
  const out = [];
  for (const day of days || []) {
    for (const t of day?.waypoint_timings || []) {
      const v = t?.durationFromPrevious;
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out.push(v);
    }
  }
  return out;
}

/**
 * Build each of today's segment durations from the closest days.
 *
 * @param {string[]} names     Today's waypoint names, in order.
 * @param {Array} selected     Closest days WITH waypoint_timings,
 *                             each carrying `distance`.
 * @param {Array} broader      More fetched days with timings, for
 *                             segments the close days cannot cover.
 * @param {Array} options.fullHistory  The route's FULL waypoint
 *          history (every fetched day, not just the ~30 candidate
 *          days), for the history-average fallback tier.
 * @param {number} options.routeHistoryDays  How many days of route
 *          history exist at all (the .39 cold-start bar, 10 days):
 *          below it the fallback tiers stay off and an unseen
 *          segment still breaks the chain, honestly.
 * @returns array aligned with names: { name, minutes, source,
 *          sampleSize } — minutes null only when no tier can price
 *          the segment. source: 'similar-days' | 'broader-average' |
 *          'history-average' | 'route-median' | 'none'.
 *
 * The fallback tiers (build .70, Dec 28, 2026; Dana's rule, the
 * team's design): one unpriced stretch must not silently take the
 * whole return estimate down with it. A segment no fetched day
 * timed is priced from ITS OWN average across the route's full
 * history, and a stop never timed anywhere on an established route
 * is priced at the route's median segment, labeled as the stand-in
 * it is. Both tiers use trimmed matching, feed the same confidence
 * ladder, and are pace-multiplied in the chain like every other
 * segment. This revises the Dec 23/26 "no stand-in" rule at Dana's
 * direction, narrowly: it fires only where the alternative was no
 * number at all, and a cold route keeps the old honest silence.
 */
export function buildSegmentDurations(names, selected, broader = [], options = {}) {
  const all = [...(selected || []), ...(broader || [])];
  const fullHistory = options?.fullHistory || [];
  const established = (Number(options?.routeHistoryDays) || 0) >= 10;
  const routeMedian = established ? medianOf(allSegmentDurations(fullHistory)) : null;
  return (names || []).map((name, index) => {
    if (index === 0) {
      return { name, minutes: 0, source: 'similar-days', sampleSize: selected?.length || 0 };
    }
    const close = (selected || [])
      .map((day) => ({ day, minutes: strictSegment(day, names, index) }))
      .filter((x) => x.minutes != null);
    if (close.length) {
      const totalWeight = close.reduce((s, x) => s + distanceWeight(x.day.distance), 0);
      const minutes =
        close.reduce((s, x) => s + x.minutes * distanceWeight(x.day.distance), 0) /
        totalWeight;
      return { name, minutes, source: 'similar-days', sampleSize: close.length };
    }
    // No close day timed this exact segment. Wider average, strict
    // first, then by name alone — labeled either way, never passed
    // off as a similar-day time.
    const strict = all
      .map((day) => strictSegment(day, names, index))
      .filter((v) => v != null);
    const values = strict.length
      ? strict
      : all.map((day) => nameOnlySegment(day, name)).filter((v) => v != null);
    if (values.length) {
      return {
        name,
        minutes: values.reduce((s, v) => s + v, 0) / values.length,
        source: 'broader-average',
        sampleSize: values.length,
      };
    }
    // History-average tier: the segment's own average across the
    // route's FULL history, strict previous stop first, then by
    // name — the window the fetched pools never see (build .70).
    if (fullHistory.length) {
      const hStrict = fullHistory
        .map((day) => strictSegment(day, names, index))
        .filter((v) => v != null);
      const hValues = hStrict.length
        ? hStrict
        : fullHistory.map((day) => nameOnlySegment(day, name)).filter((v) => v != null);
      if (hValues.length) {
        return {
          name,
          minutes: hValues.reduce((s, v) => s + v, 0) / hValues.length,
          source: 'history-average',
          sampleSize: hValues.length,
        };
      }
    }
    // Never timed anywhere: on an established route, the route's
    // median segment stands in, labeled, confidence low (sample 0).
    // On a cold route there is nothing honest to stand in with.
    if (routeMedian != null) {
      return { name, minutes: routeMedian, source: 'route-median', sampleSize: 0 };
    }
    return { name, minutes: null, source: 'none', sampleSize: 0 };
  });
}

/** Timed samples a segment needs before the app will estimate it:
 *  the same bar that earns a segment 'medium' confidence. */
export const ESTIMATE_MIN_SAMPLES = 3;

/** Days still needed for a segment to reach the estimate bar. */
export function daysNeededForEstimate(sampleSize) {
  return Math.max(1, ESTIMATE_MIN_SAMPLES - (Number(sampleSize) || 0));
}

/**
 * Dana's wording (dictated Dec 26, 2026) for a stop the app cannot
 * estimate yet: say so plainly, never show a guessed time.
 */
export function notEnoughInfoLine(sampleSize) {
  const days = daysNeededForEstimate(sampleSize);
  return `Not enough information yet. Need ${days} more ${days === 1 ? 'day' : 'days'} to give you a good estimate.`;
}

/**
 * Chain segment durations into per-waypoint predictions.
 *
 * The honesty rule (board meeting Dec 23, 2026, reaffirmed Dec 26):
 * a segment with no timed history gets NO prediction — no stand-in
 * number, ever. Better silent than wrong. The gap also stops the
 * chain: later pending stops get no predicted time either, until an
 * actual completion re-anchors the chain at a real delivery time
 * (actuals always reset the chain, exactly as they did before).
 * Build .70 (Dec 28, 2026) narrows where this rule can bite:
 * buildSegmentDurations now prices almost every segment before the
 * chain ever sees it (full-history average, then the labeled
 * route-median stand-in on established routes), so a null segment
 * reaches the chain only on a cold route or with no history at
 * all — the cases where silence is still the honest answer.
 * A stop past a gap keeps its own segment's source and sample size,
 * so the screen can tell "this segment has no history" (source
 * 'none', the stop that carries the explanation) from "this stop is
 * waiting on an earlier gap" (real source, still no time shown).
 *
 * The recorded-pause shift is the caller's whole-day pause, applied
 * to displayed times only; the chain itself advances on unpaused
 * times. That pairing is the Dec 17, 2026 verbatim restore at Dana's
 * direction ("not mess with the lunch") — do not change it here.
 */
export function buildPredictionChain({ input, segments, actualMs, baseStartTime, paceFactor = 1, pauseMs = 0 }) {
  let previousWaypointTime = baseStartTime;
  let chainBroken = false;
  return (input || []).map((waypoint, index) => {
    if (actualMs?.[index]) {
      const deliveryTime = new Date(actualMs[index]);
      previousWaypointTime = deliveryTime;
      chainBroken = false;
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

    const segment = segments?.[index];
    if (chainBroken || segment?.minutes == null) {
      chainBroken = true;
      return {
        ...waypoint,
        predictedTime: null,
        predictedMinutes: null,
        durationFromPrevious: null,
        segmentSource: segment?.minutes == null ? 'none' : (segment?.source || 'none'),
        confidence: 'none',
        sampleSize: segment?.sampleSize || 0,
      };
    }

    const durationFromPrevious = segment.minutes * paceFactor;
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
        segment?.source === 'route-median'
          ? 'low'
          : segment?.source === 'similar-days' && segment.sampleSize >= 5
            ? 'high'
            : segment.sampleSize >= ESTIMATE_MIN_SAMPLES
              ? 'medium'
              : 'low',
      sampleSize: segment?.sampleSize || 0,
    };
  });
}

function breakOverlapMinutes(startMs, endMs, breakEvents) {
  let total = 0;
  for (const ev of breakEvents || []) {
    const s = Number(ev?.startTime);
    const e = Number(ev?.endTime);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const overlap = Math.min(endMs, e) - Math.max(startMs, s);
    if (overlap > 0) total += overlap / 60000;
  }
  return total;
}

/**
 * Live pace from today's completed segments.
 *
 * @param {Array} completedSegments  [{ name, predictedMinutes,
 *        startMs, endMs }] in order, departure anchor excluded.
 * @param {Array} breakEvents        breakStore events ({startTime,
 *        endTime, seconds}); a segment one fell inside is dropped
 *        from the evidence entirely.
 * @param {number} pauseMinutesFallback  Total recorded pause, used
 *        only when there are no timestamped break events (older data):
 *        subtracted from actual time so breaks still never read as
 *        slow pace.
 * @param {Array} anchorSegmentEnds  Optional: endIndex values of
 *        completed segments that hold a USUAL break or lunch (the
 *        carrier's anchored marks, utils/usualPauses). Those
 *        segments are dropped from the evidence exactly like a
 *        recorded pause, whether or not any pause was recorded
 *        today. Positions only: an anchor never adds minutes and
 *        never feeds the prediction chain's pause shift.
 * @returns { applied, factor, rawRatio, percent, segmentsUsed,
 *            segmentsDroppedForBreaks, segmentsDroppedForAnchors,
 *            predictedMinutes, actualMinutes } — factor is 1 when
 *            not applied.
 */
export function computeLivePace(completedSegments, breakEvents = [], pauseMinutesFallback = 0, anchorSegmentEnds = []) {
  const none = {
    applied: false, factor: 1, rawRatio: null, percent: 0,
    segmentsUsed: 0, segmentsDroppedForBreaks: 0, segmentsDroppedForAnchors: 0,
    predictedMinutes: 0, actualMinutes: 0,
  };
  const segments = (completedSegments || []).filter(
    (s) =>
      Number.isFinite(s?.predictedMinutes) && s.predictedMinutes > 0 &&
      Number.isFinite(s?.startMs) && Number.isFinite(s?.endMs) && s.endMs > s.startMs
  );
  if (!segments.length) return none;

  const hasEvents = (breakEvents || []).some(
    (ev) => Number.isFinite(Number(ev?.startTime)) && Number.isFinite(Number(ev?.endTime))
  );

  const anchorEnds = new Set(anchorSegmentEnds || []);
  let dropped = 0;
  let droppedForAnchors = 0;
  const usable = segments.filter((s) => {
    if (anchorEnds.size && s.endIndex != null && anchorEnds.has(s.endIndex)) {
      droppedForAnchors += 1;
      return false;
    }
    if (hasEvents && breakOverlapMinutes(s.startMs, s.endMs, breakEvents) > 2) {
      dropped += 1;
      return false;
    }
    return true;
  });

  const predicted = usable.reduce((sum, s) => sum + s.predictedMinutes, 0);
  let actual = usable.reduce((sum, s) => sum + (s.endMs - s.startMs) / 60000, 0);
  if (!hasEvents && pauseMinutesFallback > 0) {
    actual = Math.max(0, actual - pauseMinutesFallback);
  }

  const enough =
    usable.length >= PACE_MIN_SEGMENTS ||
    (usable.length >= 2 && predicted >= PACE_MIN_PREDICTED_MINUTES);
  if (!enough || predicted <= 0 || actual <= 0) {
    return {
      ...none,
      segmentsUsed: usable.length,
      segmentsDroppedForBreaks: dropped,
      segmentsDroppedForAnchors: droppedForAnchors,
      predictedMinutes: Math.round(predicted),
      actualMinutes: Math.round(actual),
    };
  }

  const rawRatio = actual / predicted;
  // Ease it in: an hour of evidence gets half weight, three hours
  // gets three quarters. One bad stop early must not swing the whole
  // rest of the route; a genuinely slow day still shows up fast.
  const evidenceWeight = predicted / (predicted + PACE_SHRINKAGE_MINUTES);
  const factor = clamp(
    1 + (rawRatio - 1) * evidenceWeight,
    PACE_FACTOR_LIMITS[0],
    PACE_FACTOR_LIMITS[1]
  );
  return {
    applied: true,
    factor,
    rawRatio,
    percent: Math.round((factor - 1) * 100),
    segmentsUsed: usable.length,
    segmentsDroppedForBreaks: dropped,
    segmentsDroppedForAnchors: droppedForAnchors,
    predictedMinutes: Math.round(predicted),
    actualMinutes: Math.round(actual),
  };
}

/**
 * The plain carrier-language lines for what was actually done.
 * `info` is what the prediction service assembled: poolInfo,
 * daysUsed (dates + distances), segment sources, and pace.
 */
export function describeSimilarWaypointInfo(info) {
  if (!info) return [];
  const lines = [];
  const {
    poolInfo, daysUsed = [], broaderSegments = 0, missingSegments = 0, pace,
    historySegments = 0, standinSegments = 0,
  } = info;

  if (info.method === 'similar-days' && daysUsed.length) {
    const poolWord = poolInfo?.widened
      ? 'closest days on file'
      : poolInfo?.usingDecember
        ? 'closest December days'
        : 'closest previous-months days';
    lines.push(
      `Waypoint times from your ${daysUsed.length} ${poolWord} on this route, matched on parcels/SPRs, DPS, boxholder and day type, weighted by what actually slows this route.`
    );
    if (poolInfo?.widened) {
      lines.push(
        poolInfo.usingDecember
          ? 'Not enough December days with waypoint times yet, so this widened past December. Rougher than usual.'
          : 'Not enough days with waypoint times in the usual pool, so this widened to all of this route\'s days. Rougher than usual.'
      );
    } else if (poolInfo?.decemberFallback) {
      lines.push(
        `December days aren't used yet (${poolInfo.decemberDays} of ${poolInfo.minDecemberDays} on this route), same rule as the morning number.`
      );
    }
    const distances = daysUsed.map((d) => d.distance).sort((a, b) => a - b);
    const median = distances[Math.floor(distances.length / 2)] ?? 0;
    if (median > CLOSE_DISTANCE_MINUTES) {
      lines.push(
        'No really close days on file for mail like today, so treat these times as rough.'
      );
    }
    if (broaderSegments > 0) {
      lines.push(
        `${broaderSegments} stop${broaderSegments === 1 ? '' : 's'} had no time on the close days, so ${broaderSegments === 1 ? 'that one uses' : 'those use'} this route's wider average.`
      );
    }
    if (historySegments > 0) {
      lines.push(
        `${historySegments} stop${historySegments === 1 ? '' : 's'} priced from this route's full-history average.`
      );
    }
    if (standinSegments > 0) {
      lines.push(
        `${standinSegments} stop${standinSegments === 1 ? '' : 's'} on this route ${standinSegments === 1 ? 'has' : 'have'} never been timed, so ${standinSegments === 1 ? 'it uses' : 'they use'} this route's typical stretch between stops.`
      );
    }
    if (missingSegments > 0) {
      lines.push(
        `${missingSegments} stop${missingSegments === 1 ? " doesn't have" : "s don't have"} enough information yet, so no estimate is shown for ${missingSegments === 1 ? 'it' : 'them'}.`
      );
    }
  } else if (info.method === 'recent-average') {
    lines.push(
      'Not enough logged volume history to match similar days yet, so waypoint times are the recent average.'
    );
  }

  if (pace?.applied) {
    const against = info.method === 'similar-days' ? 'similar days' : 'your recent average';
    if (Math.abs(pace.percent) < 2) {
      lines.push(`Running right on pace with ${against} today.`);
    } else if (pace.percent > 0) {
      lines.push(
        `Running ${pace.percent}% slower than ${against} today, rest of route stretched to match.`
      );
    } else {
      lines.push(
        `Running ${Math.abs(pace.percent)}% faster than ${against} today, rest of route eased in to match.`
      );
    }
  }
  return lines;
}
