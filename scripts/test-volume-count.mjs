import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VOLUME_COUNT_FIELDS,
  perFootFor,
  feetFromPieces,
  piecesFromFeet,
  volumeCountOf,
  isHandCounted,
  volumeCountPatch,
  volumeCountPiecesPatch,
} from '../src/utils/volumeCount.js';
import { RELEASES } from '../src/whatsNew.js';

/**
 * Counted by hand (build .115, checklist item 131; team review
 * routewise-team/team-review-inspection-piece-counts-2026-12-31.md,
 * suggestion 1; Dana's ruling Dec 31, 2026: "I like that
 * inspection mode switch. Can we build it and push it?").
 *
 * The rulings these pins hold:
 *  1. The switch is per day, on the Office tab's volume entry:
 *     Footage (default) or Counted by hand. In pieces mode the
 *     four footage fields (letters, flats, and the curtailed
 *     pair) take piece counts and say so in their labels.
 *  2. The record stores both truths: the feet fields hold the
 *     effective footage (pieces / 227 letters, pieces / 115
 *     flats) the prediction and grading code already reads, and
 *     the exact pieces ride the day's daily_log as the
 *     volumeCount stamp — the stamp is also the hand-counted
 *     flag. No migration (the manualDay precedent).
 *  3. Fix This Day reopens a hand-counted day in piece fields
 *     and writes the edited pieces back into the stamp; the
 *     curtailed pieces ride through (the editor has no
 *     curtailed fields).
 *  4. The End of Day Report names the day in Special
 *     Conditions: "Volumes piece count today." (renamed from
 *     "Volumes hand counted today" in build .119, item 131).
 *
 * Pins: the conversion and patch math replayed pure; the
 * downstream shape (the prediction's mail object reads the
 * derived feet off the same fields as always); the wiring by
 * source read. Whether it feels right on the phone is Dana's
 * check.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

/* ---- The conversions ------------------------------------------ */

// The rates are restated in volumeCount.js (constants.js cannot
// be loaded by node); pin them against TIME_CONSTANTS itself so
// the two can never drift apart.
{
  const constants = read('src/utils/constants.js');
  assert.ok(constants.includes('LETTERS_PER_FOOT: 227'), 'TIME_CONSTANTS still prices letters at 227 per foot');
  assert.ok(constants.includes('FLATS_PER_FOOT: 115'), 'TIME_CONSTANTS still prices flats at 115 per foot');
}

assert.equal(perFootFor('letters'), 227, 'letters convert at 227 per foot');
assert.equal(perFootFor('curtailedLetters'), 227, 'curtailed letters convert at 227 per foot');
assert.equal(perFootFor('flats'), 115, 'flats convert at 115 per foot');
assert.equal(perFootFor('curtailedFlats'), 115, 'curtailed flats convert at 115 per foot');
assert.deepEqual(VOLUME_COUNT_FIELDS, ['letters', 'flats', 'curtailedLetters', 'curtailedFlats'], 'the four footage fields follow the mode');

assert.equal(feetFromPieces('letters', 227), 1, '227 letters are a foot');
assert.equal(feetFromPieces('letters', 2000), 2000 / 227, 'letters pieces become their exact footage');
assert.equal(feetFromPieces('flats', 403), 403 / 115, 'flats pieces become their exact footage');
assert.equal(feetFromPieces('curtailedLetters', 114), 114 / 227, 'curtailed letters ride the same rate');
assert.equal(feetFromPieces('letters', 0), 0, 'no pieces, no footage');
assert.equal(feetFromPieces('letters', -5), 0, 'a negative count is no count');
assert.equal(piecesFromFeet('letters', 6.6), 1498, 'entered feet state their pieces (6.6 ft of letters)');
assert.equal(piecesFromFeet('flats', 3.5), 403, 'entered feet state their pieces (3.5 ft of flats)');
assert.equal(piecesFromFeet('letters', 0), 0, 'no feet, no pieces');

/* ---- The stamp ------------------------------------------------- */

const STAMP = { letters: 2000, flats: 403, curtailedLetters: 114, curtailedFlats: 0 };

assert.deepEqual(volumeCountOf({ volumeCount: STAMP }), STAMP, 'the stamp reads off a bare log');
assert.deepEqual(volumeCountOf({ dailyLog: { volumeCount: STAMP } }), STAMP, 'the stamp reads off todayInputs');
assert.deepEqual(volumeCountOf({ dailyLog: { volumeCount: STAMP }, letters: 8.8 }), STAMP, 'the stamp reads off a mapped day record');
assert.deepEqual(volumeCountOf({ daily_log: { volumeCount: STAMP } }), STAMP, 'the stamp reads off a raw day row');
assert.equal(volumeCountOf({ dailyLog: { lateMail: true } }), null, 'a log with no stamp is a footage day');
assert.equal(volumeCountOf({ dailyLog: { volumeCount: 'pieces' } }), null, 'a non-object stamp is no stamp');
assert.equal(volumeCountOf(null), null, 'no day, no stamp');
assert.deepEqual(
  volumeCountOf({ volumeCount: { letters: 2000 } }),
  { letters: 2000, flats: 0, curtailedLetters: 0, curtailedFlats: 0 },
  'a partial stamp reads its missing counts as zero, never as footage'
);
assert.equal(isHandCounted({ dailyLog: { volumeCount: STAMP } }), true, 'a stamped day is hand counted');
assert.equal(isHandCounted({ dailyLog: {} }), false, 'an unstamped day is not');

/* ---- The mode flip ---------------------------------------------- */

const footageInputs = {
  letters: 6.6, flats: 3.5, curtailedLetters: 0.5, curtailedFlats: 0,
  dailyLog: { lateMail: true, notes: '' },
};

const toPieces = volumeCountPatch(footageInputs, 'pieces');
assert.deepEqual(
  toPieces.dailyLog.volumeCount,
  { letters: 1498, flats: 403, curtailedLetters: 114, curtailedFlats: 0 },
  'flipping to pieces starts the counts at what the entered feet convert to'
);
assert.equal(toPieces.letters, 1498 / 227, 'the letters field now holds the derived footage');
assert.equal(toPieces.flats, 403 / 115, 'the flats field now holds the derived footage');
assert.equal(toPieces.curtailedLetters, 114 / 227, 'the curtailed letters field holds its derived footage');
assert.equal(toPieces.dailyLog.lateMail, true, "the flip leaves the rest of the day's log alone");
assert.equal(footageInputs.dailyLog.volumeCount, undefined, 'the flip never mutates the inputs it was handed');

const piecesInputs = { ...footageInputs, ...toPieces };
const backToFootage = volumeCountPatch(piecesInputs, 'footage');
assert.equal(backToFootage.dailyLog.volumeCount, undefined, 'flipping back takes the stamp off the day');
assert.equal(backToFootage.letters, 6.6, 'flipping back keeps the footage, at the tenth the entry uses');
assert.equal(backToFootage.flats, 3.5, 'flipping back keeps the flats footage');
assert.equal(backToFootage.dailyLog.lateMail, true, "flipping back leaves the rest of the day's log alone");

/* ---- Typing a piece count --------------------------------------- */

const typed = volumeCountPiecesPatch(piecesInputs, 'letters', 2000);
assert.equal(typed.letters, 2000 / 227, 'a typed count lands in the letters field as its footage');
assert.deepEqual(
  typed.dailyLog.volumeCount,
  { letters: 2000, flats: 403, curtailedLetters: 114, curtailedFlats: 0 },
  'the stamp takes the typed count and keeps the other fields'
);
assert.equal(typed.dailyLog.lateMail, true, "a pieces edit leaves the rest of the day's log alone");

const typedOnFootageDay = volumeCountPiecesPatch(footageInputs, 'flats', 500);
assert.deepEqual(
  typedOnFootageDay.dailyLog.volumeCount,
  { letters: 1498, flats: 500, curtailedLetters: 114, curtailedFlats: 0 },
  'a pieces edit on a footage day builds the stamp from its feet first'
);
assert.equal(typedOnFootageDay.flats, 500 / 115, 'and the edited field prices as its footage');

const cleared = volumeCountPiecesPatch(piecesInputs, 'letters', '');
assert.equal(cleared.dailyLog.volumeCount.letters, 0, 'clearing the box clears the count');
assert.equal(cleared.letters, 0, 'and its footage');

/* ---- Downstream: the prediction reads the derived feet ---------- */

// TodayScreen builds the prediction's mail object straight off
// todayInputs.letters / .flats (and the End Tour save and the
// morning capture do the same), so a hand-counted day reaches
// every consumer as the footage its pieces convert to, with no
// consumer changed. Replay that shape here.
// (The screen merges each patch over the current inputs, the
// updateTodayInputs spread; replay that merge, not a bare patch.)
const dayInputs = { ...piecesInputs, ...volumeCountPiecesPatch(piecesInputs, 'letters', 2000) };
const todayMail = { letters: dayInputs.letters || 0, flats: dayInputs.flats || 0 };
assert.equal(todayMail.letters, 2000 / 227, 'the prediction prices the hand count as its footage');
assert.equal(todayMail.flats, 403 / 115, 'the prediction prices the flats count as its footage');
assert.ok(Math.abs(todayMail.letters * 227 - 2000) < 1e-9, 'and the footage states the exact pieces back, to float precision');
assert.equal(isHandCounted(dayInputs.dailyLog), true, "the saved log carries the day's flag to the End of Day Report");

/* ---- Fix This Day round trip ------------------------------------- */

// The editor opens the day off its record: the stamp states the
// pieces, the feet fields stay the derived footage. An edit
// writes the pieces back into the stamp (curtailed riding
// through) and the feet from the same conversion.
const savedRecord = {
  letters: 2000 / 227, flats: 403 / 115, curtailedLetters: 114 / 227, curtailedFlats: 0,
  dailyLog: { volumeCount: { ...STAMP }, morningPrediction: { date: '2026-12-31' } },
};
assert.deepEqual(volumeCountOf(savedRecord), STAMP, 'a saved hand-counted day reopens with its pieces');
const editedStamp = { letters: 2100, flats: 403, curtailedLetters: 114, curtailedFlats: 0 };
assert.deepEqual(
  volumeCountOf({ daily_log: { volumeCount: editedStamp } }),
  editedStamp,
  'the edited stamp reads back whole, curtailed pieces included'
);
assert.equal(feetFromPieces('letters', editedStamp.letters), 2100 / 227, 'the edited letters price as their new footage');
assert.equal(volumeCountOf({ letters: 6.6, dailyLog: { lateMail: false } }), null, 'a footage day reopens as a footage day');

/* ---- Wiring, by source read -------------------------------------- */

const today = read('src/components/screens/TodayScreen.jsx');
assert.ok(today.includes("from '../../utils/volumeCount'"), 'the Office screen reads the count mode from the one util');
assert.ok(today.includes('volumeCountOf(todayInputs.dailyLog)'), "the mode is the day's own stamp, not a global setting");
assert.ok(today.includes('Piece Count'), 'the switch names the piece count');
assert.ok(today.includes("handleVolumeCountMode('footage')") && today.includes("handleVolumeCountMode('pieces')"), 'the switch flips both ways');
assert.ok(today.includes("'Flats (pieces)'") && today.includes("'Letters (pieces)'"), 'the fields say pieces while the day is hand counted');
assert.ok(today.includes("handlePiecesChange('flats'") && today.includes("handlePiecesChange('letters'"), 'typing in pieces mode goes through the pieces handler');
assert.ok(today.includes("handlePiecesChange('curtailedFlats'") && today.includes("handlePiecesChange('curtailedLetters'"), 'the curtailed pair follows the mode too');
assert.ok(today.includes('handCountedVolumes: isHandCounted(historyData.dailyLog)'), "the End of Day Report data carries the day's flag off its saved log");

const report = read('src/components/shared/EndOfDayReport.jsx');
assert.ok(report.includes('Volumes piece count today.'), 'the report names the piece-count day');
assert.ok(report.includes('|| handCountedVolumes || countMarked || examinationDay)'), 'the flag alone opens the Special Conditions card');

const fixStore = read('src/stores/fixDayStore.js');
assert.ok(fixStore.includes('volumeCountOf(record)'), "the editor's form reads the day's stamp");
assert.ok(fixStore.includes('lettersPieces') && fixStore.includes('flatsPieces'), 'the form carries the pieces beside the feet');

const fixEditor = read('src/components/shared/FixDayEditor.jsx');
assert.ok(fixEditor.includes('Flats (pieces)') && fixEditor.includes('Letters (pieces)'), 'the editor shows piece fields for a hand-counted day');
assert.ok(fixEditor.includes('Piece Count: this day'), 'the editor note lost the Piece Count name (build .119)');
assert.ok(fixEditor.includes("feetFromPieces('flats'") && fixEditor.includes("feetFromPieces('letters'"), 'editing a piece count updates the footage it converts to');
assert.ok(fixEditor.includes('daily_log:') && fixEditor.includes('volumeCount:'), "the editor's save writes the stamp back into the day's log");
assert.ok(fixEditor.includes('curtailedLetters: fixDayForm.volumeCount.curtailedLetters'), 'the curtailed pieces ride the save untouched');

/* ---- What's New --------------------------------------------------- */

assert.equal(RELEASES[0].id, '2026.12.124', "What's New entry for the current build is on top");
assert.ok(RELEASES.find((r) => r.id === '2026.12.115').bullets.some((b) => b.includes('Counted by hand')), "What's New lost the counted-by-hand bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.115').bullets.some((b) => b.includes('Volumes hand counted today')), "What's New lost the End of Day Report bullet");
assert.ok(RELEASES.find((r) => r.id === '2026.12.115').bullets.some((b) => b.includes('Daily Log link is gone')), "What's New lost the Daily Log removal bullet");

console.log('volume-count ok: pieces convert at 227/115, the stamp rides daily_log, Fix Day round-trips');
