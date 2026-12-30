/**
 * A PM office (744) session left open overnight (build .98;
 * checklist item 97, team review
 * team-review-runaway-744-timer-2026-12-30.md).
 *
 * Dana, Dec 30, 2026, 3:29 AM: he opened the app and found a
 * 744 timer at over seven hours, started 8:20 PM the evening
 * before during test play. He tapped Cancel Route and it kept
 * running, because handleCancelRoute never touched the PM
 * session and loadActiveSession re-adopted any open session on
 * every load (pm_office_sessions is keyed by user only: no
 * route, no work date, no date filter) and even marked the
 * route started. The row had to be deleted by hand.
 *
 * This module is the pure half of the fix: deciding whether an
 * open session is STALE (its local start date is before today)
 * and the words the morning card speaks. The decisions that use
 * it live in TodayScreen (loadActiveSession holds a stale
 * session back from adoption until the carrier answers the
 * card; Cancel Route deletes an open session outright) and in
 * shared/StalePmOfficeCard (Throw it away deletes through
 * pmOfficeService.deleteSession; Keep it running records the
 * per-session dismiss this module keys).
 *
 * The principle the recovered-day rules already settled, kept
 * whole here: nothing is ever closed by a clock, a sweep, or a
 * guess. Staleness never ends or caps a session; it only earns
 * the carrier a question in the morning. A session started
 * today, however long it runs, is never stale.
 */

import { getLocalDateString, parseLocalDate } from './time.js';

/** Local YYYY-MM-DD for a Date, or null when it is not one.
 *  (Not utils/dateKey's toLocalDateKey: that one falls back to
 *  today on unparseable input, and a staleness call must never
 *  be made from a fallback.) */
export function localDateKeyOf(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** The local YYYY-MM-DD the session started on, or null when
 *  the row carries no usable start. */
export function pmSessionStartKey(session) {
  if (!session?.started_at) return null;
  return localDateKeyOf(new Date(session.started_at));
}

/**
 * Stale = the session's local start date is before today.
 * String comparison is safe: both keys are zero-padded
 * YYYY-MM-DD. A missing or unparseable start is never stale
 * (no guessing about a carrier's live timer).
 */
export function isStalePmSession(session, todayKey = getLocalDateString()) {
  const startKey = pmSessionStartKey(session);
  if (!startKey || !todayKey) return false;
  return startKey < todayKey;
}

/**
 * Keep it running dismisses the morning card for THIS session
 * only, kept on the device (the memo's per-session dismiss).
 * The key carries the session id, so a different forgotten
 * session tomorrow asks its own question, and a second device
 * asks once for itself; the delete itself is server-side and
 * final either way.
 */
export function stalePmKeepKey(sessionId) {
  return `rw_stale_pm_keep:${sessionId}`;
}

/**
 * The elapsed words on the morning card: "7 hours 12 minutes",
 * "1 hour", "12 minutes", "0 minutes". Minute granularity, the
 * same figure the PM card's own minutes-elapsed line shows.
 */
export function formatStalePmElapsed(totalSeconds) {
  const totalMinutes = Math.max(0, Math.floor(Number(totalSeconds || 0) / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const hourWord = hours === 1 ? 'hour' : 'hours';
  const minuteWord = minutes === 1 ? 'minute' : 'minutes';
  if (hours > 0 && minutes > 0) return `${hours} ${hourWord} ${minutes} ${minuteWord}`;
  if (hours > 0) return `${hours} ${hourWord}`;
  return `${minutes} ${minuteWord}`;
}

/**
 * The day words for the card body: "yesterday" when the
 * session started on the local day before today, otherwise the
 * start day spelled out ("on Monday, Dec 29"), because a
 * session can be older than yesterday and the card must not
 * claim otherwise.
 */
export function stalePmStartDayLabel(session, todayKey = getLocalDateString()) {
  const startKey = pmSessionStartKey(session);
  if (!startKey) return 'earlier';
  const today = parseLocalDate(todayKey);
  if (!today || Number.isNaN(today.getTime())) return 'earlier';
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (startKey === localDateKeyOf(yesterday)) return 'yesterday';
  const started = parseLocalDate(startKey);
  if (!started || Number.isNaN(started.getTime())) return 'earlier';
  return `on ${started.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`;
}
