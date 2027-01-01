import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  examinationOf,
  isExaminationDay,
  isExaminationNoWaypoints,
  declaredPausesOf,
  declaredPausesFromAnswers,
  examinationPatch,
  countDecemberExaminationDays,
  examinationDaySummary,
  examinationDaysFromHistory,
  typicalDayForExamination,
  EXAMINATION_DAY_LABEL,
  EXAMINATION_WAYPOINTS_PROMPT,
  EXAMINATION_NO_WAYPOINTS_REMINDER,
  EXAMINATION_EOD_LINE,
} from '../src/utils/examinationDay.js';
import { helpAdjustedStreetMinutes } from '../src/utils/assistance.js';
import { cleanHistoryForModel, selectDecemberPool, decemberNumbersLine } from '../src/services/perRouteModelService.js';
import { cleanDaysForMatching } from '../src/services/similarWaypointService.js';
import { officeResidualsFromHistory, officePaceFromHistory } from '../src/utils/departPrediction.js';
import { predictionAccuracyFromCaptures } from '../src/utils/predictionAccuracy.js';
import { predictionScoreboard } from '../src/utils/endOfDayInsights.js';
import {
  computeEndOfTourTimes,
  eodReviewPauseSlots,
  declaredPauseSlots,
} from '../src/utils/endOfTour.js';
import { buildDayNotesSummary } from '../src/utils/dayNotesSummary.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * The 3999 day (build .118, checklist item 132; team review
 * team-review-3999-day-flag-2026-12-31.md, all design questions
 * ruled by Dana Dec 31, 2026).
 *
 * The rulings these pins hold:
 *  1. The mark is one checkbox in Morning Inputs beside the
 *     boxholder rows, stored as a stamp on the day's daily_log,
 *     no migration. Checking it asks the waypoints question;
 *     the stamp is written with the answer.
 *  2. Pool treatment: the day is OUT of street learning (the
 *     per-route fit, the segment pool, similar-day matching)
 *     and IN office learning; the Stats Prediction Accuracy
 *     card skips it; its own End of Day grade is kept; and a
 *     December examination day still counts toward the
 *     December pool gate while its street time stays out of
 *     the fit (team lean, pinned here as ruled into the build).
 *  3. The guardrail: a marked day still gets its full morning
 *     estimate from its volumes — nothing in the estimate path
 *     reads today's stamp, and a marked day sitting in history
 *     moves no other day's number.
 *  4. A No answer runs the two-tap day: the day starts with
 *     Start Route on the Office screen (the ordinary 721
 *     start, landing on the Street screen like any start),
 *     and the Street screen presents Return to office alone
 *     instead of the stop list, marking gated to the anchors,
 *     the street bar stood down. (Build .120 removed the
 *     card's Leave button: Start Route IS the leave tap,
 *     Dana's correction. With no Leave tap the morning number
 *     freezes at End Tour, the shipped fallback, and anything
 *     off is fixed in Fix This Day — Dana's ruling, Dec 31,
 *     2026; no special freeze behavior was built.)
 *  5. The safeguard doors (no-waypoints days only): the
 *     street-start void DELETES the 721 row (no banked minutes
 *     for a later start), and the return mistake door deletes
 *     the just-started 744 and un-ends the SAME 721 row, so
 *     the same clock resumes with its elapsed intact; voiding
 *     the return flips the day back to waypoints (normal
 *     operation restored) while the mark itself stands.
 *  6. The End of Day questions (no-waypoints days only) ask
 *     breaks taken (none/one/two) and lunch, out on the route
 *     during the examination; the answers land on the stamp in
 *     the End Tour save and drive the day's break/lunch
 *     crediting in place of anchors.
 *  7. Stats keeps a pull-out of every examination day, opening
 *     on the most recent: route time, office/street split, the
 *     grade against its own frozen morning number, packages,
 *     volumes, exact hand-counted pieces when present, and
 *     the typical day at similar mail beside it.
 *  8. Fix This Day sets/clears the mark and the waypoints
 *     choice; the choice is asked fresh each 3999 day (team
 *     default), never remembered per carrier.
 *
 * Pins: the stamp, patch, pool selectors, gate math, crediting
 * and pull-out replayed pure through the real functions; the
 * wiring by source read. Whether it feels right on the phone
 * is Dana's check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const examLog = (extra = {}) => ({ examinationDay: { waypoints: true, breaksTaken: null, lunchTaken: null, ...extra } });

/* ---- The stamp ------------------------------------------------- */

{
  assert.deepEqual(
    examinationOf({ dailyLog: examLog() }),
    { waypoints: true, breaksTaken: null, lunchTaken: null }
  );
  assert.deepEqual(
    examinationOf({ daily_log: examLog({ waypoints: false }) }),
    { waypoints: false, breaksTaken: null, lunchTaken: null }
  );
  assert.deepEqual(
    examinationOf(examLog({ waypoints: false, breaksTaken: 2, lunchTaken: true })),
    { waypoints: false, breaksTaken: 2, lunchTaken: true },
    'a raw log reads directly'
  );
  assert.equal(examinationOf({ dailyLog: {} }), null);
  assert.equal(examinationOf(null), null);
  assert.equal(examinationOf({ dailyLog: { examinationDay: 'yes' } }), null, 'a non-object stamp is no stamp');
  assert.deepEqual(
    examinationOf({ dailyLog: { examinationDay: {} } }),
    { waypoints: true, breaksTaken: null, lunchTaken: null },
    'a bare stamp marks the day and defaults to a normal (waypoints) day'
  );
  assert.deepEqual(
    examinationOf({ dailyLog: examLog({ breaksTaken: 7 }) }).breaksTaken, 2,
    'breaks taken clamps to the two breaks there are'
  );
  assert.equal(isExaminationDay({ dailyLog: examLog() }), true);
  assert.equal(isExaminationDay({ dailyLog: {} }), false);
  assert.equal(isExaminationNoWaypoints({ dailyLog: examLog({ waypoints: false }) }), true);
  assert.equal(isExaminationNoWaypoints({ dailyLog: examLog() }), false);
  assert.equal(isExaminationNoWaypoints({ dailyLog: {} }), false);
}

/* ---- The patch -------------------------------------------------- */

{
  const inputs = { dailyLog: { morningPrediction: { date: 'x' }, volumeCount: { letters: 5 } }, dps: 900 };
  // The answer writes the stamp and leaves the rest of the log alone.
  const yes = examinationPatch(inputs, { marked: true, waypoints: true });
  assert.deepEqual(yes.dailyLog.examinationDay, { waypoints: true, breaksTaken: null, lunchTaken: null });
  assert.deepEqual(yes.dailyLog.volumeCount, { letters: 5 }, 'the hand-count stamp rides through');
  assert.ok(yes.dailyLog.morningPrediction, 'the morning capture rides through');
  const no = examinationPatch(inputs, { marked: true, waypoints: false });
  assert.equal(no.dailyLog.examinationDay.waypoints, false);
  // The End of Day answers land on the standing stamp and keep
  // its waypoints choice.
  const answered = examinationPatch({ dailyLog: no.dailyLog }, { pauses: { breaksTaken: 1, lunchTaken: true } });
  assert.deepEqual(answered.dailyLog.examinationDay, { waypoints: false, breaksTaken: 1, lunchTaken: true });
  assert.deepEqual(declaredPausesOf({ dailyLog: answered.dailyLog }), { breaksTaken: 1, lunchTaken: true });
  assert.equal(declaredPausesOf({ dailyLog: no.dailyLog }), null, 'unanswered questions declare nothing');
  // The loose-values form the prediction card uses agrees.
  assert.deepEqual(declaredPausesFromAnswers(1, true), { breaksTaken: 1, lunchTaken: true });
  assert.equal(declaredPausesFromAnswers(null, true), null, 'half an answer declares nothing');
  assert.equal(declaredPausesFromAnswers(2, null), null);
  // The return void's flip back to waypoints: the mark stands,
  // the answers stand, only the presentation choice changes.
  const restored = examinationPatch({ dailyLog: answered.dailyLog }, { waypoints: true });
  assert.deepEqual(restored.dailyLog.examinationDay, { waypoints: true, breaksTaken: 1, lunchTaken: true });
  assert.equal(isExaminationDay({ dailyLog: restored.dailyLog }), true, 'restoring waypoints never unmarks the day');
  // Unmarking removes the stamp whole.
  const off = examinationPatch({ dailyLog: answered.dailyLog }, { marked: false });
  assert.equal('examinationDay' in off.dailyLog, false);
  assert.equal(isExaminationDay(off), false);
}

/* ---- Pool treatment: street out --------------------------------- */

{
  const normal = (date, street) => ({
    date, streetTime: street, dps: 3000, parcels: 40, sprs: 20, letters: 4, flats: 6, dailyLog: {},
  });
  const examDay = { ...normal('2026-11-10', 700), dailyLog: examLog() };

  // The help-adjusted selector (the model's cleaning reads it):
  // the examination day is null, its unmarked twin is itself.
  const adjusted = helpAdjustedStreetMinutes([normal('2026-11-09', 400), examDay]);
  assert.equal(adjusted[0], 400);
  assert.equal(adjusted[1], null, 'an examination day teaches no street time');

  // The per-route fit's cleaning drops it outright.
  const clean = cleanHistoryForModel([normal('2026-11-09', 400), examDay, normal('2026-11-11', 420)]);
  assert.deepEqual(clean.map((d) => d.date), ['2026-11-09', '2026-11-11'], 'the fit never sees the day');

  // The segment pool's matching cleaning drops it too.
  const forMatching = cleanDaysForMatching([normal('2026-11-09', 400), examDay, normal('2026-11-11', 420)], '2026-11-12');
  assert.ok(!forMatching.some((d) => d.date === '2026-11-10'), 'segment matching never sees the day');

  // The guardrail from the other side: the fit's cleaned input
  // is byte-identical with and without the examination day in
  // history, so a marked day moves no other day's estimate —
  // and nothing in the estimate path reads today's own stamp
  // (predictionService's side of that is pinned from source
  // below; the service cannot be imported in Node).
  const base = [normal('2026-11-09', 400), normal('2026-11-11', 420), normal('2026-11-12', 440)];
  assert.deepEqual(
    cleanHistoryForModel([examDay, ...base]),
    cleanHistoryForModel(base),
    'a marked day in history changes nothing the model fits from'
  );
}

/* ---- Pool treatment: office in, accuracy skip, own grade kept --- */

{
  const usable = { date: '2026-11-02', officeTime: 100, predictedOfficeTime: 90, dailyLog: {} };
  const examDay = { date: '2026-11-03', officeTime: 150, predictedOfficeTime: 90, dailyLog: examLog() };
  const history = [usable, examDay];
  // Office learning keeps the day (the mirror of item 133):
  // both days teach a residual.
  assert.deepEqual(officeResidualsFromHistory(history), [10, 60], 'an examination day still teaches office time');
  assert.equal(officePaceFromHistory(history).daysUsed, 2);

  // The Accuracy card skips the day; the honest day alone is
  // the average.
  const graded = {
    date: '2026-11-02', actualClockOut: '16:30',
    dailyLog: { morningPrediction: { clockOut: '16:20', date: '2026-11-02' } },
  };
  const watched = {
    date: '2026-11-03', actualClockOut: '17:30',
    dailyLog: { morningPrediction: { clockOut: '16:20', date: '2026-11-03' }, ...examLog() },
  };
  const result = predictionAccuracyFromCaptures([watched, graded], {}, {});
  assert.equal(result.rows.length, 1, 'the examination day is not graded into the average');
  assert.equal(result.rows[0].date, '2026-11-02');
  assert.equal(result.avgAbsError, 10);

  // Its own End of Day grade still runs: the scoreboard grades
  // the day against its frozen number like any other day.
  const board = predictionScoreboard([watched], { todayDate: '2026-11-30' });
  assert.ok(board.morning, 'the examination day still appears on its own scoreboard');
  assert.equal(board.morning.rows[0].miss, 70, 'graded on its own day, 17:30 against the 16:20 number');
}

/* ---- The December gate ------------------------------------------- */

{
  const dec = (date, street, extra = {}) => ({
    date, streetTime: street, isDecember: true, dailyLog: {}, ...extra,
  });
  const fitDays = [dec('2026-12-01', 400), dec('2026-12-02', 410), dec('2026-12-03', 420)];

  // Three fit days alone do not open the December pool.
  const closed = selectDecemberPool(fitDays, '2026-12-15');
  assert.equal(closed.usingDecember, false);
  assert.equal(closed.poolInfo.decemberGateDays, 3);

  // One December examination day counted toward the gate opens
  // it — and daysUsed is still the three fit days alone.
  const open = selectDecemberPool(fitDays, '2026-12-15', { extraDecemberDays: 1 });
  assert.equal(open.usingDecember, true, 'the examination day counts toward the gate');
  assert.deepEqual(open.daysUsed.map((d) => d.date), ['2026-12-01', '2026-12-02', '2026-12-03'], 'its street time stays out of the fit');
  assert.equal(open.poolInfo.decemberDays, 3, 'the fit count stays the fit count');
  assert.equal(open.poolInfo.decemberGateDays, 4, 'the gate count carries the examination day');
  assert.equal(
    decemberNumbersLine(open.poolInfo, '2026-12-15'),
    'December numbers: street time is using your December days only (3 days).',
    'the using-December line quotes the days actually in use'
  );
  const almost = selectDecemberPool(fitDays.slice(0, 2), '2026-12-15', { extraDecemberDays: 1 });
  assert.equal(almost.usingDecember, false);
  assert.equal(
    decemberNumbersLine(almost.poolInfo, '2026-12-15'),
    'December numbers: street time is using normal days until you have 4 December days (3 of 4).',
    'the progress line counts the examination day toward the minimum'
  );

  // The counter itself: only a real, clean, December
  // examination day counts.
  const raw = [
    { date: '2026-12-05', streetTime: 500, dailyLog: examLog() },                       // counts
    { date: '2026-11-05', streetTime: 500, dailyLog: examLog() },                       // not December
    { date: '2026-12-06', streetTime: 60, dailyLog: examLog() },                        // broken row, under the floor
    { date: '2026-12-07', streetTime: 500, dailyLog: examLog(), exclude_from_averages: true }, // carrier-excluded
    { date: '2026-12-08', streetTime: 500, dailyLog: {} },                              // unmarked
    { date: '2026-12-09', streetTime: 500, daily_log: examLog() },                      // counts, raw-row spelling
  ];
  assert.equal(countDecemberExaminationDays(raw), 2);
  assert.equal(
    countDecemberExaminationDays(raw, { streetResetDate: '2026-12-06' }), 1,
    'a day before the route change does not count toward the new route’s gate'
  );
}

/* ---- The declared pauses drive the crediting --------------------- */

{
  assert.deepEqual(declaredPauseSlots({ breaksTaken: 0, lunchTaken: false }), []);
  assert.deepEqual(declaredPauseSlots({ breaksTaken: 1, lunchTaken: false }), ['break1']);
  assert.deepEqual(declaredPauseSlots({ breaksTaken: 2, lunchTaken: true }), ['break1', 'break2', 'lunch']);
  assert.deepEqual(declaredPauseSlots(null), []);

  const prediction = { returnToPOMinutes: 600, streetTime: 500 };
  const start = '07:30';
  // Declared in full: the whole 50 minutes of break/lunch comes
  // out of the late number, none of it remains.
  const full = computeEndOfTourTimes(prediction, start, [], {
    usualPauses: null, waypoints: [], declaredPauses: { breaksTaken: 2, lunchTaken: true },
  });
  assert.equal(full.declaredBreakMinutes, 50);
  assert.equal(full.anchoredBreakMinutes, 0);
  assert.equal(full.remainingBreakLunchMinutes, 0);
  // Declared replaces anchors: anchors that WOULD pass credit
  // nothing when the carrier declared he took none of it out
  // on the route.
  const anchors = { break1: 0, lunch: 5, break2: 9 };
  const stops = [
    { sequence_number: 0, status: 'completed' },
    { sequence_number: 5, status: 'completed' },
    { sequence_number: 9, status: 'completed' },
  ];
  const none = computeEndOfTourTimes(prediction, start, [], {
    usualPauses: anchors, waypoints: stops, declaredPauses: { breaksTaken: 0, lunchTaken: false },
  });
  assert.equal(none.declaredBreakMinutes, 0);
  assert.equal(none.anchoredBreakMinutes, 0, 'declared answers replace the anchor reading outright');
  assert.equal(none.remainingBreakLunchMinutes, 50);
  // No declared answers: the anchor reading is untouched.
  const anchoredOnly = computeEndOfTourTimes(prediction, start, [], {
    usualPauses: anchors, waypoints: stops,
  });
  assert.equal(anchoredOnly.anchoredBreakMinutes, 50);
  // Recorded still wins its slot over a declaration.
  const recorded = computeEndOfTourTimes(prediction, start, [{ kind: 'lunch', seconds: 1800 }], {
    usualPauses: null, waypoints: [], declaredPauses: { breaksTaken: 0, lunchTaken: false },
  });
  assert.equal(recorded.completedBreakMinutes, 30);
  assert.ok(recorded.creditedSlots.includes('lunch'), 'a recorded lunch is credited even when the answer said no');
  assert.equal(recorded.declaredBreakMinutes, 0, 'and it is not credited twice');

  // The review resolves the same way.
  const review = eodReviewPauseSlots({
    breakEvents: [], taken: {}, spans: {},
    usualPauses: anchors, waypoints: stops,
    declaredPauses: { breaksTaken: 1, lunchTaken: false },
  });
  assert.deepEqual(review.break1, { taken: true, minutes: 10 });
  assert.deepEqual(review.lunch, { taken: false, minutes: null }, 'the anchor behind him does not resurrect a lunch he said he skipped');
  assert.deepEqual(review.break2, { taken: false, minutes: null });

  // And the day's notes name the declared pauses as examination
  // pauses, at their standard minutes.
  const notes = buildDayNotesSummary({
    breakEvents: [], taken: {}, spans: {},
    usualPauses: null, waypoints: [],
    declaredPauses: { breaksTaken: 1, lunchTaken: true },
    dateStr: '2026-12-05',
  });
  assert.ok(notes.includes('Break #1 (during the examination, 10 min)'), 'notes lost the declared break');
  assert.ok(notes.includes('Lunch (during the examination, 30 min)'), 'notes lost the declared lunch');
}

/* ---- The Stats pull-out ------------------------------------------- */

{
  const day = (date, extra = {}) => ({
    date, officeTime: 90, streetTime: 420, pmOfficeTime: 20,
    parcels: 50, sprs: 30, dps: 3200, letters: 4.5, flats: 6.2,
    actualClockOut: '16:47',
    dailyLog: { morningPrediction: { clockOut: '16:12', date }, ...examLog() },
    ...extra,
  });
  const older = day('2026-10-06');
  const recent = day('2026-12-05', {
    dailyLog: {
      morningPrediction: { clockOut: '16:12', date: '2026-12-05' },
      volumeCount: { letters: 1022, flats: 713, curtailedLetters: 0, curtailedFlats: 0 },
      ...examLog({ waypoints: false, breaksTaken: 1, lunchTaken: true }),
    },
  });
  const days = examinationDaysFromHistory([recent, older]);
  assert.equal(days.length, 2);
  assert.equal(days[0].date, '2026-12-05', 'the pull-out opens on the most recent examination day');
  const s = days[0];
  assert.equal(s.officeMinutes, 90);
  assert.equal(s.streetMinutes, 420);
  assert.equal(s.pmOfficeMinutes, 20);
  assert.equal(s.totalMinutes, 530);
  assert.equal(s.overMinutes, 35, 'back at 4:47 against a 4:12 morning number is 35 over');
  assert.equal(s.packages, 80);
  assert.deepEqual(s.pieces, { letters: 1022, flats: 713 }, 'the exact hand counts ride the pull-out');
  assert.equal(s.breaksTaken, 1);
  assert.equal(s.lunchTaken, true);
  assert.equal(days[1].pieces, null, 'a footage day shows no pieces');

  // The typical day at similar mail: medians of the closest
  // clean days; examination and help days never pose as typical.
  const typicalPool = [
    { date: '2026-12-01', streetTime: 400, dps: 3200, letters: 4.5, flats: 6.2, parcels: 50, sprs: 30, actualClockOut: '16:20', dailyLog: {} },
    { date: '2026-12-02', streetTime: 430, dps: 3100, letters: 4.4, flats: 6.0, parcels: 48, sprs: 31, actualClockOut: '16:35', dailyLog: {} },
    { date: '2026-12-03', streetTime: 900, dps: 3200, letters: 4.5, flats: 6.2, parcels: 50, sprs: 30, actualClockOut: '19:00', dailyLog: examLog() },
    { date: '2026-12-04', streetTime: 200, dps: 3200, letters: 4.5, flats: 6.2, parcels: 50, sprs: 30, actualClockOut: '13:00', dailyLog: {}, auxiliaryAssistance: true, assistanceMinutes: 60 },
  ];
  const typical = typicalDayForExamination(typicalPool, s);
  assert.equal(typical.daysUsed, 2, 'only the two clean normal days pose as typical');
  assert.equal(typical.streetMinutes, 415, 'the median of 400 and 430');
  assert.equal(typical.clockOutMinutes, 16 * 60 + 28, 'the median of 4:20 and 4:35, rounded');
  assert.equal(typicalDayForExamination([], s), null);
}

/* ---- Wording ------------------------------------------------------ */

assert.equal(EXAMINATION_DAY_LABEL, '3999 today');
assert.equal(EXAMINATION_WAYPOINTS_PROMPT, 'Do you want to use your waypoints today?');
assert.equal(
  EXAMINATION_NO_WAYPOINTS_REMINDER,
  'You still need two taps today: Start Route when you head out, and Return to office when you get back, so your street time records.',
  'the two-tap reminder names Start Route as the first tap (build .120)'
);
assert.equal(EXAMINATION_EOD_LINE, 'Route examination (3999) today');

/* ---- Wiring, by source read --------------------------------------- */

{
  const today = read('src/components/screens/TodayScreen.jsx');
  const waypoints = read('src/components/screens/WaypointsScreen.jsx');
  const statsPanel = read('src/components/screens/RouteStatsScreen.jsx');
  const timeline = read('src/components/screens/StreetTimeHistoryScreen.jsx');
  const eod = read('src/components/shared/EndOfDayReport.jsx');
  const dialog = read('src/components/shared/RouteCompletionDialog.jsx');
  const fixEditor = read('src/components/shared/FixDayEditor.jsx');
  const fixStore = read('src/stores/fixDayStore.js');
  const streetSvc = read('src/services/streetTimeService.js');
  const predSvc = read('src/services/predictionService.js');
  const waypointHistSvc = read('src/services/waypointHistoryService.js');

  // The mark: checkbox, prompt before the stamp, the answer
  // writes it, unchecking removes it.
  assert.ok(today.includes('handleExaminationToggle'), 'Morning Inputs lost the 3999 checkbox');
  assert.ok(today.includes('EXAMINATION_WAYPOINTS_PROMPT'), 'the waypoints prompt is not wired');
  assert.ok(today.includes('handleExaminationWaypointsAnswer'), 'the prompt answer writes nothing');
  assert.ok(today.includes('examinationPatch(todayInputs, { marked: false })'), 'unchecking does not remove the stamp');
  assert.ok(today.includes('EXAMINATION_NO_WAYPOINTS_REMINDER'), 'the two-tap reminder is not shown at the answer');
  assert.ok(today.includes('EXAMINATION_HAND_COUNT_PROMPT'), 'the counted-by-hand prompt is missing');
  assert.ok(today.includes("handleVolumeCountMode('pieces')"), 'the counted-by-hand prompt flips nothing');
  assert.ok(today.includes('Yes, piece count'), 'the one-tap offer lost the Piece Count name (build .119)');

  // Placement (build .122, checklist item 142): the whole 3999
  // block moved up to sit directly under the 1838-C mark and
  // above Boxholder/ECRWSS, so the two day marks are together
  // at the top of the marks stack and the two boxholder boxes
  // are side by side again (Dana's placement word, Jan 1, 2027).
  assert.ok(
    today.indexOf('{EXAMINATION_DAY_LABEL}') > today.indexOf('{COUNT_MARK_LABEL}')
      && today.indexOf('{EXAMINATION_DAY_LABEL}') < today.indexOf('>Boxholder/ECRWSS</span>'),
    'the 3999 box no longer sits between the 1838-C box and Boxholder/ECRWSS',
  );

  // The street-start void: deletes the row, never ends it, and
  // clears the morning capture so the real start recaptures.
  const voidStart = today.slice(today.indexOf('handleVoidStreetStart'), today.indexOf('handleVoidStreetReturn'));
  assert.ok(voidStart.includes('streetTimeService.deleteSession(streetTimeSession.id)'), 'the void must delete the 721 row');
  assert.ok(!voidStart.includes('endSession'), 'the void must not end the row (ended minutes bank into the day)');
  assert.ok(voidStart.includes('streetTimerStartTime: null'), 'the void leaves the morning capture standing');
  assert.ok(streetSvc.includes('async deleteSession(sessionId)'), 'streetTimeService lost deleteSession');
  assert.ok(streetSvc.includes("throw new Error('The street session is still on the server')"), 'the delete is not verified by read-back');

  // The return mistake door: the 744 is deleted, the SAME 721
  // row is un-ended (start_time untouched), and the day flips
  // back to waypoints.
  const voidReturn = today.slice(today.indexOf('handleVoidStreetReturn'), today.indexOf('handleStartCasing'));
  assert.ok(voidReturn.includes('pmOfficeService.deleteSession(examReturn.pmSessionId)'), 'the door must delete the just-started 744');
  assert.ok(voidReturn.includes('streetTimeService.resumeSession(examReturn.streetSessionId)'), 'the door must resume the same street session');
  assert.ok(voidReturn.includes('examinationPatch(todayInputs, { waypoints: true })'), 'voiding the return does not restore normal operation');
  const resume = streetSvc.slice(streetSvc.indexOf('async resumeSession'));
  assert.ok(resume.includes('end_time: null'), 'resumeSession must clear the end off the row');
  assert.ok(!resume.includes('start_time:'), 'resumeSession must never touch the start (no restart from zero)');
  assert.ok(today.includes('rememberExamReturn({'), 'Start 744 does not record the return on a no-waypoints day');
  assert.ok(today.includes('examReturn.pmSessionId === pmOfficeSession.id'), 'the door is not bound to the 744 the return started');

  // The End of Day questions: asked only on no-waypoints days,
  // and the answers ride the save onto the stamp.
  assert.ok(today.includes('examinationQuestions={examNoWaypoints ? {'), 'the questions are not gated to no-waypoints days');
  assert.ok(dialog.includes("examinationQuestions ? 'pauses' : 'details'"), 'the dialog lost the questions step');
  assert.ok(dialog.includes('examinationPauses: { breaksTaken: examBreaks, lunchTaken: examLunch }'), 'the answers do not ride onComplete');
  assert.ok(today.includes('examinationPatch(todayInputs, { pauses: examAnswers })'), 'the answers never land on the stamp');
  assert.ok(today.includes('declaredPauses: examAnswers'), 'the day notes do not credit from the answers');

  // Pools: every street-learning surface reads the mark.
  assert.ok(predSvc.includes('if (isExaminationDay(day)) return false;'), 'valid-history filter lost the examination exclusion');
  assert.ok(predSvc.includes('countDecemberExaminationDays(history'), 'the cold-start gate lost the examination count');
  assert.ok(waypointHistSvc.includes('|| isExaminationDay(r)'), 'the segment pool lost the examination exclusion');
  // (similarDayService.js is a parked module with no live
  // importer, byte-pinned by test-dead-code-cleanup; the live
  // similar-day surface is similarWaypointService, pinned
  // behaviorally above through cleanDaysForMatching.)

  // The labels: report line, History badge, Stats pull-out.
  assert.ok(eod.includes('EXAMINATION_EOD_LINE'), 'the End of Day Report lost the examination line');
  assert.ok(today.includes('examinationDay: isExaminationDay(historyData.dailyLog)'), 'report data lost the mark');
  assert.ok(timeline.includes('isExaminationDay(item)'), 'History day cards lost the examination badge');
  assert.ok(statsPanel.includes('examinationDaysFromHistory'), 'the Stats pull-out is not wired');
  assert.ok(statsPanel.includes('typicalDayForExamination'), 'the pull-out lost the typical-day comparison');

  // The two-tap street screen: the list stood down, the street
  // bar stood down, marking gated to anchors — and (build .120)
  // the card carries Return to office ALONE: the Leave button
  // is gone, because Start Route on the Office screen is the
  // leave tap, and the Return button no longer waits on it.
  assert.ok(waypoints.includes('isExaminationNoWaypoints(todayInputs?.dailyLog)'), 'the Street screen does not read the choice');
  assert.ok(!waypoints.includes('examLeaveAnchor'), 'the two-tap card still carries its Leave anchor (build .120 removed it)');
  const examCardAt = waypoints.indexOf('{examNoWaypoints && (');
  assert.ok(examCardAt >= 0, 'the two-tap card is gone');
  const examCard = waypoints.slice(examCardAt, waypoints.indexOf('Sideways mode control', examCardAt));
  assert.ok(examCard.includes('Return to office'), 'the two-tap card lost its Return button');
  assert.ok(!examCard.includes('Leave for route'), 'the two-tap card still renders a Leave button (build .120)');
  assert.ok(!examCard.includes('disabled'), 'the Return button still waits on a Leave tap (build .120: it stands alone, ungated)');
  assert.ok(waypoints.includes('const showStopList = !examNoWaypoints;'), 'the stop list does not stand down');
  assert.ok(waypoints.includes("streetBarVisible = viewMode === 'today' && !examNoWaypoints"), 'the street bar does not stand down');

  // The Start Route landing covers an examination day (build
  // .120): the .91 landing is GENERIC — both Start Route paths
  // land through landFromStartRoute, and nothing in the start
  // path or the landing helper reads the examination stamp,
  // so a no-waypoints day's start lands on the Street screen
  // (and its Return-only card) exactly like any other day's.
  // No no-waypoints path overrides it: the Street screen reads
  // the stamp only to choose its presentation (pinned above).
  const startBody = today.slice(today.indexOf('const handleStartRoute ='), today.indexOf('const handleStartRoutePopupOk'));
  assert.ok(startBody.includes('landFromStartRoute();'), 'the restart branch lost the Street landing');
  assert.ok(!/examination/i.test(startBody), 'the start path grew an examination branch: the landing is no longer generic');
  const okAt = today.indexOf('const handleStartRoutePopupOk');
  const okBody = today.slice(okAt, today.indexOf('};', okAt));
  assert.ok(okBody.includes('landFromStartRoute();'), 'the pop-up OK lost the Street landing');
  const landAt = today.indexOf('const landFromStartRoute');
  const landingBody = today.slice(landAt, today.indexOf('};', landAt));
  assert.ok(landingBody.includes('onOpenWaypoints()'), 'the landing no longer switches to the Street page');
  assert.ok(!/examination/i.test(landingBody), 'the landing helper reads the examination stamp: an examination day could land elsewhere');

  // Fix This Day: the form carries the stamp, the editor shows
  // the box and the choice, and the save writes the stamp.
  assert.ok(fixStore.includes('examination: examinationOf(record)') || fixStore.includes('examination,'), 'fix form lost the stamp');
  assert.ok(fixStore.includes('examMarked: !!examination'), 'fix form lost the mark');
  assert.ok(fixEditor.includes('fixDayForm.examMarked'), 'fix editor lost the checkbox');
  assert.ok(fixEditor.includes('fix-exam-waypoints'), 'fix editor lost the waypoints choice');
  assert.ok(fixEditor.includes('nextLog.examinationDay = {'), 'fix save lost the stamp write');
  assert.ok(fixEditor.includes('delete nextLog.examinationDay'), 'fix save lost the stamp removal');
}

/* What's New carries the build on top. */
assert.equal(RELEASES[0].id, '2026.12.124', "What's New entry for the current build is on top");
const own122 = RELEASES.find((r) => r.id === '2026.12.122');
assert.ok(own122 && own122.bullets.some((b) => b.includes('side by side')), "What's New lost the .122 bullet");
const own120 = RELEASES.find((r) => r.id === '2026.12.120');
assert.ok(own120 && own120.bullets.some((b) => b.includes('Return to office')), "What's New lost the .120 bullet");
const own118 = RELEASES.find((r) => r.id === '2026.12.118');
assert.ok(own118 && own118.bullets.some((b) => b.includes('3999')), "What's New lost the 3999 bullet");

console.log('examination day (3999): all pins ok');
