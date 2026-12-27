/**
 * "My route changed": the pure rules behind the route-change
 * flow (checklist item 52, team proposal Dec 27, 2026).
 *
 * A route adjustment (territory taken off, territory added)
 * leaves the same route number carrying a different route. The
 * office side is mail, not geography: the volume formula, the
 * carrier's own casing pace, and the pay setup do not care
 * which streets the route covers, so they keep the route's
 * whole history. The street side is pure territory: the fitted
 * level, the December pool, the flag costs, and every street
 * average built on the old streets are wrong the morning
 * after, by roughly the size of what changed.
 *
 * The fix is one stamp: street_reset_date on the route record,
 * the first day on the changed route. Every STREET consumer
 * reads only days on or after the stamp; NO office consumer
 * reads it at all. The stamp is deliberately NOT
 * exclude_from_averages: the office pair selector keys off
 * that flag, and setting it on pre-change days would blind
 * the office side the flow exists to keep (the same trap the
 * orphan salvage build named, Dec 27, 2026). Old days are
 * archived in place, never deleted, and are labeled "before
 * the change" wherever Stats shows them.
 *
 * Null stamp means the route has never changed: every helper
 * here is then a no-op and behavior is exactly what it was
 * before this build.
 */

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * A stored stamp (or a dialog's date value) as a plain
 * YYYY-MM-DD day, or null. Accepts the date column's own shape
 * and an ISO timestamp carrying one; anything else is null,
 * never a guessed day.
 */
export function normalizeStreetResetDate(value) {
  if (value == null) return null;
  const m = String(value).match(DATE_KEY_RE);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/**
 * True when a day (YYYY-MM-DD) falls before the route change.
 * String comparison is exact for zero-padded day keys. A null
 * stamp, or a day with no readable date, is never "before".
 */
export function isBeforeRouteChange(dateStr, streetResetDate) {
  const stamp = normalizeStreetResetDate(streetResetDate);
  if (!stamp) return false;
  const m = String(dateStr || '').match(DATE_KEY_RE);
  if (!m) return false;
  return `${m[1]}-${m[2]}-${m[3]}` < stamp;
}

/**
 * The days a street consumer may read: the whole list when the
 * route has never changed (the same array back, untouched),
 * otherwise only days on or after the stamp.
 */
export function daysOnOrAfterRouteChange(days, streetResetDate) {
  const stamp = normalizeStreetResetDate(streetResetDate);
  if (!stamp) return days || [];
  return (days || []).filter((d) => !isBeforeRouteChange(d?.date, stamp));
}

/** "2026-12-20" in carrier words: "December 20, 2026". */
export function formatRouteChangeDate(value) {
  const stamp = normalizeStreetResetDate(value);
  if (!stamp) return '';
  const [y, m, d] = stamp.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

export const ROUTE_CHANGE_STOPS_ERROR =
  'Enter the new total stops, a whole number of 1 or more, or check "I have not counted my stops yet" below.';

export const ROUTE_CHANGE_DATE_ERROR =
  'Pick the first day on the changed route.';

/**
 * The stops answer, parsed the way the flow requires it: a
 * typed count must be a whole number of 1 or more (a route
 * with zero stops is a route with no count, which is the
 * not-counted answer instead, entered by its own checkbox).
 */
export function parseRouteChangeStops(text) {
  const raw = String(text ?? '').trim();
  if (!/^\d+$/.test(raw)) return { stops: null, error: ROUTE_CHANGE_STOPS_ERROR };
  const stops = Number(raw);
  if (!Number.isSafeInteger(stops) || stops < 1) {
    return { stops: null, error: ROUTE_CHANGE_STOPS_ERROR };
  }
  return { stops, error: null };
}

/**
 * The whole form, judged in one place so the dialog and any
 * future caller agree: a readable date, and either a valid
 * stop count or the honest not-counted answer (which clears
 * the count, so the cased boxholder falls back to the footage
 * path instead of pricing off the old territory's stops).
 * Returns { streetResetDate, stops, error } with error null
 * when the form may be saved.
 */
export function validateRouteChange({ dateStr, stopsText, notCounted } = {}) {
  const streetResetDate = normalizeStreetResetDate(dateStr);
  if (!streetResetDate) {
    return { streetResetDate: null, stops: null, error: ROUTE_CHANGE_DATE_ERROR };
  }
  if (notCounted) return { streetResetDate, stops: null, error: null };
  const parsed = parseRouteChangeStops(stopsText);
  if (parsed.error) return { streetResetDate, stops: null, error: parsed.error };
  return { streetResetDate, stops: parsed.stops, error: null };
}

export const ROUTE_CHANGE_INTRO_TEXT =
  'Territory came off your route, or was added to it. This restarts only your street learning, from the day the change took effect. Your office history, your pace, your day flags, and your pay setup stay exactly as they are, and your old days stay in your History, marked before the change.';

export const ROUTE_CHANGE_DATE_LABEL = 'First day on the changed route';

export const ROUTE_CHANGE_DATE_HELP =
  'Today is filled in. If the change took effect on a different day, pick that day instead. Street learning counts your days from this date on.';

export const ROUTE_CHANGE_STOPS_LABEL = 'Total stops on the changed route';

export const ROUTE_CHANGE_STOPS_HELP =
  'A cased boxholder is credited one piece per stop, so this count prices your boxholders from tomorrow morning. It has to be the count for the route you run now.';

export const ROUTE_CHANGE_NOT_COUNTED_LABEL = 'I have not counted my stops yet';

export const ROUTE_CHANGE_NOT_COUNTED_HELP =
  'Then the old count comes off the route, and a cased boxholder is figured from the feet you measure each day instead, the way routes with no stop count on file already work. Come back and add the count when you have it.';

export const ROUTE_CHANGE_EVALUATED_TEXT =
  'Your evaluated street time on file is from before the change. Your first day or two will lean on it until your new days take over. You can update it any time under Evaluation on this page.';

export function routeChangeExistingStampText(existingStamp) {
  const stamp = normalizeStreetResetDate(existingStamp);
  if (!stamp) return '';
  return `This route already has a change date: ${formatRouteChangeDate(stamp)}. Saving below moves street learning to the new date you pick.`;
}

export function routeChangeSavedText(savedStamp) {
  return `Saved. From ${formatRouteChangeDate(savedStamp)} on, your street number learns from the changed route only. Your office numbers did not move.`;
}
