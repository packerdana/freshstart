import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { buildMorningCapture, applyMorningCapture } from '../src/utils/morningCapture.js';
import { resolveCompletionClockOut } from '../src/utils/completionClockOut.js';

/**
 * Immutable morning capture and the completed-day clock-out
 * (prediction study recommendation 7, Dec 27, 2026; Dana
 * authorized it the same night).
 *
 * The study found the day's stored predicted_clock_out is a later
 * saved prediction, not the morning headline, so the morning
 * number could not be scored honestly (11 true morning pairs in a
 * year of history), and that actual_clock_out is missing on 49
 * percent of rows with heavier days missing more.
 *
 * These tests pin the two halves of the fix:
 *  - The morning capture (dailyLog.morningPrediction) is built
 *    complete (point, headline, and the inputs that produced
 *    them) and is write-once per day: first capture wins, no
 *    later prediction save overwrites it.
 *  - The End of Day completion save always records a clock-out
 *    (the entered time, or the completion moment when the field
 *    came back unusable), while a day that never completes still
 *    writes none.
 *
 * The prediction math is untouched; only the record changed.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// --- buildMorningCapture: complete, self-describing -------------

const pred = {
  clockOutTime: new Date(2026, 11, 27, 18, 7), // headline (safe)
  pointClockOutTime: new Date(2026, 11, 27, 17, 44), // point
  projectedDepartTime: new Date(2026, 11, 27, 8, 48),
  officeTime: 68.4,
  streetTime: 511.2,
  estimatedLoadMinutes: 16,
  pmOfficeTime: 9,
};
const mail = {
  dps: 2654, flats: 2, letters: 0.25, parcels: 41, sprs: 33,
  curtailedLetters: 12, curtailedFlats: 0.5, safetyTalk: 5,
  hasBoxholder: true, casedBoxholder: false, casedBoxholderType: '',
  casedBoxholderFeet: 0, routeStops: 812,
  dayFlags: ['flag-1'],
  flagDefs: [{ id: 'flag-1', name: 'Apartments' }], // must NOT be recorded
};

{
  const cap = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-27', capturedAt: '2026-12-27T13:00:00.000Z' });
  assert.equal(cap.clockOut, '18:07', 'the headline is the safe clock-out');
  assert.equal(cap.pointClockOut, '17:44', 'the point estimate rides beside it');
  assert.equal(cap.depart, '08:48', 'the projected depart is captured');
  assert.equal(cap.officeMinutes, 68, 'office minutes are rounded');
  assert.equal(cap.streetMinutes, 511, 'street minutes are rounded');
  assert.equal(cap.estimatedLoadMinutes, 16, 'the load estimate is captured');
  assert.equal(cap.pmOfficeMinutes, 9, 'the PM office estimate is captured');
  assert.equal(cap.date, '2026-12-27');
  assert.equal(cap.capturedAt, '2026-12-27T13:00:00.000Z');
  assert.deepEqual(cap.inputs, {
    dps: 2654, flats: 2, letters: 0.25, parcels: 41, sprs: 33,
    curtailedLetters: 12, curtailedFlats: 0.5, safetyTalk: 5,
    hasBoxholder: true, casedBoxholder: false, casedBoxholderType: '',
    casedBoxholderFeet: 0, routeStops: 812, startTime: '07:30',
    dayFlags: ['flag-1'],
  }, 'the inputs that produced the number are recorded, and only those');
}

{
  // A prediction without a point estimate or depart still captures
  // its headline, with honest nulls beside it.
  const cap = buildMorningCapture({
    prediction: { clockOutTime: new Date(2026, 11, 27, 18, 7) },
    mail: {}, startTime: null, date: '2026-12-27',
  });
  assert.equal(cap.clockOut, '18:07');
  assert.equal(cap.pointClockOut, null, 'no point estimate, no invented one');
  assert.equal(cap.depart, null);
  assert.equal(cap.officeMinutes, null);
  assert.equal(cap.inputs.dps, 0, 'missing mail fields record as zero');
}

{
  // No usable clock-out in the prediction: nothing to record.
  assert.equal(buildMorningCapture({ prediction: null, mail, date: '2026-12-27' }), null);
  assert.equal(buildMorningCapture({ prediction: {}, mail, date: '2026-12-27' }), null);
  assert.equal(buildMorningCapture({ prediction: { clockOutTime: '18:07' }, mail, date: '2026-12-27' }), null, 'a string is not a prediction');
  assert.equal(buildMorningCapture(), null);
}

// --- applyMorningCapture: first capture wins ---------------------

{
  const first = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-27', capturedAt: '2026-12-27T13:00:00.000Z' });
  const laterPred = { ...pred, clockOutTime: new Date(2026, 11, 27, 20, 53), pointClockOutTime: new Date(2026, 11, 27, 20, 13) };
  const second = buildMorningCapture({ prediction: laterPred, mail: { ...mail, parcels: 99 }, startTime: '07:30', date: '2026-12-27', capturedAt: '2026-12-27T19:00:00.000Z' });

  const installed = applyMorningCapture(null, first);
  assert.equal(installed.morningPrediction, first, 'the first capture installs into an empty log');

  const after = applyMorningCapture(installed, second);
  assert.equal(after, installed, 'a second prediction save for the same day changes nothing (same reference back)');
  assert.equal(after.morningPrediction.clockOut, '18:07', 'the first morning headline survives the later recompute');
  assert.equal(after.morningPrediction.inputs.parcels, 41, 'the first inputs survive with it');

  // The rest of the day's log rides along untouched.
  const withNotes = applyMorningCapture({ shortDayReason: 'annual' }, first);
  assert.equal(withNotes.shortDayReason, 'annual', 'installing the capture preserves the rest of the log');
  assert.equal(withNotes.morningPrediction, first);

  // A capture left over from a different date is stale: replaced.
  const nextDay = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-28' });
  const rolled = applyMorningCapture(installed, nextDay);
  assert.notEqual(rolled, installed);
  assert.equal(rolled.morningPrediction.date, '2026-12-28', 'a new day gets its own capture');

  // An unusable capture never installs and never clears.
  assert.equal(applyMorningCapture(installed, null), installed);
  assert.equal(applyMorningCapture(installed, { date: '2026-12-27' }), installed, 'a capture with no headline is not a capture');
}

// --- resolveCompletionClockOut: a completed day records it -------

{
  const now = new Date(2026, 11, 27, 18, 3); // the completion moment
  assert.equal(resolveCompletionClockOut('17:49', now), '17:49', 'an entered time is recorded as entered');
  assert.equal(resolveCompletionClockOut('7:05', now), '07:05', 'an entered time is normalized to HH:MM');
  assert.equal(resolveCompletionClockOut(' 17:49 ', now), '17:49', 'surrounding whitespace is tolerated');
  assert.equal(resolveCompletionClockOut('', now), '18:03', 'a cleared field falls back to the completion moment');
  assert.equal(resolveCompletionClockOut(null, now), '18:03', 'a missing field falls back');
  assert.equal(resolveCompletionClockOut(undefined, now), '18:03');
  assert.equal(resolveCompletionClockOut('abc', now), '18:03', 'an unusable field falls back');
  assert.equal(resolveCompletionClockOut('25:00', now), '18:03', 'an impossible hour falls back');
  assert.equal(resolveCompletionClockOut('17:60', now), '18:03', 'an impossible minute falls back');
  assert.equal(resolveCompletionClockOut('0:00', now), '00:00', 'midnight is a real time, not a missing one');
}

// --- Source pins: the write paths -------------------------------

{
  const today = read('../src/components/screens/TodayScreen.jsx');

  assert.ok(today.includes("import { buildMorningCapture, applyMorningCapture } from '../../utils/morningCapture';"), 'TodayScreen imports the capture helpers');
  assert.ok(today.includes("import { resolveCompletionClockOut } from '../../utils/completionClockOut';"), 'TodayScreen imports the clock-out resolver');

  // The capture is written by the winning run only: the guard
  // check still sits ahead of the capture write in the effect.
  const guardAt = today.indexOf('predictionRunGuardRef.current.isNewest(runId)');
  const captureAt = today.indexOf('buildMorningCapture({');
  assert.ok(guardAt > -1 && captureAt > guardAt, 'the run guard is checked before the morning capture is built');

  // The capture only fires under the morning conditions, and the
  // old update-until-freeze snapshot construction is gone.
  assert.ok(today.includes('!state.routeStarted && !anyMarked'), 'the capture keeps the morning-conditions gate');
  assert.ok(!today.includes('morningPrediction: snap'), 'the old mutable snapshot construction is gone');
  assert.ok(today.includes('applyMorningCapture(currentLog, capture)'), 'the write goes through the write-once helper');

  // The completion save resolves its clock-out, and the old
  // field-or-null line is gone.
  assert.ok(today.includes('resolveCompletionClockOut(completionData.actualClockOut, new Date())'), 'the End of Day save resolves the clock-out at the write site');
  assert.ok(!today.includes('actualClockOut: completionData.actualClockOut || null'), 'the old field-or-null clock-out line is gone');

  // The resolver is used by the completion path and nothing else:
  // no other save gains a clock-out it did not have.
  const srcFiles = [];
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(dir, import.meta.url), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${dir}${entry.name}/`);
      else if (/\.(js|jsx)$/.test(entry.name)) srcFiles.push(`${dir}${entry.name}`);
    }
  };
  walk('../src/');
  const users = srcFiles.filter((f) => read(f).includes('resolveCompletionClockOut'));
  assert.deepEqual(users.sort(), ['../src/components/screens/TodayScreen.jsx', '../src/utils/completionClockOut.js'],
    'only the completion save resolves a clock-out; no other path gains one');

  // The volumes autosave (which runs all day, completed or not)
  // writes no clock-out: a day that never completes records none.
  const volumes = read('../src/services/todayVolumesService.js');
  assert.ok(!volumes.includes('actual_clock_out') && !volumes.includes('actualClockOut'), 'the volumes autosave cannot invent a clock-out');

  // saveRouteHistory's own contract is unchanged: it records the
  // clock-out it is handed, and the recovered-day close still
  // hands it its confirmed finish.
  const history = read('../src/services/routeHistoryService.js');
  assert.ok(history.includes('actual_clock_out: historyData.actualClockOut || null'), 'saveRouteHistory still records what it is handed');
  const recovered = read('../src/services/recoveredDayService.js');
  assert.ok(recovered.includes('actualClockOut: hhmm(endMs)'), 'the recovered-day close still records its confirmed finish');
}

// --- What's New ---------------------------------------------------

{
  const whatsNew = read('../src/whatsNew.js');
  assert.ok(whatsNew.includes("id: '2026.12.42'"), "What's New 2026.12.42 is present");
  assert.ok(whatsNew.includes('kept exactly as it was given'), 'the entry names the immutable morning number');
  assert.ok(whatsNew.includes('always records your clock-out time'), 'the entry names the clock-out guarantee');
}

console.log('morning-capture ok');
