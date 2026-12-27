#!/usr/bin/env node
// Unit tests for the End of Day "Fixed tasks" row in the Office
// Performance (% to Standard) table (Dana, Dec 27, 2026; What's New
// 2026.12.51).
// Dana's Dec 24, 2026 photo: the table's itemized standards (letters
// @ 18/min, flats @ 8/min, pull-down @ 70/min, the DOIS split) summed
// to about 13 minutes against a 46-minute standard total, because
// the total used is the predicted office time, which carries the
// fixed office work (TIME_CONSTANTS.FIXED_OFFICE_TIME in the
// prediction formula: vehicle check, hot case, accountables) that
// does not grow with the mail. The fix names that remainder as a
// Fixed tasks row, computed in calculatePercentToStandard as the
// printed total minus the printed components, so the rows add up.
// Display only: no total, percent, or learned figure changed.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { calculatePercentToStandard } from '../src/utils/percentToStandard.js';
import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/* Dana's Dec 24 shape, reproduced from plausible volumes: the DOIS
   split sums to 13, the standard used is 46, and the fixed tasks
   remainder is the missing 33. */
const dana = calculatePercentToStandard(0.6, 0.2, 50, 0, 46);
assert.equal(dana.letterMinutes + dana.flatMinutes + dana.pullDownMinutes, 13);
assert.equal(dana.standardTotal, 46);
assert.equal(dana.fixedTasksMinutes, 33);

/* The rows sum to the displayed total, on every shape of day, by
   construction: fixed tasks is the total minus the components, all
   in the same rounded minutes the table prints. */
for (const [letters, flats, actual, sprs, predicted] of [
  [0.6, 0.2, 50, 0, 46],
  [2.5, 1.5, 65, 40, 92],
  [1.0, 0.0, 44, 0, 41],
  [0.1, 0.1, 38, 10, 36],
  [4.2, 2.5, 80, 120, 130],
]) {
  const p = calculatePercentToStandard(letters, flats, actual, sprs, predicted);
  assert.equal(
    p.letterMinutes + p.flatMinutes + p.pullDownMinutes + p.fixedTasksMinutes,
    p.standardTotal,
    `rows do not sum to total for ${letters}/${flats}/${sprs}/${predicted}`
  );
  assert.ok(p.fixedTasksMinutes >= 0, 'fixed tasks went negative');
}

/* The remainder is the standards model's fixed constant showing
   through, not a coincidence of one day: when the standard used is
   the DOIS split plus exactly the 33-minute fixed office time, the
   row reads 33 (give or take a minute of component rounding). */
{
  const split = calculatePercentToStandard(1.2, 0.8, 55, 15, null);
  const p = calculatePercentToStandard(1.2, 0.8, 55, 15, split.doisStandardTotal + 33);
  assert.ok(Math.abs(p.fixedTasksMinutes - 33) <= 1, `expected about 33, got ${p.fixedTasksMinutes}`);
}

/* Pure DOIS fallback (no predicted office time): the three
   components are the whole standard, so there is no remainder to
   name and the row stays out (null, not 0 or an invented figure). */
{
  const p = calculatePercentToStandard(0.6, 0.2, 50, 0, null);
  assert.equal(p.fixedTasksMinutes, null);
  assert.equal(p.standardTotal, p.doisStandardTotal);
  assert.equal(p.letterMinutes + p.flatMinutes + p.pullDownMinutes, p.standardTotal);
}

/* A standard used that equals the split leaves a zero remainder;
   the component hides the row at zero (see the render pin below),
   and the rows still sum. */
{
  const split = calculatePercentToStandard(1.0, 0.5, 48, 0, null);
  const p = calculatePercentToStandard(1.0, 0.5, 48, 0, split.doisStandardTotal);
  assert.equal(p.fixedTasksMinutes, 0);
}

/* Display only: the percent and variance still run off the same
   standard total as before the row existed. */
{
  const p = calculatePercentToStandard(0.6, 0.2, 50, 0, 46);
  assert.equal(p.percentToStandard, Math.round((50 / 46) * 100));
  assert.equal(p.variance, 4);
}

/* The row renders in the End of Day table, gated on a positive
   remainder, with the dash Actual cell the other components use. */
const eod = read('src/components/shared/EndOfDayReport.jsx');
assert.ok(eod.includes('>Fixed tasks</div>'), 'EOD lost the Fixed tasks row label');
assert.ok(
  eod.includes('Vehicle check, hot case, accountables, and other fixed office work'),
  'EOD lost the Fixed tasks caption'
);
assert.ok(
  eod.includes('officePerformance.fixedTasksMinutes > 0'),
  'EOD Fixed tasks row is not gated on a positive remainder'
);
assert.ok(
  eod.includes('{officePerformance.fixedTasksMinutes} min'),
  'EOD does not render the fixed tasks minutes'
);
assert.ok(
  eod.includes('Fixed tasks is the rest of the standard used'),
  'EOD note does not explain the Fixed tasks row'
);

/* No em dashes in the new carrier-facing copy. */
assert.ok(!eod.includes('Fixed tasks is the rest of the standard used —'), 'em dash crept into the EOD note');
const release = RELEASES.find((r) => r.id === '2026.12.51');
assert.ok(release, "What's New lost the 2026.12.51 entry");
assert.equal(RELEASES[0].id, '2026.12.51');
assert.ok(release.bullets.some((b) => b.includes('Fixed tasks')));
assert.ok(release.bullets.every((b) => !b.includes('—')), 'em dash in a 2026.12.51 bullet');

console.log('fixed-tasks-row ok: rows sum to the standard total, remainder named Fixed tasks');
