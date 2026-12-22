import assert from 'node:assert/strict';
import { whereTheDayWent, predictionScoreboard, slowestStretch, clockMissMinutes, routeOnlyAccuracy } from '../src/utils/endOfDayInsights.js';

/** End of Day insights (Dana, Dec 17 2026): where the day went,
 *  morning scoreboard (snapshot vs last-live kept apart), slowest stretch. */

assert.equal(clockMissMinutes('17:00', '17:20'), 20);
assert.equal(clockMissMinutes('5:00 PM', '16:40'), -20);
assert.equal(clockMissMinutes('23:50', '00:10'), 20);
assert.equal(clockMissMinutes(null, '17:00'), null);

// Where the day went: load split OUT of street, never counted twice.
// Office +4, load +12 (45 vs 33), street whole +6 => after load -6, PM +2.
{
  const r = whereTheDayWent({
    actualOfficeMinutes: 70, predictedOfficeMinutes: 66,
    actualLoadMinutes: 45, estimatedLoadMinutes: 33,
    actualStreetMinutes: 486, predictedStreetMinutes: 480,
    actualPmOfficeMinutes: 16, predictedPmOfficeMinutes: 14,
    predictedClockOut: '17:30', actualClockOut: '17:20',
  });
  assert.deepEqual(r.pieces.map((p) => [p.key, p.minutes]), [['office', 4], ['load', 12], ['street', -6], ['pm', 2]]);
  assert.equal(r.piecesTotal, 12);
  assert.equal(r.clockMiss, -10);
  assert.equal(r.remainder, -22, 'safe margin etc shown, not hidden');
  assert.equal(r.piecesTotal + r.remainder, r.clockMiss, 'sums exactly');
}
// No load recorded: street stays whole, load labeled missing.
{
  const r = whereTheDayWent({ actualStreetMinutes: 500, predictedStreetMinutes: 480 });
  assert.equal(r.pieces[0].minutes, 20);
  assert.ok(r.missing.includes('load'));
  assert.equal(r.remainder, null);
}
assert.equal(whereTheDayWent({}), null);

// Scoreboard: morning snapshots and old last-live never blended;
// assistance/excluded/today out; within-15 and signed average.
{
  const h = [
    { date: '2026-12-17', predictedClockOut: '17:00', actualClockOut: '19:00' }, // today
    { date: '2026-12-16', dailyLog: { morningPrediction: { clockOut: '17:00' } }, predictedClockOut: '17:25', actualClockOut: '17:30' },
    { date: '2026-12-15', dailyLog: { morningPrediction: { clockOut: '17:00' } }, actualClockOut: '16:50' },
    { date: '2026-12-14', predictedClockOut: '17:00', actualClockOut: '17:05' },
    { date: '2026-12-12', predictedClockOut: '17:00', actualClockOut: '17:40', auxiliaryAssistance: true },
    { date: '2026-12-11', predictedClockOut: '17:00', actualClockOut: '17:40', excludeFromAverages: true },
    { date: '2026-12-10', predictedClockOut: '17:00', actualClockOut: '16:30' },
  ];
  const s = predictionScoreboard(h, { todayDate: '2026-12-17' });
  assert.equal(s.morning.n, 2);
  assert.equal(s.morning.within15, 1);
  assert.equal(s.morning.avgMiss, 10, '(+30 + -10)/2');
  assert.equal(s.lastLive.n, 2, 'snapshot days not double-counted as last-live');
  assert.equal(s.lastLive.avgMiss, -12, '(+5 + -30)/2 rounded');
}

// Slowest stretch: strict previous stop, break segment dropped,
// n>=3 usual, today not in its own usual.
{
  const t = (h, m) => new Date(2026, 11, 17, h, m).getTime();
  const marks = [
    { name: 'Leave', sequence: 0, timeMs: t(9, 0) },
    { name: 'A', sequence: 1, timeMs: t(9, 40) },   // usual 30 => +10
    { name: 'B', sequence: 2, timeMs: t(11, 10) },  // lunch inside => dropped
    { name: 'C', sequence: 3, timeMs: t(11, 35) },  // usual 30 => -5
    { name: 'E', sequence: 5, timeMs: t(13, 0) },   // D skipped => out
  ];
  const day = (date) => ({ date, waypoint_timings: [
    { name: 'Leave', sequence: 0, durationFromPrevious: 0 },
    { name: 'A', sequence: 1, durationFromPrevious: 30 },
    { name: 'B', sequence: 2, durationFromPrevious: 40 },
    { name: 'C', sequence: 3, durationFromPrevious: 30 },
    { name: 'D', sequence: 4, durationFromPrevious: 30 },
    { name: 'E', sequence: 5, durationFromPrevious: 30 },
  ] });
  const r = slowestStretch(marks, [day('2026-12-16'), day('2026-12-15'), day('2026-12-14'), day('2026-12-17')],
    [{ kind: 'lunch', startTime: t(10, 0), endTime: t(10, 30) }], { todayDate: '2026-12-17' });
  assert.equal(r.slowest.to, 'A');
  assert.equal(r.slowest.over, 10);
  assert.equal(r.slowest.n, 3, 'today excluded from usual');
  assert.equal(r.droppedForBreaks, 1);
  assert.equal(r.skippedMarks, 1);
}
// Work off route (Dana, Dec 18 2026): morning 4:50, out 5:37, but
// part was a missed spur under helping another route. Fixture extra
// 32 min (his real recorded minutes are his data, not a fixture).
{
  const a = routeOnlyAccuracy('16:50', '17:37', 32);
  assert.equal(a.rawMiss, 47);
  assert.equal(a.miss, 15, 'extra not counted against the app');
  assert.equal(a.routeOnlyClockOutMinutes, 17 * 60 + 5);
  assert.equal(routeOnlyAccuracy('16:50', '17:37', 0).miss, 47, 'no extra = old behavior');
  assert.equal(routeOnlyAccuracy(null, '17:37', 32), null);
  const h = [{ date: '2026-12-18', dailyLog: { morningPrediction: { clockOut: '16:50' } }, actualClockOut: '17:37' }];
  const sb = predictionScoreboard(h, { todayDate: '2026-12-19', offRouteByDate: { '2026-12-18': { minutes: 32 } } });
  assert.equal(sb.morning.avgMiss, 15, 'scoreboard history route-only too');
  assert.equal(sb.morning.within15, 1);
  const w = whereTheDayWent({ actualStreetMinutes: 495, predictedStreetMinutes: 480,
    predictedClockOut: '16:50', actualClockOut: '17:37', offRouteMinutes: 32 });
  assert.equal(w.clockMiss, 15); assert.equal(w.rawClockMiss, 47);
  assert.equal(w.offRouteMinutes, 32);
  assert.equal(w.piecesTotal + w.remainder, w.clockMiss, 'extra not hidden in everything-else');
}
{
  const { offRouteMinutes, offRouteByDate, offRouteOverlapMinutes } = await import('../src/utils/offRoute.js');
  const rows = [
    { date: '2026-12-18', code: '736', start_time: '2026-12-18T22:50:00Z', end_time: '2026-12-18T23:22:00Z', duration_minutes: 32 },
    { date: '2026-12-18', code: '736', start_time: '2026-12-18T23:00:00Z', end_time: '2026-12-18T23:10:00Z', duration_minutes: 10 }, // overlap, once
    { date: '2026-12-18', code: '721', start_time: '2026-12-18T15:00:00Z', end_time: '2026-12-18T22:50:00Z' }, // street, never
    { date: '2026-12-18', code: '732', start_time: '2026-12-18T20:00:00Z', end_time: null }, // running
  ];
  assert.equal(offRouteMinutes(rows), 32);
  assert.equal(offRouteByDate(rows)['2026-12-18'].minutes, 32);
  const iv = offRouteByDate(rows)['2026-12-18'].intervals;
  assert.equal(offRouteOverlapMinutes(Date.parse('2026-12-18T22:00:00Z'), Date.parse('2026-12-18T23:30:00Z'), iv), 32);
  assert.equal(offRouteMinutes([{ code: '736', duration_minutes: 20, end_time: 'x' }]), 20, 'duration-only row');
  assert.equal(offRouteMinutes([]), 0);
}
console.log('end-of-day insights: ok');
