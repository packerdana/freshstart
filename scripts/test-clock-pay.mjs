import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { clockEndsOfDay } from '../src/utils/dayMarks.js';
import { paidMinutesOfDay, paidHoursMinutesOfDay, workweekHours } from '../src/utils/routeStats.js';
import { dayPaidMinutes, splitDayHours } from '../src/utils/payEstimate.js';

/**
 * The pay figures answer to the clock (Dana, Dec 29, 2026,
 * checklist item 96, build .95). Build .94 anchored the Daily
 * Timeline total on the day's clock span and deliberately left
 * pay alone; Dana then had his Virtual Timecard read live and
 * compared. The post office's own figures (hundredths converted):
 * Dec 29 BT 07.50 / ET 16.40 / Work 08.40 / OT 00.40; Dec 28
 * 7:30 / 18:41 (18:25 by the app) / 10:41 / OT 02.00 + Penalty
 * 00.41; Dec 26 07.25 / 18.29 / 10.54 / OT 120 + Penalty 00.54.
 * The app's clock-outs matched to the minute all three days and
 * the .94 totals matched Work for the 28th and 29th, but the
 * app's overtime still ran on the timer-piece sum and read low:
 * stored 2, 133, 110 against true past-eight figures of 24,
 * 145, 152. Dana's word: "I want it to match what the post
 * office has." Now the paid base in routeStats runs the same
 * clockAnchoredTotal anchor (.94's helper, ends read by the one
 * clockEndsOfDay), so overtime and penalty split a clock-true
 * paid figure by the existing rules. The special rulings (leave
 * fill, recovered, salvaged, hand-added) keep their own figures.
 */

// The shared ends reader: both spellings, the stale-capture rule.
{
  assert.deepEqual(
    clockEndsOfDay({
      date: '2026-12-29',
      dailyLog: { morningPrediction: { date: '2026-12-29', inputs: { startTime: '07:30' } } },
      actualClockOut: '16:24',
    }),
    { beginTime: '07:30', clockOutTime: '16:24' },
  );
  assert.deepEqual(
    clockEndsOfDay({
      date: '2026-12-29',
      daily_log: { morningPrediction: { date: '2026-12-29', inputs: { startTime: '07:30' } } },
      actual_clock_out: '16:24',
    }),
    { beginTime: '07:30', clockOutTime: '16:24' },
    'snake_case rows read the same',
  );
  assert.equal(
    clockEndsOfDay({
      date: '2026-12-29',
      dailyLog: { morningPrediction: { date: '2026-12-28', inputs: { startTime: '07:30' } } },
      actualClockOut: '16:24',
    }).beginTime,
    null,
    'a capture stamped for another date is not this day\'s begin',
  );
  assert.equal(
    clockEndsOfDay({
      date: '2026-12-26',
      dailyLog: { morningPrediction: { date: '2026-12-26', clockOut: '18:09' } },
      actualClockOut: '18:17',
    }).beginTime,
    null,
    'a capture with no inputs object (the old shape) carries no begin in the saved record',
  );
  assert.deepEqual(clockEndsOfDay(null), { beginTime: null, clockOutTime: null });
}
console.log('clock ends reader ok');

// Dana's three verified days, in the routeStats day shape.
const dec29 = {
  date: '2026-12-29', officeTime: 75, streetTime: 435, pmOfficeTime: 2,
  actualClockOut: '16:24',
  dailyLog: { morningPrediction: { date: '2026-12-29', inputs: { startTime: '07:30' } } },
};
const dec28 = {
  date: '2026-12-28', officeTime: 126, streetTime: 514, pmOfficeTime: 3,
  actualClockOut: '18:25',
  dailyLog: { morningPrediction: { date: '2026-12-28', inputs: { startTime: '07:30' } } },
};
const dec26 = {
  date: '2026-12-26', officeTime: 70, streetTime: 547, pmOfficeTime: 3,
  actualClockOut: '18:17',
  // The known unanchorable day: the capture is the old shape
  // with no inputs object. Dana entered a 7:15 begin that
  // morning (the post office's BT 07.25 confirms it), but that
  // version never carried what he typed into the saved record,
  // so no begin is on record for the day.
  dailyLog: { morningPrediction: { date: '2026-12-26', clockOut: '18:09', officeMinutes: 70 } },
};

// (1) Dec 29: paid 504 (the post office's Work 08.40), OT 24,
// penalty 0 -- against the piece sum's 482 paid and the stored
// column's 2. Every pay entry point agrees.
{
  assert.equal(paidMinutesOfDay(dec29, 30), 504);
  assert.equal(paidHoursMinutesOfDay(dec29, 30), 504);
  assert.equal(dayPaidMinutes(dec29, 30), 504);
  const split = splitDayHours(504 / 60, '2026-12-29');
  assert.equal(Math.round(split.overtime * 60), 24, 'overtime is the post office\'s 00.40');
  assert.equal(split.penalty, 0);
  // The unanchored twin (no capture, no clock-out) keeps the
  // piece figure exactly: 512 pieces, lunch 30 out.
  const twin = { date: '2026-12-29', officeTime: 75, streetTime: 435, pmOfficeTime: 2 };
  assert.equal(paidMinutesOfDay(twin, 30), 482);
}
console.log('dec 29 anchored pay ok');

// (2) Dec 28: paid 625 (Work 10.41), split OT 120 / penalty 25
// by the pay bands; the workweek card's own split of the same
// base is past-8 cumulative (145) with past-10 (25) inside it,
// its rule unchanged.
{
  assert.equal(paidMinutesOfDay(dec28, 30), 625);
  assert.equal(dayPaidMinutes(dec28, 30), 625);
  const split = splitDayHours(625 / 60, '2026-12-28');
  assert.equal(Math.round(split.overtime * 60), 120);
  assert.equal(Math.round(split.penalty * 60), 25);
  const twin = { date: '2026-12-28', officeTime: 126, streetTime: 514, pmOfficeTime: 3 };
  assert.equal(paidMinutesOfDay(twin, 30), 613, 'the piece figure the app used to pay');
}
console.log('dec 28 anchored pay ok');

// (3) The workweek card over Dana's verified week (Sat Dec 26
// to Fri Jan 1): each day carries its anchored (or fallback)
// paid figure, and the card's totals split that base.
{
  const week = workweekHours([dec26, dec28, dec29], new Date(2026, 11, 29, 12), {}, 30);
  const byKey = Object.fromEntries(week.days.map((d) => [d.key, d.paidMinutes]));
  assert.equal(byKey['2026-12-29'], 504);
  assert.equal(byKey['2026-12-28'], 625);
  assert.equal(byKey['2026-12-26'], 590, 'Dec 26 keeps its piece figure: the begin Dana entered was never carried into the saved record');
  assert.equal(week.overtimeMinutes, 24 + 145 + 110, 'past-8 on the anchored base');
  assert.equal(week.penaltyMinutes, 25, 'past-10 on the anchored base');
  assert.equal(week.totalMinutes, 504 + 625 + 590);
}
console.log('workweek anchored split ok');

// (4) Helping: the span already contains the carrier's helping
// time, so it comes off the anchored own-route figure and the
// caller's add-back lands the day total on the span. The split
// still sums.
{
  assert.equal(paidMinutesOfDay(dec29, 30, 60), 444, 'anchored total minus the helping the caller adds back');
  const week = workweekHours([dec29], new Date(2026, 11, 29, 12), { '2026-12-29': { minutes: 60 } }, 30);
  assert.equal(week.days[0].routePaidMinutes, 444);
  assert.equal(week.days[0].offRouteMinutes, 60);
  assert.equal(week.days[0].paidMinutes, 504, 'the split sums to the clock total');
  assert.equal(week.overtimeMinutes, 24);
}
console.log('helping on the anchor ok');

// (5) Inside the December exclusion (Dec 24, 2026, inside Nov
// 28-Dec 25): the pay bands suppress penalty on the anchored
// base, all past-8 pays as overtime. The workweek card's split
// rule is NOT the pay bands and does not change: its past-10
// column stays the mechanical figure on the same base.
{
  const dec24 = {
    date: '2026-12-24', officeTime: 37, streetTime: 512, pmOfficeTime: 3,
    actualClockOut: '18:35',
    dailyLog: { morningPrediction: { date: '2026-12-24', inputs: { startTime: '07:30' } } },
  };
  assert.equal(dayPaidMinutes(dec24, 30), 635, 'span 665, lunch 30 out');
  const split = splitDayHours(635 / 60, '2026-12-24');
  assert.equal(split.penalty, 0, 'no penalty inside the exclusion, on the anchored base too');
  assert.equal(Math.round(split.overtime * 60), 155, 'all past-8 as overtime inside the window');
  const week = workweekHours([dec24], new Date(2026, 11, 24, 12), {}, 30);
  assert.equal(week.overtimeMinutes, 155);
  assert.equal(week.penaltyMinutes, 35, 'the workweek past-10 column keeps its mechanical rule (Dana\'s Dec 29 ruling stands)');
}
console.log('december exclusion on the anchor ok');

// (6) The lunch figure is the day's own: a No lunch taken day
// keeps the whole span; a sub-8 day anchors and splits clean.
{
  const noLunch = { ...dec29, dailyLog: { noLunch: true, morningPrediction: dec29.dailyLog.morningPrediction } };
  assert.equal(paidMinutesOfDay(noLunch, 30), 534, 'the whole span counts when no lunch was taken');
  const short = {
    date: '2026-12-29', officeTime: 60, streetTime: 300, pmOfficeTime: 10,
    actualClockOut: '14:00',
    dailyLog: { morningPrediction: { date: '2026-12-29', inputs: { startTime: '07:30' } } },
  };
  assert.equal(paidMinutesOfDay(short, 30), 360, 'span 390, lunch 30 out');
  const split = splitDayHours(360 / 60, '2026-12-29');
  assert.equal(split.overtime, 0);
  assert.equal(split.penalty, 0);
}
console.log('lunch figure and sub-8 ok');

// (7) Wiring: the anchor lives in the one paid base; the End of
// Tour save writes clock-true overtime and hands the day
// details the span; tonight's pay estimate carries the
// clock-out so it anchors like tomorrow's row; grading and the
// model never read the paid base.
{
  const routeStatsSrc = readFileSync('src/utils/routeStats.js', 'utf8');
  assert.ok(routeStatsSrc.includes('clockAnchoredTotal'), 'routeStats runs the .94 anchor');
  assert.ok(routeStatsSrc.includes('clockEndsOfDay'), 'routeStats reads the ends by the shared reader');

  const todaySrc = readFileSync('src/components/screens/TodayScreen.jsx', 'utf8');
  assert.ok(todaySrc.includes('anchored - PAID_DAY_MINUTES'), 'the stored overtime write is the anchored figure past eight');
  const dayDetailsAt = todaySrc.indexOf('dayDetails: {');
  assert.ok(dayDetailsAt > 0 && todaySrc.slice(dayDetailsAt, dayDetailsAt + 1600).includes('clockAnchoredTotal'),
    'the day details gross is the clock span when the day recorded one');

  const payCardSrc = readFileSync('src/components/shared/eod/EstimatedPayCard.jsx', 'utf8');
  assert.ok(payCardSrc.includes('actualClockOut: reportData.actualClockOut'), 'tonight\'s estimate entry carries the clock-out');

  for (const f of ['src/utils/predictionAccuracy.js', 'src/services/predictionService.js']) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!src.includes('paidMinutesOfDay') && !src.includes('paidHoursMinutesOfDay'),
      `${f} never reads the paid base`);
  }
}
console.log('clock pay wiring ok');
