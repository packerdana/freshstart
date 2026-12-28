/**
 * manualDayService: the write side of "Add a missed day"
 * (checklist item 60, Dec 27, 2026). The stamp, its paid-hours
 * figure, and the gives-way rule live in utils/manualDay.js;
 * this file owns the guards and the row writes:
 *
 *  - One hand entry per date: saving over an existing hand
 *    entry edits it in place.
 *  - A date that already has real app data (logged times or
 *    entered volumes on its history row, or timer rows in
 *    operation_codes) is REFUSED, with a pointer at Fix This
 *    Day: a hand entry must never stack on top of a logged day.
 *  - The save creates a REAL route_history row
 *    (ensureRouteHistoryDay) and stamps it; from there the day
 *    flows through the one shared pay path like any other day.
 *  - Deleting a hand entry deletes the hand-created day.
 *
 * The leave kinds also carry the matching short-day mark
 * (annual_leave / sick), so every surface that already explains
 * a leave day (History labels, Stats) reads the hand day the
 * same way it reads a logged one. Other kinds clear the mark:
 * the stamp is the day's one source of truth.
 */

import {
  ensureRouteHistoryDay,
  getTodayRouteHistory,
  updateRouteHistory,
  deleteRouteHistory,
} from './routeHistoryService';
import { getOperationCodesForDate } from './streetTimeHistoryService';
import {
  MANUAL_DAY_KINDS,
  manualDayOf,
  isManualDay,
  dayHasRealData,
  withManualDayStamp,
  manualDayPaidMinutesFor,
} from '../utils/manualDay';
import { withShortDayReason } from '../utils/dayMarks';
import { getLocalDateString } from '../utils/time';

export const REAL_DATA_MESSAGE =
  'That day already has times recorded in the app, so it is not a missed day. To change it, open the day in your History and tap Edit this day.';

/**
 * What state is this date in, for the entry form?
 *  - 'open': no hand entry and no real app data; the entry may
 *    proceed. `record` is the existing history row when one
 *    exists (an ensured or volume-less row), else null.
 *  - 'manual': a hand entry already governs the date; saving
 *    edits it. Carries the record and its stamp.
 *  - 'real': real app data exists; the entry must refuse.
 */
export async function checkMissedDay(routeId, date) {
  const record = await getTodayRouteHistory(routeId, date);
  if (record && isManualDay(record)) {
    return { state: 'manual', record, stamp: manualDayOf(record) };
  }
  if (record && dayHasRealData(record)) {
    return { state: 'real', record };
  }
  // A timer day can exist with no usable history row behind it
  // (codes are their own table); that is real app contact too.
  let codes = [];
  try {
    codes = await getOperationCodesForDate(routeId, date);
  } catch {
    codes = [];
  }
  if (Array.isArray(codes) && codes.length > 0) {
    return { state: 'real', record };
  }
  return { state: 'open', record };
}

/**
 * Create or update the hand entry for a date. Throws with a
 * carrier-readable message when the entry cannot stand (future
 * date, unknown kind, hours that cannot count, or real app data
 * already on the date). Returns the saved (converted) record.
 */
export async function saveManualDay({ routeId, date, kind, hours }) {
  if (!routeId || !date) throw new Error('Pick a date first.');
  if (date > getLocalDateString()) {
    throw new Error('A missed day can only be today or earlier.');
  }
  if (!MANUAL_DAY_KINDS.some((k) => k.id === kind)) {
    throw new Error('Pick what kind of day it was.');
  }
  const enteredHours = kind === 'holiday_off' ? 0 : Number(hours);
  if (manualDayPaidMinutesFor(kind, enteredHours) == null) {
    throw new Error('Enter the hours for that day.');
  }

  const check = await checkMissedDay(routeId, date);
  if (check.state === 'real') throw new Error(REAL_DATA_MESSAGE);

  const record = check.record || (await ensureRouteHistoryDay(routeId, date));
  let log = withManualDayStamp(record.dailyLog ?? record.daily_log, {
    kind,
    hours: enteredHours,
  });
  if (kind === 'annual') log = withShortDayReason(log, 'annual_leave');
  else if (kind === 'sick') log = withShortDayReason(log, 'sick');
  else log = withShortDayReason(log, null);

  return updateRouteHistory(record.id, { daily_log: log });
}

/** Delete a hand entry: the hand-created day goes with it. */
export async function deleteManualDay(record) {
  if (!record?.id) throw new Error('No saved day to delete.');
  await deleteRouteHistory(record.id);
}
