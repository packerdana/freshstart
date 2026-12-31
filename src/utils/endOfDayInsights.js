/**
 * End of Day insights (Dana, Dec 17 2026) — pure math for three
 * separate, independently removable cards:
 *   1. whereTheDayWent      -> WhereTheDayWentCard
 *   2. predictionScoreboard -> MorningNumberScoreboardCard
 *   3. slowestStretch       -> SlowestStretchCard
 * Removing a card = delete its component + its one line in
 * EndOfDayReport; nothing here is shared state.
 *
 * Ground rules, same as the rest of RouteWise: information, not
 * judgment. No ranking against other carriers, no standard
 * scorekeeping, honest n, missing pieces labeled instead of filled.
 */

import { offRouteOverlapMinutes } from './offRoute.js';
import { countingMinutesOf } from './countMark.js';

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const pos = (v) => { const n = num(v); return n !== null && n > 0 ? n : null; };

/** "17:05" / "5:05 PM" -> minutes from midnight, else null. */
export function clockToMinutes(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getHours() * 60 + value.getMinutes();
  const s = String(value).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59) return null;
  if (m[3]) {
    const pm = m[3].toUpperCase() === 'PM';
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  return h > 23 ? null : h * 60 + min;
}

/** Signed actual-minus-predicted minutes, sane across midnight. */
export function clockMissMinutes(predicted, actual) {
  const p = clockToMinutes(predicted);
  const a = clockToMinutes(actual);
  if (p === null || a === null) return null;
  let d = a - p;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return d;
}

/** Accuracy with recorded work off route taken out (Dana, Dec 18
 *  2026: morning 4:50, clocked out 5:37, but he went back out for a
 *  missed spur under helping another route). The morning number
 *  never contained 732/736, so the score is clock-out minus those
 *  recorded minutes. Honest label: that is the route-only clock-out,
 *  not a claimed "route done at" time (PM office may sit either side
 *  of the extra). */
export function routeOnlyAccuracy(predicted, actual, extraMinutes = 0, casingMinutes = 0, counting = null) {
  const rawMiss = clockMissMinutes(predicted, actual);
  if (rawMiss === null) return null;
  const extra = Math.max(0, Math.round(Number(extraMinutes) || 0));
  const casing = Math.max(0, Math.round(Number(casingMinutes) || 0));
  // Counting mail on an 1838-C day (build .117, item 134) sits
  // on both sides too, but the two sides can hold DIFFERENT
  // figures: the frozen morning number contains the minutes as
  // entered by the freeze (the pass-through put them there),
  // the actual day contains the final figure, and a carrier who
  // corrected the count after leaving has a frozen figure that
  // is not the final one. `counting` is { frozen, final }; a
  // bare number means the same figure on both sides, the common
  // case. The miss takes the final figure out of the actual
  // side and the frozen figure out of the predicted side, so
  // both sides grade on the casing-only basis either way; the
  // route-only clock-out takes the final figure out.
  const countingFinal = counting == null ? 0
    : Math.max(0, Math.round(Number(typeof counting === 'object' ? counting.final : counting) || 0));
  const countingFrozen = counting == null ? 0
    : Math.max(0, Math.round(Number(typeof counting === 'object' ? (counting.frozen ?? counting.final) : counting) || 0));
  const actualMins = clockToMinutes(actual);
  return {
    rawMiss, extraMinutes: extra, casingMinutes: casing,
    countingMinutes: countingFinal, frozenCountingMinutes: countingFrozen,
    // Casing (build .111) sits on BOTH sides: the morning number
    // contains the recorded casing minutes (they advanced it,
    // predictionService options.casingMinutes) and the actual
    // day contains them, so they cancel in the miss itself; the
    // route-only clock-out still takes them out, so the time
    // shown is when the carrier would have finished on his own
    // route alone. Dana's worked example (Dec 30, 2026): number
    // 4:30, casing 55, back 4:45, own route on pace: miss reads
    // on time once the off-route extra is out, never 15 late
    // for the casing.
    miss: rawMiss - extra - countingFinal + countingFrozen,
    routeOnlyClockOutMinutes: actualMins === null ? null : ((actualMins - extra - casing - countingFinal) % 1440 + 1440) % 1440,
  };
}

/**
 * 1) WHERE THE DAY WENT.
 *
 * Pieces are actual minus predicted durations:
 *  - office: actual 722 - predicted (formula) office
 *  - load:   actual load - history-estimated load, only when both
 *            were really recorded. Load lives INSIDE 721, and
 *            predicted street already contains a typical load, so
 *            when load is shown the street piece is the street miss
 *            AFTER load — never both counted whole.
 *  - street: actual 721 - predicted street (point model), minus
 *            the load piece when that was split out
 *  - PM:     actual 744 - typical 744 the prediction used
 * The pieces sum to `piecesTotal`. The clock-out miss can differ
 * (safe late-leaning margin in the headline, a start time that
 * moved, live updates, work off route, unlogged gaps), so that gap
 * is shown as its own remainder line. Pieces + remainder = the
 * clock-out miss exactly; nothing is forced to reconcile.
 */
export function whereTheDayWent(input = {}) {
  const pieces = [];
  const missing = [];

  const aOffice = pos(input.actualOfficeMinutes);
  const pOffice = pos(input.predictedOfficeMinutes);
  if (aOffice !== null && pOffice !== null) {
    pieces.push({ key: 'office', label: 'Office (722)', minutes: Math.round(aOffice - pOffice), actual: Math.round(aOffice), predicted: Math.round(pOffice) });
  } else missing.push('office');

  const aLoad = pos(input.actualLoadMinutes);
  const eLoad = pos(input.estimatedLoadMinutes);
  const loadMinutes = aLoad !== null && eLoad !== null ? Math.round(aLoad - eLoad) : null;
  if (loadMinutes !== null) {
    pieces.push({ key: 'load', label: 'Load truck', minutes: loadMinutes, actual: Math.round(aLoad), predicted: Math.round(eLoad) });
  } else missing.push('load');

  const aStreet = pos(input.actualStreetMinutes);
  const pStreet = pos(input.predictedStreetMinutes);
  if (aStreet !== null && pStreet !== null) {
    const whole = Math.round(aStreet - pStreet);
    pieces.push({
      key: 'street',
      label: loadMinutes !== null ? 'Street, after load (721)' : 'Street (721, load inside)',
      minutes: loadMinutes !== null ? whole - loadMinutes : whole,
      actual: Math.round(aStreet), predicted: Math.round(pStreet),
    });
  } else missing.push('street');

  const aPm = num(input.actualPmOfficeMinutes);
  const pPm = pos(input.predictedPmOfficeMinutes);
  if (aPm !== null && aPm > 0 && pPm !== null) {
    pieces.push({ key: 'pm', label: 'PM office (744)', minutes: Math.round(aPm - pPm), actual: Math.round(aPm), predicted: Math.round(pPm) });
  } else missing.push('pm office');

  if (!pieces.length) return null;
  const piecesTotal = pieces.reduce((s, p) => s + p.minutes, 0);
  // Pieces are 722/721/744 only, so the clock miss they reconcile to
  // is route-only too; recorded extra is its own line, not "everything else".
  const acc = routeOnlyAccuracy(input.predictedClockOut, input.actualClockOut, input.offRouteMinutes, input.casingMinutes, input.counting ?? null);
  const clockMiss = acc ? acc.miss : null;
  return {
    pieces, missing, piecesTotal, clockMiss,
    rawClockMiss: acc ? acc.rawMiss : null, offRouteMinutes: acc ? acc.extraMinutes : 0,
    casingMinutes: acc ? acc.casingMinutes : 0,
    countingMinutes: acc ? acc.countingMinutes : 0,
    remainder: clockMiss === null ? null : clockMiss - piecesTotal,
  };
}

const hasAssistance = (d) => !!(d?.auxiliaryAssistance ?? d?.auxiliary_assistance) || (num(d?.assistanceMinutes ?? d?.assistance_minutes) || 0) > 0;

/**
 * 2) MORNING NUMBER SCOREBOARD — with the honesty problem named.
 *
 * What route_history.predicted_clock_out actually is (verified in
 * TodayScreen, Dec 17 2026): `prediction` recomputes on every input
 * and waypoint change all day — actual office, actual load, breaks
 * and the live waypoint chain all move it — and completion saves
 * whatever it last said. That is the LAST LIVE estimate, not the
 * morning number, and scoring it flatters the app.
 *
 * Going forward TodayScreen snapshots dailyLog.morningPrediction
 * (last prediction before the route starts, then frozen). This
 * function keeps the two pools apart and never blends them:
 *  - morning: real snapshots only
 *  - lastLive: older stored predicted_clock_out, labeled as such
 * Miss = actual - predicted (+ = day ran later than the number).
 * Assistance and excluded days out, same as the 3996 card.
 */
export function predictionScoreboard(history = [], { todayDate = null, limit = 10, offRouteByDate = {}, casingByDate = {} } = {}) {
  const days = (history || [])
    .filter((d) => d?.date && d.date !== todayDate && !d.excludeFromAverages && !d.exclude_from_averages && !hasAssistance(d))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const pool = (pick) => {
    const rows = [];
    for (const d of days) {
      const predicted = pick(d);
      // Counting minutes (build .117, item 134) ride the day's
      // own record, not a caller map: the final figure is the
      // day's countMark stamp, the frozen figure is what the
      // morning capture recorded in its inputs. Both come out
      // of the day's grade, each from its own side.
      const acc = routeOnlyAccuracy(predicted, d.actualClockOut ?? d.actual_clock_out,
        offRouteByDate?.[d.date]?.minutes ?? offRouteByDate?.[d.date] ?? 0,
        casingByDate?.[d.date]?.helpMinutes ?? casingByDate?.[d.date]?.minutes ?? casingByDate?.[d.date] ?? 0,
        {
          frozen: (d.dailyLog?.morningPrediction?.inputs?.countingMinutes
            ?? d.daily_log?.morningPrediction?.inputs?.countingMinutes) || 0,
          final: countingMinutesOf(d),
        });
      if (!acc || Math.abs(acc.miss) > 600) continue;
      rows.push({ date: d.date, predicted, actual: d.actualClockOut ?? d.actual_clock_out, miss: acc.miss, offRouteMinutes: acc.extraMinutes, casingMinutes: acc.casingMinutes, countingMinutes: acc.countingMinutes });
      if (rows.length >= limit) break;
    }
    if (!rows.length) return null;
    return {
      rows, n: rows.length,
      within15: rows.filter((r) => Math.abs(r.miss) <= 15).length,
      avgMiss: Math.round(rows.reduce((s, r) => s + r.miss, 0) / rows.length),
    };
  };

  return {
    morning: pool((d) => d.dailyLog?.morningPrediction?.clockOut || d.daily_log?.morningPrediction?.clockOut || null),
    lastLive: pool((d) => (d.dailyLog?.morningPrediction?.clockOut ? null : d.predictedClockOut ?? d.predicted_clock_out)),
  };
}

export function breakOverlapMinutes(startMs, endMs, breakEvents = []) {
  let total = 0;
  for (const ev of breakEvents || []) {
    const s = Number(ev?.startTime); const e = Number(ev?.endTime);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const overlap = Math.min(endMs, e) - Math.max(startMs, s);
    if (overlap > 0) total += overlap / 60000;
  }
  return total;
}

/**
 * 3) SLOWEST STRETCH.
 *
 * Today's completed waypoint segments against this route's own
 * usual for the same stretch (average duration from the previous
 * stop, same segment definition as waypointHistoryService; the
 * caller supplies the pool and labels it). A stretch only counts
 * when today's previous stop is the stop before it in sequence —
 * a skipped mark makes a double-length segment, not a slow one.
 * Segments with a recorded break/lunch inside are left out and
 * counted, same as live pace. Usual needs n>=3. Returns the
 * furthest-over stretch; if nothing ran over, says so plainly.
 *
 * todayMarks: [{name, sequence, timeMs}] completed, any order
 * historyDays: [{date, waypoint_timings:[{name,sequence,durationFromPrevious}]}]
 */
export function slowestStretch(todayMarks = [], historyDays = [], breakEvents = [], { todayDate = null, offRouteIntervals = [] } = {}) {
  const marks = (todayMarks || [])
    .filter((m) => m?.name && Number.isFinite(m.timeMs))
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
  if (marks.length < 2) return null;

  const usual = new Map();
  for (const day of historyDays || []) {
    if (!day || day.date === todayDate) continue;
    const timings = [...(day.waypoint_timings || [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));
    timings.forEach((t, i) => {
      if (i === 0 || !t?.name || !Number.isFinite(t.durationFromPrevious) || t.durationFromPrevious <= 0) return;
      // Same strictness as today: only a segment whose previous
      // marked stop is the sequence before it.
      if (t.sequence != null && timings[i - 1].sequence != null && t.sequence - timings[i - 1].sequence !== 1) return;
      if (!usual.has(t.name)) usual.set(t.name, []);
      usual.get(t.name).push(t.durationFromPrevious);
    });
  }

  const segments = [];
  let droppedForBreaks = 0;
  let skippedMarks = 0;
  for (let i = 1; i < marks.length; i += 1) {
    const prev = marks[i - 1]; const cur = marks[i];
    if (cur.sequence != null && prev.sequence != null && cur.sequence - prev.sequence !== 1) { skippedMarks += 1; continue; }
    // Helping another route between two marks is not a slow stretch.
    const actual = Math.round((cur.timeMs - prev.timeMs) / 60000
      - offRouteOverlapMinutes(prev.timeMs, cur.timeMs, offRouteIntervals));
    if (actual <= 0 || actual > 300) continue;
    if (breakOverlapMinutes(prev.timeMs, cur.timeMs, breakEvents) > 2) { droppedForBreaks += 1; continue; }
    const samples = usual.get(cur.name) || [];
    if (samples.length < 3) continue;
    const usualMinutes = Math.round(samples.reduce((s, v) => s + v, 0) / samples.length);
    segments.push({ from: prev.name, to: cur.name, actual, usual: usualMinutes, over: actual - usualMinutes, n: samples.length });
  }
  if (!segments.length) return { segments: [], droppedForBreaks, skippedMarks, slowest: null };
  segments.sort((a, b) => b.over - a.over);
  return { segments, droppedForBreaks, skippedMarks, slowest: segments[0] };
}
