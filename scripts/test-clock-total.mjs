import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { clockAnchoredTotal, hhmmToMinutes, grossDayMinutes } from '../src/utils/dayMarks.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';

/**
 * The Daily Timeline total answers to the clock (Dana, Dec 29,
 * 2026, checklist item 95, build .94). The timeline total used to
 * be the gross sum of operation-code minutes, lunch out: a sum
 * that only ever sees time a timer row covers, so clock time
 * outside a row vanished. Dana's Dec 29, 2026 read 8:06 on the
 * timeline against a 7:30 AM begin and a 4:24 PM clock-out: the
 * morning's 97 minutes before his 721 started were in the sum
 * only as a flat derived 75. Now a completed day that recorded
 * both ends of the clock (the morning capture's frozen start
 * time, route_history.actual_clock_out) totals the span between
 * them, lunch out by the same figure the gross path deducts.
 * Gross itself is unchanged: the paid-hours paths, the End of
 * Day details, and prediction grading compute from the day's
 * own fields and never read this total.
 */

// The helper: parse, span, and every refusal shape.
{
  assert.equal(hhmmToMinutes('07:30'), 450);
  assert.equal(hhmmToMinutes('16:24'), 984);
  assert.equal(hhmmToMinutes('7:05'), 425);
  assert.equal(hhmmToMinutes('16:24:00'), 984, 'a seconds tail still parses');
  assert.equal(hhmmToMinutes(''), null);
  assert.equal(hhmmToMinutes(null), null);
  assert.equal(hhmmToMinutes('24:00'), null);
  assert.equal(hhmmToMinutes('9:99'), null);

  assert.equal(clockAnchoredTotal({ beginTime: '07:30', clockOutTime: '16:24', lunchMinutes: 30 }), 504);
  assert.equal(clockAnchoredTotal({ beginTime: '07:30', clockOutTime: '16:24', lunchMinutes: 0 }), 534);
  assert.equal(clockAnchoredTotal({ beginTime: null, clockOutTime: '16:24', lunchMinutes: 30 }), null, 'no begin, no anchor');
  assert.equal(clockAnchoredTotal({ beginTime: '07:30', clockOutTime: null, lunchMinutes: 30 }), null, 'no clock-out, no anchor');
  assert.equal(clockAnchoredTotal({ beginTime: '16:24', clockOutTime: '07:30', lunchMinutes: 30 }), null, 'backwards span refused');
  assert.equal(clockAnchoredTotal({ beginTime: '07:30', clockOutTime: '07:45', lunchMinutes: 30 }), null, 'lunch past the whole span refused');
}
console.log('clock anchored helper ok');

// (1) Dana's Dec 29, 2026, replayed from his live rows: begin
// 7:30, the 721 ran 9:07 AM to 4:22 PM (435.22), office a flat
// derived 75, PM office 2, two pickups (3 and 1) and two bathroom
// breaks (4 and 13) inside the 721, clock-out saved 16:24, lunch
// 30. The gross path reads 486 (8:06), the number Dana saw; the
// clock reads 504 (8:24). The breaks and pickups sit inside the
// 721, so the span counts them once: never subtracted (the BRK
// rows are out of the gross only against double-counting) and
// never added on top.
{
  const shape = {
    routeId: 'route-25',
    lunchByRoute: { 'route-25': 30 },
    routeHistory: [{
      date: '2026-12-29', street_time: 435, office_time: 75, pm_office_time: 2,
      actual_clock_out: '16:24',
      daily_log: { morningPrediction: { date: '2026-12-29', clockOut: '17:12', inputs: { startTime: '07:30' } } },
    }],
    operationCodes: [
      { date: '2026-12-29', code: '721', duration_minutes: 435.22, start_time: '2026-12-29T15:07:13Z' },
      { date: '2026-12-29', code: 'BRK_BATHROOM', duration_minutes: 4 },
      { date: '2026-12-29', code: 'PKUP', duration_minutes: 3 },
      { date: '2026-12-29', code: 'BRK_BATHROOM', duration_minutes: 13 },
      { date: '2026-12-29', code: 'PKUP', duration_minutes: 1 },
    ],
  };
  const [day] = mergeHistoryDays(shape);
  assert.equal(Math.round(day.gross_minutes), 516, 'gross still sums the codes, breaks out, pickups in');
  assert.equal(day.lunch_minutes, 30);
  assert.equal(day.begin_time, '07:30');
  assert.equal(day.actual_clock_out, '16:24');
  assert.equal(day.total_from_clock, true);
  assert.equal(day.total_minutes, 504, 'the timeline total is the clock span, lunch out: 8:24, not 8:06');

  // The same day with neither end of the clock recorded keeps
  // the gross total, the 8:06 Dana saw before this build.
  const unanchoredShape = {
    ...shape,
    routeHistory: [{ date: '2026-12-29', street_time: 435, office_time: 75, pm_office_time: 2 }],
  };
  const [plain] = mergeHistoryDays(unanchoredShape);
  assert.equal(plain.total_from_clock, false);
  assert.equal(Math.floor(plain.total_minutes), 486, 'unanchored days keep the gross total (8:06)');
}
console.log('dec 29 replay ok');

// (2) Dana's Dec 28, 2026 shape: gross 612, and the span
// (7:30 begin, 18:25 clock-out, lunch 30) reads 625.
{
  const [day] = mergeHistoryDays({
    routeId: 'route-25',
    lunchByRoute: { 'route-25': 30 },
    routeHistory: [{
      date: '2026-12-28', street_time: 530, office_time: 80, pm_office_time: 2,
      actual_clock_out: '18:25',
      daily_log: { morningPrediction: { date: '2026-12-28', inputs: { startTime: '07:30' } } },
    }],
    operationCodes: [],
  });
  assert.equal(day.gross_minutes, 612);
  assert.equal(day.total_minutes, 625, 'span-based total: 655 minus lunch 30');
  assert.equal(day.total_from_clock, true);
}
console.log('dec 28 replay ok');

// (3) Fallbacks: a day with a clock-out but no recorded begin,
// a day with a begin but no clock-out, a stale capture (stamped
// for another date), and a backwards pair all keep the gross
// total, unchanged from before this build.
{
  const base = { date: '2026-12-20', street_time: 500, office_time: 70, pm_office_time: 5 };
  const grossTotal = 500 + 70 + 5 - 30;
  const cases = [
    { ...base, actual_clock_out: '16:30' },
    { ...base, daily_log: { morningPrediction: { date: '2026-12-20', inputs: { startTime: '07:30' } } } },
    { ...base, actual_clock_out: '16:30', daily_log: { morningPrediction: { date: '2026-12-19', inputs: { startTime: '07:30' } } } },
    { ...base, actual_clock_out: '06:00', daily_log: { morningPrediction: { date: '2026-12-20', inputs: { startTime: '07:30' } } } },
  ];
  for (const row of cases) {
    const [day] = mergeHistoryDays({ routeId: 'r', lunchByRoute: { r: 30 }, routeHistory: [row], operationCodes: [] });
    assert.equal(day.total_from_clock, false);
    assert.equal(day.total_minutes, grossTotal, 'fallback keeps the gross total');
  }
}
console.log('clock total fallbacks ok');

// (4) The lunch figure is the day's own, never a hardcoded 30:
// a No lunch taken day anchored on the clock keeps its whole
// span, and a route with a 45-minute lunch loses 45.
{
  const [noLunch] = mergeHistoryDays({
    routeId: 'r', lunchByRoute: { r: 30 },
    routeHistory: [{
      date: '2026-12-21', street_time: 500, office_time: 70, pm_office_time: 5,
      actual_clock_out: '16:24',
      daily_log: { noLunch: true, morningPrediction: { date: '2026-12-21', inputs: { startTime: '07:30' } } },
    }],
    operationCodes: [],
  });
  assert.equal(noLunch.lunch_minutes, 0);
  assert.equal(noLunch.total_minutes, 534, 'no-lunch day: the whole span stands');

  const [longLunch] = mergeHistoryDays({
    routeId: 'r', lunchByRoute: { r: 45 },
    routeHistory: [{
      date: '2026-12-21', street_time: 500, office_time: 70, pm_office_time: 5,
      actual_clock_out: '16:24',
      daily_log: { morningPrediction: { date: '2026-12-21', inputs: { startTime: '07:30' } } },
    }],
    operationCodes: [],
  });
  assert.equal(longLunch.lunch_minutes, 45);
  assert.equal(longLunch.total_minutes, 534 - 45, "the route's own lunch comes out");
}
console.log('clock total lunch figure ok');

// (5) An excluded day totals by the same rule (this is a
// display total, not an averages input), and gross is the same
// shared definition it always was.
{
  const [day] = mergeHistoryDays({
    routeId: 'r', lunchByRoute: { r: 30 },
    routeHistory: [{
      date: '2026-12-22', street_time: 530, office_time: 80, pm_office_time: 2,
      exclude_from_averages: true, exclusion_reason: 'sick',
      actual_clock_out: '18:25',
      daily_log: { morningPrediction: { date: '2026-12-22', inputs: { startTime: '07:30' } } },
    }],
    operationCodes: [],
  });
  assert.equal(day.exclude_from_averages, true);
  assert.equal(day.total_minutes, 625);
  assert.equal(grossDayMinutes({ '721': 435, BRK_BATHROOM: 17, PKUP: 4 }), 439, 'gross definition untouched');
}
console.log('clock total excluded day ok');

// Wiring: the merge reads the anchors, the timeline service
// selects the clock-out and re-anchors after its derived-office
// recompute, and no pay or grading path reads the timeline
// total.
{
  const summary = readFileSync(new URL('../src/utils/historySummary.js', import.meta.url), 'utf8');
  assert.ok(summary.includes('clockAnchoredTotal'), 'the merge anchors the total');
  assert.ok(summary.includes('clockEndsOfDay'), 'the merge reads the ends by the shared reader');
  assert.ok(summary.includes('actual_clock_out'), 'the merge carries the saved clock-out');

  // The shared reader itself (build .95 put it in dayMarks so
  // the paid paths read the ends the same one way): the begin
  // comes from the morning capture's frozen start time.
  const dayMarks = readFileSync(new URL('../src/utils/dayMarks.js', import.meta.url), 'utf8');
  assert.ok(dayMarks.includes('morningPrediction'), 'the begin comes from the morning capture');
  assert.ok(dayMarks.includes('inputs?.startTime'), 'the begin is the capture\'s frozen start time');

  const service = readFileSync(new URL('../src/services/streetTimeHistoryService.js', import.meta.url), 'utf8');
  assert.ok(service.includes('actual_clock_out'), 'the timeline query selects the clock-out');
  assert.ok(service.includes('clockAnchoredTotal'), 'the derived-office recompute re-anchors');

  const routeStats = readFileSync(new URL('../src/utils/routeStats.js', import.meta.url), 'utf8');
  assert.ok(!routeStats.includes('total_minutes'), 'paid-hours paths never read the timeline total');
  const payEstimate = readFileSync(new URL('../src/utils/payEstimate.js', import.meta.url), 'utf8');
  assert.ok(!payEstimate.includes('total_minutes') && !payEstimate.includes('historySummary'),
    'the paycheck estimate never reads the timeline total');
  const accuracy = readFileSync(new URL('../src/utils/predictionAccuracy.js', import.meta.url), 'utf8');
  assert.ok(!accuracy.includes('total_minutes'), 'prediction grading never reads the timeline total');
}
console.log('clock total wiring ok');
