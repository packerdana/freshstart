/**
 * Voiding a timer started by mistake (build .82; checklist item 78,
 * team review team-review-timer-void-2026-12-29.md).
 *
 * Dana, live on route Dec 29, 2026: "I accidentally hit pick up
 * packages timer and I don't have a way to delete any timers." His
 * accidental pickup wrote a real PKUP operation_codes row
 * (2:35:47-2:40:37 PM, 5 minutes, for a pickup that never happened;
 * his real pickup was 9:48-9:51 AM), and under the .71 design those
 * minutes were carved out of that stretch's learning as if a pickup
 * had happened. The team's call: a same-day "Void this timer" that
 * HARD-DELETES the timer everywhere it landed. No tombstone: every
 * reader of operation_codes re-reads the table with a fixed column
 * list that never selects metadata, so a voided flag would be
 * invisible to the carve-out query and one missed reader would
 * resurrect the timer in learning. A gone row is gone for everyone.
 *
 * An ended timer lives in exactly four places: the operation_codes
 * row, breakEvents, waypointPausedSeconds (never for a pickup), and
 * the display lists (todaysBreaks, the taken flags / slots, the
 * comfortStops log). Every consumer (segment-learning carve-out,
 * live pace, shown waypoint times, 30-Second Review, End of Tour,
 * day notes) re-reads those fresh, so removing the timer from all
 * four unwinds everything on the next read. This module is the pure
 * half of that: given the day's break state and the event being
 * voided, it computes the row key to delete and the unwound state.
 * breakStore applies the result and calls the row delete
 * (services/timerVoidService.js). A RUNNING timer has written
 * nothing durable, so voiding it never reaches this module at all:
 * the store just discards it.
 *
 * Deliberately out of scope: Load Truck (no operation_codes row,
 * no pause; its merged day total self-corrects on the next entry),
 * post-day voids (after End of Tour the day notes are a saved text
 * block a row delete cannot rewrite), and Work Off Route rows.
 */

import { comfortStopCode } from './fuelStop.js';
import { PICKUP_CODE } from './pickupTimer.js';

/** Local YYYY-MM-DD for a timestamp, the same string the timer
 *  writes used as the row's date (getLocalDateString at end time). */
export function localDateStringFor(ms) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * The operation_codes code an ended break event's row was written
 * under. Mirrors every write site in breakStore:
 *  - lunch events (check-off or timer): BRK_LUNCH.
 *  - check-off slot events (kind 'break1'/'break2'): BRK_BREAK_1/2.
 *  - timer slot events (kind 'break', allocation set): the slot's
 *    code, BRK_BREAK_1/2.
 *  - generic timer events (kind 'break', no allocation): endBreak's
 *    codeMap keyed on the timer type id, of which the event keeps
 *    only the label: Bathroom BRK_BATH, Vehicle BRK_VEH, Phone
 *    BRK_PHONE, Customer BRK_CUST, Break BRK_BREAK, anything else
 *    BRK_OTHER (the same fallback the write had).
 *  - comfort events (kind 'comfort'): the code for the stop's type,
 *    resolved exactly from the comfortStops entry that shares the
 *    event's startTime when one is passed; otherwise from the
 *    event's label ("Bathroom (5m)"), which is the stop's label.
 *  - pickup events: PKUP.
 * Returns null for anything that is not a timer event.
 */
export function opCodeForTimerEvent(event, comfortStops = []) {
  if (!event || typeof event !== 'object') return null;
  switch (event.kind) {
    case 'lunch':
      return 'BRK_LUNCH';
    case 'break1':
      return 'BRK_BREAK_1';
    case 'break2':
      return 'BRK_BREAK_2';
    case 'pickup':
      return PICKUP_CODE;
    case 'comfort': {
      const stop = (comfortStops || []).find((s) => s && s.startTime === event.startTime);
      if (stop) return comfortStopCode(stop.type);
      const label = String(event.label || '').replace(/\s*\(\d+m\)\s*$/, '').trim().toLowerCase();
      return comfortStopCode(label);
    }
    case 'break': {
      if (event.allocation === 'break1') return 'BRK_BREAK_1';
      if (event.allocation === 'break2') return 'BRK_BREAK_2';
      switch (String(event.label || '').trim()) {
        case 'Bathroom': return 'BRK_BATH';
        case 'Vehicle': return 'BRK_VEH';
        case 'Phone': return 'BRK_PHONE';
        case 'Customer': return 'BRK_CUST';
        case 'Break': return 'BRK_BREAK';
        default: return 'BRK_OTHER';
      }
    }
    default:
      return null;
  }
}

/**
 * The delete key for an ended timer's operation_codes row:
 * route + date + code + start_time, the identity the review chose
 * (inserts generate session_id at write time and never store it,
 * but the row's start_time was written from the same startTime
 * value the break event carries). Null when the event is not a
 * timer event or carries no startTime.
 */
export function timerRowKeyForEvent(event, comfortStops = []) {
  const code = opCodeForTimerEvent(event, comfortStops);
  if (!code || !Number.isFinite(Number(event?.startTime))) return null;
  const startTime = Number(event.startTime);
  return {
    code,
    date: localDateStringFor(startTime),
    startTime,
    startTimeISO: new Date(startTime).toISOString(),
  };
}

/** Load Truck is the one Today's Breaks entry with no break event
 *  behind it (and the one timer this build deliberately leaves
 *  alone), so it is the pairing rule's only exclusion. */
export function isLoadTruckBreaksEntry(entry) {
  return entry?.type === 'Load Truck';
}

/**
 * Which Today's Breaks entry belongs to a break event. Entries
 * written from .82 on carry the event's startTime and match
 * exactly. Older entries from earlier the same day carry only a
 * type, a time-of-day string and a duration; for those, pairing is
 * by order: every timer path appends its event and its entry in
 * the same set() call, and Load Truck is the only entry with no
 * event, so the event's position among the events is its entry's
 * position among the non-Load-Truck entries. Returns -1 when
 * nothing matches (the display row is already gone; the unwind of
 * the event, pause and row still stands on its own).
 */
export function matchTodaysBreaksIndex(todaysBreaks, breakEvents, targetEvent) {
  const entries = Array.isArray(todaysBreaks) ? todaysBreaks : [];
  const events = Array.isArray(breakEvents) ? breakEvents : [];
  if (!targetEvent) return -1;

  const stamped = entries.findIndex((e) => e && e.startTime != null && e.startTime === targetEvent.startTime);
  if (stamped >= 0) return stamped;

  const ordinal = events.indexOf(targetEvent);
  if (ordinal < 0) return -1;
  let seen = -1;
  for (let i = 0; i < entries.length; i += 1) {
    if (isLoadTruckBreaksEntry(entries[i])) continue;
    seen += 1;
    if (seen === ordinal) return i;
  }
  return -1;
}

/**
 * The break event behind a Today's Breaks row (the screen's Void
 * button needs it). Same pairing as matchTodaysBreaksIndex, run
 * the other way. Null for the Load Truck row and for any row whose
 * event is already gone: no event, no void button.
 */
export function matchEventForTodaysBreaksEntry(todaysBreaks, breakEvents, entryIndex) {
  const entries = Array.isArray(todaysBreaks) ? todaysBreaks : [];
  const events = Array.isArray(breakEvents) ? breakEvents : [];
  const entry = entries[entryIndex];
  if (!entry || isLoadTruckBreaksEntry(entry)) return null;

  if (entry.startTime != null) {
    return events.find((e) => e && e.startTime === entry.startTime) || null;
  }
  let ordinal = -1;
  for (let i = 0; i <= entryIndex && i < entries.length; i += 1) {
    if (!isLoadTruckBreaksEntry(entries[i])) ordinal += 1;
  }
  return events[ordinal] || null;
}

const SLOT_FIELDS = {
  break1: { takenKey: 'break1Taken', startKey: 'break1StartTime', endKey: 'break1EndTime' },
  break2: { takenKey: 'break2Taken', startKey: 'break2StartTime', endKey: 'break2EndTime' },
};

/** Which allocation slot an event recorded, if any: check-off
 *  events carry the slot as their kind, timer events as their
 *  allocation. Lunch is its own case, handled by the caller. */
export function slotForTimerEvent(event) {
  if (!event) return null;
  if (event.kind === 'break1' || event.kind === 'break2') return event.kind;
  if (event.kind === 'break' && (event.allocation === 'break1' || event.allocation === 'break2')) {
    return event.allocation;
  }
  return null;
}

/**
 * The unwound break state after voiding ONE ended timer event:
 * the event out of breakEvents, its seconds back out of
 * waypointPausedSeconds (a pickup never added any, so its pause
 * does not move), its Today's Breaks entry out, its comfortStops
 * entry out (comfort events only; day notes read the ended stops
 * from that list, so leaving it would leave the notes claiming a
 * stop that never happened), and slotClears: the store fields to
 * reset when the voided event was the only one recording that
 * allocation (voiding one of two same-slot records, possible only
 * in pre-one-record data, keeps the slot taken). Pure: the caller
 * applies the result with set(). An event that is not in the list
 * unwinds to the state unchanged, so a double void is a no-op.
 */
export function unwindTimerEvent(state, targetEvent) {
  const breakEvents = Array.isArray(state?.breakEvents) ? state.breakEvents : [];
  const todaysBreaks = Array.isArray(state?.todaysBreaks) ? state.todaysBreaks : [];
  const comfortStops = Array.isArray(state?.comfortStops) ? state.comfortStops : [];
  const waypointPausedSeconds = Number(state?.waypointPausedSeconds) || 0;

  const unchanged = {
    breakEvents,
    todaysBreaks,
    comfortStops,
    waypointPausedSeconds,
    slotClears: {},
    removed: false,
  };
  if (!targetEvent || !breakEvents.includes(targetEvent)) return unchanged;

  const nextEvents = breakEvents.filter((e) => e !== targetEvent);

  const entryIndex = matchTodaysBreaksIndex(todaysBreaks, breakEvents, targetEvent);
  const nextEntries = entryIndex >= 0
    ? todaysBreaks.filter((_, i) => i !== entryIndex)
    : todaysBreaks;

  const nextComfortStops = targetEvent.kind === 'comfort'
    ? comfortStops.filter((s) => !(s && s.startTime === targetEvent.startTime && s.endTime != null))
    : comfortStops;

  const pauseSeconds = targetEvent.kind === 'pickup'
    ? waypointPausedSeconds
    : Math.max(0, waypointPausedSeconds - (Number(targetEvent.seconds) || 0));

  const slotClears = {};
  const slot = slotForTimerEvent(targetEvent);
  if (slot) {
    const stillRecorded = nextEvents.some(
      (e) => e && (slotForTimerEvent(e) === slot),
    );
    if (!stillRecorded) {
      const f = SLOT_FIELDS[slot];
      slotClears[f.takenKey] = false;
      slotClears[f.startKey] = null;
      slotClears[f.endKey] = null;
    }
  }
  if (targetEvent.kind === 'lunch') {
    const stillRecorded = nextEvents.some((e) => e && e.kind === 'lunch');
    if (!stillRecorded) {
      slotClears.lunchTaken = false;
      slotClears.lunchStartTime = null;
      slotClears.lunchEndTime = null;
    }
  }

  return {
    breakEvents: nextEvents,
    todaysBreaks: nextEntries,
    comfortStops: nextComfortStops,
    waypointPausedSeconds: pauseSeconds,
    slotClears,
    removed: true,
  };
}
