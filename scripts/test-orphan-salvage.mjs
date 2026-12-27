import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  groupOrphanDays,
  withSalvagedStamp,
  isSalvagedDay,
  salvageWorthKeeping,
  orphanDeleteConfirmText,
  ORPHAN_SALVAGE_BODY,
  ORPHAN_SALVAGE_STEER,
  ORPHAN_SALVAGE_EMPTY_TEXT,
  ORPHAN_SALVAGE_DELETE_LINK_TEXT,
} from '../src/utils/recoveredDay.js';
import {
  paidMinutesOfDay,
  paidHoursMinutesOfDay,
  usableDays,
  usablePaidDays,
  workweekHours,
  bestPerformanceDay,
} from '../src/utils/routeStats.js';
import { officeResidualsFromHistory, officePaceFromHistory } from '../src/utils/departPrediction.js';
import { helpAdjustedStreetMinutes } from '../src/utils/assistance.js';
import { mergeHistoryDays } from '../src/utils/historySummary.js';

/**
 * Orphan salvage (team proposal
 * orphan-delete-salvage-proposal-2026-12-27.md; Dana approved
 * Dec 27, 2026, built as 2026.12.44): the primary "I don't know
 * when I finished" resolution on the Close yesterday card. The
 * unknown on a forgotten day is one number, when street time
 * ended, so salvage keeps the finished facts (office time,
 * volumes, completed stops), drops the street time and the
 * open timer rows, and stamps the day salvaged in its
 * daily_log. It does NOT set exclude_from_averages: the office
 * pair selector and the waypoint segment sampler key off that
 * flag, and flagging the day would blind the two consumers
 * salvage exists to feed. Street consumers reject the day on
 * their own evidence.
 *
 * Pinned here: the stamp and the worth-keeping test; the card
 * copy (the proposal's draft, and the delete confirmation's new
 * truth); pay counting the finished parts and never a street
 * minute or a fill; the office pair reaching the selector; the
 * street consumers (shared paid computation, help-adjusted
 * street minutes, Best Performance) rejecting the day; the
 * History merge carrying the salvaged label; detection never
 * re-offering a salvaged day; and the service wiring (save
 * through the normal End of Day save, street column cleared to
 * empty, open rows only removed, no exclusion anywhere).
 */

// --- The stamp ----------------------------------------------------------

{
  const before = { morningPrediction: { clockOut: '16:30' }, noLunch: true };
  const log = withSalvagedStamp(before, {
    salvagedAtMs: Date.UTC(2026, 11, 27, 12, 0, 0),
    officeMinutes: 55,
    pmOfficeMinutes: 0,
    completedStops: 12,
  });
  // The day's own record survives under the stamp.
  assert.equal(log.morningPrediction.clockOut, '16:30');
  assert.equal(log.noLunch, true);
  assert.equal(log.salvaged.salvagedAt, '2026-12-27T12:00:00.000Z');
  assert.equal(log.salvaged.dropped, 'street time');
  assert.equal(log.salvaged.officeMinutes, 55);
  assert.equal(log.salvaged.completedStops, 12);

  assert.equal(isSalvagedDay({ dailyLog: log }), true);
  assert.equal(isSalvagedDay({ daily_log: log }), true);
  assert.equal(isSalvagedDay({ dailyLog: { morningPrediction: {} } }), false);
  assert.equal(isSalvagedDay({ dailyLog: { recovered: {} } }), false);
  assert.equal(isSalvagedDay(null), false);
  assert.equal(isSalvagedDay({}), false);
}

// --- The worth-keeping test ----------------------------------------------

{
  assert.equal(salvageWorthKeeping({ officeMinutes: 55 }), true);
  assert.equal(salvageWorthKeeping({ hasVolumes: true }), true);
  assert.equal(salvageWorthKeeping({ completedStops: 1 }), true);
  assert.equal(salvageWorthKeeping({ officeMinutes: 0, hasVolumes: false, completedStops: 0 }), false);
  assert.equal(salvageWorthKeeping({}), false);
  assert.equal(salvageWorthKeeping(), false);
}

// --- The words -------------------------------------------------------------

{
  // The proposal's draft salvage copy, verbatim.
  assert.equal(
    ORPHAN_SALVAGE_BODY,
    'Keep the parts that are finished. Your office time, your mail counts, and your finished stops stay. The street time comes out, because nobody knows when it ended. This day will not count in your street averages.'
  );
  assert.equal(ORPHAN_SALVAGE_STEER, 'If you roughly know when you finished, Close keeps more of your day.');
  assert.ok(ORPHAN_SALVAGE_EMPTY_TEXT.includes('nothing finished to keep'));
  assert.equal(ORPHAN_SALVAGE_DELETE_LINK_TEXT, 'Delete the whole day instead');

  // The delete confirmation now tells the truth against the
  // salvage alternative (the finished parts go too), keeping
  // the cost statements the .43 copy established.
  const text = orphanDeleteConfirmText('yesterday');
  assert.ok(text.includes('removes the whole day for good'));
  assert.ok(text.includes('also throws away your office time and your mail counts'));
  assert.ok(text.includes('will not appear in your History'));
  assert.ok(text.includes('will not count in your pay'));
  assert.ok(text.includes('no way to bring it back'));

  for (const copy of [ORPHAN_SALVAGE_BODY, ORPHAN_SALVAGE_STEER, ORPHAN_SALVAGE_EMPTY_TEXT, text]) {
    assert.ok(!copy.includes('—'), 'carrier copy carries no em dashes');
  }
}

// --- Pay: finished parts yes, street never, no fill ------------------------
// Mon Dec 14, 2026 salvaged: 60 office + 20 ended PM, street not
// recorded, volumes present. Gross on the kept parts is 80, under
// the six-hour floor, so no lunch comes out and the day pays 80.

const today = new Date(2026, 11, 17, 12);
const salvaged = {
  date: '2026-12-14',
  officeTime: 60,
  streetTime: null,
  pmOfficeTime: 20,
  dps: 900,
  dailyLog: { salvaged: { salvagedAt: '2026-12-15T13:00:00.000Z', dropped: 'street time' } },
};

assert.equal(paidHoursMinutesOfDay(salvaged), 80);
assert.equal(usablePaidDays([salvaged], today).length, 1);
assert.equal(usablePaidDays([salvaged], today)[0].paidMinutes, 80);
assert.equal(workweekHours([salvaged], today).totalMinutes, 80);

{
  // A street value somehow sitting on the row is never counted
  // and never disqualifies: the stamp, not the column, decides.
  const withStreet = { ...salvaged, streetTime: 500 };
  assert.equal(paidHoursMinutesOfDay(withStreet), 80);
  const hugeStreet = { ...salvaged, streetTime: 900 };
  assert.equal(paidHoursMinutesOfDay(hugeStreet), 80);
}

{
  // Closed helping counts toward the lunch floor through the
  // caller's map, the same as on any day, and is not itself in
  // this function's return (the workweek split adds it as its
  // own line): 60 + 20 kept, 45 helping toward the gross, still
  // under the floor, still 80.
  assert.equal(paidHoursMinutesOfDay(salvaged, 30, 45), 80);
}

{
  // The one lunch rule runs on what remains: an office-plus-PM
  // gross over the floor (240 + 180 = 420) takes the route's
  // lunch once, 390. In practice an office-only gross sits
  // under the floor and takes nothing; the rule is not waived,
  // it just rarely fires.
  const big = { ...salvaged, officeTime: 240, pmOfficeTime: 180 };
  assert.equal(paidHoursMinutesOfDay(big), 390);
}

{
  // No fill, ever: a salvaged day is an unfinished day, not a
  // short one, and its mark is not a leave mark.
  const tiny = { ...salvaged, officeTime: 25, pmOfficeTime: 0 };
  assert.equal(paidHoursMinutesOfDay(tiny), 25);
}

{
  // A later exclusion for another cause is honored like any
  // other day's: salvage never sets the flag, so a flag present
  // is someone else's decision.
  const excluded = { ...salvaged, excludeFromAverages: true, exclusion_reason: 'maintenance' };
  assert.equal(paidHoursMinutesOfDay(excluded), null);
}

{
  // The implausibility guards on the claimed parts stay.
  assert.equal(paidHoursMinutesOfDay({ ...salvaged, officeTime: 300 }), null);
  assert.equal(paidHoursMinutesOfDay({ ...salvaged, pmOfficeTime: 200 }), null);
  // Nothing finished at all pays nothing.
  assert.equal(paidHoursMinutesOfDay({ ...salvaged, officeTime: 0, pmOfficeTime: 0 }), null);
}

// --- Street consumers reject it on their own -------------------------------

assert.equal(paidMinutesOfDay(salvaged), null); // the shared computation: no street, no day
assert.equal(usableDays([salvaged], today).length, 0); // averages and learning inputs never see it
assert.deepEqual(helpAdjustedStreetMinutes([salvaged]), [null]); // street model input: null, not 0

{
  // Best Performance can never pick a street-less day, even
  // when it is the only day there is.
  const normal = { date: '2026-02-25', streetTime: 421 };
  assert.equal(bestPerformanceDay([salvaged, normal]).date, '2026-02-25');
  assert.equal(bestPerformanceDay([salvaged]), null);
  assert.equal(bestPerformanceDay([{ ...salvaged, streetTime: 0 }]), null);
}

// --- Office learning still eats: the pair reaches the selector -------------

{
  const pairDay = { ...salvaged, officeTime: 60, predictedOfficeTime: 55 };
  assert.deepEqual(officeResidualsFromHistory([pairDay]), [5]);
  assert.equal(officePaceFromHistory([pairDay]).daysUsed, 1);

  // Flag the same day and the pair vanishes: the marking is
  // the whole feature, pinned from the consumer's side.
  const flagged = { ...pairDay, exclude_from_averages: true };
  assert.deepEqual(officeResidualsFromHistory([flagged]), []);

  // No morning snapshot (predicted office 0): the pair is
  // skipped by the selector's own rules, the honest
  // degradation the proposal names. The day above still pays.
  const noSnap = { ...salvaged, predictedOfficeTime: 0 };
  assert.deepEqual(officeResidualsFromHistory([noSnap]), []);
}

// --- History: the day shows, labeled, with its finished parts --------------

{
  const days = mergeHistoryDays({
    routeId: 'r1',
    lunchMinutes: 30,
    routeHistory: [{
      date: '2026-12-14', route_id: 'r1',
      office_time: 60, pm_office_time: 20, street_time: null,
      daily_log: { salvaged: { salvagedAt: '2026-12-15T13:00:00.000Z', dropped: 'street time' } },
      dps: 900, flats: 2, letters: 3, parcels: 40, spurs: 10,
    }],
    operationCodes: [
      { date: '2026-12-14', code: '722', duration_minutes: 60 },
      { date: '2026-12-14', code: '744', duration_minutes: 20 },
    ],
  });
  assert.equal(days.length, 1);
  assert.equal(days[0].salvaged, true);
  assert.equal(days[0].exclude_from_averages, false);
  assert.equal(days[0].codes['722'], 60);
  assert.equal(days[0].codes['744'], 20);
  assert.equal(days[0].codes['721'], 0);
  assert.equal(days[0].total_minutes, 80);
}

// --- Detection never offers a salvaged day again ---------------------------
// Salvage removes the day's OPEN timer rows and leaves the
// closed ones. Detection groups open 721 rows dated before
// today, so what remains cannot form an orphan.

{
  const todayKey = '2026-12-27';
  const rows = [
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T13:58:00.000Z' },
    { code: '722', end_time: '2026-12-26T13:40:00.000Z', route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T12:30:00.000Z' },
    { code: '721', end_time: '2026-12-26T21:00:00.000Z', route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T20:00:00.000Z' },
  ];
  assert.equal(groupOrphanDays(rows, todayKey).length, 1);
  const remaining = rows.filter((r) => r.end_time);
  assert.equal(groupOrphanDays(remaining, todayKey).length, 0);
}

// --- The service wiring ------------------------------------------------------

{
  const service = readFileSync(new URL('../src/services/recoveredDayService.js', import.meta.url), 'utf8');

  assert.ok(service.includes('export async function getOrphanSalvagePreview'));
  const salvageStart = service.indexOf('export async function salvageOrphanedDay');
  const body = service.slice(salvageStart, service.indexOf('export async function deleteOrphanedDay'));

  // The guards: still orphaned, and something worth keeping.
  assert.ok(body.includes('no longer open'));
  assert.ok(body.includes('nothing finished to keep'));
  assert.ok(body.includes('salvageWorthKeeping'));

  // The save runs through the normal End of Day save, stamped,
  // with the snapshot's office prediction and the real leave
  // time, and no clock-out and no street time claimed.
  assert.ok(body.includes('withSalvagedStamp('));
  assert.ok(body.includes('saveRouteHistory('));
  assert.ok(body.includes('streetTime: null'));
  assert.ok(body.includes('actualClockOut: null'));
  assert.ok(body.includes('predictedOfficeTime: snap?.officeMinutes ?? 0'));

  // The street column is cleared back to empty afterward:
  // saveRouteHistory stores a number, and not recorded is not
  // zero. The read-back proves the stamp and the empty street.
  assert.ok(body.includes('street_time: null'));
  assert.ok(body.includes('isSalvagedDay(after)'));

  // Only OPEN timer rows are removed; closed rows stay. The
  // removal is last, after the save, so a failure leaves the
  // day an orphan the card offers again.
  const saveAt = body.indexOf('saveRouteHistory(');
  const removeAt = body.indexOf(".is('end_time', null)");
  assert.ok(removeAt > saveAt, 'open-row removal runs after the save');
  assert.ok(body.includes(".from('operation_codes')"));

  // The marking, from the negative side: no exclusion is set
  // anywhere in the salvage path, and no waypoint is deleted
  // (finished stops are the point of the feature).
  assert.ok(!body.includes('setExcludeFromAverages('), 'salvage never sets the exclusion flag');
  assert.ok(!body.includes('deleteAllWaypoints'), 'salvage never deletes waypoints');
  assert.ok(!body.includes('exclude_from_averages'), 'salvage never writes the exclusion column');
}

// --- The waypoint sampler's exclusion set does not know the stamp ----------
// waypointHistoryService drops a day's deliveries when the day
// is excluded, assisted, sideways, or split. The salvaged stamp
// is none of those, so a salvaged day's finished segments reach
// the pool. Pinned at the filter itself.

{
  const sampler = readFileSync(new URL('../src/services/waypointHistoryService.js', import.meta.url), 'utf8');
  const filterAt = sampler.indexOf('new Set(excludedRows');
  assert.ok(filterAt > -1, 'the exclusion set construction is found');
  const filterBlock = sampler.slice(filterAt, filterAt + 400);
  assert.ok(filterBlock.includes('exclude_from_averages'));
  assert.ok(filterBlock.includes('isSidewaysDay(r)'));
  assert.ok(filterBlock.includes('isSplitDay(r)'));
  assert.ok(!filterBlock.includes('salvaged'), 'the sampler never excludes on the salvaged stamp');
}

// --- The card wiring ---------------------------------------------------------

{
  const card = readFileSync(new URL('../src/components/shared/CloseYesterdayCard.jsx', import.meta.url), 'utf8');

  // The link still names the carrier's situation; it now opens
  // the salvage step, not the delete confirmation.
  assert.ok(card.includes('ORPHAN_DELETE_LINK_TEXT'));
  assert.ok(card.includes('setShowSalvage(true)'));
  assert.ok(card.includes('getOrphanSalvagePreview'));
  assert.ok(card.includes('ORPHAN_SALVAGE_BODY'));
  assert.ok(card.includes('ORPHAN_SALVAGE_STEER'));
  assert.ok(card.includes('ORPHAN_SALVAGE_EMPTY_TEXT'));

  // Salvage runs once, from its own handler.
  assert.equal((card.match(/salvageOrphanedDay\(/g) || []).length, 1);
  assert.ok(card.includes('const handleSalvage = async () => {'));
  assert.ok(card.includes('onClick={handleSalvage}'));
  assert.ok(card.includes('Save what is finished'));

  // The whole-day delete sits one level deeper, reached from
  // the salvage step, and its two-step wiring is unchanged.
  assert.ok(card.includes('ORPHAN_SALVAGE_DELETE_LINK_TEXT'));
  assert.ok(card.includes('setConfirmingDelete(true)'));
  assert.equal((card.match(/deleteOrphanedDay\(/g) || []).length, 1);
  assert.ok(card.includes('Delete this day'));

  // The close path is still there beside both, untouched.
  assert.ok(card.includes('Pick a different time'));
  assert.ok(card.includes('Not now'));
  assert.ok(card.includes('closeOrphanedDay('));
}

// --- What's New --------------------------------------------------------------

{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  const at44 = whatsNew.indexOf("id: '2026.12.44'");
  const at43 = whatsNew.indexOf("id: '2026.12.43'");
  assert.ok(at44 > -1 && at44 < at43, 'the salvage release sits on top of 2026.12.43');
}

console.log('orphan-salvage ok');
