import assert from 'node:assert/strict';

import {
  officeResidualsFromHistory,
  safeDepartMargin,
  computeDepartTimes,
  morningDeviations,
  MIN_RESIDUALS_FOR_SAFE_DEPART,
} from '../src/utils/departPrediction.js';

/**
 * Projected-depart tests (Dana, Dec 17, 2026).
 *
 * The traps these lock down:
 *  1. Load included exactly ONCE in depart, and NEVER in full in
 *     clock-out (street history already contains a typical load).
 *  2. Safe depart is never earlier than the point depart.
 *  3. A typical recorded morning changes clock-out by zero minutes;
 *     a load 7 min over typical (Dec 17: 45.1 actual vs ~38 fit)
 *     moves clock-out exactly 7 minutes.
 *  4. Thin history falls back to the point estimate, labeled.
 *
 * predictionService builds clock-out as
 *   leaveOffice + street + morningDeviations(...).totalDeviationMinutes
 * so proving the deviation term proves clock-out invariance/change.
 */

const officeDone = new Date(2026, 11, 17, 8, 43, 0); // 8:43 AM formula office done
const mins = (a, b) => Math.round((b - a) / 60000);

// Carrier who beats the office formula most days, December-volatile load.
const officeResiduals = [-20, -18, -15, -14, -12, -12, -10, -8, -6, -4, -2, 0, 2, 5, 9, 14];
const loadResiduals = [-14, -9, -6, -3, -1, 1, 3, 5, 7, 9, 12, 16];

// 1. Load once in depart.
{
  const { pointDepartTime } = computeDepartTimes({
    officeDoneTime: officeDone, loadMinutes: 38, officeResiduals, loadResiduals,
  });
  assert.equal(mins(officeDone, pointDepartTime), 38, 'depart = office done + load, once');
}

// 2. Safe >= point, and the margin is the P80 of the COMBINED miss,
//    not the sum of the two P80s (which would pad the number).
{
  const { pointDepartTime, safeDepartTime, safeDepart } = computeDepartTimes({
    officeDoneTime: officeDone, loadMinutes: 38, officeResiduals, loadResiduals,
  });
  assert.ok(safeDepartTime >= pointDepartTime, 'safe never earlier than point');
  assert.equal(safeDepart.applied, true);
  assert.equal(safeDepart.basis, 'office-plus-load');
  const p80 = (v) => [...v].sort((a, b) => a - b)[Math.ceil(0.8 * v.length) - 1];
  assert.ok(
    safeDepart.marginMinutes <= Math.max(0, p80(officeResiduals)) + Math.max(0, p80(loadResiduals)),
    'combined margin no bigger than adding both P80s',
  );
  console.log(`  safe depart margin for synthetic Dana-like history: ${safeDepart.marginMinutes} min`);
}

// 2b. A carrier the formula runs short for gets a real margin.
{
  const late = [0, 2, 4, 6, 8, 10, 12, 14, 16, 20];
  const m = safeDepartMargin({ officeResiduals: late, loadResiduals });
  assert.ok(m.marginMinutes > 10, `expected a real margin, got ${m.marginMinutes}`);
}

// 2c. Margin never negative even when the carrier crushes the formula.
{
  const fast = Array(12).fill(-25);
  const m = safeDepartMargin({ officeResiduals: fast, loadResiduals });
  assert.equal(m.marginMinutes, 0);
}

// 3. Recorded load: load uncertainty gone, office only.
{
  const m = safeDepartMargin({ officeResiduals, loadResiduals, loadKnown: true });
  assert.equal(m.basis, 'office-only-load-recorded');
  assert.equal(m.loadDays, 0);
}

// 4. Thin history: point estimate, honestly labeled.
{
  const { pointDepartTime, safeDepartTime, safeDepart } = computeDepartTimes({
    officeDoneTime: officeDone,
    loadMinutes: 20,
    officeResiduals: officeResiduals.slice(0, MIN_RESIDUALS_FOR_SAFE_DEPART - 1),
    loadResiduals,
  });
  assert.equal(safeDepart.applied, false);
  assert.equal(safeDepart.basis, 'thin-history');
  assert.equal(safeDepartTime.getTime(), pointDepartTime.getTime());
}

// 5. Clock-out invariance: no actuals, or a perfectly typical
//    morning, moves clock-out by zero. (Before this build clock-out
//    was leave + street; with totalDeviation 0 it still is.)
{
  assert.equal(morningDeviations({}).totalDeviationMinutes, 0);
  assert.equal(morningDeviations({
    actualLoadMinutes: 38, estimatedLoadMinutes: 38,
    actualOfficeMinutes: 73, predictedOfficeMinutes: 73,
  }).totalDeviationMinutes, 0, 'typical morning = no clock-out change');
  // Estimate only (nothing recorded yet): no deviation, no full load.
  assert.equal(morningDeviations({ estimatedLoadMinutes: 38 }).totalDeviationMinutes, 0);
}

// 6. Dec 17, 2026 itself: load 45 vs ~38 typical = +7, never +45.
{
  const d = morningDeviations({ actualLoadMinutes: 45, estimatedLoadMinutes: 38 });
  assert.equal(d.loadDeviationMinutes, 7);
  assert.equal(d.totalDeviationMinutes, 7, 'deviation only, never the full load');
  // Office 10 under the formula offsets it, as it should.
  const d2 = morningDeviations({
    actualLoadMinutes: 45, estimatedLoadMinutes: 38,
    actualOfficeMinutes: 63, predictedOfficeMinutes: 73,
  });
  assert.equal(d2.totalDeviationMinutes, -3);
}

// 7. Actual load overrides the estimate in depart (source handled in
//    predictionService; here: depart uses the minutes it is given,
//    and a recorded load carries no load uncertainty).
{
  const est = computeDepartTimes({ officeDoneTime: officeDone, loadMinutes: 38, officeResiduals, loadResiduals });
  const act = computeDepartTimes({ officeDoneTime: officeDone, loadMinutes: 45, officeResiduals, loadResiduals, loadKnown: true });
  assert.equal(mins(est.pointDepartTime, act.pointDepartTime), 7);
}

// 8. No history estimate = no invented deviation (the 0.4/piece
//    formula must not pose as "typical").
{
  assert.equal(morningDeviations({ actualLoadMinutes: 45, estimatedLoadMinutes: 0 }).totalDeviationMinutes, 0);
}

// 9. Forgotten timers are clamped, not obeyed.
{
  const d = morningDeviations({
    actualLoadMinutes: 300, estimatedLoadMinutes: 38,
    actualOfficeMinutes: 240, predictedOfficeMinutes: 73,
  });
  assert.equal(d.loadDeviationMinutes, 45);
  assert.equal(d.officeDeviationMinutes, 60);
  assert.equal(morningDeviations({ actualOfficeMinutes: 5, predictedOfficeMinutes: 73 }).officeDeviationMinutes, 0,
    'implausible office time ignored');
}

// 10. Office residuals: excluded / missing / absurd days skipped,
//     snake_case and camelCase both read.
{
  const r = officeResidualsFromHistory([
    { officeTime: 62, predictedOfficeTime: 74 },
    { office_time: 80, predicted_office_time: 72 },
    { officeTime: 62, predictedOfficeTime: 74, excludeFromAverages: true },
    { officeTime: 0, predictedOfficeTime: 74 },
    { officeTime: 62 },
    { officeTime: 179, predictedOfficeTime: 60 }, // timer accident
    null,
  ]);
  assert.deepEqual(r, [-12, 8]);
}

console.log('depart-prediction tests passed');
