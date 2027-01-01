/**
 * The End Tour notes summary (build .74, Dana, Dec 28, 2026).
 *
 * Dana's .71 design said it plainly: all breaks and timers carry
 * into the day's notes, so when a supervisor asks "what were you
 * doing at this place for that long," the answer is in the day's
 * record. That never got built: route_history.notes held only what
 * the carrier typed into the End Tour dialog, and the break/lunch
 * operation-code rows that were supposed to carry the timers into
 * the timeline were being rejected by the database the whole time
 * (see migration 20261228000000). This module is the notes half of
 * that design, generated at End Tour save time from state the app
 * already holds. Save-time text only: it reads, it never writes
 * store state, and it feeds nothing else (not pay, not the pause
 * shift, not the frozen morning capture, not any learning pool).
 *
 * Line shape (Dana, Dec 28, 2026): the time span first, then the
 * label, minutes riding along: "1:00 PM to 1:10 PM, Break #1
 * (10 min)". Every timer that recorded both endpoints gets the
 * range: breaks, lunch, comfort stops (fuel, bathroom, phone),
 * package pickups, Load Truck sessions, and work off route. A
 * usual pause counted from its anchor (.72/.73) has no recorded
 * endpoints, so its line carries the label and the standard
 * minutes and says "usual": "Lunch (usual, 30 min)". Where only
 * minutes exist (Load Truck days from before .74 kept no session
 * spans), the line shows what exists.
 *
 * The block is marker-delimited so a re-save REPLACES it instead
 * of stacking a second copy: mergeDayNotesSummary strips any
 * existing block out of the text it is handed, treats what remains
 * as the carrier's own words (kept verbatim, first), and appends
 * the fresh block. Fix Day's save runs preserveDayNotesSummary,
 * which does the same strip and puts the one found block back, so
 * editing the day later can neither duplicate nor drop it.
 */

import {
  eodReviewPauseSlots,
  anchoredPassedSlots,
  declaredPauseSlots,
  USUAL_PAUSE_STANDARD_MINUTES,
} from './endOfTour.js';
import { helpingSegmentLabel } from './offRoute.js';
import { CASING_CODE, casingBlockOf, casingLineForBlock } from './casing.js';
import { pickupPlacePhrase } from './pickupTimer.js';

export const DAY_SUMMARY_START = '--- Breaks and timers (auto) ---';
export const DAY_SUMMARY_END = '--- End of auto summary ---';

const SLOT_LABELS = { break1: 'Break #1', lunch: 'Lunch', break2: 'Break #2' };
const SLOT_ORDER = ['break1', 'lunch', 'break2'];

const toMs = (v) => {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : new Date(v).getTime();
  return Number.isFinite(n) ? n : null;
};

export function formatTimeOfDay(ms) {
  const t = toMs(ms);
  if (t == null) return null;
  return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** "1:00 PM to 1:10 PM" when both endpoints are known, else null. */
export function formatTimeRange(startMs, endMs) {
  const s = formatTimeOfDay(startMs);
  const e = formatTimeOfDay(endMs);
  return s && e ? `${s} to ${e}` : null;
}

const minutesBetween = (startMs, endMs) => {
  const s = toMs(startMs);
  const e = toMs(endMs);
  return s != null && e != null && e > s ? Math.round((e - s) / 60000) : null;
};

// Recorded-evidence presence per pause slot, following the event
// contract breakStore documents (a slot's event is kind = slot
// name, or a kind 'break' timer event allocated to the slot; lunch
// is kind 'lunch'). Presence only: the minutes and the taken call
// come from eodReviewPauseSlots, so the .72/.73 recorded-first
// resolution lives in exactly one place.
const slotHasRecordedEvidence = (slot, { breakEvents = [], taken = {}, spans = {} } = {}) => {
  if (taken?.[slot]) return true;
  const span = spans?.[slot] || {};
  if (span.start != null && span.end != null) return true;
  return (breakEvents || []).some((ev) => (slot === 'lunch'
    ? ev?.kind === 'lunch'
    : ev?.kind === slot || (ev?.kind === 'break' && ev?.allocation === slot)));
};

const slotSpan = (slot, { breakEvents = [], spans = {} } = {}) => {
  const span = spans?.[slot] || {};
  if (toMs(span.start) != null && toMs(span.end) != null) {
    return { start: toMs(span.start), end: toMs(span.end) };
  }
  const ev = (breakEvents || []).find((e) => (slot === 'lunch'
    ? e?.kind === 'lunch'
    : e?.kind === slot || (e?.kind === 'break' && e?.allocation === slot)));
  if (ev && toMs(ev.startTime) != null && toMs(ev.endTime) != null) {
    return { start: toMs(ev.startTime), end: toMs(ev.endTime) };
  }
  return null;
};

/**
 * Build the marked summary block for a day, or null when the day
 * has nothing to report.
 *
 * @param {object} input
 * @param {Array}  [input.breakEvents]  breakStore events for today.
 * @param {object} [input.taken]        recorded flags { break1, break2, lunch }.
 * @param {object} [input.spans]        recorded start/end per pause slot.
 * @param {object} [input.usualPauses]  the route's anchors (any raw shape).
 * @param {Array}  [input.waypoints]    today's stops.
 * @param {Array}  [input.comfortStops] ended comfort stops { type, label, startTime, endTime }.
 * @param {Array}  [input.loadSessions] per-session load spans { date, startTime, endTime, packageCount }.
 * @param {object} [input.loadDay]      merged load totals (utils/loadDay shape).
 * @param {Array}  [input.offRouteRows] today's 732/736 rows { code, start_time, end_time, duration_minutes, metadata }.
 * @param {Array}  [input.casingRows]   today's DCAS rows (casing another route, build .111).
 * @param {string} [input.dateStr]      the day's local date (YYYY-MM-DD).
 * @returns {string|null}
 */
export function buildDayNotesSummary({
  breakEvents = [],
  taken = {},
  spans = {},
  usualPauses = null,
  waypoints = [],
  declaredPauses = null,
  comfortStops = [],
  loadSessions = [],
  loadDay = null,
  offRouteRows = [],
  casingRows = [],
  dateStr = null,
} = {}) {
  const timed = []; // { start, line }
  const untimed = []; // usual-pause lines, slot order

  // Breaks and lunch: recorded first, usual anchors second, never
  // both for one slot (the .72/.73 rule, via eodReviewPauseSlots).
  // Declared answers (build .118, item 132) stand in for the
  // anchors on a no-waypoints 3999 day: the carrier said at End
  // of Day which breaks and lunch he took out on the route, and
  // the note says where the answer came from.
  const resolved = eodReviewPauseSlots({ breakEvents, taken, spans, usualPauses, waypoints, declaredPauses });
  const anchored = new Set(anchoredPassedSlots(usualPauses, waypoints));
  const declared = new Set(declaredPauseSlots(declaredPauses));
  const pauseInput = { breakEvents, taken, spans };
  for (const slot of SLOT_ORDER) {
    const r = resolved[slot];
    if (!r?.taken) continue;
    const label = SLOT_LABELS[slot];
    if (slotHasRecordedEvidence(slot, pauseInput)) {
      const span = slotSpan(slot, pauseInput);
      const minutes = r.minutes ?? (span ? minutesBetween(span.start, span.end) : null);
      const range = span ? formatTimeRange(span.start, span.end) : null;
      const line = range
        ? `${range}, ${label}${minutes != null ? ` (${minutes} min)` : ''}`
        : `${label}${minutes != null ? ` (${minutes} min)` : ''}`;
      timed.push({ start: span ? span.start : Number.MAX_SAFE_INTEGER, line });
    } else if (declared.has(slot)) {
      const minutes = r.minutes ?? USUAL_PAUSE_STANDARD_MINUTES[slot];
      untimed.push(`${label} (during the examination, ${minutes} min)`);
    } else if (anchored.has(slot)) {
      const minutes = r.minutes ?? USUAL_PAUSE_STANDARD_MINUTES[slot];
      untimed.push(`${label} (usual, ${minutes} min)`);
    }
  }

  // Comfort stops: fuel, bathroom, phone, other. Ended ones only.
  for (const stop of comfortStops || []) {
    if (!stop || stop.endTime == null) continue;
    const minutes = minutesBetween(stop.startTime, stop.endTime)
      ?? (stop.secondsElapsed != null ? Math.round(stop.secondsElapsed / 60) : null);
    const range = formatTimeRange(stop.startTime, stop.endTime);
    const label = stop.label || 'Comfort stop';
    timed.push({
      start: toMs(stop.startTime) ?? Number.MAX_SAFE_INTEGER,
      line: range
        ? `${range}, ${label}${minutes != null ? ` (${minutes} min)` : ''}`
        : `${label}${minutes != null ? ` (${minutes} min)` : ''}`,
    });
  }

  // Package pickups ride the break events (build .71). The line
  // names the stretch the pickup fell on (build .75, Dana): a
  // pickup can be anywhere between two waypoints, so it reads
  // "Package pickup between A and B", or "before B" when no stop
  // had been completed yet, never one stop's address. An event
  // recorded before .75 carries no prevStopName at all and keeps
  // the .71 wording its data supports.
  for (const ev of breakEvents || []) {
    if (ev?.kind !== 'pickup') continue;
    const minutes = ev.seconds != null
      ? Math.round(ev.seconds / 60)
      : minutesBetween(ev.startTime, ev.endTime);
    const range = formatTimeRange(ev.startTime, ev.endTime);
    // Shape first: an event with no prevStopName key at all was
    // recorded before .75 and keeps the .71 "at" wording; a .75
    // event always carries the key (null when no stop had been
    // completed) and gets the stretch phrase.
    const legacyEvent = !('prevStopName' in ev);
    const place = legacyEvent ? null : pickupPlacePhrase(ev);
    const label = place
      ? `Package pickup ${place}`
      : (legacyEvent && ev.stopName
          ? `Package pickup at ${String(ev.stopName).trim()}`
          : 'Package pickup');
    timed.push({
      start: toMs(ev.startTime) ?? Number.MAX_SAFE_INTEGER,
      line: range
        ? `${range}, ${label}${minutes != null ? ` (${minutes} min)` : ''}`
        : `${label}${minutes != null ? ` (${minutes} min)` : ''}`,
    });
  }

  // Load Truck: one line per session when spans exist (.74 on);
  // before that the day kept only merged totals, and the line
  // shows those instead.
  const dayLoadSessions = (loadSessions || []).filter((s) => s && (!dateStr || s.date === dateStr));
  if (dayLoadSessions.length > 0) {
    for (const s of dayLoadSessions) {
      const minutes = minutesBetween(s.startTime, s.endTime);
      const range = formatTimeRange(s.startTime, s.endTime);
      const bits = [];
      if (minutes != null) bits.push(`${minutes} min`);
      if (s.packageCount != null) bits.push(`${s.packageCount} packages`);
      const suffix = bits.length ? ` (${bits.join(', ')})` : '';
      timed.push({
        start: toMs(s.startTime) ?? Number.MAX_SAFE_INTEGER,
        line: range ? `${range}, Load Truck${suffix}` : `Load Truck${suffix}`,
      });
    }
  } else if (loadDay && (!dateStr || loadDay.date === dateStr) && (Number(loadDay.sessions) || 0) > 0) {
    const sessions = Number(loadDay.sessions) || 0;
    const total = Number(loadDay.totalMinutes) || 0;
    const count = loadDay.packageCount != null ? `, ${loadDay.packageCount} packages` : '';
    timed.push({
      start: Number.MAX_SAFE_INTEGER,
      line: `Load Truck: ${total} min total${sessions > 1 ? `, ${sessions} sessions` : ''}${count}`,
    });
  }

  // Work off route (732 collections / 736 relay), from the day's
  // operation-code rows.
  for (const row of offRouteRows || []) {
    if (dateStr && row?.date && row.date !== dateStr) continue;
    const code = String(row?.code || '');
    if (code !== '732' && code !== '736') continue;
    const minutes = row.duration_minutes != null
      ? Math.round(Number(row.duration_minutes))
      : minutesBetween(row.start_time, row.end_time);
    const range = formatTimeRange(row.start_time, row.end_time);
    const label = code === '732'
      ? 'Work off route: Collections'
      : `Work off route: ${helpingSegmentLabel(row) || 'Helping another route'}`;
    timed.push({
      start: toMs(row.start_time) ?? Number.MAX_SAFE_INTEGER,
      line: range
        ? `${range}, ${label}${minutes != null ? ` (${minutes} min)` : ''}`
        : `${label}${minutes != null ? ` (${minutes} min)` : ''}`,
    });
  }

  // Casing another route (build .111, item 129): the morning's
  // DCAS blocks, in the End of Day Report's own line shape.
  for (const row of casingRows || []) {
    if (dateStr && row?.date && row.date !== dateStr) continue;
    if (String(row?.code || '') !== CASING_CODE) continue;
    const block = casingBlockOf(row);
    const range = formatTimeRange(row.start_time, row.end_time);
    timed.push({
      start: toMs(row.start_time) ?? Number.MAX_SAFE_INTEGER,
      line: range ? `${range}, ${casingLineForBlock(block)}` : casingLineForBlock(block),
    });
  }

  timed.sort((a, b) => a.start - b.start);
  const lines = [...timed.map((t) => t.line), ...untimed];
  if (lines.length === 0) return null;
  return [DAY_SUMMARY_START, ...lines, DAY_SUMMARY_END].join('\n');
}

/**
 * Remove every marked summary block from a notes text.
 * @returns {{ text: string, section: string|null }} the carrier's
 * own text (trimmed) and the first block found, if any.
 */
export function stripDayNotesSummary(text) {
  const raw = String(text || '');
  if (!raw.includes(DAY_SUMMARY_START)) return { text: raw.trim(), section: null };
  const lines = raw.split('\n');
  const kept = [];
  let section = null;
  let i = 0;
  while (i < lines.length) {
    if (lines[i].trim() === DAY_SUMMARY_START) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== DAY_SUMMARY_END) j += 1;
      if (j < lines.length) {
        if (section == null) section = lines.slice(i, j + 1).join('\n');
        i = j + 1;
        continue;
      }
    }
    kept.push(lines[i]);
    i += 1;
  }
  return { text: kept.join('\n').trim(), section };
}

/**
 * The End Tour merge: carrier-typed text first, verbatim, then the
 * summary block. Any block already in the typed text is replaced,
 * never duplicated, so re-saving the same day regenerates the
 * section in place. Returns null when there is neither typed text
 * nor a block.
 */
export function mergeDayNotesSummary(typedText, section) {
  const { text } = stripDayNotesSummary(typedText);
  if (!section) return text || null;
  return text ? `${text}\n\n${section}` : section;
}

/**
 * The Fix Day save rule: whatever the carrier edited, the day
 * keeps exactly one summary block, the one already saved, placed
 * after the carrier's text. A day with no block passes through
 * unchanged.
 */
export function preserveDayNotesSummary(text) {
  const { text: carrierText, section } = stripDayNotesSummary(text);
  if (!section) return carrierText || null;
  return carrierText ? `${carrierText}\n\n${section}` : section;
}
