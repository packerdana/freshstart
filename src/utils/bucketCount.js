// Bucket counting for the Today volume fields (board meeting
// decision 5, Dana, Dec 23, 2026). A carrier who does not know how to
// measure mail in footage can count buckets instead: how many full,
// three-quarter, half, and quarter buckets. The app converts the
// count to footage and the panel commits it through the exact same
// handler a typed value uses, so the stored number is the same
// footage a typed or rolled entry would produce. Nothing downstream
// changes: the 115 flats/ft and 227 letters/ft piece conversions live
// in the model (utils/constants.js) and are untouched here.
//
// One bucket is one foot of mail. That is the whole conversion:
// footage = full*1 + threeQuarter*0.75 + half*0.5 + quarter*0.25.
//
// Judging rule (Dana's convention, and how his Sheets version
// worked): a partial bucket's fill rounds UP to the next quarter.
// A bucket a little over half full counts as three-quarter, and any
// mail in a bucket counts at least a quarter. Carriers consolidate
// into full buckets so only one partial needs judging.
//
// All math is integer quarter steps (1 step = 0.25 ft, a full bucket
// = 4 steps), the same trick as the drum wheel, so there is no
// floating-point drift: 0.25 is exact in binary.

export const BUCKET_FEET = 1;
export const QUARTER_STEPS_PER_BUCKET = 4;
export const MAX_COUNT_PER_FILL = 30;

// Fill levels in quarter steps, biggest first (the order the panel
// shows them and the order a seeding decomposition fills them).
export const FILL_LEVELS = [
  { key: 'full', label: 'Full bucket', steps: 4 },
  { key: 'threeQuarter', label: 'Three-quarter', steps: 3 },
  { key: 'half', label: 'Half', steps: 2 },
  { key: 'quarter', label: 'Quarter', steps: 1 },
];

function cleanCount(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_COUNT_PER_FILL, n);
}

// Counts with every level present and sane, whatever the caller
// handed in: missing, negative, fractional, or non-numeric counts
// become whole buckets the carrier could actually have counted.
export function normalizeBucketCounts(counts) {
  const out = {};
  for (const { key } of FILL_LEVELS) out[key] = cleanCount(counts?.[key]);
  return out;
}

export function bucketCountsToSteps(counts) {
  const c = normalizeBucketCounts(counts);
  let steps = 0;
  for (const { key, steps: s } of FILL_LEVELS) steps += c[key] * s;
  return steps;
}

export function bucketCountsToFeet(counts) {
  return bucketCountsToSteps(counts) * 0.25;
}

// The round-up rule for one bucket's fill: a fill fraction of a
// bucket (0 to 1) becomes quarter steps, always rounding up, so
// anything in the bucket counts and anything past a quarter mark
// counts as the next mark. A full bucket (or an overfull fraction)
// is 4 steps; an empty one is 0.
export function fillFractionToSteps(fraction) {
  const f = Number(fraction);
  if (!Number.isFinite(f) || f <= 0) return 0;
  if (f >= 1) return QUARTER_STEPS_PER_BUCKET;
  return Math.ceil(f * QUARTER_STEPS_PER_BUCKET);
}

export function fillFractionToFeet(fraction) {
  return fillFractionToSteps(fraction) * 0.25;
}

// Seed counts for a field that already holds a footage value: the
// value rounds UP to the next quarter foot (the judging rule), then
// splits Dana's way, full buckets plus at most one partial bucket.
// The panel only commits if the carrier changes the counts, so the
// round-up can never raise a value on its own; it only decides where
// the counters start.
export function feetToBucketCounts(feet) {
  const v = Number(feet);
  const counts = { full: 0, threeQuarter: 0, half: 0, quarter: 0 };
  if (!Number.isFinite(v) || v <= 0) return counts;
  let steps = Math.ceil(v * QUARTER_STEPS_PER_BUCKET);
  counts.full = Math.floor(steps / QUARTER_STEPS_PER_BUCKET);
  steps -= counts.full * QUARTER_STEPS_PER_BUCKET;
  for (const { key, steps: s } of FILL_LEVELS) {
    if (key === 'full') continue;
    if (steps >= s) {
      counts[key] = 1;
      steps -= s;
      break;
    }
  }
  return counts;
}

export function totalBuckets(counts) {
  const c = normalizeBucketCounts(counts);
  let n = 0;
  for (const { key } of FILL_LEVELS) n += c[key];
  return n;
}
