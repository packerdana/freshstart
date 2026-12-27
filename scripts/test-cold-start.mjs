#!/usr/bin/env node
// Unit tests for the cold-start street prediction (prediction study
// recommendation 4, Dec 27, 2026; Dana authorized the build the same
// day, after declining recommendation 1 and ordering 2 and 3).
//
// What the study measured (prediction-study-2026-12-27.md, route
// differences and cold start): with history restricted to the first
// N clean days and the next 30 days predicted, at 5 days the route's
// own running mean is best (MedAE 23.7, vs 26.1 for the
// pooled-weights model and 25.8 for pooled similar days); by 10 to
// 15 days the pooled-weights model takes over (22.8 and 23.2), and
// it already leads at 10; pooled similar days never wins at any
// history size.
//
// The build: MIN_DAYS_FOR_MODEL drops from 15 to 10, and below the
// minimum the thin-route fallback is the route's own running mean
// (calculateSimplePrediction over the December pool's days), stamped
// with the honest low-confidence label, instead of volume-similarity
// matching. predictionService cannot be imported in Node (its module
// chain uses extensionless imports Vite resolves), so its side is
// pinned from source, the established pattern; the model gate itself
// is pinned behaviorally through perRouteModelService.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  calculatePerRouteModelPrediction,
  cleanHistoryForModel,
  getRouteImpactSummary,
  MIN_DAYS_FOR_MODEL,
} from '../src/services/perRouteModelService.js';
import { ESTIMATE_MIN_SAMPLES } from '../src/services/similarWaypointService.js';

function ymdUTC(ms) {
  const dt = new Date(ms);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

function shift(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return ymdUTC(Date.UTC(y, m - 1, d) + days * 86400000);
}

const TARGET = '2026-06-16';
const MAIL = { dps: 2000, parcels: 100, sprs: 50, hasBoxholder: false };

// n raw history days (app shape) on consecutive days ending the day
// before the target, constant mail and street time: a route whose
// only story is how many days it has.
function historyOf(n) {
  const rows = [];
  for (let age = 1; age <= n; age++) {
    rows.push({ date: shift(TARGET, -age), streetTime: 400, ...MAIL });
  }
  return rows;
}

// ── The takeover boundary is day 10 ────────────────────────────────
{
  assert.equal(MIN_DAYS_FOR_MODEL, 10, 'the model takes over at 10 clean days, not 15');

  const nine = historyOf(9);
  assert.equal(cleanHistoryForModel(nine).length, 9, 'fixture: 9 clean days survive cleaning');
  assert.equal(
    calculatePerRouteModelPrediction(MAIL, nine, TARGET),
    null,
    'at 9 clean days the model still declines: the route is on the cold-start mean'
  );

  const ten = historyOf(10);
  assert.equal(cleanHistoryForModel(ten).length, 10, 'fixture: 10 clean days survive cleaning');
  const pred = calculatePerRouteModelPrediction(MAIL, ten, TARGET);
  assert.ok(pred, 'at 10 clean days the model runs');
  assert.equal(pred.method, 'per-route-model', 'the day-10 prediction is the model, not the mean');
  assert.equal(pred.matchesUsed, 10, 'the model fit on all 10 days');
  console.log('OK: model gate at 10 clean days (null at 9, model at 10)');
}

// ── The Stats impact summary rides the same gate ───────────────────
{
  const thin = getRouteImpactSummary(historyOf(9), []);
  assert.equal(thin.insufficient, true, 'Stats still reports learning at 9 days');
  assert.equal(thin.cleanDays, 9);
  assert.equal(thin.daysNeeded, 10, 'Stats reports the same 10-day minimum');

  const ready = getRouteImpactSummary(historyOf(10), []);
  assert.equal(ready.insufficient, false, 'Stats shows the impact summary once the model runs');
  console.log('OK: getRouteImpactSummary follows the same 10-day gate');
}

// ── The thin-route fallback is the mean, never similar days ────────
{
  const src = readFileSync(
    new URL('../src/services/predictionService.js', import.meta.url), 'utf8'
  );
  assert.ok(!src.includes('findSimilarDays'), 'predictionService no longer imports similar-day matching');
  assert.ok(!src.includes('calculateVolumeWeightedPrediction'), 'the volume-weighted fallback is gone');
  assert.ok(!src.includes("method: 'volume-similarity'"), 'no prediction can carry the volume-similarity method');
  assert.ok(!src.includes('volume-similarity'), 'the volume-similarity method name is gone from the service');

  // The cold-start path: model first, then the route's own running
  // mean over the December pool's days, with poolInfo carried out.
  const smart = src.slice(src.indexOf('export function calculateSmartPrediction'));
  assert.ok(
    smart.indexOf('calculatePerRouteModelPrediction') < smart.indexOf('calculateSimplePrediction'),
    'the model is tried before the mean'
  );
  assert.ok(
    smart.includes('calculateSimplePrediction(decemberPool.daysUsed)'),
    'the week-1 mean runs over the December pool days, so the December rule holds on this path'
  );
  assert.ok(
    smart.includes('selectDecemberPool(historyToUse, toDateString())'),
    'the pool is selected on the fallback path, as before'
  );
  assert.ok(
    smart.includes("confidence: 'low'"),
    'the cold-start mean carries the low-confidence label'
  );
  assert.ok(
    smart.includes("method: 'estimate'"),
    'an empty pool still returns the estimate placeholder with its poolInfo'
  );
  console.log('OK: thin-route fallback is the running mean with the low label, pool-scoped');
}

// ── The segment-level bar and wording are a different thing ────────
{
  assert.equal(ESTIMATE_MIN_SAMPLES, 3, 'the waypoint segment sampling bar is unchanged');
  const waypointSrc = readFileSync(
    new URL('../src/services/similarWaypointService.js', import.meta.url), 'utf8'
  );
  assert.ok(
    waypointSrc.includes('Not enough information yet. Need'),
    'the "Not enough information yet" stop wording is unchanged'
  );
  // similarDayService itself stays in the repo; only its job as the
  // thin-route street fallback was removed.
  const similarDaySrc = readFileSync(
    new URL('../src/services/similarDayService.js', import.meta.url), 'utf8'
  );
  assert.ok(similarDaySrc.includes('export function findSimilarDays'), 'similarDayService module is not deleted');
  console.log('OK: segment sampling bar, stop wording, and similarDayService module untouched');
}

// ── The explanation copy matches the new path ──────────────────────
{
  const expl = readFileSync(
    new URL('../src/components/shared/PredictionExplanation.jsx', import.meta.url), 'utf8'
  );
  assert.ok(!expl.includes('mail-volume matching'), 'the explanation no longer promises mail-volume matching');
  assert.ok(expl.includes('MIN_DAYS_FOR_MODEL'), 'the cold-start explanation names the real takeover minimum');
  assert.ok(expl.includes("method === 'simple'"), 'the simple-average explanation branch still renders the mean');
  console.log('OK: PredictionExplanation cold-start copy is honest about the mean and the takeover');
}

// ── The What's New entry for this build exists ─────────────────────
{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  assert.ok(whatsNew.includes("id: '2026.12.39'"), 'What\'s New 2026.12.39 is present');
  console.log('OK: What\'s New 2026.12.39 present');
}

console.log('test-cold-start: all assertions passed');
