import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { typicalPmOfficeMinutes } from '../src/utils/paidCrossings.js';

/**
 * Prediction study recommendation 3 (Dec 27, 2026): the PM office
 * (744) estimate is the route median, not the P85-based figure.
 *
 * The study (prediction-study-2026-12-27.md, office findings
 * section 5) measured the route median's median absolute error at
 * 2.0 minutes against 5.5 for P85 on 189 test days, with P85
 * overpredicting by +4.4 on average: "P85 is defensible only as a
 * labeled late-biased cushion inside the clock-out headline, never
 * as the expected 744."
 *
 * The split as built: typicalPmOfficeMinutes' `used` (the number
 * the point clock-out and the waypoint crossings share) is the
 * median. predictionService adds P85 to the safe headline
 * (clockOutTime) instead, as the cushion. The headline cannot move
 * earlier through this change: before, both numbers carried
 * min(avg, P85), and P85 is never below that. predictionService
 * cannot be imported in Node (its module chain uses extensionless
 * imports Vite resolves), so its side of the split is pinned from
 * source, the same pattern as the other service wiring pins.
 */

const rows = (values) => values.map((v) => ({ pmOfficeTime: v }));

// (a) A fixture where the median and P85 clearly differ: the
// estimate is the median, P85 survives as the headline figure,
// and the cushion between them is explicit.
{
  // 20 samples: sum 225 (avg 11.25 -> 11), middle pair 8 and 8
  // (median 8), P85 index ceil(0.85 * 20) - 1 = 16 -> 15.
  const r = typicalPmOfficeMinutes(rows(
    [3, 4, 5, 5, 6, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 12, 15, 20, 30, 45]
  ));
  assert.equal(r.median, 8, 'median of the fixture');
  assert.equal(r.used, 8, 'the estimate is the median, not min(avg, P85)');
  assert.equal(r.avg, 11, 'the average is still reported');
  assert.equal(r.p85, 15, 'P85 is still computed');
  assert.equal(r.p85 - r.used, 7, 'the headline cushion is P85 minus the median');
  // The pre-change headline component was min(avg, P85) = 11; the
  // new headline component (P85 = 15) is never below it.
  assert.ok(r.p85 >= Math.min(r.avg, r.p85), 'headline component never below the old one');
  assert.notEqual(r.used, Math.min(r.avg, r.p85), 'the point estimate actually moved');
}

// (b) Odd sample count: the median is the middle sample.
{
  const r = typicalPmOfficeMinutes(rows([2, 6, 40]));
  assert.equal(r.median, 6);
  assert.equal(r.used, 6);
  assert.equal(r.p85, 40);
  assert.equal(r.avg, 16);
}

// (c) The sample discipline is unchanged: samples over the
// 60-minute validity limit and non-positive samples never reach
// the median, so timer accidents cannot inflate the estimate.
{
  const r = typicalPmOfficeMinutes(rows([12, 14, 300, 13, 0]));
  assert.equal(r.median, 13, 'the 300-minute accident is filtered before the median');
  assert.equal(r.used, 13);
}

// (d) Too little history behaves exactly as it did before the
// change: no usable samples means every figure is 0 and nothing
// is added to either clock-out; a single sample is its own
// median, average, and P85, so the point and the headline carry
// the same PM minutes they carried before (min(avg, P85) was the
// sample itself).
{
  assert.deepEqual(typicalPmOfficeMinutes([]), { used: 0, median: 0, avg: 0, p85: 0 });
  assert.deepEqual(typicalPmOfficeMinutes(rows([0, 90])),
    { used: 0, median: 0, avg: 0, p85: 0 }, 'no plausible samples, no estimate');
  assert.deepEqual(typicalPmOfficeMinutes(rows([9])),
    { used: 9, median: 9, avg: 9, p85: 9 }, 'one sample: point and headline unchanged');
  // The snake_case history spelling reads the same.
  assert.equal(typicalPmOfficeMinutes([{ pm_office_time: 7 }]).used, 7);
}

// (e) The sample window is the same last-30 window as before:
// samples past it do not reach the estimate.
{
  const values = [...Array(30).fill(5), ...Array(5).fill(50)];
  const r = typicalPmOfficeMinutes(rows(values));
  assert.equal(r.used, 5, 'only the first 30 samples count');
  assert.equal(r.p85, 5);
}

// (f) Wiring: predictionService gives the point clock-out the
// median (via `used`) and the headline clock-out the P85 cushion,
// and the old both-numbers-carry-the-same-figure add is gone.
{
  const src = readFileSync(
    new URL('../src/services/predictionService.js', import.meta.url), 'utf8'
  );
  assert.ok(
    src.includes('pointClockOutTime = addMinutes(pointClockOutTime, pmOfficeUsed)'),
    'point clock-out gets the median estimate'
  );
  assert.ok(
    src.includes('clockOutTime = addMinutes(clockOutTime, pmOfficeP85)'),
    'headline clock-out gets the P85 cushion'
  );
  assert.ok(
    !src.includes('clockOutTime = addMinutes(clockOutTime, pmOfficeUsed)'),
    'the headline no longer carries the point estimate'
  );
  assert.ok(
    src.includes('pmOfficeTimeMedian: pmOfficeMedian'),
    'the prediction record carries the median explicitly'
  );
  // The waypoint crossings keep sharing the point estimate.
  const waypointsSrc = readFileSync(
    new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8'
  );
  assert.ok(
    waypointsSrc.includes('typicalPmOfficeMinutes(history || []).used'),
    'waypoint crossings still read the shared estimate'
  );
}

// (g) The What's New entry for this build exists.
{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  assert.ok(whatsNew.includes("id: '2026.12.38'"), 'What\'s New 2026.12.38 is present');
}

console.log('test-pm-office-median: all assertions passed');
