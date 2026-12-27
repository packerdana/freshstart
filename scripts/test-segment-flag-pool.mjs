import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { selectDecemberPool } from '../src/services/perRouteModelService.js';
import { flagWildSegments } from '../src/utils/segmentToss.js';

/**
 * Segment flag pool fix (Dana, Dec 26, 2026; team review
 * 2026-12-26, Top 5 item 1): the End of Day flag card judged today
 * against the raw last-30-days pool, while the predictions beside
 * it select their pool by the December rule (selectDecemberPool,
 * the one place that rule lives). Mid-December flags quoted
 * November medians the model would never use; in January, heavy
 * December days inflated the median and wild segments passed
 * unflagged. These tests pin the pool the flagging now judges
 * against: the same selection the predictions use for the date,
 * with the 5-sample minimum and the median counted from the
 * selected pool only.
 */

// Days in the shape fetchWaypointHistory returns: no isDecember
// stamp, so selectDecemberPool reads the date, the fallback the
// flagging path relies on.
const day = (date, bMinutes) => ({
  date,
  waypoint_timings: [
    { name: 'Leave Post Office', durationFromPrevious: 0, isStart: true },
    { name: 'B', durationFromPrevious: bMinutes },
  ],
});
const daysOf = (dates, values) => dates.map((d, i) => day(d, values[i]));

// Segment B is a 10-minute stretch in November and a 30-minute
// stretch in December (peak volume). Five timed days each.
const november = daysOf(
  ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14'],
  [8, 9, 10, 11, 12]
);
const december = daysOf(
  ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'],
  [26, 28, 30, 32, 34]
);

// (a) December, minimum met: a stretch normal for December (35
// against a usual 30) does NOT flag, even though it is past 3x the
// November usual and the old raw pool would have mixed the two.
{
  const priors = [...november, ...december];
  const today = day('2026-12-20', 35);
  const selection = selectDecemberPool(priors, '2026-12-20');
  assert.equal(selection.usingDecember, true);
  assert.deepEqual(
    selection.daysUsed.map((d) => d.date),
    december.map((d) => d.date),
    'December target with 4+ December days: pool is December days only'
  );
  assert.equal(flagWildSegments(today, selection.daysUsed).length, 0, 'normal for December: no flag');
  // The fixture discriminates: judged against November alone, the
  // same 35 minutes WOULD have flagged. That was the bug.
  assert.equal(flagWildSegments(today, november).length, 1, 'against November medians it would have flagged');
}

// (b) January: December days leave the pool, so a bad tap that
// December's heavy median was hiding DOES flag, against the
// non-December usual.
{
  const priors = [...november, ...december];
  const today = day('2027-01-10', 35);
  const selection = selectDecemberPool(priors, '2027-01-10');
  assert.equal(selection.usingDecember, false);
  assert.deepEqual(
    selection.daysUsed.map((d) => d.date),
    november.map((d) => d.date),
    'January target: pool is the non-December days'
  );
  const flags = flagWildSegments(today, selection.daysUsed);
  assert.equal(flags.length, 1, 'wild against the January usual: flagged');
  assert.equal(flags[0].medianMinutes, 10, 'the quoted usual comes from the selected pool');
  assert.equal(flags[0].sampleSize, 5);
  // Judged against December's inflated median, it passed unseen.
  assert.equal(flagWildSegments(today, december).length, 0, 'against December medians it would have passed');
}

// (c) Early December, minimum not met: the pool is previous
// months, the same fallback the predictions use.
{
  const earlyDecember = daysOf(['2026-12-01', '2026-12-02'], [30, 32]);
  const priors = [...november, ...earlyDecember];
  const selection = selectDecemberPool(priors, '2026-12-03');
  assert.equal(selection.usingDecember, false);
  assert.equal(selection.poolInfo.decemberFallback, true);
  assert.deepEqual(
    selection.daysUsed.map((d) => d.date),
    november.map((d) => d.date),
    'fewer than 4 December days: pool is previous months'
  );
  const flags = flagWildSegments(day('2026-12-03', 35), selection.daysUsed);
  assert.equal(flags.length, 1, 'judged against the previous-months usual');
  assert.equal(flags[0].medianMinutes, 10);
  assert.equal(flags[0].sampleSize, 5);
}

// (d) The 5-sample minimum counts selected-pool days only: 4
// December days in the pool plus 3 November days outside it is
// still too thin to judge, however wild today is.
{
  const fourDecember = daysOf(
    ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
    [28, 30, 32, 34]
  );
  const threeNovember = daysOf(['2026-11-12', '2026-11-13', '2026-11-14'], [10, 10, 10]);
  const priors = [...threeNovember, ...fourDecember];
  const today = day('2026-12-20', 200);
  const selection = selectDecemberPool(priors, '2026-12-20');
  assert.equal(selection.usingDecember, true, '4 December days meets the pool minimum');
  assert.equal(selection.daysUsed.length, 4);
  assert.equal(
    flagWildSegments(today, selection.daysUsed).length,
    0,
    'only 4 samples in the pool: no usual yet, no flag'
  );
  // The raw 7-day mix had enough samples and would have flagged.
  assert.equal(flagWildSegments(today, priors).length, 1, 'the raw pool would have flagged on mixed samples');
}

// --- Wiring: both consumers go through the one selection ---------
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

  const svc = read('../src/services/segmentTossService.js');
  assert.ok(svc.includes('selectDecemberPool(priors, date)'), 'flagging selects its priors through the shared December pool');
  assert.ok(svc.includes('flagWildSegments(today, poolDays)'), 'flagging judges against the selected pool');
  assert.ok(!svc.includes('flagWildSegments(today, priors)'), 'flagging must not judge against the raw 30-day pool');

  const sim = read('../src/services/similarWaypointService.js');
  assert.ok(sim.includes('selectDecemberPool(clean, targetDateStr)'), 'similar-days ranking uses the same shared selection');
  assert.ok(!sim.includes('decemberDays.length >= MIN_DECEMBER_DAYS'), 'the December rule is not inlined a second time in the ranking');
}

console.log('segment-flag-pool ok');
