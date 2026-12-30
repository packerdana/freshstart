/**
 * Casing another route: the office-side "Double cased" timer
 * (build .111, checklist item 129; designed and ruled by Dana on
 * the Dec 30, 2026 call, every open question answered).
 *
 * One simple live timer for ANY work done on a route that is not
 * the carrier's own (casing, pull-down, anything at that route;
 * no sub-types). It lives on the Office screen, starts from a
 * "Double cased" checkbox, and can start cold, before the
 * carrier's own day exists. The minutes are recorded as
 * operation-code rows under the letter code 'DCAS' (the PKUP
 * precedent for an invented code), never under 732/736: those are
 * street-side help, this is office-side help, and the two are
 * graded differently.
 *
 * The ruled treatment, which every helper here serves:
 *  - The minutes are NOT the carrier's office time and teach his
 *    own route's office model nothing: they are carved out of
 *    the derived morning office time (route start to first 721)
 *    in every surface that derives it.
 *  - Leave-office and finish predictions advance by the full
 *    block minutes while the day is live (the .106 recorded-
 *    pause pass-through treatment, applied in predictionService
 *    as options.casingMinutes).
 *  - The nightly grade takes the actual block minutes out:
 *    the frozen morning number contains them (the freeze happens
 *    at Leave, after casing ended, so it holds the actual
 *    minutes) and the actual day contains them, so the grade
 *    removes them from both sides and the carrier is graded
 *    only on his own route's work. Dana's worked example:
 *    quoted 4:30 with 40 min of casing estimated, casing
 *    actually took 55, own route on pace, back at 4:45: the
 *    grade reads on time, not 15 late.
 *  - The minutes ARE paid time throughout, and in the Stats pay
 *    split they sit inside "Helping other routes".
 *  - They NEVER write into the other route's office history or
 *    model: a help block's row stays on the helper's day route.
 *  - Q3 fold: if the carrier ends up starting the cased route as
 *    his day, the block folds into THAT route's office time for
 *    the day (it was his own office time on it all along). The
 *    fold is marked on the row (metadata.folded_into_office) at
 *    the Start Route attach, and the carve math below honors it.
 *
 * Rows: { code: 'DCAS', route_id, date, start_time, end_time,
 * duration_minutes, metadata: { casing_route, casing_route_id,
 * folded_into_office, auto_ended, auto_end_reason } }.
 */

import { metadataOf } from './offRoute.js';

export const CASING_CODE = 'DCAS';
export const CASING_CODE_NAME = 'Cased Another Route';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function isCasingRow(row) {
  return String(row?.code || '') === CASING_CODE;
}

/** The route named on a casing row, as the carrier picked or
 *  typed it (metadata.casing_route), or null when unnamed. */
export function casingRouteOf(row) {
  if (!isCasingRow(row)) return null;
  const v = metadataOf(row).casing_route;
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  return s || null;
}

/** Display form of a named route: the carrier's own words, with a
 *  leading "Route" left as typed instead of doubled up (same
 *  rule as the off-route helpers). */
export function casingRouteDisplay(route) {
  const s = String(route || '').trim();
  if (!s) return 'another route';
  return /^route\b/i.test(s) ? s : `Route ${s}`;
}

/** True when the Start Route attach folded this block into the
 *  day's own office time (the carrier started the cased route
 *  as his day). */
export function isFoldedCasing(row) {
  return isCasingRow(row) && metadataOf(row).folded_into_office === true;
}

/** True when a closure was stamped by the app rather than the
 *  carrier's End casing tap (the Start Route backstop, item 129
 *  ruling 6, stamped the way .110 stamps its backstops). */
export function casingAutoEnd(row) {
  const m = metadataOf(row);
  if (m.auto_ended !== true) return null;
  return { reason: typeof m.auto_end_reason === 'string' ? m.auto_end_reason : null };
}

function intervalOf(row, nowMs) {
  const start = row?.start_time ? new Date(row.start_time).getTime() : NaN;
  if (!Number.isFinite(start)) return null;
  const end = row?.end_time
    ? new Date(row.end_time).getTime()
    : (Number.isFinite(nowMs) ? nowMs : Date.now());
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

/** One block's minutes: the recorded duration for an ended row
 *  (falling back to its span), elapsed whole minutes for one
 *  still running. */
export function casingRowMinutes(row, nowMs = Date.now()) {
  if (!isCasingRow(row)) return 0;
  if (row.end_time) {
    const d = num(row.duration_minutes);
    if (d !== null) return Math.max(0, Math.round(d));
    const iv = intervalOf(row, nowMs);
    return iv ? Math.max(0, Math.round((iv.end - iv.start) / 60000)) : 0;
  }
  const iv = intervalOf(row, nowMs);
  return iv ? Math.max(0, Math.floor((iv.end - iv.start) / 60000)) : 0;
}

/** One block, display-ready: the End of Day line's shape is
 *  "Cased Route 24: 40 min" (Dana's words, item 129 ruling 7). */
export function casingBlockOf(row, nowMs = Date.now()) {
  const auto = casingAutoEnd(row);
  return {
    id: row?.id ?? null,
    route: casingRouteDisplay(casingRouteOf(row)),
    namedRoute: casingRouteOf(row),
    minutes: casingRowMinutes(row, nowMs),
    folded: isFoldedCasing(row),
    open: !row?.end_time,
    autoEnded: !!auto,
    autoEndReason: auto?.reason ?? null,
    startTime: row?.start_time ?? null,
    endTime: row?.end_time ?? null,
  };
}

export function casingLineForBlock(block) {
  return `Cased ${block.route}: ${block.minutes} min`;
}

/**
 * Casing rows grouped by local date:
 *   { 'YYYY-MM-DD': { minutes, helpMinutes, foldedMinutes, blocks } }
 * minutes counts every block; helpMinutes only the blocks that
 * stayed help (not folded into the carrier's own day); the two
 * add to minutes. Mirrors offRouteByDate's shape so the grading
 * and pay surfaces can treat the maps alike.
 */
export function casingByDate(rows = [], nowMs = Date.now()) {
  const out = {};
  for (const row of rows || []) {
    if (!isCasingRow(row)) continue;
    const date = row?.date || (row?.start_time ? String(row.start_time).slice(0, 10) : null);
    if (!date) continue;
    const block = casingBlockOf(row, nowMs);
    const entry = out[date] || (out[date] = { minutes: 0, helpMinutes: 0, foldedMinutes: 0, blocks: [] });
    entry.minutes += block.minutes;
    if (block.folded) entry.foldedMinutes += block.minutes;
    else entry.helpMinutes += block.minutes;
    entry.blocks.push(block);
  }
  for (const entry of Object.values(out)) {
    entry.blocks.sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));
  }
  return out;
}

/** Total minutes of casing rows (all blocks). */
export function casingMinutes(rows = [], nowMs = Date.now()) {
  return (rows || []).reduce((sum, r) => sum + casingRowMinutes(r, nowMs), 0);
}

/** Minutes of blocks that stayed help (not folded). This is the
 *  prediction pass-through term and the grade exclusion. */
export function casingHelpMinutes(rows = [], nowMs = Date.now()) {
  return (rows || []).reduce(
    (sum, r) => sum + (isFoldedCasing(r) ? 0 : casingRowMinutes(r, nowMs)),
    0,
  );
}

/**
 * Minutes of HELP blocks overlapping a wall-clock span. The
 * morning office derivation is the span from the configured
 * route start to the first 721 start; the part of a casing block
 * inside that span is what the raw derivation swallowed and what
 * must come back out. A block entirely before the span (a cold
 * start before the carrier's day began) contributes 0.
 */
export function casingOverlapMinutes(rows = [], spanStartMs, spanEndMs, nowMs = Date.now()) {
  if (!Number.isFinite(spanStartMs) || !Number.isFinite(spanEndMs) || spanEndMs <= spanStartMs) return 0;
  let totalMs = 0;
  for (const row of rows || []) {
    if (!isCasingRow(row) || isFoldedCasing(row)) continue;
    const iv = intervalOf(row, nowMs);
    if (!iv) continue;
    const overlap = Math.min(spanEndMs, iv.end) - Math.max(spanStartMs, iv.start);
    if (overlap > 0) totalMs += overlap;
  }
  return Math.round(totalMs / 60000);
}

/**
 * Minutes of FOLDED blocks that fall OUTSIDE the morning span.
 * A folded block is the carrier's own office time, but the part
 * before the configured start (he came in early and cased the
 * route he then carried) sits outside the route-start-to-721
 * derivation, so it is added back; the part inside the span is
 * already in the derivation and adds nothing.
 */
export function casingFoldedExtraMinutes(rows = [], spanStartMs, spanEndMs, nowMs = Date.now()) {
  if (!Number.isFinite(spanStartMs) || !Number.isFinite(spanEndMs)) return 0;
  let extraMs = 0;
  for (const row of rows || []) {
    if (!isFoldedCasing(row)) continue;
    const iv = intervalOf(row, nowMs);
    if (!iv) continue;
    const total = iv.end - iv.start;
    const inside = Math.max(0, Math.min(spanEndMs, iv.end) - Math.max(spanStartMs, iv.start));
    extraMs += Math.max(0, total - inside);
  }
  return Math.round(extraMs / 60000);
}

/**
 * The office-time carve, one number: what to subtract from a
 * derived morning office figure so it holds only the carrier's
 * own-route office work. Help overlap comes out; a folded
 * block's out-of-span part goes back in (so the result can be
 * LARGER than the raw derivation when he cased his own day
 * route before his start time). Never below zero once applied.
 */
export function casingOfficeAdjustment(rows = [], spanStartMs, spanEndMs, nowMs = Date.now()) {
  return casingOverlapMinutes(rows, spanStartMs, spanEndMs, nowMs)
    - casingFoldedExtraMinutes(rows, spanStartMs, spanEndMs, nowMs);
}

export function carveOfficeMinutes(derivedMinutes, rows = [], spanStartMs, spanEndMs, nowMs = Date.now()) {
  const derived = Math.max(0, Math.round(Number(derivedMinutes) || 0));
  return Math.max(0, derived - casingOfficeAdjustment(rows, spanStartMs, spanEndMs, nowMs));
}

/**
 * Route-match key for the Q3 fold decision: 'C025', '025',
 * 'Route 25', and '25' all name the same route. Strips the
 * carrier's decorations down to the number, with a leading C
 * (city route prefix) treated as decoration too.
 */
export function casingRouteKey(value) {
  const s = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const noRoute = s.replace(/^ROUTE/, '');
  const noC = noRoute.replace(/^C/, '');
  return noC.replace(/^0+/, '') || noC;
}

/** True when a casing row names the route that was started:
 *  by the picked route id when one was recorded, else by the
 *  typed number against the started route's number. */
export function casingRowMatchesRoute(row, { routeId = null, routeNumber = null } = {}) {
  if (!isCasingRow(row)) return false;
  const meta = metadataOf(row);
  if (routeId && meta.casing_route_id && String(meta.casing_route_id) === String(routeId)) return true;
  const named = casingRouteOf(row);
  if (named && routeNumber) return casingRouteKey(named) === casingRouteKey(routeNumber);
  return false;
}

/**
 * The pay-side merge: a NEW off-route-style map whose per-date
 * minutes include the casing HELP minutes, for the surfaces
 * that treat recorded helping minutes as paid time and as part
 * of the whole worked day (the Stats workweek split, the
 * per-route panel's pay paths, the lunch-floor gross). The
 * grading surfaces must NOT use this map: their predictions
 * already contain the casing minutes, and subtracting them a
 * second time would charge the grade twice. Folded minutes are
 * the carrier's own office time (already inside the stored
 * office figure), so only helpMinutes merge.
 */
export function mergeCasingIntoOffRouteMap(offRouteMap = {}, casingMap = {}) {
  const merged = {};
  for (const [date, entry] of Object.entries(offRouteMap || {})) {
    merged[date] = { ...(entry || {}), minutes: entry?.minutes || 0, intervals: entry?.intervals || [] };
  }
  for (const [date, entry] of Object.entries(casingMap || {})) {
    const help = entry?.helpMinutes || 0;
    if (!help) continue;
    if (merged[date]) merged[date] = { ...merged[date], minutes: (merged[date].minutes || 0) + help };
    else merged[date] = { minutes: help, intervals: [] };
  }
  return merged;
}
