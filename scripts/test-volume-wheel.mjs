#!/usr/bin/env node
// Unit tests for the volume drum wheel (Dana, Dec 22, 2026;
// design: volume-wheel-design-2026-12-22.md).
//
// Covered:
//  - Snapping: any value lands on the nearest quarter foot, half
//    steps round up, and the result is always a legal quarter.
//  - Range: clamped to 0..20 ft at both ends, no exceptions.
//  - Index <-> feet round-trips exactly for all 81 stops (the math
//    is integer step indexes, so there is no float drift).
//  - The ±1 ft jump moves exactly 4 steps and clamps at the ends.
//  - Start position: current value wins; an empty field opens at
//    the route's recent average; no history opens at 0.
//  - Formatting: no trailing-zero padding, no piece counts.

import assert from 'node:assert/strict';

import {
  WHEEL_MAX_FT,
  WHEEL_MAX_INDEX,
  buildWheelValues,
  feetToStepIndex,
  formatFeet,
  initialStepIndex,
  jumpStepIndex,
  snapToQuarterFeet,
  stepIndexToFeet,
} from '../src/utils/volumeWheel.js';

// --- Snapping ---
assert.equal(snapToQuarterFeet(0), 0);
assert.equal(snapToQuarterFeet(1.37), 1.25);
assert.equal(snapToQuarterFeet(1.38), 1.5);
assert.equal(snapToQuarterFeet(1.375), 1.5, 'half step rounds up');
assert.equal(snapToQuarterFeet(2.75), 2.75);
assert.equal(snapToQuarterFeet(0.1), 0);
assert.equal(snapToQuarterFeet(0.13), 0.25);
for (let v = 0; v <= 20; v += 0.01) {
  const snapped = snapToQuarterFeet(v);
  assert.ok(Number.isInteger(snapped * 4), `snap(${v}) = ${snapped} is a quarter`);
}

// --- Range clamps ---
assert.equal(snapToQuarterFeet(-1), 0);
assert.equal(snapToQuarterFeet(-0.4), 0);
assert.equal(snapToQuarterFeet(20), WHEEL_MAX_FT);
assert.equal(snapToQuarterFeet(25), WHEEL_MAX_FT);
assert.equal(snapToQuarterFeet(19.9), WHEEL_MAX_FT);
assert.equal(feetToStepIndex(NaN), 0);
assert.equal(feetToStepIndex(''), 0);
assert.equal(feetToStepIndex(undefined), 0);

// --- Index <-> feet round-trip, all stops ---
assert.equal(WHEEL_MAX_INDEX, 80);
const values = buildWheelValues();
assert.equal(values.length, 81);
assert.equal(values[0], 0);
assert.equal(values[80], 20);
for (let i = 0; i <= WHEEL_MAX_INDEX; i += 1) {
  assert.equal(feetToStepIndex(stepIndexToFeet(i)), i, `round-trip at index ${i}`);
  assert.equal(values[i], stepIndexToFeet(i));
}

// --- ±1 ft jumps ---
assert.equal(jumpStepIndex(10, 1), 14);
assert.equal(jumpStepIndex(10, -1), 6);
assert.equal(stepIndexToFeet(jumpStepIndex(10, 1)), stepIndexToFeet(10) + 1);
assert.equal(jumpStepIndex(79, 1), WHEEL_MAX_INDEX, 'jump clamps at the top');
assert.equal(jumpStepIndex(80, 1), WHEEL_MAX_INDEX);
assert.equal(jumpStepIndex(2, -1), 0, 'jump clamps at zero');
assert.equal(jumpStepIndex(0, -1), 0);

// --- Start position ---
assert.equal(initialStepIndex(3.1, 2.6), feetToStepIndex(3.1), 'current value wins over the average');
assert.equal(initialStepIndex(2.75, 0), feetToStepIndex(2.75));
assert.equal(initialStepIndex(0, 2.6), feetToStepIndex(2.5), 'empty field opens at the average, snapped');
assert.equal(initialStepIndex('', 2.6), feetToStepIndex(2.5));
assert.equal(initialStepIndex(0, 0), 0, 'no value and no history opens at 0');
assert.equal(initialStepIndex(0, null), 0);
assert.equal(initialStepIndex(undefined, undefined), 0);

// --- Formatting ---
assert.equal(formatFeet(0), '0');
assert.equal(formatFeet(2), '2');
assert.equal(formatFeet(2.5), '2.5');
assert.equal(formatFeet(2.75), '2.75');
assert.equal(formatFeet(20), '20');
assert.equal(formatFeet(1.37), '1.25', 'formatting shows the snapped quarter');

console.log('test-volume-wheel: all assertions passed');
