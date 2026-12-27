#!/usr/bin/env node
// Unit tests for recency weighting in the street fit (prediction
// study recommendation 2, Dec 27, 2026; Dana authorized the build the
// same day).
//
// What the study tested (street_backtest.py, variant g): pool
// selection FIRST, then each past day in the chosen pool weighted by
// 0.5 ** (age in days / 75) relative to the day being predicted, the
// weighted averages and the weighted OLS both using those weights,
// shrinkage still on the raw day count. Measured there: street MedAE
// 14.8 to 14.4, positive on all four main routes.
//
// Covered here:
//  - The half-life math itself: weights at 0, 75, 150, 225 days, the
//    no-target and future-day clamps.
//  - No target date means the unweighted fit, byte for byte: every
//    caller that fits for no particular day keeps the old numbers.
//  - Weighted averages pull toward recent days by the tested formula.
//  - A recent heavy day moves the fit more than the identical heavy
//    day dated months earlier (the drift pattern the study found).
//  - Pool selection is untouched by the weighting: the December
//    switch flips exactly where it flipped before, and a December
//    prediction still comes from December days only.
//  - Wiring: the prediction path threads its target date into both
//    pool fits.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  calculatePerRouteModelPrediction,
  cleanHistoryForModel,
  fitRouteModel,
  recencyWeight,
  selectDecemberPool,
  MIN_DECEMBER_DAYS,
  RECENCY_HALF_LIFE_DAYS,
} from '../src/services/perRouteModelService.js';
import { getDayType } from '../src/utils/holidays.js';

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

const TARGET = '2026-06-15';

// A clean-shaped day for direct fitRouteModel calls. Mail is constant
// unless overridden, so volume terms drop out and the averages are
// the whole story.
function cleanDay(date, streetTime, over = {}) {
  return {
    date,
    streetTime,
    dps: 1000,
    parcels: 60,
    sprs: 40,
    pieces: 100,
    hasBoxholder: false,
    dayType: 'normal',
    dayFlags: [],
    ...over,
  };
}

// ── The half-life math ──────────────────────────────────────────────
{
  assert.equal(RECENCY_HALF_LIFE_DAYS, 75);
  assert.equal(recencyWeight(TARGET, TARGET), 1, 'the day itself counts in full');
  assert.equal(recencyWeight(shift(TARGET, -75), TARGET), 0.5, '75 days old counts half');
  assert.equal(recencyWeight(shift(TARGET, -150), TARGET), 0.25, '150 days old counts a quarter');
  assert.equal(recencyWeight(shift(TARGET, -225), TARGET), 0.125, '225 days old counts an eighth');
  assert.ok(
    Math.abs(recencyWeight(shift(TARGET, -1), TARGET) - Math.pow(0.5, 1 / 75)) < 1e-12,
    'one day old is just under full weight'
  );
  assert.equal(recencyWeight(shift(TARGET, 10), TARGET), 1, 'a future day clamps to 1, never above');
  assert.equal(recencyWeight(TARGET, null), 1, 'no target date means unweighted');
  assert.equal(recencyWeight(null, TARGET), 1, 'no day date means unweighted');
  console.log('OK: half-life math (0/75/150/225 days, clamps)');
}

// ── No target date: the unweighted fit, exactly as before ──────────
{
  const days = [];
  for (let i = 0; i < 30; i++) {
    const pieces = 60 + ((i * 37) % 120);
    days.push(cleanDay(shift(TARGET, -(i + 1)), 320 + ((i * 53) % 160), {
      parcels: Math.round(pieces * 0.6),
      sprs: pieces - Math.round(pieces * 0.6),
      pieces,
      hasBoxholder: i % 3 === 0,
    }));
  }
  const plain = fitRouteModel(days, []);
  const explicitNull = fitRouteModel(days, [], null);
  assert.deepEqual(explicitNull.averages, plain.averages, 'null target: same averages');
  assert.deepEqual(explicitNull.weights, plain.weights, 'null target: same weights');
  const weighted = fitRouteModel(days, [], TARGET);
  assert.notDeepEqual(weighted.averages, plain.averages, 'a target date engages the weighting');
  console.log('OK: no target date reproduces the unweighted fit exactly');
}

// ── Weighted averages follow the tested formula ─────────────────────
{
  const days = [];
  for (let age = 300; age < 310; age++) days.push(cleanDay(shift(TARGET, -age), 300));
  for (let age = 1; age <= 10; age++) days.push(cleanDay(shift(TARGET, -age), 500));

  const plain = fitRouteModel(days, []);
  assert.equal(plain.averages.streetTime, 400, 'unweighted average is the plain midpoint');

  // Expected value from the study formula, written out here rather
  // than via recencyWeight so the pin is not circular.
  let sw = 0;
  let sv = 0;
  for (const d of days) {
    const age = Math.round(
      (Date.parse(TARGET) - Date.parse(d.date)) / 86400000
    );
    const w = Math.pow(0.5, age / 75);
    sw += w;
    sv += w * d.streetTime;
  }
  const fit = fitRouteModel(days, [], TARGET);
  assert.ok(
    Math.abs(fit.averages.streetTime - sv / sw) < 1e-9,
    `weighted average follows the formula: got ${fit.averages.streetTime}, want ${sv / sw}`
  );
  assert.ok(fit.averages.streetTime > 470, 'recent days dominate the average');
  assert.ok(Math.abs(fit.averages.dps - 1000) < 1e-9, 'a constant input averages to itself under any weights');
  console.log(`OK: weighted average ${fit.averages.streetTime.toFixed(1)} vs unweighted 400`);
}

// ── A recent heavy day moves the fit more than an old one ──────────
{
  // Baseline truth: street = 300 + 1.0 x pieces. The heavy days sit
  // 200 minutes ABOVE that line (a route that got heavier): pieces
  // 400, street 900 where the line says 700.
  const baseline = [];
  for (let i = 0; i < 20; i++) {
    const pieces = i % 2 === 0 ? 60 : 140;
    baseline.push(cleanDay(shift(TARGET, -(41 + i)), 300 + pieces, {
      parcels: Math.round(pieces * 0.65),
      sprs: pieces - Math.round(pieces * 0.65),
      pieces,
    }));
  }
  const heavyAt = (ages) => ages.map((age) => cleanDay(shift(TARGET, -age), 900, {
    parcels: 260, sprs: 140, pieces: 400,
  }));
  const recentPool = [...baseline, ...heavyAt([1, 2, 3, 4])];
  const oldPool = [...baseline, ...heavyAt([200, 201, 202, 203])];

  // predictFromFit's arithmetic for this synthetic shape: every other
  // term is zero (constant DPS, no boxholder, all normal days), so the
  // prediction for a 400-piece day is the average plus the pieces
  // weight times the distance from the average pieces.
  const predict400 = (fit) =>
    fit.averages.streetTime + fit.weights.piecesPerPiece * (400 - fit.averages.pieces);

  const plainRecent = predict400(fitRouteModel(recentPool, []));
  const plainOld = predict400(fitRouteModel(oldPool, []));
  assert.equal(plainRecent, plainOld, 'unweighted, the two pools are the same fit: dates are ignored');

  const weightedRecent = predict400(fitRouteModel(recentPool, [], TARGET));
  const weightedOld = predict400(fitRouteModel(oldPool, [], TARGET));
  assert.ok(
    weightedRecent - weightedOld > 20,
    `recent heavy days must move the prediction much more than old ones: recent ${weightedRecent.toFixed(1)}, old ${weightedOld.toFixed(1)}`
  );
  assert.ok(weightedRecent > plainRecent, 'recent regime shift pulls the prediction up');
  assert.ok(weightedOld < plainRecent, 'the same shift, months old, mostly fades');
  console.log(
    `OK: heavy-day pull, recent ${weightedRecent.toFixed(1)} vs old ${weightedOld.toFixed(1)} (unweighted ${plainRecent.toFixed(1)})`
  );
}

// ── Pool selection unchanged; December still December only ─────────
{
  const normalDaysBetween = (start, end) => {
    const out = [];
    for (let d = start; d <= end; d = shift(d, 1)) {
      if (getDayType(d) === 'normal') out.push(d);
    }
    return out;
  };
  const prevDates = normalDaysBetween('2026-10-01', '2026-11-30').slice(0, 20);
  const decDates = normalDaysBetween('2026-12-01', '2026-12-16').slice(0, 5);
  assert.ok(decDates.length >= MIN_DECEMBER_DAYS, 'fixture needs a full December pool');
  const mail = { dps: 2000, parcels: 100, sprs: 50, hasBoxholder: false };
  const history = [
    ...prevDates.map((date) => ({ date, streetTime: 380, ...mail })),
    ...decDates.map((date) => ({ date, streetTime: 450, ...mail })),
  ];

  const clean = cleanHistoryForModel(history);
  const sel = selectDecemberPool(clean, '2026-12-17');
  assert.equal(sel.usingDecember, true);
  assert.equal(sel.daysUsed.length, decDates.length);

  const dec = calculatePerRouteModelPrediction(mail, history, '2026-12-17');
  assert.equal(dec.poolInfo.usingDecember, true, 'December target still uses the December pool');
  assert.equal(dec.matchesUsed, decDates.length, 'the fit pool is the selected pool, nothing added');
  assert.equal(dec.pointStreetTime, 450, 'December prediction comes from December days');

  const jan = calculatePerRouteModelPrediction(mail, history, '2027-01-15');
  assert.equal(jan.poolInfo.usingDecember, false, 'January target leaves December behind');
  assert.equal(jan.matchesUsed, prevDates.length);
  assert.equal(jan.pointStreetTime, 380, 'January prediction comes from previous-months days');
  console.log('OK: December switch and pool sizes unchanged under weighting');
}

// ── Wiring: the prediction path threads its target date ────────────
{
  const modelSrc = readFileSync(new URL('../src/services/perRouteModelService.js', import.meta.url), 'utf8');
  assert.match(modelSrc, /fitRouteModel\(decemberDays, flagDefs, targetDateStr\)/);
  assert.match(modelSrc, /fitRouteModel\(previousMonthsDays, flagDefs, targetDateStr\)/);
  const waypointSrc = readFileSync(new URL('../src/services/similarWaypointService.js', import.meta.url), 'utf8');
  assert.match(waypointSrc, /fitRouteModel\(pool\.length \? pool : clean, \[\], targetDateStr\)/);
  console.log('OK: target date threaded into both pool fits and the waypoint fallback fit');
}

console.log('test-recency-weighting: all assertions passed');
