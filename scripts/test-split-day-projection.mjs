import assert from 'node:assert/strict';

import {
  splitDayProjection,
  computeDepartTimes,
  morningDeviations,
} from '../src/utils/departPrediction.js';

/**
 * Split-day projection (Dana, Dec 24, 2026): Back to Office put a
 * street run in the middle of the office morning, and the projected
 * leave office time never moved — it sat at the morning guess
 * (8:15) after Dana had already carted back out well past it. His
 * approved fix: office-done re-anchors at the back-in time plus
 * the office minutes still owed, and depart and clock-out ride on
 * that anchor, shifting by the street segment exactly once.
 *
 * The worked example IS Dana's Dec 24, 2026: route start 7:30,
 * morning 722 7:30-7:59 (29 min), 721 street 7:59-9:30 (91 min),
 * mid-day 722 9:30-9:53 (23 min), second 721 from 9:53. His route's
 * morning office estimate runs about 45 min total.
 *
 * predictionService builds clock-out as
 *   leaveOffice + street + morningDeviations(...).totalDeviationMinutes
 * so these tests compose the same way to prove the shift, and pin
 * the trap the service guards against: on a split day the office
 * deviation must be zeroed, because the anchor already contains
 * the morning actual.
 */

const at = (h, m) => new Date(2026, 11, 24, h, m, 0);
const mins = (a, b) => Math.round((b - a) / 60000);
const addMin = (d, n) => new Date(d.getTime() + n * 60000);

const start = at(7, 30);
const totalOffice = 45;
const morningOfficeDone = addMin(start, totalOffice); // 8:15, the stale morning guess

// --- The morning projection Dana saw ------------------------------------
assert.equal(morningOfficeDone.getHours(), 8);
assert.equal(morningOfficeDone.getMinutes(), 15);

// --- Just back inside: office-done re-anchors ----------------------------
{
  const p = splitDayProjection({
    startTime: start,
    totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30),
    morningOfficeMinutes: 29,
    middayOfficeMinutes: 0,
  });
  assert.ok(p, 'projection applies');
  assert.equal(p.remainingOfficeMinutes, 16, '45 estimate - 29 worked = 16 still owed');
  assert.equal(p.officeDoneTime.getTime(), at(9, 46).getTime(), 'office done 9:46');
  assert.equal(p.shiftMinutes, 91, 'shift is exactly the 91-minute street segment');
  assert.equal(mins(morningOfficeDone, p.officeDoneTime), 91);
}

// --- While casing: inside the estimate, the projection holds -------------
{
  const p = splitDayProjection({
    startTime: start,
    totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30),
    morningOfficeMinutes: 29,
    middayOfficeMinutes: 10,
  });
  assert.equal(p.officeDoneTime.getTime(), at(9, 46).getTime(), 'still 9:46 at 10 mid-day minutes');
}

// --- Casing ran long / segment ended: office-done is the actual ----------
{
  const p = splitDayProjection({
    startTime: start,
    totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30),
    morningOfficeMinutes: 29,
    middayOfficeMinutes: 23,
  });
  assert.equal(p.officeDoneTime.getTime(), at(9, 53).getTime(), 'office done lands on the actual 9:53 back-out');
  assert.equal(p.shiftMinutes, 98, '91 segment + 7 minutes of casing overrun');
}

// --- Remaining floors at zero ---------------------------------------------
{
  const p = splitDayProjection({
    startTime: start,
    totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30),
    morningOfficeMinutes: 52, // morning ran past the whole estimate
    middayOfficeMinutes: 23,
  });
  assert.equal(p.remainingOfficeMinutes, 0, 'nothing owed');
  assert.equal(p.officeDoneTime.getTime(), at(9, 53).getTime(), 'back-in + mid-day actual');
}

// --- Depart rides the new anchor, load still counted once ------------------
{
  const load = 35;
  const split = splitDayProjection({
    startTime: start, totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30), morningOfficeMinutes: 29, middayOfficeMinutes: 0,
  });
  const normalDepart = computeDepartTimes({
    officeDoneTime: morningOfficeDone, loadMinutes: load, officeResiduals: [], loadResiduals: [],
  });
  const splitDepart = computeDepartTimes({
    officeDoneTime: split.officeDoneTime, loadMinutes: load, officeResiduals: [], loadResiduals: [],
  });
  assert.equal(normalDepart.pointDepartTime.getTime(), at(8, 50).getTime(), 'morning point depart 8:50');
  assert.equal(splitDepart.pointDepartTime.getTime(), at(10, 21).getTime(), 'split point depart 10:21');
  assert.equal(mins(normalDepart.pointDepartTime, splitDepart.pointDepartTime), 91, 'depart shifts by the segment, once');
}

// --- Clock-out: segment enters exactly once --------------------------------
{
  const street = 330;
  // Morning number, before any actuals: deviations are zero.
  const morningDev = morningDeviations({ actualOfficeMinutes: 0, predictedOfficeMinutes: totalOffice });
  const morningClockOut = addMin(morningOfficeDone, street + morningDev.totalDeviationMinutes);
  assert.equal(morningClockOut.getTime(), at(13, 45).getTime(), 'morning clock-out 1:45 PM');

  // Split path, composed the way predictionService composes it:
  // office deviation zeroed, only the load deviation survives.
  const split = splitDayProjection({
    startTime: start, totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30), morningOfficeMinutes: 29, middayOfficeMinutes: 0,
  });
  const raw = morningDeviations({ actualOfficeMinutes: 29, predictedOfficeMinutes: totalOffice });
  const splitDev = { ...raw, officeDeviationMinutes: 0, totalDeviationMinutes: raw.loadDeviationMinutes };
  const splitClockOut = addMin(split.officeDoneTime, street + splitDev.totalDeviationMinutes);
  assert.equal(splitClockOut.getTime(), at(15, 16).getTime(), 'split clock-out 3:16 PM');
  assert.equal(mins(morningClockOut, splitClockOut), 91, 'clock-out shifts by exactly the street segment');

  // The trap: left unzeroed, the office deviation (-16: the morning
  // "finished early") would pull clock-out 16 minutes back, even
  // though that time was spent on the street run and the casing
  // was still owed. That is the double-count the service removes.
  assert.equal(raw.officeDeviationMinutes, -16);
  const trappedClockOut = addMin(split.officeDoneTime, street + raw.totalDeviationMinutes);
  assert.equal(mins(trappedClockOut, splitClockOut), 16, 'unzeroed deviation would steal 16 minutes back');
}

// --- No split info, no projection: non-split days are untouched ------------
assert.equal(splitDayProjection({ startTime: start, totalOfficeMinutes: totalOffice }), null, 'no back-in time');
assert.equal(splitDayProjection({
  startTime: start, totalOfficeMinutes: totalOffice,
  backToOfficeTime: at(9, 30), morningOfficeMinutes: 0,
}), null, 'no morning actual captured');
assert.equal(splitDayProjection({
  startTime: start, totalOfficeMinutes: 0,
  backToOfficeTime: at(9, 30), morningOfficeMinutes: 29,
}), null, 'no office estimate');
assert.equal(splitDayProjection({
  startTime: start, totalOfficeMinutes: totalOffice,
  backToOfficeTime: at(7, 0), morningOfficeMinutes: 29,
}), null, 'back-in before route start is bad data');
assert.equal(splitDayProjection({
  startTime: start, totalOfficeMinutes: totalOffice,
  backToOfficeTime: 'not-a-date', morningOfficeMinutes: 29,
}), null, 'garbage back-in time');
assert.equal(splitDayProjection(), null, 'no inputs at all');

// ISO strings are accepted for the back-in time (session rows carry them).
{
  const p = splitDayProjection({
    startTime: start, totalOfficeMinutes: totalOffice,
    backToOfficeTime: at(9, 30).toISOString(), morningOfficeMinutes: 29,
  });
  assert.ok(p && p.shiftMinutes === 91, 'ISO back-in time works');
}

console.log('split-day-projection ok: leave 8:15 -> 9:46 (+91 street segment), depart and clock-out ride the same shift, office deviation cannot double-count');
