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
 * These tests pin the fix:
 *  - The morning capture (dailyLog.morningPrediction) is built
 *    complete (point, headline, and the inputs that produced
 *    them, split mark included) and is write-once per day: first
 *    capture wins, no later prediction save overwrites it.
 *  - The freeze moment (build .62, Dana's ruling, Dec 27, 2026):
 *    the capture freezes at the Leave Post Office tap with the
 *    inputs as they stand at leaving, never at a morning
 *    prediction run; a day that never gets the tap freezes at
 *    End Tour instead, so every completed day ends with exactly
 *    one capture.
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
    // Build .117: the Line 23 counting minutes at the freeze
    // ride the inputs too (0 on an ordinary day), so grading
    // can take them out of the frozen side.
    countingMinutes: 0,
    hasBoxholder: true, casedBoxholder: false, casedBoxholderType: '',
    casedBoxholderFeet: 0, routeStops: 812, startTime: '07:30',
    dayFlags: ['flag-1'], splitSource: null,
  }, 'the inputs that produced the number are recorded, and only those');
}

{
  // The split mark at the freeze moment rides in the inputs
  // (build .62): 'estimated' while the split is still the
  // auto-split of the scanner total, 'entered' once the carrier
  // typed the parcel count. Same mark the day itself saves
  // (route_history.split_source, build .60).
  const est = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-27', splitSource: 'estimated' });
  assert.equal(est.inputs.splitSource, 'estimated', 'an auto-split morning records the estimated mark');
  const ent = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-27', splitSource: 'entered' });
  assert.equal(ent.inputs.splitSource, 'entered', 'a typed parcel count records the entered mark');
  const none = buildMorningCapture({ prediction: pred, mail, startTime: '07:30', date: '2026-12-27', splitSource: null });
  assert.equal(none.inputs.splitSource, null, 'no split that morning records an honest null');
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

// --- The freeze moment (build .62): at Leave Post Office ---------

{
  // Morning on a route whose parcels climb while the carrier
  // cases: the early prediction (07:05, split still estimated)
  // is NOT the capture. Nothing is installed by a prediction
  // run; the log stays capturable until the leave.
  const earlyPred = { ...pred, clockOutTime: new Date(2026, 11, 27, 17, 2), pointClockOutTime: new Date(2026, 11, 27, 16, 40) };
  const earlyCap = buildMorningCapture({
    prediction: earlyPred, mail: { ...mail, parcels: 30, sprs: 40 },
    startTime: '07:30', date: '2026-12-27', splitSource: 'estimated',
    capturedAt: '2026-12-27T13:05:00.000Z',
  });
  assert.equal(earlyCap.clockOut, '17:02', 'the early estimate exists as a buildable capture');
  let log = { shortDayReason: null };
  assert.equal(log.morningPrediction, undefined, 'a morning prediction run by itself installs nothing');

  // At the Leave Post Office tap the count has climbed and the
  // carrier typed the real parcel count: the capture installs
  // with THOSE inputs and the entered mark.
  const leaveCap = buildMorningCapture({
    prediction: pred, mail, startTime: '07:30', date: '2026-12-27',
    splitSource: 'entered', capturedAt: '2026-12-27T14:48:00.000Z',
  });
  log = applyMorningCapture(log, leaveCap);
  assert.equal(log.morningPrediction.clockOut, '18:07', 'the capture is the estimate as it stood at leaving');
  assert.equal(log.morningPrediction.inputs.parcels, 41, 'the inputs are the ones standing at the leave');
  assert.equal(log.morningPrediction.inputs.splitSource, 'entered', 'the split mark is the one standing at the leave');

  // Sideways day: out, back in for more parcels, out again. The
  // second leave builds a different capture, and it changes
  // nothing: the first freeze wins.
  const secondLeaveCap = buildMorningCapture({
    prediction: { ...pred, clockOutTime: new Date(2026, 11, 27, 19, 26) },
    mail: { ...mail, parcels: 58, sprs: 40 }, startTime: '07:30', date: '2026-12-27',
    splitSource: 'entered', capturedAt: '2026-12-27T16:10:00.000Z',
  });
  const afterSecond = applyMorningCapture(log, secondLeaveCap);
  assert.equal(afterSecond, log, 'the second leave does not replace the capture (same reference back)');
  assert.equal(afterSecond.morningPrediction.inputs.parcels, 41, 'the first leave keeps its inputs');

  // End Tour fallback: a day that never got the tap installs its
  // one capture at day close, and a second close attempt still
  // leaves exactly that one.
  let openLog = {};
  const closeCap = buildMorningCapture({
    prediction: pred, mail, startTime: '07:30', date: '2026-12-27',
    splitSource: 'estimated', capturedAt: '2026-12-28T00:30:00.000Z',
  });
  openLog = applyMorningCapture(openLog, closeCap);
  assert.equal(openLog.morningPrediction, closeCap, 'the End Tour fallback installs the day its one capture');
  assert.equal(applyMorningCapture(openLog, closeCap), openLog, 'exactly one capture: a repeat close changes nothing');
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

  // The freeze moved (build .62): no capture is built anywhere in
  // the prediction path. TodayScreen builds exactly one, inside
  // the End Tour completion save, as the fallback for a day that
  // never got the Leave Post Office tap; the old morning
  // conditions gate is gone, so a prediction run can no longer
  // freeze anything, and the old mutable snapshot construction
  // stays gone.
  assert.equal(today.split('buildMorningCapture({').length - 1, 1, 'TodayScreen builds the capture at exactly one site');
  const completeAt = today.indexOf('const handleCompleteRoute');
  const captureAt = today.indexOf('buildMorningCapture({');
  assert.ok(completeAt > -1 && captureAt > completeAt, 'the one TodayScreen build site is the End Tour completion save');
  assert.ok(!today.includes('!state.routeStarted && !anyMarked'), 'the morning-conditions capture gate is retired');
  assert.ok(!today.includes('morningPrediction: snap'), 'the old mutable snapshot construction is gone');

  // The fallback freezes with the split mark of the moment and
  // the save writes the log it returns.
  const fallback = today.slice(today.indexOf('Morning capture fallback'), today.indexOf('const historyData'));
  assert.ok(fallback.includes('applyMorningCapture(baseLog, capture)'), 'the fallback installs through the write-once helper');
  assert.ok(fallback.includes('splitSource: splitSourceFor({'), 'the fallback capture carries the split mark');
  assert.ok(today.includes('dailyLog: dailyLogForSave'), 'the completion save writes the fallback log');

  // The primary freeze lives on the Waypoints screen, at the
  // Leave Post Office tap.
  const waypoints = read('../src/components/screens/WaypointsScreen.jsx');
  assert.ok(waypoints.includes("import { buildMorningCapture, applyMorningCapture } from '../../utils/morningCapture';"), 'WaypointsScreen imports the capture helpers');
  assert.ok(waypoints.includes("import { splitSourceFor } from '../../utils/sprSplit';"), 'WaypointsScreen imports the split mark');
  const freezeAt = waypoints.indexOf('const freezeMorningCaptureAtLeave');
  const freezeBody = waypoints.slice(freezeAt, waypoints.indexOf('const handleMarkCompleted'));
  assert.ok(freezeBody.includes('calculateFullDayPrediction('), 'the freeze computes the prediction as it stands at the tap');
  assert.ok(freezeBody.includes('applyMorningCapture(currentLog, capture)'), 'the freeze installs through the write-once helper');
  assert.ok(freezeBody.includes('splitSource: splitSourceFor({'), 'the freeze capture carries the split mark');
  const markBody = waypoints.slice(waypoints.indexOf('const handleMarkCompleted'), waypoints.indexOf('const handleMarkPending'));
  assert.ok(markBody.includes('Number(tapped?.sequence_number) === 0'), 'the freeze fires on the sequence 0 tap');
  assert.ok(markBody.includes('await freezeMorningCaptureAtLeave();'), 'the tap handler runs the freeze');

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

  // Build .62: the freeze move gets its own entry, newest, with
  // no em dashes, naming both freeze moments in carrier words.
  const releasesSrc = whatsNew.slice(whatsNew.indexOf('export const RELEASES'));
  assert.ok(releasesSrc.indexOf("id: '2026.12.62'") < releasesSrc.indexOf("id: '2026.12.61'"), "What's New 2026.12.62 is the newest entry");
  const entry62 = releasesSrc.slice(releasesSrc.indexOf("id: '2026.12.62'"), releasesSrc.indexOf("id: '2026.12.61'"));
  assert.ok(entry62.includes('freezes when you tap Leave Post Office'), 'the entry names the new freeze moment');
  assert.ok(entry62.includes('freezes at End Tour instead'), 'the entry names the fallback freeze');
  assert.ok(!entry62.includes('—'), 'no em dashes in the entry');
}

console.log('morning-capture ok');
