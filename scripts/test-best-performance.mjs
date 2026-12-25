import assert from 'node:assert/strict';

import { bestPerformanceDay, hasAssistance } from '../src/utils/routeStats.js';

/**
 * Best Performance assistance exclusion (Dana, Dec 25, 2026).
 * The Stats card picked the lowest raw street time in the whole
 * history, so a day with assistance received could "win": Dana's
 * Dec 2, 2026 recorded 143 street minutes because 300 minutes of the
 * route was handed off (auxiliary_assistance true). A help day's low
 * street time is the helper's work, not the carrier's own best.
 * Assistance days are now skipped entirely; null when none are clean.
 */

// Dana's real Dec 2, 2026 shape: fastest raw day, heavy help.
const dec2 = { date: '2026-12-02', streetTime: 143, auxiliaryAssistance: true, assistanceMinutes: 300, dps: 1249, parcels: 125 };
const cleanBest = { date: '2026-02-25', streetTime: 421, assistanceMinutes: 0, auxiliaryAssistance: false, dps: 839, parcels: 21 };
const cleanSlow = { date: '2026-04-21', streetTime: 426, dps: 671, parcels: 22 };

assert.equal(hasAssistance(dec2), true);
assert.equal(hasAssistance(cleanBest), false);

// Best raw day has assistance: the next-best clean day is picked.
{
  const picked = bestPerformanceDay([cleanSlow, dec2, cleanBest]);
  assert.equal(picked.date, '2026-02-25', 'assistance day skipped, best clean day wins');
  assert.equal(picked.streetTime, 421);
}

// Snake_case minutes alone (no flag) also mark an assistance day.
{
  const snakeHelp = { date: '2026-12-17', street_time: 320, assistance_minutes: 100 };
  const picked = bestPerformanceDay([snakeHelp, cleanBest]);
  assert.equal(picked.date, '2026-02-25', 'assistance_minutes > 0 is an assistance day');
}

// The flag alone, minutes blank, is still an assistance day (same
// markers the pay fix reads: flag OR minutes > 0).
{
  const flagOnly = { date: '2026-12-11', streetTime: 280, auxiliary_assistance: true };
  const picked = bestPerformanceDay([flagOnly, cleanSlow]);
  assert.equal(picked.date, '2026-04-21', 'checked assistance box skips the day');
}

// Clean days only: the old pick is unchanged, first day wins a tie.
{
  const tie = { date: '2026-06-24', streetTime: 421 };
  assert.equal(bestPerformanceDay([cleanBest, tie]).date, '2026-02-25');
  assert.equal(bestPerformanceDay([cleanSlow, cleanBest]).date, '2026-02-25');
}

// Every day assisted: no assistance day is ever picked.
{
  const all = [
    dec2,
    { date: '2026-12-21', streetTime: 500, auxiliaryAssistance: true, assistanceMinutes: 60 },
    { date: '2026-12-14', street_time: 300, assistance_minutes: 45 },
  ];
  assert.equal(bestPerformanceDay(all), null, 'all days assisted means no Best Performance');
}

// Nothing to pick from.
assert.equal(bestPerformanceDay([]), null);
assert.equal(bestPerformanceDay(null), null);
assert.equal(bestPerformanceDay([null, undefined]), null);

console.log('test-best-performance: all assertions passed');
