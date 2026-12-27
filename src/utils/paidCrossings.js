import {
  LUNCH_MINUTES,
  PAID_DAY_MINUTES,
  PENALTY_DAY_MINUTES,
  DAILY_LIMIT_MINUTES,
} from './routeStats.js';

/**
 * paidCrossings — where the paid day crosses 8, 10 and 12 hours
 * (Dana, Dec 17, 2026). Pure; scripts/test-similar-waypoints.mjs
 * proves the math.
 *
 * Paid time is the stats cards' definition (routeStats, 2c6eb72):
 * 722 + raw 721 + 744 minus the 30-minute lunch. On a live day that
 * is the clock from clock-in, paused only for lunch — breaks are
 * paid. Penalty is the code's existing daily definition, the part
 * past 10 paid hours (routeStats PENALTY_DAY_MINUTES); weekly past-56
 * is not shown here because this screen does not reliably know the
 * whole week, and guessing at it would be worse than leaving it to
 * the workweek card.
 *
 * Lunch, honestly:
 *  - Recorded: the paid clock pauses for the actual recorded lunch.
 *  - Not recorded yet: a 30-minute lunch is assumed still to come
 *    before the crossing, and the line says so. If the crossing is
 *    already behind the carrier with no lunch recorded, no lunch is
 *    invented retroactively.
 *
 * The crossing time is placed on the predicted waypoint chain
 * (similar-day segments at today's pace when available, the fallback
 * chain otherwise): the stop named is the one the carrier is headed
 * to when the paid clock gets there, or the office if it lands in PM
 * office time. Information, not pressure — plain lines, no warnings.
 */

const MIN = 60000;

// Under-eight heads-up (Dana, Dec 17, 2026): only when the projection
// finishes at least this many paid minutes under 8. A few minutes
// under is noise in any projection and gets the plain line only;
// a quarter hour is real time the carrier may want to know about.
export const UNDER_EIGHT_HEADS_UP_MINUTES = 15;
export const PAID_BREAK_MINUTES = 20; // 2 x 10, same total End of Tour uses

/**
 * Typical PM office (744) minutes from this route's history.
 *
 * The estimate is the route MEDIAN of the recent plausible samples
 * (prediction study recommendation 3, Dec 27, 2026: on the study's
 * backtest the median's median absolute error was 2.0 minutes
 * against 5.5 for the P85 figure, which overpredicts a typical day
 * by about 4 to 5). `used` is that median, the number every
 * point-estimate consumer shares (predictionService's point
 * clock-out, the waypoint crossings). P85 is still returned, but
 * only as the labeled cushion inside the safe clock-out headline:
 * predictionService adds it to the headline instead of `used`, so
 * the supervisor number never reads P85 as the expected 744 and
 * never moves earlier through the split. Shared by
 * predictionService and the waypoint crossing so both draw from
 * the same samples.
 */
export function typicalPmOfficeMinutes(history) {
  const samples = (history || [])
    .map((d) => Number(d?.pmOfficeTime ?? d?.pm_office_time ?? 0) || 0)
    .filter((v) => v > 0 && v <= 60)
    .slice(0, 30);
  if (!samples.length) return { used: 0, median: 0, avg: 0, p85: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const avg = Math.round(sorted.reduce((s, n) => s + n, 0) / sorted.length);
  const mid = Math.floor(sorted.length / 2);
  const median = Math.round(
    sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  );
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(0.85 * sorted.length) - 1));
  const p85 = Math.round(sorted[idx]);
  return { used: median, median, avg, p85 };
}

function lunchIntervals(breakEvents) {
  return (breakEvents || [])
    .filter((ev) => ev?.kind === 'lunch')
    .map((ev) => [Number(ev.startTime), Number(ev.endTime)])
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
}

function lunchOverlapMinutes(intervals, fromMs, toMs) {
  return intervals.reduce((sum, [s, e]) => {
    const overlap = Math.min(toMs, e) - Math.max(fromMs, s);
    return sum + (overlap > 0 ? overlap / MIN : 0);
  }, 0);
}

/**
 * Wall-clock moment the paid clock reaches `targetMinutes`.
 * Returns { timeMs, assumedLunch }.
 */
export function paidCrossingTime({ startMs, targetMinutes, breakEvents = [], nowMs = null }) {
  const intervals = lunchIntervals(breakEvents);
  if (intervals.length) {
    // Fixed point: every lunch minute before the crossing pushes the
    // crossing a minute later (a crossing that would land inside
    // lunch lands after it, which is what a paused clock means).
    let wall = startMs + targetMinutes * MIN;
    for (let i = 0; i < 5; i++) {
      wall = startMs + (targetMinutes + lunchOverlapMinutes(intervals, startMs, wall)) * MIN;
    }
    return { timeMs: wall, assumedLunch: false };
  }
  const withoutLunch = startMs + targetMinutes * MIN;
  if (nowMs && nowMs >= withoutLunch) {
    return { timeMs: withoutLunch, assumedLunch: false };
  }
  return { timeMs: withoutLunch + LUNCH_MINUTES * MIN, assumedLunch: true };
}

/**
 * Place the 8/10/12 paid-hour crossings on today's predicted chain.
 *
 * @param {object} args
 * @param {number} args.startMs       Clock-in.
 * @param {Array}  args.stops         [{ name, timeMs }] in route order,
 *                                    actuals where completed, predicted
 *                                    after; last is the return to PO.
 * @param {number} args.pmOfficeMinutes  Typical 744 after the return.
 * @param {Array}  args.breakEvents
 * @param {number} args.nowMs
 * @returns { finishMs, underEight, crossings: [{ hours, timeMs,
 *            where, assumedLunch }] } — 10 and 12 only when the
 *            projection actually reaches them.
 */
export function paidHourCrossings({
  startMs,
  stops = [],
  pmOfficeMinutes = 0,
  breakEvents = [],
  nowMs = null,
  // True only when the caller actually knows break status (the
  // carrier has recorded breaks/lunch in the app today). No recorded
  // events does not mean no breaks taken, so remaining breaks are
  // never invented from silence.
  breakStatusKnown = false,
} = {}) {
  const clean = (stops || [])
    .filter((s) => s && Number.isFinite(s.timeMs))
    .reduce((acc, s) => {
      // A chain never runs backwards, whatever one bad timestamp says.
      const prev = acc.at(-1);
      acc.push({ ...s, timeMs: prev ? Math.max(s.timeMs, prev.timeMs) : s.timeMs });
      return acc;
    }, []);
  if (!Number.isFinite(startMs) || !clean.length) return null;

  const returnMs = clean.at(-1).timeMs;
  const finishMs = returnMs + Math.max(0, pmOfficeMinutes) * MIN;

  const whereAt = (timeMs) => {
    if (timeMs > returnMs) return 'back at the office, in PM office time';
    const next = clean.find((s) => s.timeMs >= timeMs);
    if (!next) return 'back at the office, in PM office time';
    // Right at a stop (within a few minutes) reads better than
    // "headed to" the stop you are standing at.
    return Math.abs(next.timeMs - timeMs) <= 4 * MIN
      ? `about ${next.name}`
      : `on the way to ${next.name}`;
  };

  const crossings = [];
  for (const target of [PAID_DAY_MINUTES, PENALTY_DAY_MINUTES, DAILY_LIMIT_MINUTES]) {
    const { timeMs, assumedLunch } = paidCrossingTime({
      startMs, targetMinutes: target, breakEvents, nowMs,
    });
    if (timeMs > finishMs) break; // not reached: not shown, no clutter
    crossings.push({
      hours: target / 60,
      timeMs,
      where: whereAt(timeMs),
      assumedLunch,
    });
  }

  const eight = paidCrossingTime({
    startMs, targetMinutes: PAID_DAY_MINUTES, breakEvents, nowMs,
  });
  const minutesUnderEight = Math.round((eight.timeMs - finishMs) / MIN);
  const recordedBreakMinutes = Math.round(
    (breakEvents || [])
      .filter((ev) => ev?.kind === 'break')
      .reduce((sum, ev) => sum + (Number(ev.seconds) ? Number(ev.seconds) / 60
        : Math.max(0, Number(ev.endTime) - Number(ev.startTime)) / MIN), 0)
  );
  return {
    finishMs,
    returnMs,
    underEight: crossings.length === 0,
    minutesUnderEight,
    underEightHeadsUp:
      crossings.length === 0 && minutesUnderEight >= UNDER_EIGHT_HEADS_UP_MINUTES,
    assumedLunch: eight.assumedLunch,
    breakInfo: breakStatusKnown
      ? {
          lunchTaken: lunchIntervals(breakEvents).length > 0,
          breakMinutesLeft: Math.max(0, PAID_BREAK_MINUTES - recordedBreakMinutes),
        }
      : null,
    crossings,
  };
}

/** Plain lines for the waypoint screen. `fmt` formats a Date. */
export function describePaidCrossings(result, fmt) {
  if (!result) return [];
  if (result.underEightHeadsUp) {
    // One clean area, information only: the time, Dana's own
    // suggestion, and breaks only when the app really knows them.
    const done = result.finishMs > result.returnMs
      ? `back about ${fmt(new Date(result.returnMs))} and done about ${fmt(new Date(result.finishMs))}`
      : `back about ${fmt(new Date(result.returnMs))}`;
    const lines = [
      `At this pace you're ${done}, roughly ${result.minutesUnderEight} minutes under 8. Looks like you're going to finish early. Maybe some route maintenance?`,
    ];
    if (result.breakInfo) {
      const parts = [];
      if (result.breakInfo.breakMinutesLeft > 0) {
        parts.push(`${result.breakInfo.breakMinutesLeft} minutes of paid breaks still yours`);
      }
      parts.push(result.breakInfo.lunchTaken ? 'lunch taken' : 'lunch not recorded yet');
      lines.push(`Recorded here: ${parts.join(', ')}. Your breaks are yours either way.`);
    } else if (result.assumedLunch) {
      lines.push('That assumes your 30-minute lunch still to come. Breaks are paid.');
    }
    return lines;
  }
  if (result.underEight) {
    return [`Projected finish under 8 paid hours, about ${fmt(new Date(result.finishMs))} with PM office time in.`];
  }
  const lines = result.crossings.map((c) => {
    const label =
      c.hours === 8 ? '8 paid hours'
      : c.hours === 10 ? '10 paid hours, penalty time starts'
      : '12 paid hours';
    return `${label} at about ${fmt(new Date(c.timeMs))}, ${c.where}.`;
  });
  if (result.crossings.some((c) => c.assumedLunch)) {
    lines.push('Lunch not recorded yet, so that assumes your 30-minute lunch still to come. Breaks are paid.');
  }
  return lines;
}
