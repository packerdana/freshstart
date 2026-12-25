import assert from 'node:assert/strict';

import {
  officePaceFromHistory,
  applyOfficeBasis,
  officeResidualsFromHistory,
  MIN_OFFICE_PACE_DAYS,
} from '../src/utils/departPrediction.js';
import { officeTimeBasisOf, blankSetupProfile } from '../src/utils/setupProfile.js';

/**
 * Office-time basis tests (board decision, Dec 23, 2026).
 *
 * The carrier picks the basis for the morning office estimate:
 * 'standard' (the 18/8 formula) or 'ownAverage' (the formula
 * scaled by their own pace factor: sum of actual 722 over sum of
 * formula office time on the route's usable days). The traps:
 *  1. The factor is a ratio of SUMS, so a carrier running 10%
 *     under the formula gets exactly 0.9, and the prediction
 *     scales by it.
 *  2. Below MIN_OFFICE_PACE_DAYS usable days the average never
 *     takes over: the standard runs and `learning` says so.
 *  3. Excluded and implausible days are skipped with the SAME
 *     filters officeResidualsFromHistory uses (one selector feeds
 *     both), so the pace can never be fitted on days the safe
 *     depart margin would throw out.
 *  4. 'standard' reproduces the formula exactly, bit for bit.
 */

const day = (actual, predicted, extra = {}) => ({
  officeTime: actual,
  predictedOfficeTime: predicted,
  ...extra,
});

// 1. Ten percent under the formula, six usable days: factor 0.9,
//    ready, and the applied prediction scales proportionally.
{
  const history = Array.from({ length: 6 }, () => day(90, 100));
  const pace = officePaceFromHistory(history);
  assert.equal(pace.daysUsed, 6);
  assert.equal(pace.ready, true);
  assert.ok(Math.abs(pace.factor - 0.9) < 1e-9, `factor ${pace.factor} should be 0.9`);

  const applied = applyOfficeBasis(100, 'ownAverage', pace);
  assert.equal(applied.basisUsed, 'ownAverage');
  assert.equal(applied.learning, false);
  assert.ok(Math.abs(applied.minutes - 90) < 1e-9, 'prediction scales by the factor');

  // Ratio of sums, not an average of ratios: one heavy day at
  // formula and five light days 10% under gives 600/650, not the
  // 0.9167 an average of daily ratios would give.
  const mixed = [day(150, 150), ...Array.from({ length: 5 }, () => day(90, 100))];
  const mixedPace = officePaceFromHistory(mixed);
  assert.ok(Math.abs(mixedPace.factor - 600 / 650) < 1e-9, 'factor is sum over sum');
}

// 2. Four usable days: not ready, standard runs, learning flagged.
{
  const history = Array.from({ length: MIN_OFFICE_PACE_DAYS - 1 }, () => day(90, 100));
  const pace = officePaceFromHistory(history);
  assert.equal(pace.daysUsed, MIN_OFFICE_PACE_DAYS - 1);
  assert.equal(pace.ready, false);
  assert.ok(Math.abs(pace.factor - 0.9) < 1e-9, 'factor is still reported while learning');

  const applied = applyOfficeBasis(100, 'ownAverage', pace);
  assert.equal(applied.basisUsed, 'standard');
  assert.equal(applied.learning, true);
  assert.equal(applied.minutes, 100, 'learning falls back to the formula exactly');

  // Exactly at the minimum, the average takes over.
  const atMin = officePaceFromHistory(
    Array.from({ length: MIN_OFFICE_PACE_DAYS }, () => day(90, 100)),
  );
  assert.equal(atMin.ready, true);
  assert.equal(applyOfficeBasis(100, 'ownAverage', atMin).basisUsed, 'ownAverage');
}

// 3. Excluded / implausible days are skipped, same as residuals.
{
  const clean = Array.from({ length: 5 }, () => day(90, 100));
  const dirty = [
    ...clean,
    day(30, 170, { excludeFromAverages: true }), // excluded: would drag the factor down
    day(30, 170, { exclude_from_averages: true }), // snake_case exclusion flag too
    day(500, 100), // actual outside 15-180
    day(90, 5), // predicted outside 15-180
    day(180, 15), // |residual| 165 > 90: timer accident, not a morning
    { officeTime: 0, predictedOfficeTime: 0 }, // missing values
    null,
  ];
  const pace = officePaceFromHistory(dirty);
  assert.equal(pace.daysUsed, 5, 'only the clean days count');
  assert.ok(Math.abs(pace.factor - 0.9) < 1e-9, 'dirty days do not move the factor');

  // The residuals see the exact same day selection.
  const residuals = officeResidualsFromHistory(dirty);
  assert.deepEqual(residuals, [-10, -10, -10, -10, -10]);

  // Snake_case history fields work the same way.
  const snake = Array.from({ length: 5 }, () => ({
    office_time: 110,
    predicted_office_time: 100,
  }));
  const snakePace = officePaceFromHistory(snake);
  assert.equal(snakePace.daysUsed, 5);
  assert.ok(Math.abs(snakePace.factor - 1.1) < 1e-9, 'slower than standard gives factor over 1');
}

// 4. 'standard' reproduces the formula exactly, ready pace or not.
{
  const pace = officePaceFromHistory(Array.from({ length: 9 }, () => day(80, 100)));
  const applied = applyOfficeBasis(87.5, 'standard', pace);
  assert.equal(applied.minutes, 87.5);
  assert.equal(applied.basisUsed, 'standard');
  assert.equal(applied.learning, false);

  // No history at all: factor null, never ready, standard runs.
  const empty = officePaceFromHistory([]);
  assert.equal(empty.factor, null);
  assert.equal(empty.ready, false);
  const appliedEmpty = applyOfficeBasis(87.5, 'ownAverage', empty);
  assert.equal(appliedEmpty.minutes, 87.5);
  assert.equal(appliedEmpty.learning, true);
}

// 5. The stored preference resolves: only 'ownAverage' opts out of
//    the standard; a blank profile is the standard.
{
  assert.equal(blankSetupProfile().officeTimeBasis, '');
  assert.equal(officeTimeBasisOf(blankSetupProfile()), 'standard');
  assert.equal(officeTimeBasisOf({ officeTimeBasis: 'ownAverage' }), 'ownAverage');
  assert.equal(officeTimeBasisOf({ officeTimeBasis: 'standard' }), 'standard');
  assert.equal(officeTimeBasisOf({ officeTimeBasis: 'junk' }), 'standard');
  assert.equal(officeTimeBasisOf(null), 'standard');
  assert.equal(officeTimeBasisOf(undefined), 'standard');
}

console.log('office-pace ok: factor, 5-day minimum, filters, standard fallback');
