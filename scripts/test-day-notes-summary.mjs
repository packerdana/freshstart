import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import {
  buildDayNotesSummary,
  mergeDayNotesSummary,
  preserveDayNotesSummary,
  stripDayNotesSummary,
  formatTimeRange,
  DAY_SUMMARY_START,
  DAY_SUMMARY_END,
} from '../src/utils/dayNotesSummary.js';

/**
 * Breaks and timers in the day's notes (build .74, Dana, Dec 28,
 * 2026). Two halves:
 *
 * Part 1: the break/lunch/comfort/pickup operation-code writes
 * land. Root cause proven by probe inserts on Dec 28, 2026: the
 * operation_codes_code_check constraint allowed only the five
 * numeric USPS codes (721/722/732/736/744) and rejected every
 * BRK_/PKUP row with Postgres 23514, while every insert site in
 * breakStore ignored the returned error, so the failures were
 * invisible. The fix widens the constraint (migration
 * 20261228000000) to exactly the codes the app can write, and
 * every write site now checks and error-logs its result.
 *
 * Part 2: at End Tour, a marked summary block is generated into
 * route_history.notes behind the carrier's typed text. Every
 * timer with both endpoints shows its start-to-end span first,
 * then its label (Dana: "1:00 to 1:10, Break"). A usual pause
 * counted from its anchor has no recorded endpoints and shows
 * the standard minutes, labeled usual.
 *
 * Pins:
 *  1. Fixture day (recorded break with a span, anchored-passed
 *     unrecorded lunch, one Load Truck session, one pickup on a
 *     named stretch) → the saved notes carry each item once, the
 *     recorded break line shows its start-to-end range, the
 *     pickup names its stretch, the lunch is labeled usual at 30.
 *  2. Re-saving the same fixture produces identical notes (the
 *     block regenerates, never duplicates), and the Fix Day
 *     preserve rule returns the same text.
 *  3. Carrier-typed text is preserved verbatim ahead of the block.
 *  4. A day with no breaks/timers gets no block; notes stay
 *     exactly the typed text, or null when nothing was typed.
 *  5. A recorded slot is never also listed as a usual anchored
 *     slot (the .72/.73 recorded-first rule).
 *  6. Fuel/comfort and work-off-route lines carry ranges too;
 *     a pre-.74 Load Truck day (totals only, no session spans)
 *     falls back to the merged totals line.
 *  7. Source: the migration widens the named constraint with the
 *     full code set; breakStore checks and error-logs every
 *     operation-code write; TodayScreen merges the block into the
 *     End Tour notes; FixDayEditor preserves it on save.
 *  8. Pickup stretch wording (build .75): between the two
 *     neighbors with the span, "before" when no stop had been
 *     completed yet, the old "at" wording for a pre-.75 event,
 *     and no place claimed when there is no next stop.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const at = (h, m) => new Date(2026, 11, 28, h, m).getTime();
const DATE = '2026-12-28';
const stopsThrough = (n) =>
  Array.from({ length: 12 }, (_, i) => ({
    sequence_number: i,
    status: i <= n ? 'completed' : 'pending',
  }));
const count = (haystack, needle) => haystack.split(needle).length - 1;

const fixtureInput = {
  breakEvents: [
    {
      kind: 'pickup',
      startTime: at(14, 15),
      endTime: at(14, 27),
      seconds: 12 * 60,
      stopName: '1254 Heritage Ct',
      prevStopName: '2809 Blackhawk',
    },
  ],
  taken: { break1: true, break2: false, lunch: false },
  spans: {
    break1: { start: at(13, 0), end: at(13, 10) },
    break2: { start: null, end: null },
    lunch: { start: null, end: null },
  },
  usualPauses: { lunch: 3 },
  waypoints: stopsThrough(5),
  comfortStops: [],
  loadSessions: [
    { date: DATE, startTime: at(8, 58), endTime: at(9, 36), packageCount: 224 },
  ],
  loadDay: { date: DATE, packageCount: 224, totalSeconds: 38 * 60, totalMinutes: 38, sessions: 1 },
  offRouteRows: [],
  dateStr: DATE,
};

// --- Pin 1 + 3: the fixture day, typed text first -------------------------
{
  const section = buildDayNotesSummary(fixtureInput);
  assert.ok(section, 'fixture day produces a summary block');
  assert.ok(section.startsWith(DAY_SUMMARY_START) && section.endsWith(DAY_SUMMARY_END));

  const saved = mergeDayNotesSummary('Carrier note here.', section);
  assert.ok(saved.startsWith('Carrier note here.\n\n'), 'typed text first, verbatim');

  // The recorded break shows its start-to-end range (Dana's shape).
  assert.ok(saved.includes('1:00 PM to 1:10 PM, Break #1 (10 min)'), 'break range line');
  assert.equal(count(saved, 'Break #1'), 1, 'break listed once');
  // The anchored lunch: usual, standard 30, no invented range.
  assert.ok(saved.includes('Lunch (usual, 30 min)'), 'usual lunch line');
  assert.equal(count(saved, 'Lunch'), 1, 'lunch listed once');
  // The load session span and count.
  assert.ok(saved.includes('8:58 AM to 9:36 AM, Load Truck (38 min, 224 packages)'), 'load line');
  assert.equal(count(saved, 'Load Truck'), 1, 'load listed once');
  // The pickup names its stretch (build .75): between the last
  // completed stop and the next one, with its span.
  assert.ok(
    saved.includes('2:15 PM to 2:27 PM, Package pickup between 2809 Blackhawk and 1254 Heritage Ct (12 min)'),
    'pickup line names the stretch'
  );
  assert.equal(count(saved, 'Package pickup'), 1, 'pickup listed once');

  // --- Pin 2: re-saving regenerates, never duplicates ----------------------
  const resaved = mergeDayNotesSummary(saved, buildDayNotesSummary(fixtureInput));
  assert.equal(resaved, saved, 're-save produces identical notes');
  assert.equal(count(resaved, DAY_SUMMARY_START), 1, 'exactly one block after re-save');
  assert.equal(preserveDayNotesSummary(saved), saved, 'Fix Day preserve is a no-op on a clean save');
  const edited = preserveDayNotesSummary(saved.replace('Carrier note here.', 'Edited note.'));
  assert.ok(edited.startsWith('Edited note.\n\n'), 'Fix Day edit keeps the block after the text');
  assert.equal(count(edited, DAY_SUMMARY_START), 1, 'edited save still has one block');
  const stripped = stripDayNotesSummary(saved);
  assert.equal(stripped.text, 'Carrier note here.', 'strip returns only the carrier text');
}

// --- Pin 4: a quiet day gets no block --------------------------------------
{
  assert.equal(buildDayNotesSummary({ dateStr: DATE }), null, 'empty day: no block');
  assert.equal(buildDayNotesSummary({}), null, 'no input: no block');
  assert.equal(mergeDayNotesSummary('Typed only', null), 'Typed only', 'typed text stands alone');
  assert.equal(mergeDayNotesSummary('', null), null, 'nothing typed, no block: null notes');
  assert.equal(mergeDayNotesSummary(null, null), null);
  assert.equal(preserveDayNotesSummary('Typed only'), 'Typed only', 'no block to preserve');
  assert.equal(preserveDayNotesSummary(''), null);
}

// --- Pin 5: recorded beats usual for the same slot -------------------------
{
  const section = buildDayNotesSummary({
    breakEvents: [],
    taken: { break1: true, break2: false, lunch: false },
    spans: {
      break1: { start: at(10, 42), end: at(10, 52) },
      break2: { start: null, end: null },
      lunch: { start: null, end: null },
    },
    // break1 is ALSO anchored and passed; it must list once, recorded.
    usualPauses: { break1: -1, lunch: 3, break2: 10 },
    waypoints: stopsThrough(11),
    dateStr: DATE,
  });
  assert.ok(section.includes('10:42 AM to 10:52 AM, Break #1 (10 min)'), 'recorded range wins');
  assert.equal(count(section, 'Break #1'), 1, 'no double listing');
  assert.ok(!section.includes('Break #1 (usual'), 'recorded break is not also usual');
  assert.ok(section.includes('Lunch (usual, 30 min)'), 'unrecorded lunch still usual');
  assert.ok(section.includes('Break #2 (usual, 10 min)'), 'unrecorded break2 still usual');
}

// --- Pin 6: every other timer carries its range too ------------------------
{
  const section = buildDayNotesSummary({
    dateStr: DATE,
    comfortStops: [
      { type: 'fuel', label: 'Fuel', startTime: at(9, 5), endTime: at(9, 13), secondsElapsed: 480 },
      { type: 'bathroom', label: 'Bathroom', startTime: at(11, 20), endTime: null, secondsElapsed: 0 },
    ],
    offRouteRows: [
      {
        date: DATE, code: '736',
        start_time: new Date(at(11, 0)).toISOString(),
        end_time: new Date(at(11, 20)).toISOString(),
        duration_minutes: 20, metadata: { helping_route: '26' },
      },
      {
        date: DATE, code: '732',
        start_time: new Date(at(15, 0)).toISOString(),
        end_time: new Date(at(15, 15)).toISOString(),
        duration_minutes: 15, metadata: null,
      },
    ],
  });
  assert.ok(section.includes('9:05 AM to 9:13 AM, Fuel (8 min)'), 'fuel range line');
  assert.ok(!section.includes('Bathroom'), 'an unended comfort stop is not listed');
  assert.ok(section.includes('11:00 AM to 11:20 AM, Work off route:'), 'off-route range line');
  assert.ok(section.includes('3:00 PM to 3:15 PM, Work off route: Collections (15 min)'), 'collections line');

  // Pre-.74 load day: totals only, no session spans anywhere.
  const legacy = buildDayNotesSummary({
    dateStr: DATE,
    loadSessions: [],
    loadDay: { date: DATE, packageCount: 254, totalSeconds: 51 * 60, totalMinutes: 51, sessions: 2 },
  });
  assert.ok(legacy.includes('Load Truck: 51 min total, 2 sessions, 254 packages'), 'totals fallback line');

  assert.equal(formatTimeRange(at(13, 0), at(13, 10)), '1:00 PM to 1:10 PM');
  assert.equal(formatTimeRange(null, at(13, 10)), null, 'one endpoint is no range');
}

// --- Pin 8: pickup stretch wording, edge shapes (build .75) -------------
{
  // No stop completed yet: "before <next stop>".
  const early = buildDayNotesSummary({
    dateStr: DATE,
    breakEvents: [{
      kind: 'pickup', startTime: at(9, 5), endTime: at(9, 14), seconds: 9 * 60,
      stopName: '1254 Heritage Ct', prevStopName: null,
    }],
  });
  assert.ok(early.includes('9:05 AM to 9:14 AM, Package pickup before 1254 Heritage Ct (9 min)'), 'before line');

  // After the last delivery stop: between it and the return.
  const tail = buildDayNotesSummary({
    dateStr: DATE,
    breakEvents: [{
      kind: 'pickup', startTime: at(16, 40), endTime: at(16, 52), seconds: 12 * 60,
      stopName: 'Return to Post Office', prevStopName: '2900 Floral Ln',
    }],
  });
  assert.ok(
    tail.includes('4:40 PM to 4:52 PM, Package pickup between 2900 Floral Ln and Return to Post Office (12 min)'),
    'between line out to the return'
  );

  // An event recorded before .75 (no prevStopName key at all)
  // keeps the .71 wording its data supports.
  const legacy = buildDayNotesSummary({
    dateStr: DATE,
    breakEvents: [{
      kind: 'pickup', startTime: at(14, 15), endTime: at(14, 27), seconds: 12 * 60,
      stopName: '1254 Heritage Ct',
    }],
  });
  assert.ok(legacy.includes('Package pickup at 1254 Heritage Ct (12 min)'), 'old-shape event keeps the at wording');

  // No next stop: no place claimed.
  const unnamed = buildDayNotesSummary({
    dateStr: DATE,
    breakEvents: [{
      kind: 'pickup', startTime: at(14, 15), endTime: at(14, 27), seconds: 12 * 60,
      stopName: null, prevStopName: '2809 Blackhawk',
    }],
  });
  assert.ok(unnamed.includes('2:15 PM to 2:27 PM, Package pickup (12 min)'), 'no place without a next stop');
}

// --- Pin 7: sources ---------------------------------------------------------
{
  const migrationPath = new URL('../supabase/migrations/20261228000000_allow_break_pickup_operation_codes.sql', import.meta.url);
  assert.ok(existsSync(migrationPath), 'the .74 migration file exists');
  const migration = readFileSync(migrationPath, 'utf8');
  assert.ok(migration.includes('operation_codes_code_check'), 'migration names the constraint');
  for (const code of ['721', '722', '732', '736', '744', 'BRK_BREAK_1', 'BRK_BREAK_2', 'BRK_LUNCH', 'BRK_BREAK', 'BRK_CUST', 'BRK_PHONE', 'BRK_OTHER', 'BRK_BATHROOM', 'BRK_FUEL', 'BRK_BATH', 'BRK_VEH', 'PKUP']) {
    assert.ok(migration.includes(`'${code}'`), `migration allows ${code}`);
  }

  const breakStore = read('../src/stores/breakStore.js');
  assert.ok(!breakStore.includes('operation_code (non-fatal)'), 'no silent op-code write remains');
  assert.ok(
    (breakStore.match(/operation_code write failed/g) || []).length >= 8,
    'every op-code write site checks and error-logs its result'
  );
  assert.ok(breakStore.includes('loadSessions'), 'load session spans are recorded');

  const today = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(today.includes("import { buildDayNotesSummary, mergeDayNotesSummary } from '../../utils/dayNotesSummary';"));
  assert.ok(today.includes('notes: notesForSave,'), 'the End Tour save writes the merged notes');

  const fixDay = read('../src/components/shared/FixDayEditor.jsx');
  assert.ok(fixDay.includes('preserveDayNotesSummary(fixDayForm.notes)'), 'Fix Day preserves the block');
}

console.log('test-day-notes-summary: all pins passed');
