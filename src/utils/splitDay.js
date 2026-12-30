/**
 * splitDay — the "Back to Office" split day (Dana, Dec 24, 2026).
 *
 * Some days the mail itself splits the day in two: the DPS or the
 * trucks run late, management sends carriers out with packages first,
 * then back in to case, then out again. The day runs street, office,
 * street. Back to Office is the honest way to log that: pause the
 * 721, run real office time (722 casing, or 744 when it is PM work),
 * then Back Out to Street starts the next 721 segment. Both street
 * segments are the day's street time; both office parts are the
 * day's office time.
 *
 * The marker rides the day's daily_log JSON (route_history.daily_log,
 * mapped both ways as dailyLog), the same as the sideways marker, so
 * there is no new column and no migration. Two keys:
 *  - splitDay: set the first time the carrier PICKS office work
 *    (722 or 744) from the Back to Office choice, and never unset
 *    that day. (Build .110, checklist item 117: the stamp used to
 *    land on the Back to Office tap itself, before the choice, so
 *    backing out with "Never mind" still cost the day its street
 *    learning. Backing out now leaves the day unsplit.)
 *  - splitDayAt: ISO time the carrier first picked office work.
 *
 * The carrier is told this at the Back to Office step, in the app:
 * picking office work makes today a split day, the app will not
 * learn street times from today, totals and pay still count, and
 * office casing still counts.
 *
 * Learning rule (Dana, Dec 24, 2026), applied everywhere a street
 * pool is built, the same places sideways days are handled:
 *  - Street model: a split day is OUT. The street total mixes a
 *    packages-only run with a mail run, so it is not the route's
 *    normal street day (utils/assistance.js pools, the prediction
 *    filter in predictionService, and waypoint segment learning in
 *    waypointHistoryService all leave the day out).
 *  - Office learning COUNTS the day, mid-day 722 casing included:
 *    casing is casing, and the day's actual office minutes (morning
 *    plus the mid-day segment) are real office data. The office
 *    pairs in departPrediction do NOT filter on this marker.
 *  - The day still counts where a worked day should count: it saves
 *    normally at End Tour, shows in Day History, and pay figures it
 *    like any other day (payEstimate and routeStats never read this
 *    marker).
 */

const logOf = (day) => day?.dailyLog ?? day?.daily_log ?? null;

/** True when the day was split with Back to Office at any point. */
export function isSplitDay(day) {
  return logOf(day)?.splitDay === true;
}

/**
 * A new dailyLog with the split marker set. The stamp is written the
 * first time only; the rest of the log rides along untouched.
 */
export function withSplitDay(dailyLog, atIso = null) {
  const base = { ...(dailyLog || {}) };
  return {
    ...base,
    splitDay: true,
    splitDayAt: base.splitDayAt || atIso || null,
  };
}

/**
 * Minutes in one operation_codes segment row. An ended row carries
 * its recorded duration_minutes; a still-running row counts its
 * elapsed time up to nowMs. Bad rows count 0.
 */
export function segmentMinutes(row, nowMs = Date.now()) {
  if (!row) return 0;
  if (row.end_time) {
    return Math.max(0, Math.round(Number(row.duration_minutes) || 0));
  }
  const start = new Date(row.start_time).getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.round((nowMs - start) / 60000));
}

/** Total minutes across segment rows (one code, or a whole day). */
export function sumSegmentMinutes(rows, nowMs = Date.now()) {
  return (rows || []).reduce((sum, row) => sum + segmentMinutes(row, nowMs), 0);
}

/**
 * The day's actual office minutes for office learning and the End
 * Tour write: the morning AM office (route start to the first 721,
 * the value captured at Start Route) PLUS any mid-day 722 segments.
 * On a normal day the second part is 0 and this is just the morning.
 */
export function totalOfficeMinutes(morningMinutes, officeRows, nowMs = Date.now()) {
  const morning = Math.max(0, Math.round(Number(morningMinutes) || 0));
  return morning + sumSegmentMinutes(officeRows, nowMs);
}

const TIMELINE_CODE_NAMES = {
  '722': 'AM Office',
  '721': 'Street Time',
  '736': 'Relay Assistance',
  '732': 'Collections',
  '744': 'PM Office',
  'DCAS': 'Cased Another Route',
};

/**
 * Plain timeline rows for the End of Day Review: today's
 * operation-code segments in start order, each with its code, name,
 * start, end (null while still running), and minutes. This is what
 * makes a forgotten Back Out visible at the end of the day.
 */
export function buildTimeline(rows, nowMs = Date.now()) {
  return (rows || [])
    .filter((r) => r?.code && r?.start_time)
    .slice()
    .sort((a, b) => new Date(a.start_time) - new Date(b.start_time))
    .map((r) => ({
      code: r.code,
      codeName: r.code_name || TIMELINE_CODE_NAMES[r.code] || 'Unknown',
      startTime: r.start_time,
      endTime: r.end_time || null,
      minutes: segmentMinutes(r, nowMs),
      active: !r.end_time,
    }));
}
