/**
 * departPrediction — projected depart (office done + load) and the
 * morning clock-out adjustments that go with it. Pure functions, no
 * I/O, so scripts/test-depart-prediction.mjs can prove the math.
 *
 * Why this exists (Dana, Dec 17, 2026): the app's morning "leave time"
 * was 722 office work only. Dana beats the office formula by ~12 min
 * on an average day (analysis Dec 17, 2026, n=156), but December load
 * averages ~35 min, so his actual final departure ran ~28 min later
 * than the leave time said. The headline morning time is therefore
 * projected DEPART — office done plus load — never leave-without-load.
 *
 * Safe depart (same philosophy as the safe clock-out in
 * perRouteModelService: one exact number that leans late, because
 * early is fine and late is trouble):
 *
 *   point depart = office-done estimate + load minutes
 *   safe depart  = point depart + margin, margin >= 0
 *   margin       = 80th percentile of (office residual + load
 *                  residual), where a residual is actual - predicted
 *                  minutes for that part on a past day.
 *
 * Office residuals and load residuals live in different tables
 * (route_history vs loading_history) and are not matched by date in
 * the prediction path, so the combined distribution is built from all
 * pairwise sums of the two residual sets. That is the distribution of
 * the total morning miss if the two parts vary independently — it
 * does NOT add the two P80s together, which would overstate the risk
 * (a bad office morning and a bad load rarely land on the same day).
 * The office formula already runs generous for a carrier who beats
 * it, so the margin comes out small for that carrier: the safe number
 * is honest, not padded. The margin is clamped at zero — the safe
 * time is never earlier than the point estimate.
 *
 * When the load is already recorded, load uncertainty is gone, so the
 * margin is the P80 of office residuals alone. Below
 * MIN_RESIDUALS_FOR_SAFE_DEPART usable residuals in a needed set, a
 * percentile is meaningless (same rule as the safe street number),
 * so the safe depart falls back to the point depart and says so.
 *
 * Clock-out deviation (the load double-count trap, handled): street
 * history already includes a typical load, so the full load must
 * NEVER be added to clock-out. But a load that ran longer than
 * typical today is real time the morning estimate has not seen. Once
 * the actual load is recorded, clock-out moves by the DEVIATION only:
 * actual load - estimated load. Typical load = no change; load 7 min
 * over typical = clock-out 7 min later. The same applies to actual
 * 722 office time once captured at route start: actual - formula.
 * Deviations are clamped so a forgotten timer cannot swing the day
 * by hours.
 */


import { isCountMarked } from './countMark.js';

export const SAFE_DEPART_PERCENTILE = 0.8;
export const MIN_RESIDUALS_FOR_SAFE_DEPART = 8;

// A forgotten load/office timer must not move clock-out by hours.
export const MAX_LOAD_DEVIATION_MINUTES = 45;
export const MIN_LOAD_DEVIATION_MINUTES = -30;
export const MAX_OFFICE_DEVIATION_MINUTES = 60;
export const MIN_OFFICE_DEVIATION_MINUTES = -60;

function percentileNearestRank(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function usableResiduals(values) {
  return (values || []).filter((v) => Number.isFinite(Number(v))).map(Number);
}

/**
 * Usable office days from route history as { actual, predicted }
 * pairs: the day's actual 722 against the office time the app
 * predicted that morning (stored predicted_office_time, which is
 * ALWAYS the 18/8 formula value — predictionService stores
 * officeTimeFormula there, never a pace-adjusted number, so these
 * pairs never chase their own tail). Excluded days, missing values,
 * and implausible office times are skipped. No December pool: the
 * Dec 17, 2026 analysis found no December 722 effect beyond
 * volume — December's problem is load, which keeps its own
 * December pool in smart-load-monitor.
 *
 * This one selector feeds both the residuals below and the
 * own-average pace factor further down, so the two can never drift
 * onto different definitions of a usable day.
 */
function usableOfficeDayPairs(history) {
  const pairs = [];
  for (const day of history || []) {
    if (!day || day.excludeFromAverages || day.exclude_from_averages) continue;
    // 1838-C marked days stay OUT (build .117, checklist item
    // 133): management counted that morning's casing, and an
    // observed morning is not a normal one. Office learning has
    // no learned-flag machinery (the flag dummies live only in
    // the street fit), so a marked day left in would teach as an
    // ordinary slow morning with no way to ever learn its cost.
    // The exclusion governs the day as a whole, carved or not:
    // the day's Line 23 counting minutes (item 134) are carved
    // out of its office time, but being watched has no number,
    // and that part can only be excluded. Street learning,
    // volumes, pay, and the day's own grade never read this
    // selector and are untouched.
    if (isCountMarked(day)) continue;
    // Sideways days COUNT here (Dana's ruling, Dec 23, 2026): DPS is
    // not cased mail, it arrives sequenced in trays, so a split or
    // late DPS day leaves the office morning normal and its office
    // pair is good data. Only street and segment learning leave a
    // sideways day out (utils/sideways.js).
    // Split days COUNT here too (Dana, Dec 24, 2026): the day's
    // office minutes include the mid-day 722 casing segment, and
    // casing is casing, so the pair is good data. Only street
    // learning leaves a split day out (utils/splitDay.js).
    const actual = Number(day.officeTime ?? day.office_time ?? 0) || 0;
    const predicted = Number(day.predictedOfficeTime ?? day.predicted_office_time ?? 0) || 0;
    if (actual < 15 || actual > 180) continue;
    if (predicted < 15 || predicted > 180) continue;
    if (Math.abs(actual - predicted) > 90) continue; // timer accident, not a morning
    pairs.push({ actual, predicted });
  }
  return pairs;
}

/**
 * Office residuals from route history: actual 722 - predicted.
 */
export function officeResidualsFromHistory(history) {
  return usableOfficeDayPairs(history).map((p) => p.actual - p.predicted);
}

/**
 * Own-average office pace (Dana, board meeting Dec 23, 2026): the
 * carrier can run the office estimate on the 18/8 standard or on
 * their own actual average pace. The pace is a single factor fitted
 * from the route's own usable days: sum of actual 722 divided by
 * sum of the formula office time for those same days. A carrier
 * who cases 10% faster than the formula gets factor 0.9, and
 * today's formula time scales by it. One ratio of sums (not an
 * average of daily ratios), so a big-mail day weighs more than a
 * light one, the same way the morning actually feels.
 *
 * Below MIN_OFFICE_PACE_DAYS usable days the factor is reported
 * but NOT ready: the standard keeps running and the UI says the
 * average is still learning.
 */
export const MIN_OFFICE_PACE_DAYS = 5;

export function officePaceFromHistory(history) {
  const pairs = usableOfficeDayPairs(history);
  const daysUsed = pairs.length;
  if (!daysUsed) {
    return { factor: null, daysUsed: 0, ready: false, minDays: MIN_OFFICE_PACE_DAYS };
  }
  const sumActual = pairs.reduce((s, p) => s + p.actual, 0);
  const sumPredicted = pairs.reduce((s, p) => s + p.predicted, 0);
  return {
    factor: sumPredicted > 0 ? sumActual / sumPredicted : null,
    daysUsed,
    ready: daysUsed >= MIN_OFFICE_PACE_DAYS,
    minDays: MIN_OFFICE_PACE_DAYS,
  };
}

/**
 * Apply the carrier's chosen office-time basis to today's formula
 * office time. 'ownAverage' only takes over when the pace is ready
 * (enough usable days); otherwise the standard runs and `learning`
 * says the carrier asked for their average but it is not there yet.
 * 'standard' reproduces the formula exactly.
 */
export function applyOfficeBasis(formulaMinutes, basis, pace) {
  const formula = Number(formulaMinutes) || 0;
  const factor = pace?.factor;
  if (basis === 'ownAverage' && pace?.ready && Number.isFinite(factor) && factor > 0) {
    return {
      minutes: formula * factor,
      basisUsed: 'ownAverage',
      learning: false,
      factor,
      daysUsed: pace.daysUsed,
    };
  }
  return {
    minutes: formula,
    basisUsed: 'standard',
    learning: basis === 'ownAverage',
    factor: Number.isFinite(factor) ? factor : null,
    daysUsed: pace?.daysUsed || 0,
  };
}

/**
 * Day-type bump on the office estimate (prediction study
 * recommendation 5, Dec 27, 2026). The study fitted office
 * residuals against the stored formula prediction, alongside the
 * pace factor, over a year of route history (814 days): Mondays
 * run long in the office at the same volume (+8.1 minutes in the
 * day-type model, +8.5 as a weekday dummy; a Monday-only bump on
 * the pace prediction improved split-test median error 7.37 to
 * 7.03, and day-type terms on the pooled model 7.44 to 6.87),
 * and the day after a holiday runs longer still (+17.7 fitted).
 * It was the one structural addition with both in-sample and
 * out-of-sample support.
 *
 * Shipped sizes: Monday +8, the fitted value. Day-after-holiday
 * +15, deliberately conservative: the fitted 17.7 rests on only
 * 18 clean days, so the bump takes the direction at a shaved
 * size rather than the full point estimate, per the study's own
 * caution.
 *
 * The bump is a property of the DAY, not of the basis: it adds
 * after applyOfficeBasis, unscaled, so it lands the same under
 * the standard basis and under ownAverage. It never enters
 * formulaOfficeTime: stored predicted_office_time stays the raw
 * formula value, so the pace factor and the office residuals
 * keep fitting against the formula and never chase the bump.
 * The office path carried no day-type term before this (the
 * formula is fixed + casing + pulldown + safety talk, the basis
 * an optional pace scaling), so the bump is the whole net
 * addition: nothing already in the office estimate counts
 * Monday or day-after-holiday time. The street model's own
 * day-type coefficients are a separate fit on street time and
 * are untouched.
 */
export const OFFICE_MONDAY_BUMP_MINUTES = 8;
export const OFFICE_DAY_AFTER_HOLIDAY_BUMP_MINUTES = 15;

export function officeDayTypeBumpMinutes(dayType) {
  if (dayType === 'monday') return OFFICE_MONDAY_BUMP_MINUTES;
  if (dayType === 'day-after-holiday') return OFFICE_DAY_AFTER_HOLIDAY_BUMP_MINUTES;
  return 0;
}

/**
 * Safe-depart margin in minutes (>= 0) plus how it was derived.
 * `loadKnown` = the actual load is recorded, so only office
 * uncertainty remains.
 */
export function safeDepartMargin({ officeResiduals = [], loadResiduals = [], loadKnown = false } = {}) {
  const office = usableResiduals(officeResiduals);
  const load = usableResiduals(loadResiduals);

  if (office.length < MIN_RESIDUALS_FOR_SAFE_DEPART) {
    return {
      applied: false,
      marginMinutes: 0,
      percentile: Math.round(SAFE_DEPART_PERCENTILE * 100),
      officeDays: office.length,
      loadDays: load.length,
      minDays: MIN_RESIDUALS_FOR_SAFE_DEPART,
      basis: 'thin-history',
    };
  }

  let combined;
  let basis;
  if (loadKnown) {
    combined = office;
    basis = 'office-only-load-recorded';
  } else if (load.length >= MIN_RESIDUALS_FOR_SAFE_DEPART) {
    // All pairwise sums: the total-miss distribution under
    // independence. Residual sets are at most a few hundred each,
    // and the load pool is usually far smaller, so this stays cheap.
    combined = [];
    for (const o of office) {
      for (const l of load) combined.push(o + l);
    }
    basis = 'office-plus-load';
  } else {
    // No usable load history (formula load): office uncertainty is
    // all we can measure honestly.
    combined = office;
    basis = 'office-only-thin-load-history';
  }

  const raw = percentileNearestRank(combined, SAFE_DEPART_PERCENTILE);
  return {
    applied: true,
    marginMinutes: Math.max(0, Math.round(raw)),
    percentile: Math.round(SAFE_DEPART_PERCENTILE * 100),
    officeDays: office.length,
    loadDays: loadKnown ? 0 : load.length,
    minDays: MIN_RESIDUALS_FOR_SAFE_DEPART,
    basis,
  };
}

/**
 * Point and safe depart times from the office-done estimate.
 * Load is included exactly once, here.
 */
export function computeDepartTimes({ officeDoneTime, loadMinutes, officeResiduals, loadResiduals, loadKnown = false }) {
  const load = Math.max(0, Number(loadMinutes) || 0);
  const pointDepartTime = new Date(officeDoneTime.getTime() + load * 60000);
  const safe = safeDepartMargin({ officeResiduals, loadResiduals, loadKnown });
  const safeDepartTime = new Date(pointDepartTime.getTime() + safe.marginMinutes * 60000);
  return { pointDepartTime, safeDepartTime, safeDepart: safe };
}

/**
 * How far the recorded morning ran from what the clock-out estimate
 * already assumes. Street history contains a typical load and the
 * office formula is the assumed 722, so only deviations move
 * clock-out — never the full load, never the full office time.
 * Returns zeros when an actual (or its estimate) is not known.
 */
export function morningDeviations({
  actualLoadMinutes = 0,
  estimatedLoadMinutes = 0,
  actualOfficeMinutes = 0,
  predictedOfficeMinutes = 0,
} = {}) {
  let loadDeviationMinutes = 0;
  if (Number(actualLoadMinutes) > 0 && Number(estimatedLoadMinutes) > 0) {
    loadDeviationMinutes = clamp(
      Math.round(Number(actualLoadMinutes) - Number(estimatedLoadMinutes)),
      MIN_LOAD_DEVIATION_MINUTES,
      MAX_LOAD_DEVIATION_MINUTES,
    );
  }

  let officeDeviationMinutes = 0;
  const actualOffice = Number(actualOfficeMinutes) || 0;
  if (actualOffice >= 15 && actualOffice <= 240 && Number(predictedOfficeMinutes) > 0) {
    officeDeviationMinutes = clamp(
      Math.round(actualOffice - Number(predictedOfficeMinutes)),
      MIN_OFFICE_DEVIATION_MINUTES,
      MAX_OFFICE_DEVIATION_MINUTES,
    );
  }

  return {
    loadDeviationMinutes,
    officeDeviationMinutes,
    totalDeviationMinutes: loadDeviationMinutes + officeDeviationMinutes,
  };
}

/**
 * Split-day office-done (Dana, Dec 24, 2026): on a Back to Office
 * day the street ran in the middle of the office morning, so the
 * morning projection (route start + total office estimate) is
 * stale the moment the carrier walks back in. The recompute Dana
 * approved: projected office-done = back-to-office time + the
 * office minutes still owed (total estimate minus the morning
 * office minutes actually worked). Algebraically that is the
 * morning projection shifted later by exactly the street segment
 * (back-in time minus first departure), so depart and clock-out,
 * which ride on office-done, shift by the segment too — the day
 * really is that much longer.
 *
 * The mid-day 722 minutes actually worked since coming back in
 * floor the projection: once they pass the remaining estimate,
 * office-done slides with them, and once the segment has ended
 * (carrier back out), office-done lands on the actual moment the
 * office work finished. One split is the pinned case; a second
 * Back to Office the same day still gets the first back-in anchor
 * plus all mid-day minutes, which stays sane if conservative.
 *
 * The double-count trap (the caller owns this half): the morning
 * office deviation must NOT be applied on top of this anchor. The
 * remaining-minutes term already contains the morning actual, so
 * adding (morning actual - total estimate) again would subtract
 * the morning's early finish twice. predictionService zeroes the
 * office deviation whenever this projection applies; the load
 * deviation still applies, it is a different part of the day.
 *
 * Returns null when the inputs cannot support the recompute (no
 * back-in time, no morning actual captured, no office estimate):
 * the caller keeps the morning projection, byte-identical to a
 * non-split day.
 */
export function splitDayProjection({
  startTime,
  totalOfficeMinutes,
  backToOfficeTime,
  morningOfficeMinutes,
  middayOfficeMinutes = 0,
} = {}) {
  if (!(startTime instanceof Date) || !Number.isFinite(startTime.getTime())) return null;
  const backIn = backToOfficeTime instanceof Date
    ? backToOfficeTime
    : (backToOfficeTime ? new Date(backToOfficeTime) : null);
  if (!backIn || !Number.isFinite(backIn.getTime())) return null;
  if (backIn.getTime() < startTime.getTime()) return null;

  const total = Number(totalOfficeMinutes) || 0;
  const morning = Number(morningOfficeMinutes) || 0;
  if (total <= 0 || morning <= 0) return null;

  const remainingOfficeMinutes = Math.max(0, Math.round(total - morning));
  const midday = Math.max(0, Math.round(Number(middayOfficeMinutes) || 0));
  const officeDoneTime = new Date(
    backIn.getTime() + Math.max(remainingOfficeMinutes, midday) * 60000,
  );
  const morningProjection = new Date(startTime.getTime() + total * 60000);
  const shiftMinutes = Math.round((officeDoneTime - morningProjection) / 60000);
  return { officeDoneTime, remainingOfficeMinutes, shiftMinutes };
}
