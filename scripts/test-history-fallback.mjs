import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  buildSegmentDurations,
  buildPredictionChain,
  describeSimilarWaypointInfo,
  notEnoughInfoLine,
  trimStopName,
} from '../src/services/similarWaypointService.js';

/**
 * Build .70 (Dec 28, 2026): trimmed name matching + the
 * history-average fallback tier. Dana's live failure, that morning:
 * his stop was stored as "1254 Heritage Ct " (trailing space) on
 * 231 daily rows Jan 6 to Dec 26, 2026; the Dec 27 re-save trimmed
 * it, exact-string matching found 0 of its 47 timed samples, the
 * segment nulled, the chain broke, and the End of Tour card
 * vanished. These pins lock the fix and the safety net behind it:
 *  1. Dana's today as a fixture (trailing-space history prices the
 *     trimmed stop; Return to Post Office gets a predictedTime).
 *  2. A segment missing from the fetched pools but timed in older
 *     history prices at its all-history mean.
 *  3. A never-timed stop on an established route completes the
 *     chain on the labeled route-median stand-in, confidence low.
 *  4. A cold route keeps the old honest break, wording unchanged.
 *  5. Fallback segments are pace-multiplied like any other, and a
 *     fallback price never lands below the segment's own median.
 */

const timings = (rows) => rows.map(([name, m]) => ({ name, durationFromPrevious: m }));
const dayWith = (date, rows, distance = 50) => ({ date, distance, waypoint_timings: timings(rows) });

// 0. Trimmed identity.
assert.equal(trimStopName(' 1254 Heritage Ct '), '1254 Heritage Ct');
assert.equal(trimStopName(null), '');

// 1. Dana's today.
{
  const names = ['Leave Post Office', '2809 Blackhawk', '1254 Heritage Ct', 'Return to Post Office'];
  // The fetched pools carry no Heritage segment at all (the live
  // failure shape); the FULL history carries it 47 times under the
  // old trailing-space spelling, strict after Blackhawk, 16 min.
  const selected = [dayWith('recent', [['Leave Post Office', 0], ['2809 Blackhawk', 20], ['Return to Post Office', 12]], 5)];
  const fullHistory = Array.from({ length: 47 }, (_, i) =>
    dayWith(`h${i}`, [['Leave Post Office', 0], ['2809 Blackhawk', 20], ['1254 Heritage Ct ', 16], ['Return to Post Office', 12]]));
  const seg = buildSegmentDurations(names, selected, [], { fullHistory, routeHistoryDays: 199 });
  assert.equal(seg[2].source, 'history-average');
  assert.equal(seg[2].minutes, 16, 'priced from the 47 samples under the old spelling');
  assert.equal(seg[2].sampleSize, 47);

  const at = (h, m = 0) => new Date(2026, 11, 28, h, m);
  const chain = buildPredictionChain({
    input: names.map((address, i) => ({ id: `w${i}`, address })),
    segments: seg, actualMs: [null, null, null, null],
    baseStartTime: at(9), paceFactor: 1, pauseMs: 0,
  });
  assert.ok(chain[3].predictedTime instanceof Date,
    'Return to Post Office gets a predictedTime, so the End of Tour card has its input');
  assert.equal(chain[3].predictedTime.getTime(), at(9, 48).getTime(),
    'anchor 9:00 + 20 (Blackhawk) + 16 (Heritage, full-history) + 12 (Return)');

  // And when a fetched day DOES carry the stop, the trailing space
  // no longer hides it from the primary tiers either.
  const bridged = buildSegmentDurations(names, [
    dayWith('a', [['Leave Post Office', 0], ['2809 Blackhawk', 20], ['1254 Heritage Ct ', 16], ['Return to Post Office', 12]], 5),
  ], [], { fullHistory, routeHistoryDays: 199 });
  assert.equal(bridged[2].source, 'similar-days');
  assert.equal(bridged[2].minutes, 16);
}

// 2. Older-history-only segment prices at its all-history mean.
{
  const names = ['Leave Post Office', 'Oak', 'Pine', 'Return to Post Office'];
  const selected = [dayWith('recent', [['Leave Post Office', 0], ['Oak', 20], ['Return to Post Office', 10]], 5)];
  const fullHistory = [24, 26, 24, 26].map((m, i) =>
    dayWith(`old${i}`, [['Leave Post Office', 0], ['Oak', 20], ['Pine', m], ['Return to Post Office', 10]]));
  const seg = buildSegmentDurations(names, selected, [], { fullHistory, routeHistoryDays: 60 });
  assert.equal(seg[2].source, 'history-average');
  assert.equal(seg[2].minutes, 25);
  assert.equal(seg[2].sampleSize, 4);
}

// 3. Never-timed stop, established route: route-median stand-in.
{
  const names = ['Leave Post Office', 'Oak', 'Brand New Stop', 'Return to Post Office'];
  const selected = [dayWith('recent', [['Leave Post Office', 0], ['Oak', 20], ['Return to Post Office', 10]], 5)];
  const fullHistory = [
    dayWith('a', [['Leave Post Office', 0], ['Oak', 10], ['Return to Post Office', 30]]),
    dayWith('b', [['Leave Post Office', 0], ['Oak', 20], ['Return to Post Office', 40]]),
  ];
  const seg = buildSegmentDurations(names, selected, [], { fullHistory, routeHistoryDays: 50 });
  assert.equal(seg[2].source, 'route-median');
  assert.equal(seg[2].minutes, 25, 'median of the route segment durations 10, 20, 30, 40');
  assert.equal(seg[2].sampleSize, 0);

  const at = (h, m = 0) => new Date(2026, 11, 28, h, m);
  const chain = buildPredictionChain({
    input: names.map((address, i) => ({ id: `w${i}`, address })),
    segments: seg, actualMs: [null, null, null, null],
    baseStartTime: at(9), paceFactor: 1, pauseMs: 0,
  });
  assert.ok(chain[3].predictedTime instanceof Date, 'chain completes on the stand-in');
  assert.equal(chain[2].confidence, 'low', 'the stand-in is labeled low confidence');
  assert.equal(chain[2].segmentSource, 'route-median');
}

// 4. Cold route: no fallback, the chain still breaks, wording intact.
{
  const names = ['Leave Post Office', 'Oak', 'Brand New Stop', 'Return to Post Office'];
  const selected = [dayWith('recent', [['Leave Post Office', 0], ['Oak', 20], ['Return to Post Office', 10]], 5)];
  const fullHistory = [
    dayWith('a', [['Leave Post Office', 0], ['Oak', 10], ['Return to Post Office', 30]]),
  ];
  const seg = buildSegmentDurations(names, selected, [], { fullHistory, routeHistoryDays: 5 });
  assert.equal(seg[2].source, 'none');
  assert.equal(seg[2].minutes, null);

  const at = (h, m = 0) => new Date(2026, 11, 28, h, m);
  const chain = buildPredictionChain({
    input: names.map((address, i) => ({ id: `w${i}`, address })),
    segments: seg, actualMs: [null, null, null, null],
    baseStartTime: at(9), paceFactor: 1, pauseMs: 0,
  });
  assert.equal(chain[2].predictedTime, null, 'cold route: still no estimate past the gap');
  assert.equal(chain[3].predictedTime, null);
  assert.equal(notEnoughInfoLine(0),
    'Not enough information yet. Need 3 more days to give you a good estimate.',
    'the not-enough-information wording is unchanged');
}

// 5. Pace applies to fallback segments; fallback never undercuts
// the segment's own all-history median on a skewed history.
{
  const names = ['Leave Post Office', 'Oak', 'Pine', 'Return to Post Office'];
  const selected = [dayWith('recent', [['Leave Post Office', 0], ['Oak', 20], ['Return to Post Office', 10]], 5)];
  const skewed = [10, 10, 10, 10, 50].map((m, i) =>
    dayWith(`s${i}`, [['Leave Post Office', 0], ['Oak', 20], ['Pine', m], ['Return to Post Office', 10]]));
  const seg = buildSegmentDurations(names, selected, [], { fullHistory: skewed, routeHistoryDays: 90 });
  assert.equal(seg[2].source, 'history-average');
  assert.equal(seg[2].minutes, 18, 'mean of 10,10,10,10,50');
  assert.ok(seg[2].minutes >= 10, 'never below the segment median (10) on the skewed fixture');

  const at = (h, m = 0) => new Date(2026, 11, 28, h, m);
  const chain = buildPredictionChain({
    input: names.map((address, i) => ({ id: `w${i}`, address })),
    segments: seg, actualMs: [null, null, null, null],
    baseStartTime: at(9), paceFactor: 1.2, pauseMs: 0,
  });
  assert.equal(chain[1].durationFromPrevious, 24, 'similar-days segment pace-multiplied (20 x 1.2)');
  assert.ok(Math.abs(chain[2].durationFromPrevious - 21.6) < 1e-9,
    'history-average segment pace-multiplied identically (18 x 1.2)');
}

// Info lines: a fallback day is visible, never silent.
{
  const lines = describeSimilarWaypointInfo({
    method: 'similar-days', poolInfo: { usingDecember: false },
    daysUsed: [{ date: '2026-11-20', distance: 5 }],
    historySegments: 2, standinSegments: 1, pace: null,
  });
  assert.ok(lines.some((l) => l === "2 stops priced from this route's full-history average."));
  assert.ok(lines.some((l) => l.includes('never been timed')));
}

// Wiring pins: the service fetches the full history for the
// fallback, and the save paths trim names going in.
{
  const prediction = readFileSync(new URL('../src/services/waypointPredictionService.js', import.meta.url), 'utf8');
  assert.ok(prediction.includes('fetchWaypointHistory(routeId, 3650)'),
    'prediction service fetches the full waypoint history for the fallback map');
  assert.ok(prediction.includes('fullHistory'), 'the fallback map reaches buildSegmentDurations');

  const history = readFileSync(new URL('../src/services/waypointHistoryService.js', import.meta.url), 'utf8');
  assert.ok(history.includes('trimStopName(waypoint.name)'),
    'recent-average grouping keys on trimmed names');

  const daily = readFileSync(new URL('../src/services/waypointsService.js', import.meta.url), 'utf8');
  assert.ok(daily.includes('trimAddress'), 'daily waypoint saves trim the address');
  const templates = readFileSync(new URL('../src/services/waypointTemplateService.js', import.meta.url), 'utf8');
  assert.ok(templates.includes('trimTemplateName'), 'saved-template writes trim the name');
}

console.log('test-history-fallback: ok');
