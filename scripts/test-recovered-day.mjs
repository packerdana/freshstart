import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  pickEndEvidence,
  evidenceSentence,
  isReturnToOfficeWaypoint,
  groupOrphanDays,
  groupUnsavedStreetDays,
  hasCompletionSave,
  withRecoveredStamp,
  isRecoveredDay,
  orphanSnoozeKey,
  isOrphanSnoozed,
  RECOVERED_EXCLUSION_REASON,
} from '../src/utils/recoveredDay.js';
import {
  paidMinutesOfDay,
  paidHoursMinutesOfDay,
  usableDays,
  usablePaidDays,
  workweekHours,
} from '../src/utils/routeStats.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';

/**
 * Recovered days (team proposal, Dec 27, 2026; checklist item 7).
 * A carrier who forgets End Tour leaves a street session open on
 * a past date; getActiveSession only looks at today, so the day
 * never lands in history. The fix detects the orphan when the
 * Office screen loads, pre-fills the finish from the best
 * evidence, and lets the carrier close it with one tap. The day
 * is stamped recovered: pay counts it in full, averages and
 * learning never see it.
 *
 * Pinned here: the evidence ranking (an office start beats the
 * Return tap beats the last delivery), the floor case carrying
 * its honest label, the grouping that finds a past-date orphan
 * and ignores today's open session, the recovered stamp, the
 * snooze decision, and the pay-yes / averages-no split.
 *
 * The second branch (2026.12.85, checklist item 81) is pinned
 * here too: the PM office end leading the evidence, the
 * completion-save test (a clock-out or a resolution stamp
 * resolves a day; the volumes autosave's row does not), and the
 * closed-but-unsaved grouping (Mei's shape surfaces, saved days
 * and open-branch days never do, no double-surface).
 */

const MIN = 60 * 1000;
const START = 1_800_000_000_000; // arbitrary epoch ms anchor

// --- Evidence ranking -------------------------------------------------

{
  // PM office start beats the Return tap beats the last delivery.
  const picked = pickEndEvidence({
    streetStartMs: START,
    pmOfficeStarts: [START + 480 * MIN],
    returnTapMs: START + 450 * MIN,
    lastDeliveryMs: START + 420 * MIN,
  });
  assert.equal(picked.kind, 'pm-office');
  assert.equal(picked.timeMs, START + 480 * MIN);
  assert.equal(picked.isFloor, false);
}

{
  // A Back to Office 722 start is the same rank; the later of the
  // two office starts is the moment street time gave way.
  const picked = pickEndEvidence({
    streetStartMs: START,
    pmOfficeStarts: [START + 470 * MIN],
    officeRestarts: [START + 490 * MIN],
    returnTapMs: START + 460 * MIN,
  });
  assert.equal(picked.kind, 'back-to-office');
  assert.equal(picked.timeMs, START + 490 * MIN);
}

{
  // The morning 722 starts before street time and drops out by
  // itself; with no later office start, the Return tap leads.
  const picked = pickEndEvidence({
    streetStartMs: START,
    officeRestarts: [START - 60 * MIN],
    returnTapMs: START + 450 * MIN,
    lastDeliveryMs: START + 420 * MIN,
  });
  assert.equal(picked.kind, 'return-tap');
  assert.equal(picked.timeMs, START + 450 * MIN);
}

{
  // A closed timer row that ends after the last delivery bounds
  // the day past the floor and outranks the delivery.
  const picked = pickEndEvidence({
    streetStartMs: START,
    lastClosedRowEndMs: START + 480 * MIN,
    lastDeliveryMs: START + 420 * MIN,
  });
  assert.equal(picked.kind, 'last-timer');
  assert.equal(picked.timeMs, START + 480 * MIN);
}

{
  // The same row ending BEFORE the last delivery (a helping row
  // that closed mid-route) bounds nothing: the delivery floor
  // stands, flagged as the floor, and its sentence is honest
  // about the drive back not being in the time.
  const picked = pickEndEvidence({
    streetStartMs: START,
    lastClosedRowEndMs: START + 360 * MIN,
    lastDeliveryMs: START + 420 * MIN,
  });
  assert.equal(picked.kind, 'last-delivery');
  assert.equal(picked.isFloor, true);
  assert.ok(evidenceSentence('last-delivery', '3:47 PM').includes('The drive back is not in that time'));
}

{
  // Candidates at or before the street start are not evidence,
  // and a day with no sign at all picks nothing.
  assert.equal(
    pickEndEvidence({
      streetStartMs: START,
      pmOfficeStarts: [START - 60 * MIN],
      returnTapMs: START,
      lastDeliveryMs: START - 5 * MIN,
    }),
    null
  );
  assert.equal(pickEndEvidence({ streetStartMs: START }), null);
  assert.equal(pickEndEvidence({}), null);
}

{
  // The second branch's lead evidence (2026.12.85): a PM office
  // END outranks everything, including the same session's start
  // and the Return tap. The carrier finished his PM work and
  // left; nothing on the day speaks later.
  const picked = pickEndEvidence({
    streetStartMs: START,
    pmOfficeEnds: [START + 510 * MIN],
    pmOfficeStarts: [START + 480 * MIN],
    returnTapMs: START + 450 * MIN,
    lastDeliveryMs: START + 420 * MIN,
  });
  assert.equal(picked.kind, 'pm-office-end');
  assert.equal(picked.timeMs, START + 510 * MIN);
  assert.equal(picked.isFloor, false);
  assert.equal(
    evidenceSentence('pm-office-end', '5:12 PM'),
    'The last sign of that day was PM office work ending at 5:12 PM.'
  );
}

{
  // A PM end at or before the street start is not evidence of
  // the day's end (a session left over from an earlier shape of
  // the day); the ranking falls through to the office starts.
  const picked = pickEndEvidence({
    streetStartMs: START,
    pmOfficeEnds: [START - 30 * MIN, START],
    pmOfficeStarts: [START + 480 * MIN],
    returnTapMs: START + 450 * MIN,
  });
  assert.equal(picked.kind, 'pm-office');
  assert.equal(picked.timeMs, START + 480 * MIN);
}

// --- Return to Office finder (strict, the Street screen's) -----------

assert.equal(isReturnToOfficeWaypoint({ sequence_number: 99, address: 'Office' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 12, address: 'Return to Post Office' }), true);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 12, address: 'Return to sender, 5th St' }), false);
assert.equal(isReturnToOfficeWaypoint({ sequence_number: 5, address: '1200 Elm St' }), false);
assert.equal(isReturnToOfficeWaypoint(null), false);

// --- Detection grouping ----------------------------------------------

{
  const todayKey = '2026-12-27';
  const rows = [
    // Today's open session: today's business, NOT an orphan.
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-27', start_time: '2026-12-27T13:58:00.000Z' },
    // Yesterday's orphan, one segment.
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T13:58:00.000Z' },
    // An older day on another route with TWO open segments:
    // one orphan, and its street start is the later segment's.
    { code: '721', end_time: null, route_id: 'r2', date: '2026-12-24', start_time: '2026-12-24T13:58:00.000Z' },
    { code: '721', end_time: null, route_id: 'r2', date: '2026-12-24', start_time: '2026-12-24T18:05:00.000Z' },
    // A closed row is not an orphan; a routeless row cannot be
    // saved and is skipped.
    { code: '721', end_time: '2026-12-26T22:00:00.000Z', route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T14:00:00.000Z' },
    { code: '721', end_time: null, route_id: null, date: '2026-12-25', start_time: '2026-12-25T14:00:00.000Z' },
  ];
  const orphans = groupOrphanDays(rows, todayKey);
  assert.equal(orphans.length, 2);
  // Oldest first.
  assert.equal(orphans[0].date, '2026-12-24');
  assert.equal(orphans[0].routeId, 'r2');
  assert.equal(orphans[0].openSegments.length, 2);
  assert.equal(orphans[0].streetStartMs, new Date('2026-12-24T18:05:00.000Z').getTime());
  assert.equal(orphans[1].date, '2026-12-26');
  assert.equal(orphans[1].routeId, 'r1');
}

// --- The completion-save test (the second branch's filter) -----------

{
  // A completion save leaves its clock-out, either spelling.
  assert.equal(hasCompletionSave({ actualClockOut: '17:12' }), true);
  assert.equal(hasCompletionSave({ actual_clock_out: '17:12' }), true);
  // A recovered close writes a clock-out too, and its stamp
  // alone also resolves the day.
  assert.equal(hasCompletionSave({ dailyLog: { recovered: { evidence: 'pm-office' } } }), true);
  // A salvaged day is resolved by its stamp: no clock-out, and
  // detection must never offer it again.
  assert.equal(hasCompletionSave({ daily_log: { salvaged: { dropped: 'street time' } } }), true);
  // The volumes autosave's row resolves nothing: it can carry a
  // daily_log (the morning capture) but never a clock-out.
  assert.equal(hasCompletionSave({ actual_clock_out: null, daily_log: { morningPrediction: { date: '2026-12-26' } } }), false);
  assert.equal(hasCompletionSave({ actualClockOut: '' }), false);
  assert.equal(hasCompletionSave({}), false);
  assert.equal(hasCompletionSave(null), false);
}

// --- Second-branch grouping: closed street, never saved ---------------

{
  const todayKey = '2026-12-27';
  const openKeys = new Set(['r1|2026-12-24']);
  const savedKeys = new Set(['r1|2026-12-23', 'r2|2026-12-26']);
  const rows = [
    // Mei's shape: street ran, a 744 start ended the 721, the PM
    // session ended, and no save ever landed. It surfaces.
    { code: '721', end_time: '2026-12-26T22:32:00.000Z', route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T13:58:00.000Z' },
    // A saved day (in savedKeys) never surfaces.
    { code: '721', end_time: '2026-12-23T22:00:00.000Z', route_id: 'r1', date: '2026-12-23', start_time: '2026-12-23T13:58:00.000Z' },
    // A day the open-721 branch already owns (a segment still
    // open that day) never double-surfaces here, even though it
    // also holds a closed segment.
    { code: '721', end_time: '2026-12-24T18:00:00.000Z', route_id: 'r1', date: '2026-12-24', start_time: '2026-12-24T13:58:00.000Z' },
    // Today's closed street is today's business, not an orphan.
    { code: '721', end_time: '2026-12-27T22:00:00.000Z', route_id: 'r1', date: '2026-12-27', start_time: '2026-12-27T13:58:00.000Z' },
    // An open row in this branch's input is ignored (it belongs
    // to the first branch), and a routeless row is skipped.
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-25', start_time: '2026-12-25T13:58:00.000Z' },
    { code: '721', end_time: '2026-12-25T22:00:00.000Z', route_id: null, date: '2026-12-25', start_time: '2026-12-25T13:58:00.000Z' },
    // A saved day on another route stays out; the same date
    // unsaved on r1 (above) is a different key and surfaces.
    { code: '721', end_time: '2026-12-26T22:00:00.000Z', route_id: 'r2', date: '2026-12-26', start_time: '2026-12-26T13:58:00.000Z' },
    // Two closed segments on one day group into one orphan, and
    // its street start is the later segment's.
    { code: '721', end_time: '2026-12-22T17:00:00.000Z', route_id: 'r1', date: '2026-12-22', start_time: '2026-12-22T13:58:00.000Z' },
    { code: '721', end_time: '2026-12-22T23:00:00.000Z', route_id: 'r1', date: '2026-12-22', start_time: '2026-12-22T19:05:00.000Z' },
  ];
  const orphans = groupUnsavedStreetDays(rows, { todayKey, openKeys, savedKeys });
  assert.equal(orphans.length, 2);
  // Oldest first.
  assert.equal(orphans[0].date, '2026-12-22');
  assert.equal(orphans[0].routeId, 'r1');
  assert.equal(orphans[0].closedSegments.length, 2);
  assert.equal(orphans[0].streetStartMs, new Date('2026-12-22T19:05:00.000Z').getTime());
  assert.equal(orphans[0].firstStreetStartMs, new Date('2026-12-22T13:58:00.000Z').getTime());
  assert.equal(orphans[0].unsaved, true);
  assert.equal(orphans[1].date, '2026-12-26');
  assert.equal(orphans[1].routeId, 'r1');
  assert.equal(orphans[1].unsaved, true);
  // A day with no street rows at all produces nothing.
  assert.equal(groupUnsavedStreetDays([], { todayKey, openKeys, savedKeys }).length, 0);
}

// --- The recovered stamp ----------------------------------------------

{
  const log = withRecoveredStamp(
    { morningPrediction: { date: '2026-12-26', clockOut: '16:30' }, noLunch: true },
    { evidence: 'pm-office', evidenceTimeMs: START, confirmedEndMs: START + 10 * MIN, confirmedAtMs: START + 60 * MIN }
  );
  // The day's own record survives the stamp.
  assert.equal(log.noLunch, true);
  assert.equal(log.morningPrediction.clockOut, '16:30');
  assert.equal(log.recovered.evidence, 'pm-office');
  assert.equal(log.recovered.evidenceTime, new Date(START).toISOString());
  assert.equal(log.recovered.confirmedEndTime, new Date(START + 10 * MIN).toISOString());
  assert.equal(log.recovered.confirmedAt, new Date(START + 60 * MIN).toISOString());

  assert.equal(isRecoveredDay({ dailyLog: log }), true);
  assert.equal(isRecoveredDay({ daily_log: log }), true);
  assert.equal(isRecoveredDay({ dailyLog: { morningPrediction: {} } }), false);
  assert.equal(isRecoveredDay(null), false);
  assert.equal(RECOVERED_EXCLUSION_REASON, 'recovered');
}

// --- Snooze: for the rest of today only --------------------------------

assert.equal(isOrphanSnoozed('2026-12-27', '2026-12-27'), true);
assert.equal(isOrphanSnoozed('2026-12-26', '2026-12-27'), false);
assert.equal(isOrphanSnoozed(null, '2026-12-27'), false);
assert.ok(orphanSnoozeKey('r1', '2026-12-26').includes('r1'));
assert.ok(orphanSnoozeKey('r1', '2026-12-26').includes('2026-12-26'));

// --- Pay yes, averages no ----------------------------------------------
// Thu Dec 17, 2026 is "today"; the recovered day is Mon Dec 14:
// 60 office + 500 street + 20 PM office = 580 gross, over the
// six-hour floor, so the route's 30-minute lunch comes out and
// the day counts 550 paid minutes.

const today = new Date(2026, 11, 17, 12);
const recovered = {
  date: '2026-12-14',
  officeTime: 60,
  streetTime: 500,
  pmOfficeTime: 20,
  excludeFromAverages: true,
  exclusion_reason: 'recovered',
  dailyLog: { recovered: { evidence: 'pm-office', confirmedEndTime: '2026-12-14T22:12:00.000Z' } },
};

assert.equal(paidMinutesOfDay(recovered), null); // the shared computation keeps it out
assert.equal(usableDays([recovered], today).length, 0); // averages never see it
assert.equal(paidHoursMinutesOfDay(recovered), 550); // pay counts it, worked minutes, no fill
assert.equal(usablePaidDays([recovered], today).length, 1);
assert.equal(usablePaidDays([recovered], today)[0].paidMinutes, 550);
assert.equal(workweekHours([recovered], today).totalMinutes, 550);

{
  // The same day with no reason field carried (the Stats store
  // shape): the stamp in the log is the attribution, the same
  // reading the leave marks get.
  const noReason = { ...recovered };
  delete noReason.exclusion_reason;
  assert.equal(paidHoursMinutesOfDay(noReason), 550);
}

{
  // A later exclusion for another cause over the stamp keeps the
  // day out: the rescue only lifts the stamp's own exclusion.
  const reExcluded = { ...recovered, exclusion_reason: 'maintenance' };
  assert.equal(paidHoursMinutesOfDay(reExcluded), null);
}

{
  // A near-zero close (an accidental 721 tap, confirmed at the
  // start time) still counts its worked minutes: the under-120
  // street guard lifts because the close explains the short
  // street time. 60 office + 1 street = 61 gross, under the
  // floor, no lunch out.
  const noise = { ...recovered, streetTime: 1, pmOfficeTime: 0 };
  assert.equal(paidHoursMinutesOfDay(noise), 61);
}

{
  // History totals sum the day's codes either way: the closed
  // day shows its full total on the timeline, exclusion label
  // and all.
  const days = mergeHistoryDays({
    routeId: 'r1',
    lunchMinutes: 30,
    routeHistory: [{
      date: '2026-12-14', route_id: 'r1',
      exclude_from_averages: true, exclusion_reason: 'recovered',
      daily_log: { recovered: { evidence: 'pm-office' } },
      dps: 900, flats: 2, letters: 3, parcels: 40, spurs: 10,
    }],
    operationCodes: [
      { date: '2026-12-14', code: '722', duration_minutes: 60 },
      { date: '2026-12-14', code: '721', duration_minutes: 500 },
      { date: '2026-12-14', code: '744', duration_minutes: 20 },
    ],
  });
  assert.equal(days.length, 1);
  assert.equal(days[0].total_minutes, 550);
  assert.equal(days[0].exclude_from_averages, true);
  assert.equal(days[0].exclusion_reason, 'recovered');
}

// --- Wiring pins ---------------------------------------------------------

{
  const service = readFileSync(new URL('../src/services/recoveredDayService.js', import.meta.url), 'utf8');
  // Detection: open 721 rows dated before today.
  assert.ok(service.includes(".eq('code', '721')"));
  assert.ok(service.includes(".is('end_time', null)"));
  assert.ok(service.includes(".lt('date', today)"));
  // Second branch (2026.12.85): closed 721 rows dated before
  // today, filtered by the completion-save test over
  // route_history, grouped by the pure second-branch grouper.
  assert.ok(service.includes(".not('end_time', 'is', null)"));
  assert.ok(service.includes("from('route_history')"));
  assert.ok(service.includes('groupUnsavedStreetDays('));
  assert.ok(service.includes('hasCompletionSave('));
  // The evidence loader feeds PM office ends to the picker.
  assert.ok(service.includes('pmOfficeEnds'));
  // The salvage and delete guards run the shared unfinished
  // test, so a closed-but-unsaved day can be salvaged or
  // deleted from its card, not just closed.
  assert.ok((service.match(/dayStillUnfinished\(rows, existing\)/g) || []).length >= 2);
  // The close runs the normal End of Day save and then sets the
  // exclusion with the recovered reason.
  assert.ok(service.includes('saveRouteHistory('));
  assert.ok(service.includes('setExcludeFromAverages('));
  assert.ok(service.includes('RECOVERED_EXCLUSION_REASON'));

  const todayScreen = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
  assert.ok(todayScreen.includes('CloseYesterdayCard'));
  assert.ok(todayScreen.includes('findOrphanedStreetDays'));

  const card = readFileSync(new URL('../src/components/shared/CloseYesterdayCard.jsx', import.meta.url), 'utf8');
  assert.ok(card.includes('Yesterday is still open'));
  assert.ok(card.includes('Pick a different time'));
  assert.ok(card.includes('Not now'));
  assert.ok(card.includes('previewOrphanClose')); // sanity warnings run before the close
  // The unsaved shape's own heading and body (2026.12.85).
  assert.ok(card.includes('Yesterday never got finished.'));
  assert.ok(card.includes('You came back and ran PM office time, but the day never got saved'));
  assert.ok(card.includes('orphan?.unsaved'));
}

console.log('recovered-day ok');
