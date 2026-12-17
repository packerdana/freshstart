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
 * Office residuals from route history: actual 722 - the office time
 * the app predicted that morning (stored predicted_office_time).
 * Excluded days, missing values, and implausible office times are
 * skipped. No December pool: the Dec 17, 2026 analysis found no
 * December 722 effect beyond volume — December's problem is load,
 * which keeps its own December pool in smart-load-monitor.
 */
export function officeResidualsFromHistory(history) {
  const residuals = [];
  for (const day of history || []) {
    if (!day || day.excludeFromAverages || day.exclude_from_averages) continue;
    const actual = Number(day.officeTime ?? day.office_time ?? 0) || 0;
    const predicted = Number(day.predictedOfficeTime ?? day.predicted_office_time ?? 0) || 0;
    if (actual < 15 || actual > 180) continue;
    if (predicted < 15 || predicted > 180) continue;
    const residual = actual - predicted;
    if (Math.abs(residual) > 90) continue; // timer accident, not a morning
    residuals.push(residual);
  }
  return residuals;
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
