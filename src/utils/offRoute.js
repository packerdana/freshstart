/**
 * Work off route (Dana, Dec 18 2026): 736 relay / helping another
 * route and 732 collections are NEVER this route's street time, for
 * anybody. The morning number is built from 722 + 721 + lunch + 744
 * only (predictionService / perRouteModelService know nothing about
 * 732/736), so recorded off-route minutes must also come out of any
 * clock-out accuracy score: going back out for a missed spur is not
 * the app missing its number.
 *
 * Saved route_history.street_time normally ALREADY excludes these
 * segments: starting off-route pauses the 721 timer and completion
 * sums 721 segments only. So nothing here subtracts off-route from
 * street_time — that would double-subtract. These helpers are for
 * wall-clock things that really do contain it: clock-out, waypoint
 * mark-to-mark segments.
 */

export const OFF_ROUTE_CODES = ['732', '736'];

/** Package pickup rows (build .71, Dana, Dec 28, 2026): a timed
 *  pickup's overlap comes out of the segment it fell inside at
 *  learning-derivation time, the same subtraction off-route gets,
 *  because twelve minutes loading a pickup is not twelve minutes
 *  of driving. The code stays OUT of OFF_ROUTE_CODES on purpose:
 *  that constant also drives street-time and accuracy exclusions,
 *  and pickup minutes are legitimate 721 street time that must
 *  stay in the day's street time, pay, and accuracy. Only the
 *  learning carve-out (carveOutByDate below) reads both sets. */
export const PICKUP_CODES = ['PKUP'];

/** Sane ended segments as merged [startMs, endMs] intervals, plus
 *  duration-only minutes for rows with no usable timestamps.
 *  Overlapping timers count once. A forgotten timer (>12 h) is not
 *  trusted as extra work. */
export function codeIntervals(rows = [], codes = OFF_ROUTE_CODES) {
  const intervals = [];
  let durationOnlyMinutes = 0;
  for (const r of rows || []) {
    if (!codes.includes(String(r?.code))) continue;
    const s = r.start_time ? new Date(r.start_time).getTime() : NaN;
    const e = r.end_time ? new Date(r.end_time).getTime() : NaN;
    if (Number.isFinite(s) && Number.isFinite(e) && e > s && e - s <= 12 * 3600000) {
      intervals.push([s, e]);
      continue;
    }
    if (r.end_time || !r.start_time) {
      const d = Number(r.duration_minutes);
      if (Number.isFinite(d) && d > 0 && d <= 720) durationOnlyMinutes += d;
    }
    // Still-running timer: not counted. Completion ends it first.
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([...iv]);
  }
  return { intervals: merged, durationOnlyMinutes };
}

export function offRouteIntervals(rows = []) {
  return codeIntervals(rows, OFF_ROUTE_CODES);
}

/** Pickup intervals only (build .71): the pickup rows' overlap,
 *  kept separate so nothing but the learning carve-out reads it. */
export function pickupIntervals(rows = []) {
  return codeIntervals(rows, PICKUP_CODES);
}

export function offRouteMinutes(rows = []) {
  const { intervals, durationOnlyMinutes } = offRouteIntervals(rows);
  const mins = intervals.reduce((sum, [s, e]) => sum + (e - s) / 60000, 0) + durationOnlyMinutes;
  return Math.round(mins);
}

/** { '2026-12-18': { minutes, intervals } } from operation_codes rows. */
export function offRouteByDate(rows = []) {
  const grouped = {};
  for (const r of rows || []) {
    if (!r?.date || !OFF_ROUTE_CODES.includes(String(r.code))) continue;
    (grouped[r.date] ||= []).push(r);
  }
  const out = {};
  for (const [date, dayRows] of Object.entries(grouped)) {
    const minutes = offRouteMinutes(dayRows);
    if (minutes > 0) out[date] = { minutes, intervals: offRouteIntervals(dayRows).intervals };
  }
  return out;
}

/**
 * The learning carve-out map (build .71): off-route AND pickup
 * intervals by date, merged, for waypointHistoryService's segment
 * derivation. A segment's learned duration loses its overlap with
 * either set, each minute counted once even where a pickup and an
 * off-route interval overlap. This map is for segment learning
 * ONLY: street time, pay, and accuracy keep reading offRouteByDate
 * and the saved street_time, which never contained off-route and
 * always contained pickup minutes.
 */
export function carveOutByDate(rows = []) {
  const CARVE_CODES = [...OFF_ROUTE_CODES, ...PICKUP_CODES];
  const grouped = {};
  for (const r of rows || []) {
    if (!r?.date || !CARVE_CODES.includes(String(r.code))) continue;
    (grouped[r.date] ||= []).push(r);
  }
  const out = {};
  for (const [date, dayRows] of Object.entries(grouped)) {
    const { intervals, durationOnlyMinutes } = codeIntervals(dayRows, CARVE_CODES);
    const minutes = Math.round(
      intervals.reduce((sum, [s, e]) => sum + (e - s) / 60000, 0) + durationOnlyMinutes
    );
    if (minutes > 0) out[date] = { minutes, intervals };
  }
  return out;
}

/** History day-detail label for one pickup row: the stretch the
 *  pickup fell on, from the neighbors captured automatically
 *  when the timer started. Build .75 (Dana): a pickup can be
 *  anywhere between two waypoints, so the label names both
 *  ends, "Package pickup between A and B", or "before B" when
 *  no stop had been completed yet; no next stop, no place line
 *  at all. Rows written before .75 carry no previous_stop_name
 *  key; they keep the .71 rendering their data supports
 *  ("Pickup at <next stop>") and are never rewritten. Names
 *  are trimmed the .70 way, so a stored trailing space never
 *  prints. Null when the row is not a pickup or no place was
 *  captured. */
export function pickupSegmentLabel(row) {
  if (!PICKUP_CODES.includes(String(row?.code))) return null;
  const md = metadataOf(row);
  const next = typeof md.stop_name === 'string' ? md.stop_name.trim() : '';
  if (!('previous_stop_name' in md)) {
    return next ? `Pickup at ${next}` : null;
  }
  if (!next) return null;
  const prev = typeof md.previous_stop_name === 'string' ? md.previous_stop_name.trim() : '';
  return prev
    ? `Package pickup between ${prev} and ${next}`
    : `Package pickup before ${next}`;
}

/**
 * Helping, shown as its own number (Dana, Dec 25, 2026). The day and
 * the week read two-sided: assistance RECEIVED on your route (the day
 * row's assistance_minutes, untouched by everything here) and
 * assistance GIVEN on other routes, which is exactly the recorded
 * 736/732 time above. These helpers only shape what is already
 * recorded; they never move a minute between the two sides, and 721
 * street time (including the Other timer, own route run out of
 * order, Dana's Dec 21, 2026 ruling) is never helping time.
 */

/** A row's metadata as an object (jsonb object, or a JSON string
 *  when a REST fallback handed it back unparsed). */
export function metadataOf(row) {
  const m = row?.metadata;
  if (!m) return {};
  if (typeof m === 'string') {
    try { const parsed = JSON.parse(m); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return typeof m === 'object' ? m : {};
}

/** The route this off-route session helped, as the carrier typed it
 *  at the relay start (WorkOffRouteModal saves it as
 *  metadata.helping_route), or null when it was left blank or the
 *  row is not off-route work at all. */
export function helpingRouteOf(row) {
  if (!OFF_ROUTE_CODES.includes(String(row?.code))) return null;
  const v = metadataOf(row).helping_route;
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  return s || null;
}

/** Display form of one helped route: the carrier's own words, with a
 *  leading "Route" left as typed instead of doubled up. */
function routeDisplay(route) {
  const s = String(route || '').trim();
  return /^route\b/i.test(s) ? s : `Route ${s}`;
}

/** Distinct routes helped across a set of off-route rows, in the
 *  order first helped, display-ready ("Route 26"). Blank entries
 *  contribute nothing: the time still counts, it just has no name. */
export function helpingRoutesOf(rows = []) {
  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    const v = helpingRouteOf(r);
    if (!v) continue;
    const display = routeDisplay(v);
    const key = display.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(display);
  }
  return out;
}

/** The End of Day line's route suffix: '' when no route was named,
 *  ' (Route 26)' for one, ' (Routes 26 and 31)' style for several. */
export function helpingSuffix(routes = []) {
  const list = (routes || []).filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return ` (${list[0]})`;
  const parts = list.map((r) => r.replace(/^route\s+/i, ''));
  return ` (Routes ${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]})`;
}

/** History day-detail label for one recorded segment. Relay work
 *  (736) is helping another route by definition: name the route when
 *  it was recorded, otherwise the segment reads "another route."
 *  Collections (732) names a route only if one was somehow recorded;
 *  a plain collections run gets no route label, it is not route help. */
export function helpingSegmentLabel(row) {
  const route = helpingRouteOf(row);
  if (route) return `Helping ${routeDisplay(route)}`;
  if (String(row?.code) === '736') return 'Helping another route';
  return null;
}

/** Minutes of off-route inside a wall-clock span (waypoint segment). */
export function offRouteOverlapMinutes(startMs, endMs, intervals = []) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  let total = 0;
  for (const [s, e] of intervals || []) {
    const overlap = Math.min(endMs, e) - Math.max(startMs, s);
    if (overlap > 0) total += overlap / 60000;
  }
  return total;
}
