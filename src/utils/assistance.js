/**
 * assistance — help-adjusted street time (Dana, Dec 17, 2026).
 *
 * The route demanded the work whether the carrier or a helper delivered
 * it, so a help day belongs in the prediction model and in street
 * averages instead of being thrown out. Throwing help days out cut off
 * the heaviest end of the history — exactly the days the morning number
 * matters most.
 *
 * Factor: a FIXED pooled 1.15x, not fitted per route. The Dec 17, 2026
 * analysis of Dana's own history found each logged assistance minute
 * removed about 1.16 minutes of recorded street time (the helper's
 * clock time understates the work taken: no travel to the split, no
 * overlap, parcels pulled off the whole route). Adding minutes back
 * 1:1 tested worse than dropping help days (December MAE 15.7 vs 13.6);
 * the fitted factor tested best (12.2). A per-route fitted factor would
 * be noise on routes with a handful of help days, so every route uses
 * the same pooled 1.15 until there is data to say otherwise.
 *
 * Rules, the same everywhere this is used:
 *  - Excluded days stay out, always.
 *  - Assistance box checked but minutes blank/0 = a help day with an
 *    unknown amount. It is OUT of the model and averages. (The old
 *    model only checked minutes > 0, so a checked-but-blank short day
 *    stayed in and dragged the number down — that hole is closed here.)
 *  - Sanity gate on the ADJUSTED day: it must land in a generous band
 *    around this route's own normal day (0.55x to 1.75x the median
 *    non-help street time, when there are at least 8 such days) and
 *    inside absolute 120-840 minutes. A typo'd assistance entry (300
 *    minutes on a day that was already full, an extra zero) produces a
 *    day no route ever ran; that day is dropped, not averaged in. The
 *    band is deliberately wide: a genuine brutal December day is about
 *    1.4x the year median, well inside it.
 *  - Raw worked time is never touched here. Workweek hours, overtime,
 *    the 3996 paid-hours card and History day cards stay raw — this
 *    adjustment is only for what the ROUTE demands.
 *  - Waypoint segments never use help days at all (stops were skipped,
 *    so segment times are not the route's times). Callers there pass
 *    includeAssistance: false.
 */

import { isSidewaysDay } from './sideways.js';
import { isSplitDay } from './splitDay.js';
import { isExaminationDay } from './examinationDay.js';

export const ASSISTANCE_FACTOR = 1.15;

// Matches the broken-row floor used across the app (a "day" under 120
// street minutes is a partial entry), and the 14-hour peak ceiling.
export const MIN_STREET_MINUTES = 120;
export const MAX_ADJUSTED_STREET_MINUTES = 840;
// A carrier who gave away most of the route can honestly record a short
// own street time; below this it is a broken entry, not a short day.
const MIN_OWN_STREET_ON_HELP_DAY = 60;
const MIN_REFERENCE_DAYS = 8;
export const SANITY_BAND = [0.55, 1.75];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function assistanceMinutesOf(day) {
  return Math.max(0, num(day?.assistanceMinutes ?? day?.assistance_minutes));
}

export function isAssistanceDay(day) {
  return !!(day?.auxiliaryAssistance ?? day?.auxiliary_assistance)
    || assistanceMinutesOf(day) > 0;
}

export function isExcludedDay(day) {
  return !!(day?.excludeFromAverages ?? day?.exclude_from_averages);
}

/**
 * Raw street minutes, never streetTimeNormalized: nothing in the save
 * path computes a normalized value today, but if an old row carries one
 * it must not get assistance added on top of an already-adjusted time.
 */
export function rawStreetMinutes(day) {
  const direct = num(day?.streetTime ?? day?.street_time);
  if (direct > 0) return direct;
  if (num(day?.streetHours) > 0) return num(day.streetHours) * 60;
  if (num(day?.routeTime) > 0) return num(day.routeTime);
  // Last resort only when no raw value exists at all.
  return num(day?.streetTimeNormalized ?? day?.street_time_normalized);
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Help-adjusted street minutes for a whole history, aligned with the
 * input array: a number for a usable day, null for a day that must not
 * enter a model or an average (excluded, blank-minutes help, broken
 * row, or an adjusted day outside the sanity gate).
 *
 * The gate's reference median comes from the WHOLE history passed in,
 * so callers should pass all of the route's days and subset afterward,
 * never call this on a single month.
 *
 * @param {Array} days
 * @param {object} [opts]
 * @param {(day)=>number} [opts.getRawStreet]  raw street getter
 *        (History days keep 721 in codes, not street_time)
 * @param {boolean} [opts.includeAssistance]  false = help days out
 *        entirely (waypoint segments)
 */
export function helpAdjustedStreetMinutes(days, opts = {}) {
  const getRaw = opts.getRawStreet || rawStreetMinutes;
  const includeAssistance = opts.includeAssistance !== false;
  const list = days || [];

  const reference = list
    .filter((d) => d && !isExcludedDay(d) && !isAssistanceDay(d) && !isSidewaysDay(d) && !isSplitDay(d) && !isExaminationDay(d))
    .map((d) => getRaw(d))
    .filter((st) => st >= MIN_STREET_MINUTES && st <= MAX_ADJUSTED_STREET_MINUTES);
  const med = reference.length >= MIN_REFERENCE_DAYS ? median(reference) : null;

  return list.map((day) => {
    if (!day || isExcludedDay(day)) return null;
    // Sideways days (utils/sideways.js): the route did not run in
    // order, so the street total is not the route's normal day. Out
    // of the model and the averages, like an excluded day; the day
    // itself still counts for pay and history, which never read this.
    if (isSidewaysDay(day)) return null;
    // Split days (utils/splitDay.js): street ran in two pieces with
    // office work in the middle, so the street total is not the
    // route's normal day either. Out of the street model the same
    // way; the day still counts for pay, history, and office
    // learning, which never read this.
    if (isSplitDay(day)) return null;
    // Examination days (build .118, item 132): a 3999 day ran
    // under an examiner, so its street time is the watched day,
    // not the route's normal day — and the flag comes maybe once
    // a year, far under the fit's MIN_FLAG_DAYS, so the model
    // could never learn its cost back out. Out of street
    // learning entirely; the day still counts for pay, history,
    // office learning, and its own grade, which never read this.
    if (isExaminationDay(day)) return null;
    const raw = getRaw(day);

    if (!isAssistanceDay(day)) {
      return raw >= MIN_STREET_MINUTES ? raw : null;
    }
    if (!includeAssistance) return null;

    const help = assistanceMinutesOf(day);
    if (help <= 0) return null; // checked but blank: amount unknown, day out
    if (raw < MIN_OWN_STREET_ON_HELP_DAY) return null;

    const adjusted = raw + ASSISTANCE_FACTOR * help;
    if (adjusted < MIN_STREET_MINUTES || adjusted > MAX_ADJUSTED_STREET_MINUTES) return null;
    if (med && (adjusted < SANITY_BAND[0] * med || adjusted > SANITY_BAND[1] * med)) return null;
    return adjusted;
  });
}

/**
 * Copies of the usable days with street time replaced by the
 * help-adjusted value, for prediction paths that read street time off
 * the day object (the thin-route fallbacks). Assistance flags are
 * cleared on the COPY so a downstream "drop help days" filter does not
 * throw away a day that has already been adjusted; the stored history
 * is never modified. `_helpAdjusted` says what happened.
 */
export function withHelpAdjustedStreet(days, opts = {}) {
  const adjusted = helpAdjustedStreetMinutes(days, opts);
  return (days || [])
    .map((day, i) => {
      if (adjusted[i] == null) return null;
      return {
        ...day,
        streetTime: adjusted[i],
        street_time: adjusted[i],
        streetTimeNormalized: adjusted[i],
        street_time_normalized: adjusted[i],
        auxiliaryAssistance: false,
        auxiliary_assistance: false,
        assistanceMinutes: 0,
        assistance_minutes: 0,
        _helpAdjusted: isAssistanceDay(day),
      };
    })
    .filter(Boolean);
}

/** Mean of the usable values, or 0 when there are none. */
export function meanOfUsable(values) {
  const usable = (values || []).filter((v) => v != null && Number.isFinite(v));
  return usable.length ? usable.reduce((s, v) => s + v, 0) / usable.length : 0;
}
