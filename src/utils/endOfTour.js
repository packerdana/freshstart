import {
  BEFORE_FIRST_STOP,
  USUAL_PAUSE_SLOTS,
  normalizeUsualPauses,
  recordedPauseSlots,
} from './usualPauses.js';

/**
 * endOfTour — shared End of Tour (clock-out) computation.
 *
 * Extracted from EndOfTourPredictionCard so the Waypoints screen's next
 * stop card shows the number computed exactly the same way:
 *
 *   base      = the waypoint-based return-to-PO time when available
 *               (last delivery prediction + avg duration back to the PO),
 *               else start + returnToPOMinutes, else start + street
 *               time + 45 min standard office allowance.
 *   earliest  = base (remaining breaks/lunch taken during the route)
 *   latest    = base + remaining break/lunch minutes (50 total:
 *               30 lunch + 2× 10 breaks, minus what is already taken)
 *
 * "Already taken" is two things, never double-counted:
 *   - pauses RECORDED today (timer or manual check-off), credited at
 *     their recorded seconds out of breakEvents, as always. Every
 *     recorded pause writes exactly one event (the Dec 22, 2026
 *     one-break-one-record rule): a timer break is kind 'break'
 *     (tagged with its allocation slot), a manual slot check-off is
 *     kind 'break1' / 'break2', lunch is kind 'lunch' — the sum
 *     below counts all four kinds, and one event carries one kind,
 *     so a recorded pause is credited exactly once; and
 *   - the route's USUAL pauses (utils/usualPauses anchors), credited
 *     at their standard minutes (break 10, lunch 30) once the carrier
 *     has completed the stop the pause sits after (build .72, Dana,
 *     Dec 28, 2026: "correct the late number... that's the whole
 *     point of putting that in"). A usual first break before the
 *     first stop (BEFORE_FIRST_STOP) counts as passed once the
 *     Leave Post Office stop (sequence 0) is completed. A slot that
 *     is both recorded and anchored-passed is credited once, on the
 *     recorded path.
 *
 * Anchors reach this function ONLY as this allowance credit. They
 * add no pause seconds anywhere: the recorded-pause display shift
 * stays recording-based (the Dec 17 double-count rule — the usual
 * pause is already inside the learned segment times), and the
 * earliest (headline) time is untouched by anchors, per Dana's
 * decision to correct the late number only.
 *
 * @param {object} prediction      Object with returnToPOTime (Date),
 *                                 returnToPOMinutes, and/or streetTime.
 * @param {string|Date} routeStartTime  "HH:MM" or a Date.
 * @param {Array} breakEvents      breakStore events ({ kind, seconds }).
 * @param {object} [anchorPicture] Optional { usualPauses, waypoints }:
 *                                 the route's usual-pause anchors (any
 *                                 raw shape) and today's waypoint rows
 *                                 ({ sequence_number, status }). Absent,
 *                                 the computation is exactly the
 *                                 recorded-only one from before .72.
 * @returns {{ baseClock: Date|null, earliest: Date|null, latest: Date|null,
 *             remainingBreakLunchMinutes: number,
 *             completedBreakMinutes: number,
 *             anchoredBreakMinutes: number,
 *             creditedSlots: string[] }}
 *   completedBreakMinutes is the RECORDED total only;
 *   anchoredBreakMinutes is the usual-pause credit on top of it;
 *   creditedSlots is every slot (recorded or anchored-passed) the
 *   card may show as taken.
 */

/** Standard minutes per usual-pause slot, the allowance's own table. */
export const USUAL_PAUSE_STANDARD_MINUTES = { break1: 10, lunch: 30, break2: 10 };

const sequenceCompleted = (rows, seq) =>
  rows.some((w) => Number(w?.sequence_number) === seq && w?.status === 'completed');

/**
 * Which usual-pause slots are anchored AND already passed today:
 * the anchored stop is completed. A BEFORE_FIRST_STOP mark is
 * passed once sequence 0 (Leave Post Office) is completed. An
 * anchor whose stop is not in today's list, or not completed yet,
 * is not passed. Positions only — no minutes live here.
 */
export function anchoredPassedSlots(usualPauses, waypoints) {
  const anchors = normalizeUsualPauses(usualPauses);
  const rows = Array.isArray(waypoints) ? waypoints : [];
  const passed = [];
  for (const slot of USUAL_PAUSE_SLOTS) {
    const seq = anchors[slot];
    if (seq == null) continue;
    const isPassed = seq === BEFORE_FIRST_STOP
      ? sequenceCompleted(rows, 0)
      : sequenceCompleted(rows, seq);
    if (isPassed) passed.push(slot);
  }
  return passed;
}

/**
 * The slots a carrier DECLARED at End of Day (build .118,
 * checklist item 132): on a no-waypoints 3999 day there are no
 * anchor completions to read, so the End of Day flow asks how
 * many breaks were taken out on the route and whether lunch
 * was, and those answers are the day's pause accounting. The
 * declared shape is { breaksTaken: 0|1|2, lunchTaken: bool }
 * off the day's examination stamp (utils/examinationDay).
 * One break declares break1; two declare both.
 */
export function declaredPauseSlots(declaredPauses) {
  if (!declaredPauses || typeof declaredPauses !== 'object') return [];
  const breaks = Math.min(2, Math.max(0, Math.round(Number(declaredPauses.breaksTaken) || 0)));
  const slots = [];
  if (breaks >= 1) slots.push('break1');
  if (breaks >= 2) slots.push('break2');
  if (declaredPauses.lunchTaken) slots.push('lunch');
  return slots;
}

export function computeEndOfTourTimes(prediction, routeStartTime, breakEvents = [], anchorPicture = null) {
  if (!prediction || !routeStartTime) {
    return {
      baseClock: null,
      earliest: null,
      latest: null,
      remainingBreakLunchMinutes: 0,
      completedBreakMinutes: 0,
      anchoredBreakMinutes: 0,
      declaredBreakMinutes: 0,
      creditedSlots: [],
    };
  }

  let startMs = null;
  if (typeof routeStartTime === 'string') {
    const [h, m] = routeStartTime.split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    startMs = d.getTime();
  } else if (routeStartTime instanceof Date) {
    startMs = routeStartTime.getTime();
  }

  let baseClock = null;
  if (prediction.returnToPOTime instanceof Date && !isNaN(prediction.returnToPOTime.getTime())) {
    baseClock = new Date(prediction.returnToPOTime);
  } else if (prediction.returnToPOMinutes && typeof prediction.returnToPOMinutes === 'number') {
    baseClock = new Date(startMs + prediction.returnToPOMinutes * 60 * 1000);
  } else {
    // Final fallback: streetTime + standard office time (for old data;
    // a bare-number prediction is treated as street minutes, as before).
    const basePredictedMinutes =
      typeof prediction === 'number' ? prediction : prediction.streetTime || 0;
    const officeMinutes = 45; // Standard: 30 min lunch + 15 min office
    baseClock = new Date(startMs + (basePredictedMinutes + officeMinutes) * 60 * 1000);
  }

  const lunchMinutesTotal = 30;
  const breakMinutesTotal = 20; // 2× 10-min breaks

  const completedBreakSeconds = (breakEvents || []).reduce((sum, b) => {
    if (b.kind === 'break' || b.kind === 'lunch' || b.kind === 'break1' || b.kind === 'break2') {
      return sum + (b.seconds || 0);
    }
    return sum;
  }, 0);
  const completedBreakMinutes = completedBreakSeconds / 60;

  // Usual-pause credit (.72): a slot already recorded today stays on
  // the recorded path above and is never credited twice; a slot that
  // is only anchored is credited at its standard minutes once its
  // position is behind the last completed stop.
  //
  // Declared credit (build .118, item 132): when the anchor picture
  // carries declaredPauses (the End of Day answers from a
  // no-waypoints 3999 day), the declared slots credit at their
  // standard minutes INSTEAD of the anchored ones — there are no
  // anchor completions on a two-tap day, and the answers are the
  // day's accounting. Recorded pauses still win their slots.
  const creditedSlots = new Set(recordedPauseSlots(breakEvents || []));
  let anchoredBreakMinutes = 0;
  let declaredBreakMinutes = 0;
  if (anchorPicture) {
    const declared = anchorPicture.declaredPauses
      ? declaredPauseSlots(anchorPicture.declaredPauses)
      : null;
    if (declared) {
      for (const slot of declared) {
        if (creditedSlots.has(slot)) continue;
        declaredBreakMinutes += USUAL_PAUSE_STANDARD_MINUTES[slot];
        creditedSlots.add(slot);
      }
    } else {
      for (const slot of anchoredPassedSlots(anchorPicture.usualPauses, anchorPicture.waypoints)) {
        if (creditedSlots.has(slot)) continue;
        anchoredBreakMinutes += USUAL_PAUSE_STANDARD_MINUTES[slot];
        creditedSlots.add(slot);
      }
    }
  }

  const remainingBreakLunchMinutes =
    (lunchMinutesTotal + breakMinutesTotal) - completedBreakMinutes - anchoredBreakMinutes - declaredBreakMinutes;

  const earliestClock = new Date(baseClock);
  const latestClock = new Date(baseClock.getTime() + Math.max(0, remainingBreakLunchMinutes) * 60 * 1000);

  return {
    baseClock,
    earliest: earliestClock,
    latest: latestClock,
    remainingBreakLunchMinutes: Math.max(0, remainingBreakLunchMinutes),
    completedBreakMinutes,
    anchoredBreakMinutes,
    declaredBreakMinutes,
    creditedSlots: [...creditedSlots],
  };
}

// Mirrors the review's recorded matching exactly: a slot is recorded
// by its manual check-off event (kind = slot name) or a timer event
// allocated to it (kind 'break', allocation = slot name); lunch is
// any kind 'lunch' event.
const reviewSlotEventMatches = (slot) => (ev) =>
  ev?.kind === slot || (ev?.kind === 'break' && ev?.allocation === slot);

// The recorded minutes for one slot: the recorded events' seconds
// (the single event each break/lunch writes, timer or check-off),
// falling back to the recorded start/end span on the slot when an
// event has no seconds. Null when nothing was recorded.
const reviewRecordedMinutes = (breakEvents, spans, slot, matches) => {
  const secs = (breakEvents || [])
    .filter(matches)
    .reduce((sum, ev) => sum + (Number(ev?.seconds) || 0), 0);
  if (secs > 0) return Math.round(secs / 60);
  const span = spans?.[slot] || {};
  return span.start && span.end && span.end > span.start
    ? Math.round((span.end - span.start) / 60000)
    : null;
};

/**
 * The 30-Second Review's break/lunch lines (build .73, Dana,
 * Dec 28, 2026). Dana ended his tour and the review showed Break #2
 * and Lunch "Not taken" even though he took both at their usual
 * stops: the review read ONLY the break store's recorded state
 * (taken flags + recorded events), and .72's anchor credit had been
 * wired into the End of Tour card's times and status line but never
 * into this screen. Dana times his breaks on his watch and does not
 * run the app timers, so anchored pauses are his normal case.
 *
 * Each slot resolves the same way the card does since .72: recorded
 * state first and unchanged (the store flag says taken, the recorded
 * minutes win), OR anchored-and-passed via anchoredPassedSlots, in
 * which case the slot shows taken at its standard minutes (break
 * 10, lunch 30). A slot that is both recorded and anchored-passed
 * is the recorded one; the standard minutes never substitute for
 * recorded minutes.
 *
 * Display only, like the review itself: this reads the taken flags
 * and never writes them, and nothing here feeds the End Tour save,
 * the pause shift, or pay.
 *
 * @param {object} input
 * @param {Array}  [input.breakEvents] breakStore events for today.
 * @param {object} [input.taken]       recorded flags { break1, break2, lunch }.
 * @param {object} [input.spans]       recorded start/end per slot,
 *                                     { break1: {start, end}, ... }.
 * @param {object} [input.usualPauses] the route's anchors (any raw shape).
 * @param {Array}  [input.waypoints]   today's stops ({ sequence_number, status }).
 * @returns {{ break1: {taken, minutes}, lunch: {taken, minutes},
 *             break2: {taken, minutes} }}
 */
export function eodReviewPauseSlots({
  breakEvents = [],
  taken = {},
  spans = {},
  usualPauses = null,
  waypoints = [],
  declaredPauses = null,
} = {}) {
  const anchoredPassed = new Set(anchoredPassedSlots(usualPauses, waypoints));
  // Declared answers (build .118, item 132) replace the anchor
  // reading when they exist: recorded first, then the carrier's
  // declared slots at standard minutes, then anchors — the same
  // precedence computeEndOfTourTimes applies, so the review and
  // the card never disagree about a day.
  const declared = declaredPauses ? new Set(declaredPauseSlots(declaredPauses)) : null;
  const resolve = (slot) => {
    const recordedMinutes = reviewRecordedMinutes(
      breakEvents,
      spans,
      slot,
      slot === 'lunch' ? (ev) => ev?.kind === 'lunch' : reviewSlotEventMatches(slot)
    );
    if (declared) {
      const declaredTaken = declared.has(slot);
      return {
        taken: !!taken[slot] || declaredTaken,
        minutes: recordedMinutes ?? (declaredTaken ? USUAL_PAUSE_STANDARD_MINUTES[slot] : null),
      };
    }
    const anchored = anchoredPassed.has(slot);
    return {
      taken: !!taken[slot] || anchored,
      minutes: recordedMinutes ?? (anchored ? USUAL_PAUSE_STANDARD_MINUTES[slot] : null),
    };
  };
  return { break1: resolve('break1'), lunch: resolve('lunch'), break2: resolve('break2') };
}
