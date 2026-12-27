import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  applyOfficeBasis,
  officePaceFromHistory,
  officeDayTypeBumpMinutes,
  OFFICE_MONDAY_BUMP_MINUTES,
  OFFICE_DAY_AFTER_HOLIDAY_BUMP_MINUTES,
} from '../src/utils/departPrediction.js';
import { getDayType } from '../src/utils/holidays.js';

/**
 * Office day-type bump tests (prediction study recommendation 5,
 * Dec 27, 2026).
 *
 * The study fitted office residuals against the stored formula
 * prediction, alongside the pace factor, over a year of route
 * history: Mondays run about +8 minutes in the office at the same
 * volume, the day after a holiday about +18. The shipped sizes
 * are Monday +8 and day-after-holiday +15, the second one
 * deliberately conservative because its fitted size rests on
 * only 18 clean days. The traps:
 *  1. The bump is a property of the DAY, not of the basis: it
 *     adds after applyOfficeBasis, UNSCALED, so a Monday under
 *     ownAverage gets the same +8 as a Monday under standard,
 *     never +8 run through the pace factor.
 *  2. It appears exactly once in the composed estimate, and it
 *     never enters formulaOfficeTime: stored predicted_office_time
 *     stays the raw formula value, so the pace factor and the
 *     office residuals keep fitting against the formula.
 *  3. Ordinary days (a plain Tuesday, a Saturday) get nothing.
 */

const day = (actual, predicted, extra = {}) => ({
  officeTime: actual,
  predictedOfficeTime: predicted,
  ...extra,
});

// 1. The shipped sizes, and silence on every other day type.
{
  assert.equal(OFFICE_MONDAY_BUMP_MINUTES, 8, 'Monday ships at the fitted +8');
  assert.equal(
    OFFICE_DAY_AFTER_HOLIDAY_BUMP_MINUTES,
    15,
    'day-after-holiday ships at a conservative +15 (fitted 17.7 on 18 clean days)',
  );
  assert.ok(
    OFFICE_DAY_AFTER_HOLIDAY_BUMP_MINUTES < 17.7,
    'the shipped day-after-holiday size is under the rough fitted value, per the study caution',
  );
  assert.equal(officeDayTypeBumpMinutes('monday'), 8);
  assert.equal(officeDayTypeBumpMinutes('day-after-holiday'), 15);
  assert.equal(officeDayTypeBumpMinutes('normal'), 0);
  assert.equal(officeDayTypeBumpMinutes('saturday'), 0);
  assert.equal(officeDayTypeBumpMinutes(null), 0);
  assert.equal(officeDayTypeBumpMinutes(undefined), 0);
  assert.equal(officeDayTypeBumpMinutes('bogus'), 0);
}

// 2. Real calendar days through getDayType, the same function the
//    prediction composes with: a Monday carries the Monday bump,
//    a day after a holiday carries its bump, an ordinary Tuesday
//    carries neither.
{
  assert.equal(getDayType('2026-12-28'), 'monday', 'Dec 28, 2026 is a Monday');
  assert.equal(officeDayTypeBumpMinutes(getDayType('2026-12-28')), 8, 'Monday estimate carries +8');

  assert.equal(getDayType('2026-11-27'), 'day-after-holiday', 'day after Thanksgiving 2026');
  assert.equal(
    officeDayTypeBumpMinutes(getDayType('2026-11-27')),
    15,
    'day-after-holiday estimate carries +15',
  );
  assert.equal(getDayType('2026-12-26'), 'day-after-holiday', 'day after Christmas 2026');
  assert.equal(officeDayTypeBumpMinutes(getDayType('2026-12-26')), 15);

  assert.equal(getDayType('2026-12-29'), 'normal', 'Dec 29, 2026 is an ordinary Tuesday');
  assert.equal(
    officeDayTypeBumpMinutes(getDayType('2026-12-29')),
    0,
    'an ordinary Tuesday carries neither bump',
  );
}

// 3. Composition under BOTH bases: the bump adds after the basis,
//    unscaled. Under ownAverage at factor 0.9 the composed Monday
//    estimate is 90 + 8 = 98, never (100 + 8) x 0.9.
{
  const history = Array.from({ length: 6 }, () => day(90, 100));
  const pace = officePaceFromHistory(history);
  assert.equal(pace.ready, true);
  assert.ok(Math.abs(pace.factor - 0.9) < 1e-9);

  const standardMonday = applyOfficeBasis(100, 'standard', pace).minutes
    + officeDayTypeBumpMinutes('monday');
  assert.equal(standardMonday, 108, 'standard basis: formula + 8');

  const ownAverageMonday = applyOfficeBasis(100, 'ownAverage', pace).minutes
    + officeDayTypeBumpMinutes('monday');
  assert.equal(ownAverageMonday, 98, 'ownAverage: scaled formula + the same unscaled 8');
  assert.notEqual(ownAverageMonday, (100 + 8) * 0.9, 'the bump is never pace-scaled');

  const ownAverageDAH = applyOfficeBasis(100, 'ownAverage', pace).minutes
    + officeDayTypeBumpMinutes('day-after-holiday');
  assert.equal(ownAverageDAH, 105, 'ownAverage day-after-holiday: 90 + 15');

  const standardTuesday = applyOfficeBasis(100, 'standard', pace).minutes
    + officeDayTypeBumpMinutes('normal');
  assert.equal(standardTuesday, 100, 'ordinary day: no bump under standard');
  const ownAverageTuesday = applyOfficeBasis(100, 'ownAverage', pace).minutes
    + officeDayTypeBumpMinutes('normal');
  assert.equal(ownAverageTuesday, 90, 'ordinary day: no bump under ownAverage');
}

// 4. Wiring pins on predictionService (the service cannot be
//    imported in Node; source pins are the established pattern):
//    the bump is composed exactly once, after the basis, and the
//    formula line carries no bump, so the stored prediction and
//    the pace fit stay clean.
{
  const src = readFileSync(new URL('../src/services/predictionService.js', import.meta.url), 'utf8');

  assert.ok(
    src.includes('officeDayTypeBumpMinutes'),
    'predictionService uses the shared bump helper',
  );
  assert.equal(
    src.split('const totalOfficeTime = officeApplied.minutes + officeDayTypeBump;').length - 1,
    1,
    'the bump enters the composed office estimate exactly once, after the basis',
  );
  assert.equal(
    src.split('const totalOfficeTime =').length - 1,
    1,
    'totalOfficeTime is composed in exactly one place',
  );
  assert.ok(
    src.includes('const formulaOfficeTime = fixedOfficeTime + caseTime + pullDownTime + safetyTalk;'),
    'the formula line is unchanged and carries no bump',
  );
  assert.ok(
    !/formulaOfficeTime\s*=[^;]*[Bb]ump/.test(src),
    'no bump is ever added into formulaOfficeTime',
  );
  assert.ok(
    src.includes('officeTimeFormula: formulaOfficeTime'),
    'the history record still stores the raw formula as officeTimeFormula',
  );
  assert.ok(
    src.includes('dayTypeBumpMinutes: officeDayTypeBump'),
    'the officeBasis record carries the bump that was applied',
  );
}

// 5. What's New entry for this release.
{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  assert.ok(whatsNew.includes("id: '2026.12.40'"), "What's New 2026.12.40 is present");
  const entry = whatsNew.slice(whatsNew.indexOf("id: '2026.12.40'"), whatsNew.indexOf("id: '2026.12.39'"));
  assert.ok(!entry.includes('—'), 'no em dashes in the 2026.12.40 entry');
}

console.log('office-day-type-bump ok: Monday +8, day-after-holiday +15, once, after either basis');
