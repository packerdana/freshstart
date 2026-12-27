import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { USPS_STANDARDS } from '../src/utils/uspsConstants.js';

/**
 * Prediction study recommendation 6 (Dec 27, 2026): the load
 * fallback rate. When a carrier has no recorded load today and no
 * loading history to fit, predictionService prices the load flat:
 * (parcels + SPRs) x USPS_STANDARDS.LOAD_TRUCK_TIME.
 *
 * The study (prediction-study-2026-12-27.md, office findings
 * section 6) measured the observed load rate from 379
 * loading_history rows at 0.14 to 0.21 minutes per package by
 * carrier, 0.176 pooled (ratio of sums), against the shipped 0.4:
 * "At the flat 0.4, Dana's median day would be priced at 31.2
 * minutes against an actual median of 16.4, and Wilson's at 37.6
 * against 13.3. The 0.4 fallback overstates load by roughly a
 * factor of two for both carriers who have data."
 *
 * The composition caveat, confirmed in code before shipping:
 * loading_history.package_count is the count the carrier types
 * into the Load Truck screen ("Enter total packages") when they
 * start the load timer, saved by endLoadTruck beside the measured
 * loading time. The fallback's basis is parcels + SPRs, the app's
 * recorded count of the same physical pieces that get loaded. The
 * observed per-package rate therefore applies to the fallback's
 * per-piece basis directly; and once a carrier has any usable
 * history, their own fit on their own counts takes over and the
 * fallback never fires again.
 *
 * Shipped rate: 0.2, the study's first-named figure ("a fallback
 * near 0.2, or the pooled observed rate"). It sits inside the
 * observed per-carrier range and essentially matches the carrier
 * with the deepest history (Dana, 207 of 379 rows, 0.210); on a
 * median day it lands within about 2 minutes of the pooled 0.176
 * price either way, well inside the study's "within a few
 * minutes," and keeps a hair of the app's late lean.
 *
 * predictionService cannot be imported in Node (its module chain
 * uses extensionless imports Vite resolves), so its tier order is
 * pinned from source, the same pattern as the other service
 * wiring pins.
 */

const closeTo = (a, b) => Math.abs(a - b) < 1e-9;

// (a) The shipped fallback rate, and what it prices on the
// study's own median-day fixtures.
{
  assert.equal(USPS_STANDARDS.LOAD_TRUCK_TIME, 0.2, 'the fallback rate is 0.2 minutes per piece');

  const price = (pieces) => pieces * USPS_STANDARDS.LOAD_TRUCK_TIME;

  // Dana's median day in the study: 78 packages, actual median
  // load 16.4 minutes. The old 0.4 priced it at 31.2.
  assert.ok(closeTo(price(78), 15.6), 'a 78-piece day prices at 15.6 minutes');
  assert.ok(Math.abs(price(78) - 16.4) <= 3, 'within a few minutes of the observed median load');
  assert.ok(closeTo(78 * 0.4, 31.2), 'the old rate priced that day at 31.2');
  assert.ok(price(78) < 31.2 - 10, 'the padding is gone, not trimmed');

  // Doug's median day: 94 packages, actual median load 13.3. The
  // old 0.4 priced it at 37.6.
  assert.ok(closeTo(price(94), 18.8), 'a 94-piece day prices at 18.8 minutes');
  assert.ok(closeTo(94 * 0.4, 37.6), 'the old rate priced that day at 37.6');

  // The twin definition in constants.js carries the same rate, so
  // the two LOAD_TRUCK_TIME definitions cannot drift apart.
  const constantsSrc = readFileSync(new URL('../src/utils/constants.js', import.meta.url), 'utf8');
  assert.ok(constantsSrc.includes('LOAD_TRUCK_TIME: 0.2'), 'the constants.js twin is 0.2 too');
  assert.ok(!constantsSrc.includes('LOAD_TRUCK_TIME: 0.4'), 'no stale 0.4 twin survives');
  const uspsSrc = readFileSync(new URL('../src/utils/uspsConstants.js', import.meta.url), 'utf8');
  assert.ok(!uspsSrc.includes('LOAD_TRUCK_TIME: 0.4'), 'no stale 0.4 in uspsConstants.js');
}

// (a, wiring) The prediction fallback itself: parcels + SPRs at
// the flat rate, reached only after the actual and history tiers,
// and still labeled an estimate.
{
  const src = readFileSync(new URL('../src/services/predictionService.js', import.meta.url), 'utf8');

  const fallbackExpr = '((todayMail.parcels || 0) + (todayMail.sprs || 0)) * USPS_STANDARDS.LOAD_TRUCK_TIME';
  assert.ok(src.includes(fallbackExpr), 'the fallback prices parcels + SPRs at LOAD_TRUCK_TIME');
  assert.ok(!src.includes('0.4-min/piece'), 'the stale 0.4 comment is gone');

  const actualAt = src.indexOf('breakStatus.loadTruckTime > 0');
  const historyAt = src.indexOf('breakStatus.estimatedLoadMinutes > 0');
  const fallbackAt = src.indexOf(fallbackExpr);
  assert.ok(actualAt >= 0 && historyAt > actualAt && fallbackAt > historyAt,
    'tier order: recorded load, then history estimate, then the flat fallback');
  assert.ok(src.includes("loadTruckTimeSource = 'estimate';"), 'the fallback is labeled an estimate');
}

// (b) A carrier WITH loading history is untouched: the history
// estimate is fitted from their own rows and supplied ahead of
// the fallback, and the monitor's fit is unchanged.
{
  const todaySrc = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
  // Only a history-backed estimate is passed in (info.pool set);
  // the store's no-history fallback is deliberately not used here.
  assert.ok(todaySrc.includes('loadInfo && loadInfo.pool && loadInfo.seconds > 0'),
    'TodayScreen passes only pool-backed load estimates');
  assert.ok(todaySrc.includes('breakStatus.estimatedLoadMinutes = Math.round(loadInfo.seconds / 60)'),
    'the history estimate reaches the prediction as estimatedLoadMinutes');

  const monitorSrc = readFileSync(new URL('../src/services/smart-load-monitor.js', import.meta.url), 'utf8');
  assert.ok(monitorSrc.includes('Number(e.package_count) > 0 && Number(e.loading_time) > 0'),
    'the fit still reads the carrier\'s own package counts and loading times');
  assert.ok(monitorSrc.includes('MIN_DECEMBER_LOAD_ENTRIES'),
    'the December load pool rule survives');
  assert.ok(monitorSrc.includes('ratePerPackage'),
    'the history fit is still a per-package line on the carrier\'s own rows');
}

// (c) The boundary: loading history exists but holds no usable
// row (every count or time zero or blank). The fit returns null,
// no estimate is supplied, and the flat fallback is what prices
// the day.
{
  const monitorSrc = readFileSync(new URL('../src/services/smart-load-monitor.js', import.meta.url), 'utf8');
  assert.ok(monitorSrc.includes('if (points.length === 0) return null;'),
    'a pool with no usable rows fits to null');
  assert.ok(monitorSrc.includes('if (!fit) return null;'),
    'no fit, no history estimate');

  const src = readFileSync(new URL('../src/services/predictionService.js', import.meta.url), 'utf8');
  assert.ok(src.includes('breakStatus && breakStatus.estimatedLoadMinutes > 0'),
    'a supplied zero cannot take the history branch; the fallback prices the day');
}

// What's New 2026.12.41 is present and names the new rate.
{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  assert.ok(whatsNew.includes("id: '2026.12.41'"), 'What\'s New 2026.12.41 is present');
  assert.ok(whatsNew.includes('0.2 minutes a package'), 'the entry names the new rate');
}

console.log('test-load-fallback-rate: all assertions passed');
