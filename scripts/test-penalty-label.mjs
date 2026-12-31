import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { paidMinutesOfDay, workweekHours } from '../src/utils/routeStats.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * The Stats workweek card calls past-10 time Penalty (Dana,
 * Dec 30, 2026, checklist item 98, build .96). Dana phone-checked
 * .95, sent the screenshot of the workweek card, and his word
 * was: "the stats page where it says over 10 here can you change
 * the wording to penalty." Words only: the figure under the
 * label is routeStats' penaltyMinutes, the mechanical sum of
 * minutes past 10 paid hours in a day across the week's logged
 * days, and its computation does not change at all. The
 * December exclusion is untouched: inside Nov 28-Dec 25 those
 * minutes are counted mechanically and are not paid penalty,
 * and the pay bands in payEstimate keep that distinction
 * exactly as .95 left them. The Hours by week list showed the
 * identical figure as "past 10 a day" and takes the same word;
 * no other carrier-visible surface names this figure with a
 * past-10 phrase (the End of Day report's Penalty Overtime is
 * the pay-band figure, already named Penalty, and is not this
 * figure).
 */

// The label itself, by source read: the workweek card's fourth
// figure is headed Penalty, the old wording is gone from both
// surfaces, and the figure binding under the label is the same
// penaltyMinutes it always was.
{
  const stats = readFileSync('src/components/screens/StatsScreen.jsx', 'utf8');
  assert.ok(
    stats.includes('<p className="text-xs text-gray-600">Penalty</p>'),
    'the workweek card fourth figure is headed Penalty',
  );
  assert.ok(
    stats.includes('formatDurationMinutes(weekHours.penaltyMinutes)'),
    'the figure under the Penalty label is still weekHours.penaltyMinutes',
  );
  assert.ok(!stats.includes('Past 10/day'), 'the old card label is gone');
  assert.ok(!stats.includes('past 10 a day'), 'the old Hours by week wording is gone');
  assert.ok(
    stats.includes('${formatDurationMinutes(w.penaltyMinutes)} penalty'),
    'Hours by week names the same figure penalty',
  );
}
console.log('penalty label wording ok');

// The figure's computation is unchanged, replayed over Dana's
// verified week of Dec 26 (the screenshot's own week) with the
// Dec 26 begin the one-day patch restored: paid 632 / 625 /
// 504, so the past-10 sum is 32 + 25 + 0 = 57, the 57m his
// screenshot showed under the old label.
{
  const dec26 = {
    date: '2026-12-26', officeTime: 70, streetTime: 547, pmOfficeTime: 3,
    actualClockOut: '18:17',
    dailyLog: { morningPrediction: { date: '2026-12-26', inputs: { startTime: '07:15' } } },
  };
  const dec28 = {
    date: '2026-12-28', officeTime: 126, streetTime: 514, pmOfficeTime: 3,
    actualClockOut: '18:25',
    dailyLog: { morningPrediction: { date: '2026-12-28', inputs: { startTime: '07:30' } } },
  };
  const dec29 = {
    date: '2026-12-29', officeTime: 75, streetTime: 435, pmOfficeTime: 2,
    actualClockOut: '16:24',
    dailyLog: { morningPrediction: { date: '2026-12-29', inputs: { startTime: '07:30' } } },
  };
  assert.equal(paidMinutesOfDay(dec26, 30), 632, 'Dec 26 anchors on the restored 7:15 begin');
  assert.equal(paidMinutesOfDay(dec28, 30), 625);
  assert.equal(paidMinutesOfDay(dec29, 30), 504);
  const week = workweekHours([dec26, dec28, dec29], new Date(2026, 11, 29, 12), {}, 30);
  assert.equal(week.penaltyMinutes, 57, 'past-10 sum unchanged: 32 + 25 + 0');
  assert.equal(week.overtimeMinutes, 152 + 145 + 24, 'past-8 cumulative unchanged on the same base');
  assert.equal(week.totalMinutes, 632 + 625 + 504);
}
console.log('penalty figure replay ok');

assert.equal(RELEASES[0].id, '2026.12.113', "What's New entry for the current build is on top");
console.log('penalty label pins ok');
