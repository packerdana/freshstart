import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  countMarkOf,
  isCountMarked,
  countingMinutesOf,
  countMarkPatch,
  carveCountingMinutes,
  countingLineFor,
  COUNT_MARK_LABEL,
  COUNTING_FIELD_LABEL,
} from '../src/utils/countMark.js';
import { officeResidualsFromHistory, officePaceFromHistory } from '../src/utils/departPrediction.js';
import { routeOnlyAccuracy, predictionScoreboard } from '../src/utils/endOfDayInsights.js';
import { predictionAccuracyFromCaptures } from '../src/utils/predictionAccuracy.js';
import { buildMorningCapture } from '../src/utils/morningCapture.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * The 1838-C mark and its Line 23 counting minutes (build .117,
 * checklist items 133 + 134; team design Dec 31, 2026, Dana's
 * rulings the same evening).
 *
 * The rulings these pins hold:
 *  1. The mark (item 133) is one checkbox in Morning Inputs,
 *     stored as a stamp on the day's daily_log, no migration.
 *     A marked day comes out of OFFICE LEARNING ONLY (street
 *     learning, volumes, pay, and its own grade untouched) and
 *     is skipped by the Stats Prediction Accuracy card — while
 *     still getting its full morning estimate from its volumes
 *     (the guardrail: the skip is scorekeeping only).
 *  2. The counting field (item 134) is revealed ONLY by the
 *     mark (Dana's gate ruling, over the counted-by-hand
 *     trigger), on the Safety/Training line, in RED, with a ?
 *     help icon. One typed field, Line 23 only, never folded
 *     into the Safety/Training number.
 *  3. The minutes carve out of derived office time at every
 *     surface the .111 DCAS carve touches; typed in the
 *     morning they pass through to Leave/Depart/clock-out by
 *     the full amount; grading takes the final figure out of
 *     the actual side and the entered-by-freeze figure out of
 *     the frozen side. Paid time throughout.
 *  4. Fix This Day edits both the box and the minutes, and its
 *     save settles the stored office time by the delta.
 *
 * Pins: the stamp, patch, and carve math replayed pure; office
 * learning and the accuracy card exercised through their real
 * selectors; the grading through routeOnlyAccuracy and the
 * scoreboard; the wiring by source read. Whether it feels
 * right on the phone is Dana's check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

/* ---- The stamp ------------------------------------------------- */

{
  // The stamp's presence is the mark; its minutes sanitize.
  assert.deepEqual(countMarkOf({ countMark: { countingMinutes: 35 } }), { countingMinutes: 35 });
  assert.deepEqual(countMarkOf({ dailyLog: { countMark: { countingMinutes: 35 } } }), { countingMinutes: 35 });
  assert.deepEqual(countMarkOf({ daily_log: { countMark: { countingMinutes: 20 } } }), { countingMinutes: 20 });
  assert.equal(countMarkOf({ dailyLog: {} }), null);
  assert.equal(countMarkOf(null), null);
  assert.equal(countMarkOf({ dailyLog: { countMark: 'yes' } }), null, 'a non-object stamp is no stamp');
  assert.deepEqual(countMarkOf({ dailyLog: { countMark: {} } }), { countingMinutes: 0 }, 'a mark with no figure still marks');
  assert.deepEqual(countMarkOf({ dailyLog: { countMark: { countingMinutes: -5 } } }), { countingMinutes: 0 });
  assert.deepEqual(countMarkOf({ dailyLog: { countMark: { countingMinutes: 35.6 } } }), { countingMinutes: 36 });
  assert.equal(isCountMarked({ dailyLog: { countMark: { countingMinutes: 0 } } }), true);
  assert.equal(isCountMarked({ dailyLog: {} }), false);
  assert.equal(countingMinutesOf({ dailyLog: { countMark: { countingMinutes: 35 } } }), 35);
  assert.equal(countingMinutesOf({ dailyLog: {} }), 0);
}

/* ---- The patch -------------------------------------------------- */

{
  const inputs = { dailyLog: { morningPrediction: { date: 'x' }, volumeCount: { letters: 5 } }, dps: 900 };
  // Checking writes the stamp and leaves the rest of the log alone.
  const on = countMarkPatch(inputs, { marked: true });
  assert.deepEqual(on.dailyLog.countMark, { countingMinutes: 0 });
  assert.deepEqual(on.dailyLog.volumeCount, { letters: 5 }, 'the hand-count stamp rides through');
  assert.ok(on.dailyLog.morningPrediction, 'the morning capture rides through');
  // Typing minutes keeps the mark and sets the figure.
  const typed = countMarkPatch({ dailyLog: on.dailyLog }, { countingMinutes: 35 });
  assert.deepEqual(typed.dailyLog.countMark, { countingMinutes: 35 });
  // Re-checking an already marked day keeps its minutes.
  const recheck = countMarkPatch({ dailyLog: typed.dailyLog }, { marked: true });
  assert.deepEqual(recheck.dailyLog.countMark, { countingMinutes: 35 });
  // Unchecking removes the stamp whole: the minutes stop having
  // any effect anywhere.
  const off = countMarkPatch({ dailyLog: typed.dailyLog }, { marked: false });
  assert.equal('countMark' in off.dailyLog, false);
  assert.equal(countingMinutesOf(off), 0);
  // Typing minutes on an unmarked day marks it (the field only
  // exists under the mark).
  const typedAlone = countMarkPatch({ dailyLog: {} }, { countingMinutes: 12 });
  assert.deepEqual(typedAlone.dailyLog.countMark, { countingMinutes: 12 });
}

/* ---- The carve --------------------------------------------------- */

{
  const marked = { dailyLog: { countMark: { countingMinutes: 35 } } };
  assert.equal(carveCountingMinutes(120, marked), 85);
  assert.equal(carveCountingMinutes(20, marked), 0, 'the carve never goes below zero');
  assert.equal(carveCountingMinutes(120, { dailyLog: {} }), 120, 'an unmarked day carves nothing');
  assert.equal(carveCountingMinutes(120, { dailyLog: { countMark: { countingMinutes: 0 } } }), 120);
  assert.equal(carveCountingMinutes(0, marked), 0);
}

/* ---- Office learning leaves a marked day out (item 133) --------- */

{
  const usable = { date: '2026-12-01', officeTime: 100, predictedOfficeTime: 90, dailyLog: {} };
  const markedDay = { date: '2026-12-02', officeTime: 150, predictedOfficeTime: 90, dailyLog: { countMark: { countingMinutes: 35 } } };
  const markedNoMinutes = { date: '2026-12-03', officeTime: 140, predictedOfficeTime: 90, dailyLog: { countMark: { countingMinutes: 0 } } };
  const history = [usable, markedDay, markedNoMinutes];
  assert.deepEqual(officeResidualsFromHistory(history), [10], 'marked days teach no office residual, minutes or not');
  const pace = officePaceFromHistory(history);
  assert.equal(pace.daysUsed, 1, 'the pace factor counts only the unmarked day');
  assert.equal(pace.factor, 100 / 90);
  // The same days unmarked would all teach: the exclusion is
  // the mark's, not the sanity bands'.
  const unmarked = history.map((d) => ({ ...d, dailyLog: {} }));
  assert.equal(officeResidualsFromHistory(unmarked).length, 3);
}

/* ---- The Prediction Accuracy card skips marked days ------------- */

{
  const graded = {
    date: '2026-12-01', actualClockOut: '16:30',
    dailyLog: { morningPrediction: { clockOut: '16:20', date: '2026-12-01' } },
  };
  const watched = {
    date: '2026-12-02', actualClockOut: '17:30',
    dailyLog: { morningPrediction: { clockOut: '16:20', date: '2026-12-02' }, countMark: { countingMinutes: 35 } },
  };
  const result = predictionAccuracyFromCaptures([watched, graded], {}, {});
  assert.equal(result.rows.length, 1, 'the watched day is not graded into the average');
  assert.equal(result.rows[0].date, '2026-12-01');
  assert.equal(result.avgAbsError, 10, 'the average is the honest day alone');
}

/* ---- The day's own grade: both sides (item 134) ------------------ */

{
  // Number 4:30 (16:30) WITH 35 counting minutes inside it,
  // back at 4:45 (16:45), final figure still 35: the counting
  // cancels and the grade reads the 15 the route itself ran.
  const even = routeOnlyAccuracy('16:30', '16:45', 0, 0, { frozen: 35, final: 35 });
  assert.equal(even.miss, 15);
  assert.equal(even.countingMinutes, 35);
  assert.equal(even.routeOnlyClockOutMinutes, 16 * 60 + 45 - 35);
  // Minutes entered only in Fix This Day: the frozen number
  // never carried them, so only the actual side gives them
  // back. Actual on the casing-only basis is 16:10 against the
  // frozen 16:30: the grade reads 20 early, honestly — the
  // number the carrier was quoted never held the count.
  const lateEntry = routeOnlyAccuracy('16:30', '16:45', 0, 0, { frozen: 0, final: 35 });
  assert.equal(lateEntry.miss, -20);
  // A bare number means the same figure on both sides.
  const bare = routeOnlyAccuracy('16:30', '16:45', 0, 0, 35);
  assert.equal(bare.miss, 15);
  // No counting at all: the pre-.117 behavior, byte for byte.
  const plain = routeOnlyAccuracy('16:30', '16:45', 0, 0);
  assert.equal(plain.miss, 15);
  assert.equal(plain.countingMinutes, 0);
}

/* ---- The scoreboard grades a marked day on both sides ----------- */

{
  const day = {
    date: '2026-12-02', actualClockOut: '16:45',
    dailyLog: {
      countMark: { countingMinutes: 35 },
      morningPrediction: { clockOut: '16:30', date: '2026-12-02', inputs: { countingMinutes: 35 } },
    },
  };
  const board = predictionScoreboard([day], { todayDate: '2026-12-31' });
  assert.ok(board.morning, 'the marked day still appears on the scoreboard (only the Stats card skips it)');
  assert.equal(board.morning.rows[0].miss, 15);
  assert.equal(board.morning.rows[0].countingMinutes, 35);
}

/* ---- The capture records the frozen figure ----------------------- */

{
  const capture = buildMorningCapture({
    prediction: {
      clockOutTime: new Date('2026-12-31T16:30:00'),
      pointClockOutTime: new Date('2026-12-31T16:30:00'),
      projectedDepartTime: new Date('2026-12-31T09:00:00'),
      officeTime: 90, streetTime: 400,
    },
    mail: { countingMinutes: 35, safetyTalk: 5 },
    date: '2026-12-31',
  });
  assert.equal(capture.inputs.countingMinutes, 35);
  assert.equal(capture.inputs.safetyTalk, 5);
}

/* ---- The report line ---------------------------------------------- */

assert.equal(countingLineFor(35), 'Counting mail (1838-C): 35 min');
assert.equal(COUNT_MARK_LABEL, '1838-C today');
assert.equal(COUNTING_FIELD_LABEL, 'Counting mail / 1838-C (min)');

/* ---- Wiring, by source read --------------------------------------- */

{
  const today = read('src/components/screens/TodayScreen.jsx');
  const waypoints = read('src/components/screens/WaypointsScreen.jsx');
  const stats = read('src/components/screens/StatsScreen.jsx');
  const historySvc = read('src/services/streetTimeHistoryService.js');
  const recoveredSvc = read('src/services/recoveredDayService.js');
  const predSvc = read('src/services/predictionService.js');
  const eod = read('src/components/shared/EndOfDayReport.jsx');
  const scoreboardCard = read('src/components/shared/eod/MorningNumberScoreboardCard.jsx');
  const wentCard = read('src/components/shared/eod/WhereTheDayWentCard.jsx');
  const fixEditor = read('src/components/shared/FixDayEditor.jsx');
  const fixStore = read('src/stores/fixDayStore.js');
  const timeline = read('src/components/screens/StreetTimeHistoryScreen.jsx');

  // The mark's checkbox and the reveal gate: the field renders
  // only under the mark, in red, with the help icon and text.
  assert.ok(today.includes('handleCountMarkToggle'), 'Morning Inputs lost the 1838-C checkbox');
  assert.ok(today.includes('{countMarked && ('), 'the counting field is not gated on the mark');
  assert.ok(today.includes('border-red-400'), 'the counting field lost its red styling');
  assert.ok(today.includes('bg-red-50'), 'the counting field lost its red styling');
  assert.ok(today.includes('COUNTING_HELP_TEXT'), 'the ? help text is not wired');
  assert.ok(today.includes('aria-label="What is Line 23?"'), 'the ? help icon is missing');
  // Placement (build .119, item 133): the 1838-C box renders
  // above the Boxholder/ECRWSS box in Morning Inputs.
  assert.ok(
    today.indexOf('{COUNT_MARK_LABEL}') > -1
      && today.indexOf('{COUNT_MARK_LABEL}') < today.indexOf('>Boxholder/ECRWSS</span>'),
    'the 1838-C box no longer sits above Boxholder/ECRWSS',
  );
  // The field is its own: the Safety/Training input never reads
  // the stamp, and the stamp never writes safetyTalk.
  assert.ok(!today.includes('safetyTalk: countingMinutesOf'), 'counting minutes leaked into safetyTalk');

  // The pass-through: every prediction call site hands the
  // typed figure over, and the service shifts by it.
  assert.ok(predSvc.includes('options?.countingMinutes'), 'predictionService lost the counting shift');
  assert.ok(predSvc.includes('countingMinutes: countingShiftMinutes'), 'prediction result lost the counting figure');
  assert.ok(today.includes('countingMinutes: countingMinutesOf(todayInputs.dailyLog)'), 'Today prediction lost the pass-through');
  assert.ok(waypoints.includes('countingMinutes: countingMinutesOf(inputs.dailyLog)'), 'the Leave freeze lost the pass-through');
  assert.ok(stats.includes('countingMinutes: countingMinutesOf(todayInputs?.dailyLog)'), 'Stats today prediction lost the pass-through');

  // The carve at every derived-office surface the DCAS carve
  // touches: Start Route capture, History summary + day detail,
  // Stats today timeline, recovered-day derivation.
  assert.ok(today.includes('carveCountingMinutes(adjustedOfficeMinutes, todayInputs.dailyLog)'), 'Start Route capture lost the counting carve');
  assert.ok(today.includes('countingCarvedMinutes: countingCarvedAtCapture'), 'the capture does not remember what it carved');
  assert.ok(today.includes('finalCounting !== carvedAtCapture'), 'End Tour lost the final-figure settlement');
  assert.equal(historySvc.split('carveCountingMinutes(').length - 1, 2, 'history service must carve both derived 722s');
  assert.ok(stats.includes('carveCountingMinutes('), 'Stats today timeline lost the carve');
  assert.ok(recoveredSvc.includes('carveCountingMinutes('), 'recovered-day derivation lost the carve');

  // The report: the day is labeled, and the minutes are named
  // when nonzero.
  assert.ok(eod.includes('Counting mail (1838-C): {countingMinutes} min'), 'EOD lost the counting line');
  assert.ok(eod.includes('1838-C count day'), 'EOD lost the mark-only label');
  assert.ok(eod.includes('countMarked'), 'EOD does not open Special Conditions for the mark');
  assert.ok(today.includes('countMarked: countMarkOf(historyData.dailyLog) !== null'), 'report data lost the mark');

  // The grade cards take the minutes out of both sides.
  assert.ok(scoreboardCard.includes('frozen: i.frozenCountingMinutes'), 'scoreboard card lost the frozen side');
  assert.ok(wentCard.includes('counting: { frozen: i.frozenCountingMinutes'), 'Where the Day Went lost the counting');
  assert.ok(wentCard.includes('Counting mail (1838-C)'), 'Where the Day Went lost the counting row');

  // History labels the day.
  assert.ok(timeline.includes('countMarkOf(item)'), 'History day cards lost the mark badge');
  assert.ok(timeline.includes('countingLineFor(countMarkOf(item).countingMinutes)'), 'History badge lost the minutes');

  // Fix This Day: the form carries the stamp, the editor shows
  // the box and the gated red field, and the save settles the
  // office figure by the delta and writes the stamp.
  assert.ok(fixStore.includes('countMark: countMarkOf(record)') || fixStore.includes('countMark,'), 'fix form lost the stamp');
  assert.ok(fixStore.includes('countMarked: !!countMark'), 'fix form lost the mark');
  assert.ok(fixEditor.includes('fixDayForm.countMarked'), 'fix editor lost the checkbox / gate');
  assert.ok(fixEditor.includes('settledOfficeTime'), 'fix save lost the delta settlement');
  assert.ok(fixEditor.includes('office_time: settledOfficeTime'), 'fix save does not store the settled figure');
  assert.ok(fixEditor.includes('nextLog.countMark = { countingMinutes: newCounting }'), 'fix save lost the stamp write');
  assert.ok(fixEditor.includes('delete nextLog.countMark'), 'fix save lost the stamp removal');
}

/* What's New carries the build on top. */
assert.equal(RELEASES[0].id, '2026.12.120', "What's New entry for the current build is on top");
const own117 = RELEASES.find((r) => r.id === '2026.12.117');
assert.ok(own117 && own117.bullets.some((b) => b.includes('1838-C')), "What's New lost the 1838-C bullet");

console.log('count mark (1838-C + Line 23): all pins ok');
