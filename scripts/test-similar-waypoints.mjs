import assert from 'node:assert/strict';

import {
  rankSimilarDays,
  buildSegmentDurations,
  buildPredictionChain,
  daysNeededForEstimate,
  notEnoughInfoLine,
  computeLivePace,
  describeSimilarWaypointInfo,
  sanitizeMatchingWeights,
} from '../src/services/similarWaypointService.js';
import {
  paidHourCrossings,
  describePaidCrossings,
  typicalPmOfficeMinutes,
} from '../src/utils/paidCrossings.js';

/**
 * Similar-volume waypoints + live pace + paid-hour crossings
 * (Dana, Dec 17, 2026). The traps these lock down:
 *  1. Matching weights are the ROUTE's: a boxholder-heavy route picks
 *     the boxholder day, a route that absorbs door-to-doors does not.
 *  2. December rule, same as the street model, widening labeled.
 *  3. Breaks/lunch never read as slow pace. (Lunch pause handling
 *     itself is pre-8eda846 at Dana's direction, not tested here.)
 *  4. Pace eases in and clamps; thin evidence does nothing.
 *  5. Paid crossings: lunch taken vs not, under 8, 10/12 only when
 *     the projection reaches them.
 */

const day = (date, over = {}) => ({
  date, dps: 2000, parcels: 100, sprs: 50, flats: 4, letters: 2,
  hasBoxholder: false, streetTime: 400, ...over,
});
const weights = (boxholderMin) => ({
  dpsPer100: 2.5, piecesPerPiece: 0.2, boxholderMin,
  mondayMin: 0, saturdayMin: 0, dayAfterHolidayMin: 0,
});
const today = { dps: 2000, parcels: 100, sprs: 50, flats: 4, letters: 2, hasBoxholder: true };

// 1. Per-route weights change the match.
{
  const history = [
    day('2026-11-10', { hasBoxholder: true, parcels: 50 }), // boxholder, 50 pieces light
    day('2026-11-11'), // exact volumes, no boxholder
    day('2026-11-12', { dps: 900, parcels: 20, sprs: 10 }),
  ];
  const heavy = rankSimilarDays({
    todayMail: today, history, targetDateStr: '2026-11-17', weights: weights(45),
  });
  assert.equal(heavy.ranked[0].date, '2026-11-10',
    'boxholder-heavy route: the boxholder day wins despite lighter parcels');
  const light = rankSimilarDays({
    todayMail: today, history, targetDateStr: '2026-11-17', weights: weights(4),
  });
  assert.equal(light.ranked[0].date, '2026-11-11',
    'boxholder-light route: exact volumes win, boxholder barely counts');

  // Unstable fit cannot say parcels speed a route up; a near-zero
  // boxholder weight is kept, not replaced by the pooled 31.5.
  const guarded = sanitizeMatchingWeights({ piecesPerPiece: -0.3, boxholderMin: -2, dpsPer100: NaN });
  assert.ok(guarded.piecesPerPiece > 0 && guarded.dpsPer100 > 0);
  assert.equal(guarded.boxholderMin, 0);

  // Assistance, excluded, broken and unlogged days never match.
  const dirty = rankSimilarDays({
    todayMail: today,
    history: [
      day('2026-11-10', { hasBoxholder: true, assistanceMinutes: 60 }),
      day('2026-11-11', { hasBoxholder: true, excludeFromAverages: true }),
      day('2026-11-12', { hasBoxholder: true, streetTime: 40 }),
      day('2026-11-13', { dps: 0, parcels: 0, sprs: 0 }),
      day('2026-11-16', { dps: 1500 }),
    ],
    targetDateStr: '2026-11-17', weights: weights(45),
  });
  assert.deepEqual(dirty.ranked.map((d) => d.date), ['2026-11-16']);
}

// 2. December rule + honest widening.
{
  const december = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']
    .map((d) => day(d, { dps: 2600, parcels: 160 }));
  const closerNovember = day('2026-11-20', { hasBoxholder: true });
  const r = rankSimilarDays({
    todayMail: today, history: [...december, closerNovember],
    targetDateStr: '2026-12-17', weights: weights(30),
  });
  assert.equal(r.poolInfo.usingDecember, true);
  assert.ok(r.ranked.every((d) => d.date.startsWith('2026-12')),
    'December minimum met: December only, however close November was');

  const thin = rankSimilarDays({
    todayMail: today, history: [...december.slice(0, 3), closerNovember],
    targetDateStr: '2026-12-17', weights: weights(30),
  });
  assert.equal(thin.poolInfo.decemberFallback, true);
  assert.deepEqual(thin.ranked.map((d) => d.date), ['2026-11-20']);

  const widened = rankSimilarDays({
    todayMail: today, history: [...december, closerNovember],
    targetDateStr: '2026-12-17', weights: weights(30), forceWiden: true,
  });
  assert.equal(widened.poolInfo.widened, true);
  const lines = describeSimilarWaypointInfo({
    method: 'similar-days', poolInfo: widened.poolInfo,
    daysUsed: [{ date: '2026-11-20', distance: 5 }], pace: null,
  });
  assert.ok(lines.some((l) => l.includes('widened past December')), 'widening is said out loud');
}

// 3. Segments: distance-weighted, strict previous stop, labeled fallback.
{
  const timings = (rows) => rows.map(([name, m]) => ({ name, durationFromPrevious: m }));
  const names = ['Leave Post Office', 'Oak', 'Pine', 'Return to PO'];
  const selected = [
    { date: 'a', distance: 5, waypoint_timings: timings([['Leave Post Office', 0], ['Oak', 20], ['Pine', 30], ['Return to PO', 10]]) },
    { date: 'b', distance: 45, waypoint_timings: timings([['Leave Post Office', 0], ['Oak', 40], ['Return to PO', 55]]) },
  ];
  const broader = [
    { date: 'c', distance: 80, waypoint_timings: timings([['Leave Post Office', 0], ['Oak', 25], ['Pine', 35], ['Return to PO', 12]]) },
  ];
  const seg = buildSegmentDurations(names, selected, broader);
  assert.equal(seg[0].minutes, 0, 'departure anchor is 0, never a default');
  assert.ok(seg[1].minutes > 20 && seg[1].minutes < 25,
    `closer day counts more (got ${seg[1].minutes}, plain average would be 30)`);
  assert.equal(seg[2].minutes, 30, 'day that skipped Pine does not dilute Pine');
  assert.equal(seg[3].minutes, 10,
    'skipped-stop day\'s 55-minute combined segment is not a Return segment');

  const missing = buildSegmentDurations(
    [...names.slice(0, 3), 'New Stop', 'Return to PO'], selected, broader
  );
  assert.equal(missing[3].source, 'none');
  const onlyBroader = buildSegmentDurations(names, [selected[1]], broader);
  assert.equal(onlyBroader[2].source, 'broader-average');
  assert.equal(onlyBroader[2].minutes, 35);
}

// 4. Live pace: eased in, breaks out, clamped, minimum evidence.
{
  const t0 = new Date(2026, 11, 17, 9, 0).getTime();
  const seg = (i, predicted, actual) => ({
    name: `s${i}`, predictedMinutes: predicted,
    startMs: t0 + i * 3600000, endMs: t0 + i * 3600000 + actual * 60000,
  });
  const slow = computeLivePace([seg(0, 20, 26), seg(1, 20, 26), seg(2, 20, 26)]);
  assert.equal(slow.applied, true);
  assert.ok(Math.abs(slow.factor - 1.15) < 0.001,
    `30% slow on an hour of evidence eases in at half weight (got ${slow.factor})`);

  // Lunch inside a segment: that segment is dropped, not "slow".
  const lunch = [{ kind: 'lunch', startTime: t0 + 3600000 + 10 * 60000, endTime: t0 + 3600000 + 40 * 60000, seconds: 1800 }];
  const withLunch = computeLivePace(
    [seg(0, 20, 20), seg(1, 20, 55), seg(2, 20, 20), seg(3, 20, 20)], lunch
  );
  assert.equal(withLunch.segmentsDroppedForBreaks, 1);
  assert.equal(withLunch.factor, 1, 'a lunch is not slow pace');

  const thin = computeLivePace([seg(0, 15, 30), seg(1, 15, 30)]);
  assert.equal(thin.applied, false, 'two short segments are not enough evidence');
  const wild = computeLivePace([seg(0, 120, 300), seg(1, 120, 300), seg(2, 120, 300)]);
  assert.equal(wild.factor, 1.35, 'clamped, never panic');
  const sprint = computeLivePace([seg(0, 120, 40), seg(1, 120, 40), seg(2, 120, 40)]);
  assert.equal(sprint.factor, 0.8, 'clamped the other way too');

  const lines = describeSimilarWaypointInfo({
    method: 'similar-days', poolInfo: { usingDecember: true },
    daysUsed: [{ distance: 8 }], pace: { applied: true, percent: 12 },
  });
  assert.ok(lines.includes('Running 12% slower than similar days today, rest of route stretched to match.'));

}

// 5. Paid-hour crossings.
{
  const at = (h, m = 0) => new Date(2026, 11, 17, h, m).getTime();
  const stops = [
    { name: 'Leave Post Office', timeMs: at(9) },
    { name: 'Oak', timeMs: at(12) },
    { name: 'Pine', timeMs: at(15) },
    { name: 'Elm', timeMs: at(16, 20) },
    { name: 'Return to PO', timeMs: at(17, 30) },
  ];
  const lunch = [{ kind: 'lunch', startTime: at(12, 10), endTime: at(12, 40) }];
  const taken = paidHourCrossings({
    startMs: at(7, 30), stops, pmOfficeMinutes: 15, breakEvents: lunch, nowMs: at(13),
  });
  assert.equal(taken.crossings[0].hours, 8);
  assert.equal(taken.crossings[0].timeMs, at(16), '7:30 + 8 paid + 30 lunch = 4:00 PM');
  assert.equal(taken.crossings[0].where, 'on the way to Elm',
    'interpolated between Pine and Elm, headed to Elm');
  assert.equal(taken.crossings.length, 1, '10 and 12 not reached, not shown');

  const notYet = paidHourCrossings({
    startMs: at(7, 30), stops, pmOfficeMinutes: 15, breakEvents: [], nowMs: at(10),
  });
  assert.equal(notYet.crossings[0].timeMs, at(16), 'assumed lunch still to come');
  assert.equal(notYet.crossings[0].assumedLunch, true);
  const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  assert.ok(describePaidCrossings(notYet, fmt).some((l) => l.includes('assumes your 30-minute lunch')));

  // Already past 8 with no lunch recorded: no retroactive lunch.
  const behind = paidHourCrossings({
    startMs: at(7, 30), stops, pmOfficeMinutes: 15, breakEvents: [], nowMs: at(16, 30),
  });
  assert.equal(behind.crossings[0].timeMs, at(15, 30));

  const short = paidHourCrossings({
    startMs: at(7, 30),
    stops: [{ name: 'Leave Post Office', timeMs: at(9) }, { name: 'Return to PO', timeMs: at(14, 45) }],
    pmOfficeMinutes: 15, breakEvents: lunch, nowMs: at(13),
  });
  assert.equal(short.underEight, true);
  assert.ok(describePaidCrossings(short, fmt)[0].includes('minutes under 8'), 'well under 8 gets the heads-up line, not a duplicate');

  const long = paidHourCrossings({
    startMs: at(7, 30),
    stops: [...stops.slice(0, 4), { name: 'Return to PO', timeMs: at(20, 30) }],
    pmOfficeMinutes: 15, breakEvents: lunch, nowMs: at(13),
  });
  assert.deepEqual(long.crossings.map((c) => c.hours), [8, 10, 12]);
  assert.equal(long.crossings[1].timeMs, at(18), 'penalty past 10 paid, the code\'s daily definition');
  assert.ok(describePaidCrossings(long, fmt).some((l) => l.includes('penalty time starts')));

  // Crossing in PM office, and 744 samples capped like the prediction.
  const office = paidHourCrossings({
    startMs: at(7, 30),
    stops: [{ name: 'Leave Post Office', timeMs: at(9) }, { name: 'Return to PO', timeMs: at(15, 50) }],
    pmOfficeMinutes: 20, breakEvents: lunch, nowMs: at(13),
  });
  assert.ok(office.crossings[0].where.includes('PM office'));
  assert.ok(typicalPmOfficeMinutes([
    { pmOfficeTime: 12 }, { pmOfficeTime: 14 }, { pmOfficeTime: 300 }, { pmOfficeTime: 13 },
  ]).used <= 14, '744 outlier never inflates the day');
}


// 6. Under-eight heads-up: threshold, lunch, break status known or not.
{
  const at = (h, m = 0) => new Date(2026, 11, 17, h, m).getTime();
  const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const lunch = [{ kind: 'lunch', startTime: at(12, 10), endTime: at(12, 40) }];
  const chain = (returnMs) => [
    { name: 'Leave Post Office', timeMs: at(9) },
    { name: 'Return to PO', timeMs: returnMs },
  ];
  // 8 paid hours lands 4:00 PM (7:30 + 8 + lunch). Finish 3:46 is
  // 14 under: plain line only. 3:45 is 15 under: the heads-up.
  const just = paidHourCrossings({ startMs: at(7,30), stops: chain(at(15,31)), pmOfficeMinutes: 15, breakEvents: lunch, nowMs: at(13) });
  assert.equal(just.minutesUnderEight, 14);
  assert.equal(just.underEightHeadsUp, false);
  assert.ok(describePaidCrossings(just, fmt)[0].startsWith('Projected finish under 8'));

  const early = paidHourCrossings({ startMs: at(7,30), stops: chain(at(15,30)), pmOfficeMinutes: 15, breakEvents: lunch, nowMs: at(13) });
  assert.equal(early.underEightHeadsUp, true);
  const lines = describePaidCrossings(early, fmt);
  assert.ok(lines[0].includes('roughly 15 minutes under 8'));
  assert.ok(lines[0].includes("Looks like you're going to finish early. Maybe some route maintenance?"));
  assert.equal(lines.length, 1, 'break status unknown: nothing invented');

  const known = paidHourCrossings({
    startMs: at(7,30), stops: chain(at(15,10)), pmOfficeMinutes: 15, nowMs: at(13),
    breakEvents: [...lunch, { kind: 'break', startTime: at(10), endTime: at(10,10), seconds: 600 }],
    breakStatusKnown: true,
  });
  const knownLines = describePaidCrossings(known, fmt);
  assert.ok(knownLines[1].includes('10 minutes of paid breaks still yours'));
  assert.ok(knownLines[1].includes('lunch taken'));

  // Lunch not recorded yet: assumed still to come, and said so.
  const noLunch = paidHourCrossings({ startMs: at(7,30), stops: chain(at(15,10)), pmOfficeMinutes: 15, breakEvents: [], nowMs: at(10) });
  assert.equal(noLunch.underEightHeadsUp, true);
  assert.ok(describePaidCrossings(noLunch, fmt)[1].includes('assumes your 30-minute lunch'));
}

// 6. The chain's honesty rule (Dana, Dec 23/26, 2026): a segment with
// no history gets NO prediction, the gap stops the chain, and only an
// actual completion re-anchors it. No stand-in number anywhere.
{
  const at = (h, m = 0) => new Date(2026, 11, 17, h, m);
  const input = [
    { id: 'w0', address: 'Leave Post Office' },
    { id: 'w1', address: 'Oak' },
    { id: 'w2', address: 'Pine' },
    { id: 'w3', address: 'Return to PO' },
  ];
  const segments = [
    { name: 'Leave Post Office', minutes: 0, source: 'similar-days', sampleSize: 8 },
    { name: 'Oak', minutes: 20, source: 'similar-days', sampleSize: 6 },
    { name: 'Pine', minutes: null, source: 'none', sampleSize: 0 },
    { name: 'Return to PO', minutes: 10, source: 'similar-days', sampleSize: 4 },
  ];
  const none = [null, null, null, null];

  const chain = buildPredictionChain({
    input, segments, actualMs: none, baseStartTime: at(9), paceFactor: 1, pauseMs: 0,
  });
  assert.equal(chain[0].predictedTime.getTime(), at(9).getTime(), 'anchor is 0 minutes, never a default');
  assert.equal(chain[1].predictedTime.getTime(), at(9, 20).getTime(), 'a similar-days segment still predicts');
  assert.equal(chain[1].confidence, 'high');
  assert.equal(chain[2].predictedTime, null, 'no-history segment: no predicted time');
  assert.equal(chain[2].predictedMinutes, null);
  assert.equal(chain[2].confidence, 'none');
  assert.equal(chain[2].segmentSource, 'none');
  assert.equal(chain[3].predictedTime, null, 'the chain does not fabricate past a gap');
  assert.equal(chain[3].confidence, 'none');
  assert.equal(chain[3].segmentSource, 'similar-days',
    'a stop past the gap keeps its own source, so the screen does not blame its history');

  // An actual completion at the gap stop re-anchors the chain.
  const reanchored = buildPredictionChain({
    input, segments,
    actualMs: [at(9).getTime(), null, at(10, 5).getTime(), null],
    baseStartTime: at(9), paceFactor: 1, pauseMs: 0,
  });
  assert.equal(reanchored[2].confidence, 'actual');
  assert.equal(reanchored[3].predictedTime.getTime(), at(10, 15).getTime(),
    'after a real completion the chain predicts again from the real time');
  assert.equal(reanchored[3].confidence, 'medium');

  // The recorded pause still shifts shown times only, never the chain
  // (Dec 17, 2026 verbatim restore; pinned so nobody "fixes" it here).
  const paused = buildPredictionChain({
    input, segments: [
      { name: 'Leave Post Office', minutes: 0, source: 'similar-days', sampleSize: 8 },
      { name: 'Oak', minutes: 20, source: 'similar-days', sampleSize: 6 },
      { name: 'Pine', minutes: 30, source: 'similar-days', sampleSize: 4 },
      { name: 'Return to PO', minutes: 10, source: 'similar-days', sampleSize: 4 },
    ],
    actualMs: none, baseStartTime: at(9), paceFactor: 1, pauseMs: 30 * 60 * 1000,
  });
  assert.equal(paused[1].predictedTime.getTime(), at(9, 50).getTime(), 'pause shifts the shown time');
  assert.equal(paused[2].predictedTime.getTime(), at(10, 20).getTime(),
    'the next stop chains from the unpaused time, pause applied once');

  // Dana's wording for a stop with no estimate yet.
  assert.equal(daysNeededForEstimate(0), 3);
  assert.equal(daysNeededForEstimate(2), 1);
  assert.equal(daysNeededForEstimate(9), 1, 'never less than 1');
  assert.equal(notEnoughInfoLine(0),
    'Not enough information yet. Need 3 more days to give you a good estimate.');
  assert.equal(notEnoughInfoLine(2),
    'Not enough information yet. Need 1 more day to give you a good estimate.');

  // The aggregate info line says the same, and no line anywhere still
  // claims a stand-in exists.
  const infoLines = describeSimilarWaypointInfo({
    method: 'similar-days', poolInfo: { usingDecember: false },
    daysUsed: [{ date: '2026-11-20', distance: 5 }], broaderSegments: 0,
    missingSegments: 2, pace: null,
  });
  assert.ok(infoLines.some((l) => l.includes("don't have enough information yet, so no estimate is shown for them")));
  assert.ok(!infoLines.some((l) => l.includes('standing in') || l.includes('flat 6')),
    'no stand-in language survives');
}

console.log('test-similar-waypoints: ok');
