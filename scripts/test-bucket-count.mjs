#!/usr/bin/env node
// Unit tests for bucket counting (board meeting decision 5, Dana,
// Dec 23, 2026).
//
// Covered:
//  - Bucket counts convert to footage: one full bucket is one foot,
//    three-quarter 0.75, half 0.5, quarter 0.25, and mixed counts
//    add up in exact quarter steps (integer math, no float drift).
//  - The round-up rule: a partial bucket's fill rounds UP to the
//    next quarter mark, anything in a bucket counts at least a
//    quarter, and seeding from an existing footage value rounds up
//    to the next quarter foot before it decomposes.
//  - Seeding decomposes Dana's way: full buckets plus at most one
//    partial, and counts -> feet -> counts round-trips exactly for
//    every quarter step in the drum wheel's 0..20 ft range.
//  - Both piece conversions the footage feeds: flats at 115 per
//    foot and letters at 227 per foot, read out of constants.js so
//    a swap of the two numbers fails here, never silently.
//  - Count hygiene: negative, fractional, missing, or junk counts
//    become whole buckets a carrier could actually have counted.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  BUCKET_FEET,
  MAX_COUNT_PER_FILL,
  bucketCountsToFeet,
  bucketCountsToSteps,
  feetToBucketCounts,
  fillFractionToFeet,
  fillFractionToSteps,
  normalizeBucketCounts,
  totalBuckets,
} from '../src/utils/bucketCount.js';

// --- One bucket is one foot, each fill level is its quarter share ---
assert.equal(BUCKET_FEET, 1);
assert.equal(bucketCountsToFeet({ full: 1 }), 1);
assert.equal(bucketCountsToFeet({ threeQuarter: 1 }), 0.75);
assert.equal(bucketCountsToFeet({ half: 1 }), 0.5);
assert.equal(bucketCountsToFeet({ quarter: 1 }), 0.25);
assert.equal(bucketCountsToFeet({}), 0);
assert.equal(bucketCountsToFeet({ full: 0, threeQuarter: 0, half: 0, quarter: 0 }), 0);

// --- Mixed counts add up ---
assert.equal(bucketCountsToFeet({ full: 2, threeQuarter: 1, half: 0, quarter: 1 }), 3);
assert.equal(bucketCountsToFeet({ full: 1, half: 2 }), 2);
assert.equal(bucketCountsToFeet({ quarter: 4 }), 1, 'four quarter buckets are a foot');
assert.equal(bucketCountsToSteps({ full: 1, threeQuarter: 1, half: 1, quarter: 1 }), 10);
assert.equal(totalBuckets({ full: 2, half: 1 }), 3);

// Every result is an exact quarter: no float drift anywhere.
for (let f = 0; f <= 5; f += 1) {
  for (let t = 0; t <= 5; t += 1) {
    for (let h = 0; h <= 5; h += 1) {
      for (let q = 0; q <= 5; q += 1) {
        const feet = bucketCountsToFeet({ full: f, threeQuarter: t, half: h, quarter: q });
        assert.ok(Number.isInteger(feet * 4), `counts ${f}/${t}/${h}/${q} = ${feet} is a quarter`);
      }
    }
  }
}

// --- The round-up rule for one bucket's fill ---
assert.equal(fillFractionToSteps(0), 0);
assert.equal(fillFractionToSteps(-0.5), 0);
assert.equal(fillFractionToSteps(0.01), 1, 'anything in the bucket counts at least a quarter');
assert.equal(fillFractionToSteps(0.25), 1, 'exactly a quarter stays a quarter');
assert.equal(fillFractionToSteps(0.26), 2, 'past a quarter rounds up to half');
assert.equal(fillFractionToSteps(0.5), 2);
assert.equal(fillFractionToSteps(0.51), 3, 'a little over half counts as three-quarter');
assert.equal(fillFractionToSteps(0.75), 3);
assert.equal(fillFractionToSteps(0.99), 4);
assert.equal(fillFractionToSteps(1), 4);
assert.equal(fillFractionToSteps(1.4), 4, 'overfull is still one bucket');
assert.equal(fillFractionToFeet(0.6), 0.75);

// --- Seeding: round up to the next quarter, then full buckets + one partial ---
assert.deepEqual(feetToBucketCounts(0), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });
assert.deepEqual(feetToBucketCounts(1), { full: 1, threeQuarter: 0, half: 0, quarter: 0 });
assert.deepEqual(feetToBucketCounts(2.75), { full: 2, threeQuarter: 1, half: 0, quarter: 0 });
assert.deepEqual(feetToBucketCounts(2.5), { full: 2, threeQuarter: 0, half: 1, quarter: 0 });
assert.deepEqual(feetToBucketCounts(0.25), { full: 0, threeQuarter: 0, half: 0, quarter: 1 });
assert.deepEqual(feetToBucketCounts(2.3), feetToBucketCounts(2.5), 'seeding rounds up to the next quarter');
assert.equal(bucketCountsToFeet(feetToBucketCounts(2.3)), 2.5);
assert.equal(bucketCountsToFeet(feetToBucketCounts(2.25)), 2.25, 'an exact quarter is not raised');
assert.equal(bucketCountsToFeet(feetToBucketCounts(2.26)), 2.5);
assert.deepEqual(feetToBucketCounts(-2), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });
assert.deepEqual(feetToBucketCounts(''), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });
assert.deepEqual(feetToBucketCounts(undefined), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });

// Round-trip every quarter step in the drum wheel's range, and the
// decomposition never spreads across two partial levels.
for (let steps = 0; steps <= 80; steps += 1) {
  const feet = steps * 0.25;
  const counts = feetToBucketCounts(feet);
  assert.equal(bucketCountsToFeet(counts), feet, `round-trip at ${feet} ft`);
  const partials = [counts.threeQuarter, counts.half, counts.quarter].filter((n) => n > 0);
  assert.ok(partials.length <= 1, `seed at ${feet} ft has at most one partial level`);
  assert.ok(partials.every((n) => n === 1), `seed at ${feet} ft has at most one partial bucket`);
}

// --- The footage feeds both piece conversions, never swapped ---
const constantsSource = readFileSync(new URL('../src/utils/constants.js', import.meta.url), 'utf8');
const flatsPerFoot = Number(constantsSource.match(/FLATS_PER_FOOT:\s*(\d+)/)?.[1]);
const lettersPerFoot = Number(constantsSource.match(/LETTERS_PER_FOOT:\s*(\d+)/)?.[1]);
assert.equal(flatsPerFoot, 115, 'flats convert at 115 per foot');
assert.equal(lettersPerFoot, 227, 'letters convert at 227 per foot');

const threeFeet = bucketCountsToFeet({ full: 2, threeQuarter: 1, quarter: 1 });
assert.equal(threeFeet, 3);
assert.equal(threeFeet * flatsPerFoot, 345, 'three bucket-feet of flats are 345 pieces');
assert.equal(threeFeet * lettersPerFoot, 681, 'three bucket-feet of letters are 681 pieces');
assert.equal(bucketCountsToFeet({ full: 1 }) * flatsPerFoot, 115, 'one bucket of flats is 115 pieces');
assert.equal(bucketCountsToFeet({ full: 1 }) * lettersPerFoot, 227, 'one bucket of letters is 227 pieces');

// --- Count hygiene ---
assert.deepEqual(normalizeBucketCounts({ full: -1, half: 2.9, quarter: 'x' }), {
  full: 0,
  threeQuarter: 0,
  half: 2,
  quarter: 0,
});
assert.deepEqual(normalizeBucketCounts(null), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });
assert.deepEqual(normalizeBucketCounts(undefined), { full: 0, threeQuarter: 0, half: 0, quarter: 0 });
assert.equal(normalizeBucketCounts({ full: 999 }).full, MAX_COUNT_PER_FILL, 'counts clamp at the cap');
assert.equal(bucketCountsToFeet({ full: -3 }), 0, 'negative counts can never make negative footage');

console.log('test-bucket-count: all assertions passed');
