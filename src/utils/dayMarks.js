/**
 * dayMarks: lunch in day totals, the No lunch taken mark, and the
 * short-day leave marks (Dana, Dec 25, 2026).
 *
 * Carriers read a day total as paid time: lunch already out, because
 * lunch is the unpaid half hour. The old History total summed the
 * day's operation codes raw, so it read about 30 minutes longer than
 * the day the carrier thinks they worked. The rule Dana set:
 *
 *  - A day totaling 6 hours (360 minutes) or less NEVER has lunch
 *    subtracted. ELM 432.33 (quoted in the JCAM): "no employee may be
 *    required to work more than 6 continuous hours without a meal or
 *    rest period of at least 1/2 hour." A day that short never reaches
 *    the point where a lunch comes due.
 *  - A day over 6 hours has the route's lunch (routes.lunch_duration)
 *    taken out of its displayed total, once, at the total step only.
 *    The 721 street minutes themselves are never changed, and neither
 *    are predictions or pay: this is about what the total SAYS.
 *  - A carrier who did not take a lunch marks the day No lunch taken
 *    and nothing comes out. The mark rides the day's daily_log JSON
 *    (route_history.daily_log), the same as the sideways and split
 *    markers: key `noLunch`, true or absent.
 *
 * The short-day card rides the same log. When a day's net total (after
 * the lunch rule above) is under 8 hours, the End of Day Review shows
 * a card saying the day was not an eight hour day, with one-tap marks
 * for why: annual leave, sick leave, LWOP, or left early. The mark is
 * daily_log.shortDayReason. Annual, sick, and LWOP also set
 * exclude_from_averages with the same word as the exclusion_reason, so
 * a leave day stops dragging the averages around; left early does
 * not, it is still a worked day. Marks and notes are the carrier's
 * private record, on their account only, never sent anywhere.
 *
 * Gross minutes have ONE definition everywhere (Dana, Dec 26, 2026):
 * the whole worked day. grossDayMinutes below is the only place it
 * is computed: every worked operation-code minute in the day,
 * helping time (732/736) included, break rows (BRK_*) out. Before
 * this, History summed the codes that way, but the paid-hours cards
 * and the End of Day day-details card counted only 722 + 721 + 744,
 * so a day at 350 own minutes plus 60 helping read gross 410 in
 * History (lunch out) and gross 350 on the cards (no lunch out).
 * Lunch came out of the whole day or not at all; the floor test now
 * sees the whole day on every screen.
 *
 * Two places a figure does NOT come from the gross sum, both
 * anchored on the same clock (Dana, Dec 29, 2026, builds .94
 * and .95): the Daily Timeline's displayed total, and the paid
 * minutes an ordinary completed day counts in the pay paths
 * (utils/routeStats.js). The sum only ever sees time a timer
 * row covers, so clock time outside a row (the morning before
 * the 721 starts, on a day whose office time is a flat
 * derivation) silently vanished -- Dana's Dec 29 read 8:06 on
 * the timeline and 2 minutes of overtime against a 7:30-to-16:24
 * clock span the post office paid as 8:24 with 24 minutes of
 * overtime (verified live against his Virtual Timecard). When a
 * completed day recorded both ends of the clock (the morning
 * capture's frozen start time and the saved actual clock-out,
 * read by clockEndsOfDay below), those figures are the span
 * between them, lunch out by the same figure the gross path
 * deducts (clockAnchoredTotal below). Gross itself is unchanged
 * and still feeds the lunch floor test and the special pay
 * rulings (leave fill, recovered, salvaged, hand-added days in
 * paidHoursMinutesOfDay), which keep their own figures by their
 * rulings and never reach the anchor; prediction grading never
 * reads an anchored figure either. A day missing either end of
 * the clock keeps its gross/piece figure, so no day that
 * rendered before goes blank or changes without a clock to
 * answer to.
 *
 * There is deliberately NO leave-balance tracking here. Dana
 * considered and rejected it the same day: balances accrue every pay
 * period, so a running total kept by the app would drift wrong.
 */

export const LUNCH_FLOOR_MINUTES = 6 * 60;
export const PAID_DAY_MINUTES = 8 * 60;

const logOf = (day) => day?.dailyLog ?? day?.daily_log ?? null;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** True when the carrier marked this day No lunch taken. */
export function isNoLunch(day) {
  return logOf(day)?.noLunch === true;
}

/** A new dailyLog with the No lunch taken mark set or cleared. */
export function withNoLunch(dailyLog, on) {
  return { ...(dailyLog || {}), noLunch: on === true };
}

/**
 * Minutes of lunch to take out of a day's displayed total. Zero when
 * the day never reached a lunch (gross at or under the 6-hour floor),
 * zero when the carrier marked No lunch taken, zero when the route
 * has no lunch length set. Otherwise the route's lunch, exactly once:
 * a BRK_LUNCH timer row in the day's codes changes nothing here, the
 * codes are never summed into this, so lunch cannot come out twice.
 * The floor test uses the GROSS total, before any subtraction.
 */
export function lunchDeduction({ grossMinutes, lunchMinutes, noLunch } = {}) {
  if (noLunch) return 0;
  const gross = num(grossMinutes);
  const lunch = num(lunchMinutes);
  if (gross <= LUNCH_FLOOR_MINUTES) return 0;
  if (lunch <= 0) return 0;
  return lunch;
}

/** The day total the way a carrier reads it: gross minus lunch due. */
export function netDayMinutes({ grossMinutes, lunchMinutes, noLunch } = {}) {
  const gross = num(grossMinutes);
  return gross - lunchDeduction({ grossMinutes: gross, lunchMinutes, noLunch });
}

/**
 * The day's gross minutes, the one definition every screen uses
 * (Dana, Dec 26, 2026): all worked operation-code minutes for the
 * day, helping codes (732, 736) included because lunch came out of
 * the whole worked day, break rows (BRK_*) excluded because a break
 * is not worked time. Takes the day's code-to-minutes map, the shape
 * History builds from operation_codes rows; a caller holding the
 * day as separate fields passes those fields under their codes.
 */
export function grossDayMinutes(codes) {
  if (!codes) return 0;
  return Object.entries(codes)
    .filter(([code]) => !String(code).startsWith('BRK_'))
    .reduce((sum, [, minutes]) => sum + num(minutes), 0);
}

/** "HH:MM" (or "H:MM") to minutes since midnight, or null. */
export function hhmmToMinutes(value) {
  const match = typeof value === 'string' ? value.trim().match(/^(\d{1,2}):(\d{2})/) : null;
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * The worked total when the day answers to the clock (Dana,
 * Dec 29, 2026, build .94): clock-out minus begin, minus the
 * lunch figure the gross path already deducted for the day
 * (pass the day's computed lunch_minutes, never a hardcoded
 * length). Returns null when either end of the clock is missing
 * or unusable, when the span is not positive, or when the lunch
 * would take the total to zero or below -- the caller falls
 * back to the gross total in every one of those shapes, so the
 * clock only ever replaces a total it can honestly answer for.
 * Breaks and pickups inside the street session are inside the
 * span by construction: counted once, never subtracted, never
 * doubled.
 */
export function clockAnchoredTotal({ beginTime, clockOutTime, lunchMinutes } = {}) {
  const begin = hhmmToMinutes(beginTime);
  const out = hhmmToMinutes(clockOutTime);
  if (begin == null || out == null) return null;
  const span = out - begin;
  if (span <= 0) return null;
  const total = span - num(lunchMinutes);
  return total > 0 ? total : null;
}

/**
 * The two ends of a day's clock, read the one way every anchored
 * figure reads them (build .94; shared with the paid paths in
 * build .95, so no second anchor can drift from the first). The
 * begin is the morning capture's frozen start time
 * (daily_log.morningPrediction.inputs.startTime, the effective
 * start the whole day was figured from: the carrier's per-day
 * start override when they set one, else the route's start
 * time); a capture stamped for a different date is stale and is
 * not this day's begin. The end is the day's saved actual
 * clock-out. Either end comes back null when the day never
 * recorded it, and every caller falls back to its gross/piece
 * figure in that shape. Reads camelCase and snake_case day
 * shapes alike, the way the rest of this module does.
 */
export function clockEndsOfDay(day) {
  if (!day) return { beginTime: null, clockOutTime: null };
  const snap = logOf(day)?.morningPrediction;
  const beginTime = (snap && typeof snap === 'object' && (!snap.date || snap.date === day.date))
    ? (snap.inputs?.startTime || null)
    : null;
  const clockOutTime = day.actualClockOut ?? day.actual_clock_out ?? null;
  return { beginTime, clockOutTime: clockOutTime || null };
}

/** A worked day under a straight eight, net of lunch. */
export function isShortDay(netMinutes) {
  const net = num(netMinutes);
  return net > 0 && net < PAID_DAY_MINUTES;
}

export const SHORT_DAY_MARKS = [
  { id: 'annual_leave', label: 'Annual leave', excludes: true },
  { id: 'sick', label: 'Sick leave', excludes: true },
  { id: 'lwop', label: 'LWOP', excludes: true },
  { id: 'left_early', label: 'Left early', excludes: false },
];

const MARK_BY_ID = new Map(SHORT_DAY_MARKS.map((m) => [m.id, m]));

/** The day's short-day mark id, or null when unmarked (or junk). */
export function shortDayReasonOf(day) {
  const raw = logOf(day)?.shortDayReason;
  return MARK_BY_ID.has(raw) ? raw : null;
}

/**
 * A new dailyLog with the short-day mark set (or cleared by null).
 * Clearing writes an explicit null rather than dropping the key:
 * daily_log updates merge patches key by key, and a missing key would
 * leave the old mark in place. Readers validate against the mark
 * list, so null reads as unmarked.
 */
export function withShortDayReason(dailyLog, mark) {
  const base = { ...(dailyLog || {}) };
  return { ...base, shortDayReason: MARK_BY_ID.has(mark) ? mark : null };
}

/** True when marking this reason also takes the day out of averages. */
export function markExcludesFromAverages(mark) {
  return MARK_BY_ID.get(mark)?.excludes === true;
}

/** Display label for a mark id, or null when the id is not a mark. */
export function shortDayMarkLabel(mark) {
  return MARK_BY_ID.get(mark)?.label || null;
}
