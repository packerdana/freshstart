import { isDecemberDate } from './holidays.js';
import { isManualDay } from './manualDay.js';
import { isBeforeRouteChange } from './routeChange.js';
import { volumeCountOf } from './volumeCount.js';

/**
 * The 3999 day (build .118, checklist item 132; team review
 * team-review-3999-day-flag-2026-12-31.md, all design questions
 * ruled by Dana Dec 31, 2026).
 *
 * A 3999 is the route examination: the examiner walks or rides
 * with the carrier all day, and the day is not a normal day.
 * The carrier marks it with one checkbox in Morning Inputs,
 * beside the day's other marks. The mark is a stamp on the
 * day's daily_log metadata (the .115/.117 pattern: no
 * migration, rides todayInputs / autosave / freeze / End Tour
 * / Fix This Day), shaped:
 *
 *   dailyLog.examinationDay = {
 *     waypoints: boolean,        // the prompt's answer (below)
 *     breaksTaken: 0|1|2,        // End of Day answers, no-waypoints
 *     lunchTaken: boolean,       // days only; null until answered
 *   }
 *
 * The stamp's presence IS the mark; there is no second flag.
 *
 * What the mark does, as ruled:
 *  - STREET learning lets the day go: the per-route fit, the
 *    segment pool, and similar-day matching never see it
 *    (utils/assistance returns null for it, the sideways/split
 *    pattern; predictionService's valid-history filter drops
 *    it; waypointHistoryService excludes its dates). A
 *    once-a-year flag can never earn a learned cost in the
 *    fit (MIN_FLAG_DAYS), so left in, the examiner's minutes
 *    would leak into the route's average street time and
 *    volume slopes with no way to learn them back out.
 *  - OFFICE learning keeps the day (Dana's Dec 23 sideways
 *    ruling, applied to the mirror-image mark): the office
 *    pools in departPrediction never read this stamp.
 *  - The Stats Prediction Accuracy card skips the day in its
 *    running average (Addendum 3 ruling, both marks), and the
 *    day's own End of Day grade is untouched.
 *  - The December pool gate COUNTS the day (team lean, pinned
 *    in the build's test): the route really has that December
 *    day; only its street time stays out of the fit. See
 *    countDecemberExaminationDays below and selectDecemberPool's
 *    extraDecemberDays.
 *  - The morning estimate is UNTOUCHED (Dana's binding
 *    guardrail): a marked day gets its full estimate from the
 *    volumes entered, exactly like any other day. Every skip
 *    above is scorekeeping and learning only.
 *
 * The waypoints prompt (Dana's ruling): checking the box asks
 * "Do you want to use your waypoints today? Yes or no." A yes
 * runs the day normally. A no runs the two-tap day: the day
 * starts with Start Route on the Office screen and the Street
 * screen presents the Return to office button alone instead
 * of the stop list (build .120: Start Route IS the leave tap,
 * so the card carries no Leave button duplicating it), two
 * safeguard doors guard the street taps (the street-start
 * void and the return mistake door, TodayScreen), and the End
 * of Day flow asks the breaks/lunch questions below instead
 * of reading anchors that never happened. The
 * choice is asked fresh on each 3999 day (team default where
 * Dana never ruled; it is never remembered per carrier).
 *
 * Wording: Dana ruled the prompt's question; the rest of the
 * strings here are the team's working wording, flagged as such
 * in the build report.
 */

export const EXAMINATION_DAY_LABEL = '3999 today';
export const EXAMINATION_DAY_EXPLAINER =
  'Route examination today: an examiner rides or walks with you all day. The day is marked on its record, its street time stays out of your street averages, and Stats keeps a pull-out of the day.';
export const EXAMINATION_WAYPOINTS_PROMPT = 'Do you want to use your waypoints today?';
export const EXAMINATION_NO_WAYPOINTS_REMINDER =
  'You still need two taps today: Start Route when you head out, and Return to office when you get back, so your street time records.';
export const EXAMINATION_HAND_COUNT_PROMPT = 'Counting the mail by hand today too?';
export const EXAMINATION_EOD_LINE = 'Route examination (3999) today';
export const EXAMINATION_BADGE = 'Route examination (3999)';
export const EXAMINATION_PULL_OUT_TITLE = 'Route examination (3999)';

export const EXAMINATION_VOID_START_LABEL = 'Started by mistake? Void it';
export const EXAMINATION_VOID_START_CONFIRM =
  'Void this street start?\n\nThe 721 start comes off completely, as if the tap never happened, and no minutes are kept from it. Tap Start Route again when you really head out.';
export const EXAMINATION_RETURN_MISTAKE_LABEL = 'That tap was a mistake';
export const EXAMINATION_RETURN_MISTAKE_CONFIRM =
  'Put the street clock back?\n\nThe return tap comes off, the 744 you just started is deleted, and your street time picks up right where it was, as if the tap never happened. The rest of the day runs like a normal day from here.';

export const EXAMINATION_PAUSES_HEADING = 'Breaks and lunch on the route';
export const EXAMINATION_PAUSES_SCOPE_NOTE =
  'Only count breaks and lunch you took while you were out on the route, during the examination. Anything you took after you got back to the office does not count here.';
export const EXAMINATION_BREAKS_QUESTION =
  'While you were out on the route, how many breaks did you take?';
export const EXAMINATION_LUNCH_QUESTION =
  'Did you take your lunch while you were out on the route?';

/**
 * The day's log object from anything that might carry one: a
 * todayInputs-shaped object, a raw daily_log, or a day record
 * (dailyLog / daily_log). Same reader as countMark's logOf.
 */
function logOf(source) {
  if (!source || typeof source !== 'object') return null;
  if (source.examinationDay !== undefined) return source;
  if (source.dailyLog && typeof source.dailyLog === 'object') return source.dailyLog;
  if (source.daily_log && typeof source.daily_log === 'object') return source.daily_log;
  return null;
}

const cleanCount = (value, max) => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(0, n));
};

/**
 * The day's examination stamp, normalized, or null when the
 * day is not marked. `waypoints` defaults to true (a stamp
 * with no recorded choice runs the day normally); the End of
 * Day answers stay null until they are answered.
 */
export function examinationOf(source) {
  const log = logOf(source);
  const stamp = log?.examinationDay;
  if (!stamp || typeof stamp !== 'object') return null;
  return {
    waypoints: stamp.waypoints !== false,
    breaksTaken: stamp.breaksTaken == null ? null : cleanCount(stamp.breaksTaken, 2),
    lunchTaken: stamp.lunchTaken == null ? null : !!stamp.lunchTaken,
  };
}

export function isExaminationDay(source) {
  return examinationOf(source) !== null;
}

/** A marked day running the two-tap presentation. */
export function isExaminationNoWaypoints(source) {
  const stamp = examinationOf(source);
  return !!stamp && stamp.waypoints === false;
}

/**
 * The End of Day answers as a declared-pauses object for
 * utils/endOfTour ({ breaksTaken, lunchTaken }), or null when
 * the day is unmarked or the questions were never answered.
 * Declared pauses replace anchor crediting on a two-tap day:
 * there are no anchor completions to read, so the carrier's
 * answers are the day's break/lunch accounting.
 */
export function declaredPausesOf(source) {
  const stamp = examinationOf(source);
  if (!stamp || stamp.breaksTaken == null || stamp.lunchTaken == null) return null;
  return { breaksTaken: stamp.breaksTaken, lunchTaken: stamp.lunchTaken };
}

/**
 * The same answers object built from loose values, for readers
 * holding the stamp's fields as separate primitives (a store
 * selector, say) rather than a log. Null when either answer is
 * missing — the questions are answered together or not at all.
 */
export function declaredPausesFromAnswers(breaksTaken, lunchTaken) {
  if (breaksTaken == null || lunchTaken == null) return null;
  return {
    breaksTaken: Math.max(0, Math.min(2, Math.round(Number(breaksTaken) || 0))),
    lunchTaken: !!lunchTaken,
  };
}

/**
 * The { dailyLog } patch half of an examination edit, in the
 * countMarkPatch shape: the inputs' log is never mutated, the
 * rest of the log rides through, and unmarking removes the
 * stamp whole so nothing about it keeps having an effect.
 * `waypoints` sets the prompt's answer; `pauses` writes the
 * End of Day answers onto the standing stamp.
 */
export function examinationPatch(inputs, { marked, waypoints, pauses } = {}) {
  const baseLog = (inputs && typeof inputs === 'object' ? logOf(inputs) : null) || {};
  if (marked === false) {
    const nextLog = { ...baseLog };
    delete nextLog.examinationDay;
    return { dailyLog: nextLog };
  }
  const current = examinationOf(baseLog);
  const next = current
    ? { ...current }
    : { waypoints: true, breaksTaken: null, lunchTaken: null };
  if (typeof waypoints === 'boolean') next.waypoints = waypoints;
  if (pauses && typeof pauses === 'object') {
    next.breaksTaken = pauses.breaksTaken == null ? null : cleanCount(pauses.breaksTaken, 2);
    next.lunchTaken = pauses.lunchTaken == null ? null : !!pauses.lunchTaken;
  }
  return { dailyLog: { ...baseLog, examinationDay: next } };
}

/* ---- The December gate count ---------------------------------- */

// The day's street minutes for the gate count: the same field
// spellings the model's own getStreetTime reads, first positive.
function gateStreetMinutes(day) {
  if (day.streetTimeNormalized != null && day.streetTimeNormalized > 0) return day.streetTimeNormalized;
  if (day.streetTime != null && day.streetTime > 0) return day.streetTime;
  if (day.street_time_normalized != null && day.street_time_normalized > 0) return day.street_time_normalized;
  if (day.street_time != null && day.street_time > 0) return day.street_time;
  if (day.streetHours != null && day.streetHours > 0) return day.streetHours * 60;
  if (day.routeTime != null && day.routeTime > 0) return day.routeTime;
  return 0;
}

/**
 * How many December examination days in a raw history would
 * have been clean December days for the model if the mark did
 * not take their street time out: marked, December, not a hand
 * day, not carrier-excluded, street time at or over the
 * model's 120-minute floor, and on or after the route's street
 * reset when the caller applies one. selectDecemberPool adds
 * this count to its gate test (and only its gate test): the
 * days count toward the December minimum while their street
 * times stay out of the fit.
 */
export function countDecemberExaminationDays(days, { streetResetDate = null } = {}) {
  let count = 0;
  for (const day of days || []) {
    if (!day || !day.date) continue;
    if (!isExaminationDay(day)) continue;
    if (!isDecemberDate(day.date)) continue;
    if (isManualDay(day)) continue;
    if (day.excludeFromAverages || day.exclude_from_averages) continue;
    if (isBeforeRouteChange(day.date, streetResetDate)) continue;
    if (gateStreetMinutes(day) < 120) continue;
    count += 1;
  }
  return count;
}

/* ---- The Stats pull-out ---------------------------------------- */

const toMins = (t) => {
  const s = String(t || '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(s)) return null;
  const [hh, mm] = s.split(':').map(Number);
  return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null;
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const captureClockOutOf = (day) =>
  day?.dailyLog?.morningPrediction?.clockOut || day?.daily_log?.morningPrediction?.clockOut || null;

/**
 * One examination day's pull-out figures. `adjustments` carries
 * the route-only corrections the caller reads off its own maps
 * (the same ones the Prediction Accuracy card applies):
 * recorded work off route comes out of the actual side, and
 * recorded casing another route comes out of both sides,
 * because the frozen morning number contained it. A day that
 * also carries the 1838-C mark grades the scoreboard's way
 * (routeOnlyAccuracy): the final counting figure comes out of
 * the actual side and the frozen figure out of the predicted
 * side. The grade is the day's own: actual route-only
 * clock-out against the frozen morning number.
 */
export function examinationDaySummary(day, adjustments = {}) {
  if (!day || !isExaminationDay(day)) return null;
  const stamp = examinationOf(day);
  const office = Math.round(num(day.officeTime ?? day.office_time));
  const street = Math.round(gateStreetMinutes(day));
  const pm = Math.round(num(day.pmOfficeTime ?? day.pm_office_time));
  const offRoute = Math.max(0, Math.round(num(adjustments.offRouteMinutes)));
  const casing = Math.max(0, Math.round(num(adjustments.casingMinutes)));
  const countingFinal = Math.max(0, Math.round(num(adjustments.finalCountingMinutes)));
  const countingFrozen = Math.max(0, Math.round(num(adjustments.frozenCountingMinutes ?? adjustments.finalCountingMinutes)));
  const predictedRaw = toMins(captureClockOutOf(day));
  const actualRaw = toMins(day.actualClockOut ?? day.actual_clock_out);
  const predicted = predictedRaw == null ? null : predictedRaw - casing - countingFrozen;
  const actual = actualRaw == null ? null : actualRaw - offRoute - casing - countingFinal;
  const pieces = volumeCountOf(day);
  const parcels = Math.round(num(day.parcels));
  const sprs = Math.round(num(day.sprs ?? day.spurs));
  return {
    date: day.date || null,
    waypoints: stamp.waypoints,
    officeMinutes: office,
    streetMinutes: street,
    pmOfficeMinutes: pm,
    totalMinutes: office + street + pm,
    morningNumberMinutes: predicted,
    backByMinutes: actual,
    overMinutes: predicted != null && actual != null ? actual - predicted : null,
    parcels,
    sprs,
    packages: parcels + sprs,
    dps: Math.round(num(day.dps)),
    letters: num(day.letters),
    flats: num(day.flats),
    pieces: pieces ? { letters: pieces.letters, flats: pieces.flats } : null,
    helpMinutes: Math.round(num(day.assistanceMinutes ?? day.assistance_minutes)),
    breaksTaken: stamp.breaksTaken,
    lunchTaken: stamp.lunchTaken,
  };
}

/** Every examination day in a history, newest first. */
export function examinationDaysFromHistory(history, adjustmentsByDate = {}) {
  return (history || [])
    .filter((d) => d && isExaminationDay(d))
    .map((d) => examinationDaySummary(d, adjustmentsByDate[d.date] || {}))
    .filter(Boolean)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// Volume closeness 0..1 per field, the findSimilarDays shape:
// 1 minus the gap over the larger of the two values.
function match01(a, b) {
  const x = num(a);
  const y = num(b);
  const denom = Math.max(Math.abs(x), Math.abs(y), 1);
  return 1 - (Math.abs(x - y) / denom);
}

function medianOf(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/**
 * The carrier's own typical day at mail like the examination
 * day's: the closest clean days by volume (DPS, flats, letters,
 * parcels, SPRs — the similar-day weights restated, the same
 * situation volumeCount's per-foot rates are in: this util
 * cannot import the services that hold them without a cycle),
 * their median street time and median actual clock-out. Clean
 * here means: not an examination day, not carrier-excluded, no
 * recorded help (help days' street is not the route's own
 * running), and a real street total. Null when there is
 * nothing to lay the day against.
 */
export function typicalDayForExamination(history, examDay) {
  if (!examDay || !examDay.date) return null;
  const weights = { dps: 0.30, flats: 0.20, letters: 0.15, parcels: 0.25, sprs: 0.10 };
  const scored = [];
  for (const day of history || []) {
    if (!day || !day.date || day.date === examDay.date) continue;
    if (isExaminationDay(day)) continue;
    if (day.excludeFromAverages || day.exclude_from_averages) continue;
    if (day.auxiliaryAssistance || day.auxiliary_assistance) continue;
    if (num(day.assistanceMinutes ?? day.assistance_minutes) > 0) continue;
    const street = gateStreetMinutes(day);
    if (street < 120) continue;
    const score =
      match01(day.dps, examDay.dps) * weights.dps +
      match01(day.flats, examDay.flats) * weights.flats +
      match01(day.letters, examDay.letters) * weights.letters +
      match01(day.parcels, examDay.parcels) * weights.parcels +
      match01(day.sprs ?? day.spurs, examDay.sprs) * weights.sprs;
    scored.push({ day, street, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 5);
  if (!top.length) return null;
  const clockOuts = top
    .map((t) => toMins(t.day.actualClockOut ?? t.day.actual_clock_out))
    .filter((v) => v != null);
  return {
    daysUsed: top.length,
    streetMinutes: medianOf(top.map((t) => t.street)),
    clockOutMinutes: clockOuts.length ? medianOf(clockOuts) : null,
  };
}
