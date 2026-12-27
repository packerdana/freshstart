/**
 * Usual breaks and lunch, anchored to the route (Dana, Dec 27, 2026;
 * spec: routewise-team/usual-breaks-lunch-proposal-2026-12-27.md).
 *
 * A carrier who takes a break or lunch at the same place every day
 * should not have to run a timer for the app to know about it. On the
 * route's waypoint list the carrier can mark, once:
 *
 *   "I take my first break after this stop"
 *   "I take my lunch after this stop"
 *   "I take my second break after this stop"
 *
 * The end positions are covered too. After Last Stop (sequence 98)
 * is a mark like any other. And a pause can sit BEFORE the first
 * stop: Dana's own first break is after loading, before he taps
 * Leave Post Office, which is before stop 0 exists. That position
 * is stored as the sentinel BEFORE_FIRST_STOP (-1). It is a
 * position, not a stop number: the stretch before the first stop
 * is never a pace segment, so a mark there resolves to no segment
 * (the same as a mark after the final stop) while still counting
 * the slot as the day's usual pause for the replacement rule.
 * A mark after Leave Post Office (sequence 0) stays what it always
 * was: a pause inside the first driving segment. Nothing about
 * Dana's pattern is baked in; the marks are each carrier's own.
 *
 * Storage: routes.usual_pauses (jsonb, migration
 * 20261227020000), shaped { break1: seq|null, lunch: seq|null,
 * break2: seq|null }, where seq is the sequence_number of the stop
 * the pause comes AFTER, or BEFORE_FIRST_STOP for the position
 * before the first stop. Absent or null means unset.
 *
 * What an anchor does, and only this: the segment the pause sits in
 * (the segment ENDING at the stop after the marked one) is left out
 * of the live pace evidence, the same treatment a recorded pause
 * already gets in computeLivePace. The pause is already inside the
 * learned segment times, so an anchor NEVER adds minutes anywhere:
 * this module deals in positions only and exports no duration, so
 * there is structurally nothing here that could feed the
 * recorded-pause display shift (pauseMs) and double the pause.
 *
 * Replacement rule (Dana's words): on a day the carrier records a
 * break or lunch with the timer, the recorded one takes that slot
 * (first break, second break, or lunch) and the usual anchor for
 * that slot sits the day out. The other slots keep their anchors.
 * Extra recorded breaks beyond the slots change nothing here; they
 * are handled the way they always were.
 */

export const USUAL_PAUSE_SLOTS = ['break1', 'lunch', 'break2'];

export const USUAL_PAUSE_LABELS = {
  break1: 'First break',
  lunch: 'Lunch',
  break2: 'Second break',
};

/**
 * The position before the first stop, stored in place of a sequence
 * number. Not a stop: no stop carries it, reorder swaps never move
 * it, and it resolves to no pace segment. -1 is the only negative
 * value that is a mark; any other negative is not.
 */
export const BEFORE_FIRST_STOP = -1;

/** The carrier-words line for a marked stop, e.g. "Usual lunch after this stop". */
export const usualPauseLine = (slot) =>
  `Usual ${USUAL_PAUSE_LABELS[slot].toLowerCase()} after this stop`;

/** The carrier-words line for the before-first-stop row, e.g. "Usual first break before your first stop". */
export const usualPauseBeforeFirstLine = (slot) =>
  `Usual ${USUAL_PAUSE_LABELS[slot].toLowerCase()} before your first stop`;

const seqOrNull = (v) => {
  // Number(null) is 0, and 0 is a real stop (Leave Post Office):
  // an unset value must never become a mark on it.
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const t = Math.trunc(n);
  return t === BEFORE_FIRST_STOP || t >= 0 ? t : null;
};

export const emptyUsualPauses = () => ({ break1: null, lunch: null, break2: null });

/**
 * Normalize whatever came back from the routes row (object, JSON
 * string, or nothing, including a row from before the migration)
 * into { break1, lunch, break2 } of sequence numbers or null.
 * One position can hold only one pause: if two slots claim the same
 * sequence (the before-first-stop position included), the earlier
 * slot in USUAL_PAUSE_SLOTS order keeps it.
 */
export function normalizeUsualPauses(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { obj = null; }
  }
  const out = emptyUsualPauses();
  if (!obj || typeof obj !== 'object') return out;
  const claimed = new Set();
  for (const slot of USUAL_PAUSE_SLOTS) {
    const seq = seqOrNull(obj[slot]);
    if (seq == null || claimed.has(seq)) continue;
    claimed.add(seq);
    out[slot] = seq;
  }
  return out;
}

/** The slot marked after this sequence number, or null. */
export function slotAfterSequence(anchors, sequenceNumber) {
  const a = normalizeUsualPauses(anchors);
  const seq = seqOrNull(sequenceNumber);
  // The before-first-stop position is not a stop and never answers
  // for one; slotBeforeFirstStop is the way to ask about it.
  if (seq == null || seq === BEFORE_FIRST_STOP) return null;
  for (const slot of USUAL_PAUSE_SLOTS) {
    if (a[slot] === seq) return slot;
  }
  return null;
}

/** The slot marked before the first stop, or null. */
export function slotBeforeFirstStop(anchors) {
  const a = normalizeUsualPauses(anchors);
  for (const slot of USUAL_PAUSE_SLOTS) {
    if (a[slot] === BEFORE_FIRST_STOP) return slot;
  }
  return null;
}

/**
 * Anchors with `slot` moved to after `sequenceNumber` (or cleared
 * when sequenceNumber is null). Setting a slot on a sequence another
 * slot already holds takes the spot over (one pause per position),
 * and the moved slot leaves its old position. BEFORE_FIRST_STOP is
 * a position like any other here: a slot can be moved onto it and
 * off it, and setting one slot there takes it from another.
 */
export function withUsualPause(anchors, slot, sequenceNumber) {
  const out = normalizeUsualPauses(anchors);
  if (!USUAL_PAUSE_SLOTS.includes(slot)) return out;
  const seq = seqOrNull(sequenceNumber);
  for (const s of USUAL_PAUSE_SLOTS) {
    if (out[s] === seq && seq != null) out[s] = null;
  }
  out[slot] = seq;
  return out;
}

/**
 * Anchors after two stops swap sequence numbers (the waypoint setup
 * reorder): the marks follow the STOPS, not the numbers, because the
 * carrier marked a place. A mark after sequence `a` moves to `b` and
 * the other way around. The before-first-stop mark is a position,
 * not a stop number, so a swap never moves it (and a swap asked
 * about it is a no-op).
 */
export function swapUsualPauseSequences(anchors, a, b) {
  const out = normalizeUsualPauses(anchors);
  const sa = seqOrNull(a);
  const sb = seqOrNull(b);
  if (sa == null || sb == null || sa === sb) return out;
  if (sa === BEFORE_FIRST_STOP || sb === BEFORE_FIRST_STOP) return out;
  for (const slot of USUAL_PAUSE_SLOTS) {
    if (out[slot] === sa) out[slot] = sb;
    else if (out[slot] === sb) out[slot] = sa;
  }
  return out;
}

// Mirrors breakStore's slotEventMatches on purpose: a slot is
// recorded when its manual check-off event exists (kind = slot name)
// or a timer event was allocated to it (kind 'break', allocation =
// slot name). Lunch is any kind 'lunch' event. Every recorded pause
// writes exactly one such event (the Dec 22, 2026 one-break-one-record
// rule), so the day's breakEvents alone say which slots are taken.
const slotEventMatches = (ev, slot) =>
  ev?.kind === slot || (ev?.kind === 'break' && ev?.allocation === slot);

/** Which of the three slots already have a recorded pause today. */
export function recordedPauseSlots(breakEvents) {
  const events = Array.isArray(breakEvents) ? breakEvents : [];
  const recorded = new Set();
  if (events.some((ev) => ev?.kind === 'lunch')) recorded.add('lunch');
  for (const slot of ['break1', 'break2']) {
    if (events.some((ev) => slotEventMatches(ev, slot))) recorded.add(slot);
  }
  return recorded;
}

/**
 * Resolve today's anchors against today's waypoint list.
 *
 * @param anchors       the route's usual pauses (any raw shape)
 * @param recordedSlots Set/array from recordedPauseSlots for today
 * @param waypoints     today's stops IN ORDER (the same skip-filtered
 *                      list the prediction chain runs on), each with
 *                      sequence_number
 * @returns { segmentEnds, activeSlots, replacedSlots }
 *   segmentEnds: indexes into `waypoints` whose INCOMING segment
 *   holds an active usual pause (the pause after stop j sits in the
 *   segment ending at j+1). These are positions only, never minutes.
 *   A mark on the final stop resolves to no segment: the pause after
 *   it sits in no segment the pace math uses. A mark before the
 *   first stop resolves to no segment either (pace evidence starts
 *   with the segment ending at the second stop), but the slot still
 *   counts as active: the day's usual pause is in place, it just
 *   lives in a stretch the pace math never reads.
 */
export function activeAnchorSegments({ anchors, recordedSlots, waypoints } = {}) {
  const a = normalizeUsualPauses(anchors);
  const recorded = recordedSlots instanceof Set
    ? recordedSlots
    : new Set(recordedSlots || []);
  const rows = Array.isArray(waypoints) ? waypoints : [];
  const segmentEnds = [];
  const activeSlots = [];
  const replacedSlots = [];
  for (const slot of USUAL_PAUSE_SLOTS) {
    const seq = a[slot];
    if (seq == null) continue;
    if (recorded.has(slot)) {
      replacedSlots.push(slot);
      continue;
    }
    if (seq === BEFORE_FIRST_STOP) {
      activeSlots.push(slot);
      continue;
    }
    const j = rows.findIndex((w) => seqOrNull(w?.sequence_number) === seq);
    if (j < 0 || j + 1 >= rows.length) continue;
    segmentEnds.push(j + 1);
    activeSlots.push(slot);
  }
  return { segmentEnds, activeSlots, replacedSlots };
}
