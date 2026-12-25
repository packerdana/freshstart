// Quarter-foot drum wheel math for the Today volume fields
// (Dana, Dec 22, 2026; design: volume-wheel-design-2026-12-22.md).
//
// Entry only. The wheel offers quarter-foot steps from 0 to 20 ft and
// nothing else: it never rounds a typed value, never converts feet to
// pieces (115 flats/ft, 227 letters/ft live in the model, untouched),
// and never feeds the morning number anything a typed value wouldn't.
//
// Everything is computed in integer step indexes (1 step = 0.25 ft) so
// there is no floating-point drift: 0.25 is exact in binary, and
// index * 0.25 is exact for every index in range.

export const WHEEL_STEP_FT = 0.25;
export const WHEEL_MIN_FT = 0;
export const WHEEL_MAX_FT = 20;
export const WHEEL_MAX_INDEX = Math.round((WHEEL_MAX_FT - WHEEL_MIN_FT) / WHEEL_STEP_FT); // 80

export function clampStepIndex(index) {
  const n = Number.isFinite(index) ? Math.round(index) : 0;
  return Math.min(WHEEL_MAX_INDEX, Math.max(0, n));
}

export function stepIndexToFeet(index) {
  return clampStepIndex(index) * WHEEL_STEP_FT;
}

// Snap any feet value to the nearest quarter-foot step index, clamped
// to the drum's range. Half steps round up (Math.round on positives).
export function feetToStepIndex(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  return clampStepIndex(Math.round((v - WHEEL_MIN_FT) / WHEEL_STEP_FT));
}

export function snapToQuarterFeet(value) {
  return stepIndexToFeet(feetToStepIndex(value));
}

// The ±1 ft jump buttons inside the drum: 4 steps at a time, clamped
// so a jump at either end lands on the end, never past it.
export function jumpStepIndex(index, feetDelta) {
  const steps = Math.round((Number(feetDelta) || 0) / WHEEL_STEP_FT);
  return clampStepIndex(clampStepIndex(index) + steps);
}

// Where the drum opens: the field's current value when it has one;
// when the field is empty, the route's recent average for that field
// (already computed on Today as baselineAverages) so most mornings
// start a stop or two from the answer; no history, it opens at 0.
export function initialStepIndex(currentValue, averageValue) {
  const current = Number(currentValue) || 0;
  if (current > 0) return feetToStepIndex(current);
  const average = Number(averageValue) || 0;
  if (average > 0) return feetToStepIndex(average);
  return 0;
}

// "2", "2.5", "2.75", "0" — no trailing-zero padding, no piece counts.
export function formatFeet(value) {
  const snapped = snapToQuarterFeet(value);
  return String(Math.round(snapped * 100) / 100);
}

export function buildWheelValues() {
  const values = [];
  for (let i = 0; i <= WHEEL_MAX_INDEX; i += 1) values.push(stepIndexToFeet(i));
  return values;
}
