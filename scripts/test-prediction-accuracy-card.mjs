import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { predictionAccuracyFromCaptures } from '../src/utils/predictionAccuracy.js';

/**
 * Prediction Accuracy card grading (build .78, Dec 28, 2026;
 * Dana approved the fix that evening by options tap: "Build
 * the fix: grade the card against the frozen morning numbers").
 *
 * The card used to grade against route_history.predicted_clock_out,
 * which the End Tour completion save overwrites with the last
 * live estimate, so the card graded an end-of-day number and
 * flattered itself (Dana's card: avg error 7m, within-5m 4/14,
 * on a day the morning number missed by 66). The honest grading
 * reads ONLY the frozen morning capture
 * (dailyLog.morningPrediction, build .62):
 *
 *  - a day with no capture is not graded, and never falls back
 *    to the saved field;
 *  - the actual side stays route-only (recorded 732/736 minutes
 *    out), because the morning number never contained them;
 *  - the graded count is whatever survives, so the card's
 *    "last N days" is the honest count.
 *
 * The main fixture is Dana's real Dec 8-28, 2026 window (route
 * 25), as measured in
 * routewise-team/prediction-accuracy-card-2026-12-28.md: the 7
 * capture days grade to avg abs error 30m, within-5m 0/7, with
 * Dec 28 at -66; the 7 earlier days have no capture anywhere and
 * drop out.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const cap = (date, clockOut, capturedAt) => ({
  dailyLog: { morningPrediction: { clockOut, date, capturedAt } },
});

// Dana's window, newest first (the store's order). Saved
// predictedClockOut values are the real overwritten ones from
// the analysis; capture days carry their frozen morning number.
const danaWindow = [
  { date: '2026-12-28', predictedClockOut: '18:20', actualClockOut: '18:25', ...cap('2026-12-28', '19:31', '2026-12-28T16:12:31.000Z') },
  { date: '2026-12-26', predictedClockOut: '18:09', actualClockOut: '18:17', ...cap('2026-12-26', '19:00', '2026-12-26T15:32:00.000Z') },
  { date: '2026-12-24', predictedClockOut: '16:43', actualClockOut: '16:56', ...cap('2026-12-24', '16:42', '2026-12-24T14:20:00.000Z') },
  { date: '2026-12-22', predictedClockOut: '17:54', actualClockOut: '17:54', ...cap('2026-12-22', '17:31', '2026-12-22T14:05:00.000Z') },
  { date: '2026-12-21', predictedClockOut: '18:24', actualClockOut: '18:28', ...cap('2026-12-21', '18:17', '2026-12-21T14:11:00.000Z') },
  { date: '2026-12-19', predictedClockOut: '17:44', actualClockOut: '17:48', ...cap('2026-12-19', '17:12', '2026-12-19T13:58:00.000Z') },
  { date: '2026-12-18', predictedClockOut: '16:57', actualClockOut: '17:37', ...cap('2026-12-18', '16:50', '2026-12-18T14:02:00.000Z') },
  { date: '2026-12-17', predictedClockOut: '17:25', actualClockOut: '17:32', dailyLog: {} },
  { date: '2026-12-16', predictedClockOut: '18:06', actualClockOut: '18:12', dailyLog: {} },
  { date: '2026-12-12', predictedClockOut: '17:56', actualClockOut: '18:03', dailyLog: {} },
  { date: '2026-12-11', predictedClockOut: '16:48', actualClockOut: '16:55', dailyLog: {} },
  { date: '2026-12-10', predictedClockOut: '17:35', actualClockOut: '17:44', dailyLog: {} },
  { date: '2026-12-09', predictedClockOut: '16:51', actualClockOut: '16:58', dailyLog: {} },
  { date: '2026-12-08', predictedClockOut: '17:12', actualClockOut: '17:20', dailyLog: {} },
];
const danaOffRoute = { '2026-12-18': { minutes: 32 } };

// --- Pin 1: Dana's window grades honest -------------------------
{
  const out = predictionAccuracyFromCaptures(danaWindow, danaOffRoute);
  assert.ok(out, 'capture days grade');
  assert.equal(out.rows.length, 7, 'only the 7 capture days are graded');
  assert.equal(out.avgAbsError, 30, 'avg abs error is the honest 30m, not the flattering 7m');
  assert.equal(out.within5, 0, 'within-5m is 0/7, not 4/14');
  assert.equal(out.rows[0].date, '2026-12-18', 'rows are chronological');
  assert.equal(out.rows[out.rows.length - 1].date, '2026-12-28');
  const dec28 = out.rows.find((r) => r.date === '2026-12-28');
  assert.equal(dec28.predicted, 19 * 60 + 31, 'Dec 28 predicted is the frozen 19:31, not the saved 18:20');
  assert.equal(dec28.error, -66, 'Dec 28 grades -66, not +5');
  const dec26 = out.rows.find((r) => r.date === '2026-12-26');
  assert.equal(dec26.error, -43, 'Dec 26 grades -43, not +8');
  const dec19 = out.rows.find((r) => r.date === '2026-12-19');
  assert.equal(dec19.error, 36, 'Dec 19 (an excluded day with a capture) is still graded, +36');
}

// --- Pin 2: no-capture days are excluded, the count drops -------
{
  const savedOnly = danaWindow.filter((d) => !d.dailyLog?.morningPrediction);
  assert.equal(savedOnly.length, 7);
  assert.equal(predictionAccuracyFromCaptures(savedOnly, {}), null,
    'a window of saved-field-only days grades nothing');

  const mixed = [
    { date: '2026-12-28', predictedClockOut: '18:20', actualClockOut: '18:25', dailyLog: {} },
    { date: '2026-12-26', predictedClockOut: '18:09', actualClockOut: '18:17', dailyLog: {} },
    { date: '2026-12-24', predictedClockOut: '16:43', actualClockOut: '16:56', ...cap('2026-12-24', '16:42', '2026-12-24T14:20:00.000Z') },
  ];
  const out = predictionAccuracyFromCaptures(mixed, {});
  assert.equal(out.rows.length, 1, 'the graded count is the capture count, not the window size');
  assert.equal(out.rows[0].date, '2026-12-24');
}

// --- Pin 3: off-route minutes still come out of the actual ------
{
  const dec18 = [danaWindow.find((d) => d.date === '2026-12-18')];
  const routeOnly = predictionAccuracyFromCaptures(dec18, danaOffRoute);
  assert.equal(routeOnly.rows[0].error, 15, 'Dec 18 grades +15 route-only with its 32 helping minutes out');
  const total = predictionAccuracyFromCaptures(dec18, {});
  assert.equal(total.rows[0].error, 47, 'the same day against total clock-out would be +47');
}

// --- Pin 4: the saved field alone never grades ------------------
{
  const savedOnlyDay = [{
    date: '2026-12-28', predictedClockOut: '18:20', predictedReturnTime: '18:17',
    actualClockOut: '18:25', dailyLog: null,
  }];
  assert.equal(predictionAccuracyFromCaptures(savedOnlyDay, {}), null,
    'no fallback to the overwritten predicted_clock_out');

  const emptyCapture = [{
    date: '2026-12-28', predictedClockOut: '18:20', actualClockOut: '18:25',
    dailyLog: { morningPrediction: null },
  }];
  assert.equal(predictionAccuracyFromCaptures(emptyCapture, {}), null,
    'a null capture does not grade either');

  const noActual = [{
    date: '2026-12-28', actualClockOut: null, ...cap('2026-12-28', '19:31', '2026-12-28T16:12:31.000Z'),
  }];
  assert.equal(predictionAccuracyFromCaptures(noActual, {}), null,
    'a capture day with no actual clock-out is not graded');
}

// --- Pin 5: source — the card reads the util, not the field -----
// The card moved to the per-route Stats panel in Build 2 of item
// 102 (2026.12.101); the source pins follow it there, and the
// History tab is pinned clean of the grading entirely.
{
  const panel = read('../src/components/screens/RouteStatsScreen.jsx');
  assert.ok(panel.includes("from '../../utils/predictionAccuracy'"), 'the panel imports the grading util');
  assert.ok(panel.includes('predictionAccuracyFromCaptures(rows'), 'the card computation calls the util');
  assert.ok(!panel.includes('.predictedClockOut'), 'the panel never reads the saved predicted field');
  const stats = read('../src/components/screens/StatsScreen.jsx');
  assert.ok(!stats.includes('predictionAccuracyFromCaptures'), 'the History tab no longer grades predictions');
  assert.ok(!stats.includes('.predictedClockOut'), 'StatsScreen no longer reads the saved predicted field anywhere');
  const util = read('../src/utils/predictionAccuracy.js');
  assert.ok(!util.includes('predictedClockOut ||'), 'the util never falls back to the saved predicted field');
}

console.log('prediction-accuracy-card ok: Dana window 30m avg, 0/7 within 5, Dec 28 -66, saved field never graded');
