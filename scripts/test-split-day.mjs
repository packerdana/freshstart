import assert from 'node:assert/strict';

import {
  isSplitDay,
  withSplitDay,
  segmentMinutes,
  sumSegmentMinutes,
  totalOfficeMinutes,
  buildTimeline,
} from '../src/utils/splitDay.js';
import { helpAdjustedStreetMinutes } from '../src/utils/assistance.js';
import { officeResidualsFromHistory, officePaceFromHistory } from '../src/utils/departPrediction.js';
import { dayPaidMinutes } from '../src/utils/payEstimate.js';

/**
 * Back to Office split days (Dana, Dec 24, 2026): the trucks or the
 * DPS run late, carriers deliver packages first, come back in to
 * case, then go out again. The day runs street, office, street. These
 * tests pin the marker contract, the segment math the day's totals
 * are built from (street = every 721 segment summed; office =
 * morning plus the mid-day 722 segments), the learning rule Dana
 * approved (street learning leaves the day out, office learning
 * counts it, pay never reads the marker), and the End of Day
 * timeline shape.
 *
 * The street-pool exclusion in predictionService's filter and the
 * waypoint-history date filter read the same isSplitDay predicate on
 * the route_history row's daily_log; the predicate is pinned here on
 * both field spellings.
 */

// --- Marker contract --------------------------------------------------
assert.equal(isSplitDay({ dailyLog: { splitDay: true } }), true);
assert.equal(isSplitDay({ daily_log: { splitDay: true } }), true);
assert.equal(isSplitDay({ dailyLog: { splitDay: false } }), false);
assert.equal(isSplitDay({ dailyLog: {} }), false);
assert.equal(isSplitDay({ dailyLog: null }), false);
assert.equal(isSplitDay({}), false);
assert.equal(isSplitDay(null), false);
assert.equal(isSplitDay(undefined), false);
// A sideways day is not a split day and the other way around: the
// two markers are independent keys in the same log.
assert.equal(isSplitDay({ dailyLog: { sideways: true } }), false);

const morningLog = { lateMail: false, notes: '' };
const marked = withSplitDay(morningLog, '2026-12-24T15:00:00.000Z');
assert.equal(marked.splitDay, true);
assert.equal(marked.splitDayAt, '2026-12-24T15:00:00.000Z');
assert.equal(marked.lateMail, false); // the rest of the log rides along
assert.equal(morningLog.splitDay, undefined); // input not mutated

const markedAgain = withSplitDay(marked, '2026-12-24T18:30:00.000Z');
assert.equal(markedAgain.splitDay, true);
assert.equal(markedAgain.splitDayAt, '2026-12-24T15:00:00.000Z'); // first stamp kept

// --- Street segment summing --------------------------------------------
const NOW = Date.parse('2026-12-24T16:45:00.000Z');
const streetRun1 = {
  code: '721', start_time: '2026-12-24T14:00:00.000Z',
  end_time: '2026-12-24T15:30:00.000Z', duration_minutes: 90,
};
const streetRun2 = {
  code: '721', start_time: '2026-12-24T16:00:00.000Z',
  end_time: null, duration_minutes: null,
};
assert.equal(segmentMinutes(streetRun1, NOW), 90); // ended: recorded duration
assert.equal(segmentMinutes(streetRun2, NOW), 45); // running: elapsed to now
assert.equal(segmentMinutes(null, NOW), 0);
assert.equal(segmentMinutes({ code: '721', start_time: 'not-a-date', end_time: null }, NOW), 0);
// Both runs together are the day's street time: this is the sum the
// fixed Start Route accumulation and the End Tour write rely on.
assert.equal(sumSegmentMinutes([streetRun1, streetRun2], NOW), 135);
assert.equal(sumSegmentMinutes([], NOW), 0);
assert.equal(sumSegmentMinutes(null, NOW), 0);

// --- Office total: morning plus mid-day 722 -----------------------------
const casingSegment = {
  code: '722', start_time: '2026-12-24T15:30:00.000Z',
  end_time: '2026-12-24T16:00:00.000Z', duration_minutes: 30,
};
// Morning 55 + a 30-minute mid-day casing segment = 85 actual office
// minutes for the day. That is the number office learning must see.
assert.equal(totalOfficeMinutes(55, [casingSegment], NOW), 85);
// A normal day has no mid-day segments: the morning stands alone.
assert.equal(totalOfficeMinutes(55, [], NOW), 55);
assert.equal(totalOfficeMinutes(0, [casingSegment], NOW), 30);
assert.equal(totalOfficeMinutes(null, null, NOW), 0);

// --- Learning exclusion: street pool -------------------------------------
// Ten plain days at 400 street minutes set the reference median; the
// split day at 500 (two runs summed) must come out null and must not
// move the pool.
const plainDay = (date, street) => ({ date, streetTime: street });
const splitDayRow = (date, street) => ({ date, streetTime: street, dailyLog: { splitDay: true } });
const pool = [];
for (let i = 1; i <= 10; i++) pool.push(plainDay(`2026-12-${String(i).padStart(2, '0')}`, 400));
pool.push(splitDayRow('2026-12-11', 500));
const adjusted = helpAdjustedStreetMinutes(pool);
assert.equal(adjusted[10], null); // split day teaches no street time
assert.equal(adjusted[0], 400); // plain days untouched
assert.ok(adjusted.slice(0, 10).every((v) => v === 400));

// --- Office pools: a split day COUNTS (Dana's ruling) ---------------------
// The mid-day casing is real casing, so the split day's office pair
// (morning + mid-day segment, already summed into officeTime by the
// End Tour write) feeds the residuals and the pace factor like any
// other day.
const officeDay = (date, actual, predicted, extra = {}) => ({
  date, officeTime: actual, predictedOfficeTime: predicted, ...extra,
});
const officeHistory = [
  officeDay('2026-12-01', 80, 90),
  officeDay('2026-12-02', 85, 90, { dailyLog: { splitDay: true } }),
  officeDay('2026-12-03', 100, 90),
];
assert.deepEqual(officeResidualsFromHistory(officeHistory), [-10, -5, 10]);
const pace = officePaceFromHistory([
  ...Array.from({ length: 5 }, (_, i) => officeDay(`2026-12-0${i + 1}`, 90, 100)),
  officeDay('2026-12-06', 85, 100, { dailyLog: { splitDay: true } }),
]);
assert.equal(pace.daysUsed, 6); // the split day is a full sixth pair
assert.ok(Math.abs(pace.factor - 535 / 600) < 1e-9);

// --- The day still counts: pay ---------------------------------------------
// A split day is a worked day. Pay never reads the marker. Same
// fixture shape as the sideways pay pin: office 60 + PM 1 + street
// 658 (two runs summed) with no assistance = 719 gross, and since
// the Dec 27, 2026 pay alignment dayPaidMinutes counts it under
// the shared rule, lunch out: 689 paid minutes.
const workedSplit = {
  date: '2026-12-24',
  officeTime: 60,
  pmOfficeTime: 1,
  streetTime: 658,
  assistanceMinutes: 0,
  dailyLog: { splitDay: true },
};
assert.equal(dayPaidMinutes(workedSplit), 689);

// --- End of Day timeline ------------------------------------------------------
// Rows come back in start order with names and minutes, break rows
// and junk filtered by the caller/shape, a still-running segment
// marked active so a forgotten Back Out is visible.
const timeline = buildTimeline([
  { code: '721', code_name: 'Street Time', start_time: '2026-12-24T16:00:00.000Z', end_time: null, duration_minutes: null },
  { code: '722', code_name: null, start_time: '2026-12-24T13:05:00.000Z', end_time: '2026-12-24T14:00:00.000Z', duration_minutes: 55 },
  streetRun1,
  casingSegment,
  { code: '744', code_name: 'PM Office', start_time: '2026-12-24T15:30:00.000Z', end_time: '2026-12-24T15:35:00.000Z', duration_minutes: 5 },
  { start_time: '2026-12-24T12:00:00.000Z' }, // no code: not a segment
], NOW);
assert.deepEqual(timeline.map((s) => s.code), ['722', '721', '722', '744', '721']);
assert.equal(timeline[0].codeName, 'AM Office'); // fallback name fills a null code_name
assert.equal(timeline[0].minutes, 55);
assert.equal(timeline[1].minutes, 90);
assert.equal(timeline[4].active, true); // second street run still open
assert.equal(timeline[4].minutes, 45);
assert.equal(timeline[4].endTime, null);
assert.ok(timeline.slice(0, 4).every((s) => s.active === false));
assert.deepEqual(buildTimeline(null, NOW), []);
assert.deepEqual(buildTimeline([], NOW), []);

console.log('split-day ok: marker, segment sums, office total, street out / office in, timeline');
