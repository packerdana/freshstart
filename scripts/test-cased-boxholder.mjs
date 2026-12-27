import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { casedBoxholderPieces, casedBoxholderUsesFootage } from '../src/utils/casedBoxholder.js';

/**
 * Cased boxholder credit either way (Dana, Dec 26, 2026; team
 * review app-review-2026-12-26, Top 5 item 4). Setup promises a
 * cased boxholder gets office credit either way, but the Office
 * screen row only rendered when the route had total stops on file,
 * so a carrier on a route without them got no checkbox, no credit,
 * and no explanation. The row now always renders. With stops on
 * file the credit is the model the app has always run: one piece
 * per stop, into the flats or letters bucket by size. Without
 * stops, Dana's stand-in: the carrier does a footage count of the
 * boxholder and enters the feet, and pieces are estimated at the
 * app's existing per-foot conventions (FLATS_PER_FOOT,
 * LETTERS_PER_FOOT), the assumption flagged in the util header.
 * The feet ride daily_log through the volumes autosave.
 *
 * The per-foot numbers live in utils/constants.js, which the Node
 * runner cannot import (extensionless re-export), so they are
 * pinned from its source text here and passed in, the same way
 * predictionService passes TIME_CONSTANTS at runtime.
 */
const constantsSource = readFileSync(new URL('../src/utils/constants.js', import.meta.url), 'utf8');
assert.ok(constantsSource.includes('FLATS_PER_FOOT: 115'), 'model still counts 115 flats per foot');
assert.ok(constantsSource.includes('LETTERS_PER_FOOT: 227'), 'model still counts 227 letters per foot');
const PER_FOOT = { flatsPerFoot: 115, lettersPerFoot: 227 };

// The stops path, exactly as the inline model ran it before this
// build: one piece per stop into the size's bucket, nothing else.
{
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, ...PER_FOOT }),
    { flatsPieces: 850, lettersPieces: 0, pieces: 850, source: 'stops' });
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'letters', routeStops: 850, casedBoxholderFeet: 0, ...PER_FOOT }),
    { flatsPieces: 0, lettersPieces: 850, pieces: 850, source: 'stops' });
  // Singular type spellings the old inline code accepted.
  assert.equal(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flat', routeStops: 10, casedBoxholderFeet: 0, ...PER_FOOT }).flatsPieces,
    10);
  assert.equal(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'letter', routeStops: 10, casedBoxholderFeet: 0, ...PER_FOOT }).lettersPieces,
    10);
  // The exact count beats the estimate when both are present.
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 4, ...PER_FOOT }),
    { flatsPieces: 850, lettersPieces: 0, pieces: 850, source: 'stops' });
}
console.log('cased boxholder stops path ok');

// The footage path: pieces are feet x the size's pieces-per-foot,
// the same constants that turn counted flats and letters footage
// into pieces.
{
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 0, casedBoxholderFeet: 2, ...PER_FOOT }),
    { flatsPieces: 230, lettersPieces: 0, pieces: 230, source: 'footage' });
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'letters', routeStops: 0, casedBoxholderFeet: 2, ...PER_FOOT }),
    { flatsPieces: 0, lettersPieces: 454, pieces: 454, source: 'footage' });
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 0, casedBoxholderFeet: 2.5, ...PER_FOOT }),
    { flatsPieces: 288, lettersPieces: 0, pieces: 288, source: 'footage' },
    'fractional feet round to the nearest piece');
  // No stops recorded at all (undefined) takes the footage path too.
  assert.equal(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: undefined, casedBoxholderFeet: 1, ...PER_FOOT }).source,
    'footage');
  // A missing per-foot value earns no footage credit, never a guess.
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 0, casedBoxholderFeet: 2 }),
    { flatsPieces: 0, lettersPieces: 0, pieces: 0, source: null });
}
console.log('cased boxholder footage path ok');

// No credit states: not cased, no footage entered yet, junk size.
{
  const none = { flatsPieces: 0, lettersPieces: 0, pieces: 0, source: null };
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: false, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 3, ...PER_FOOT }),
    none, 'not cased, no credit even with stops and feet present');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 0, casedBoxholderFeet: 0, ...PER_FOOT }),
    none, 'cased with no stops and no footage yet: credit waits for the count');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: '', routeStops: 850, casedBoxholderFeet: 0, ...PER_FOOT }),
    none, 'no size picked, no credit, same as the old inline model');
  assert.deepEqual(casedBoxholderPieces(), none);
  assert.deepEqual(casedBoxholderPieces({}), none);
}
console.log('cased boxholder no-credit states ok');

// The render decision the Office screen makes: the footage entry
// belongs to routes with no total stops on file, zero included.
{
  assert.equal(casedBoxholderUsesFootage(0), true);
  assert.equal(casedBoxholderUsesFootage(undefined), true);
  assert.equal(casedBoxholderUsesFootage(null), true);
  assert.equal(casedBoxholderUsesFootage(850), false);
  assert.equal(casedBoxholderUsesFootage('850'), false);
}
console.log('cased boxholder footage decision ok');

// Wiring: the prediction takes its piece count from the shared
// helper (the old inline stops-only block is gone) and feeds it
// the model's own per-foot constants, and the Office screen always
// renders the row, explains the stand-in in Dana's words, and
// stores the feet in daily_log.
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

  const prediction = read('../src/services/predictionService.js');
  assert.ok(prediction.includes('casedBoxholderPieces({'), 'prediction figures the boxholder piece count through the shared helper');
  assert.ok(prediction.includes('casedBoxholderFeet: todayMail.casedBoxholderFeet'), 'prediction passes the day footage into the helper');
  assert.ok(prediction.includes('flatsPerFoot: TIME_CONSTANTS.FLATS_PER_FOOT'), 'prediction feeds the helper the model flats-per-foot constant');
  assert.ok(prediction.includes('lettersPerFoot: TIME_CONSTANTS.LETTERS_PER_FOOT'), 'prediction feeds the helper the model letters-per-foot constant');
  assert.ok(!prediction.includes('flatsInPieces += stops'), 'the old stops-only inline credit is gone from prediction');
  assert.ok(!prediction.includes('lettersInPieces += stops'), 'the old stops-only inline credit is gone from prediction');

  const today = read('../src/components/screens/TodayScreen.jsx');
  assert.ok(!today.includes('Number(getCurrentRouteConfig()?.stops || 0) > 0 ? ('),
    'the Cased boxholder row is no longer gated on a stops count');
  assert.ok(today.includes('Cased boxholder?'), 'the row renders for every route');
  assert.ok(today.includes('Do a footage count of the boxholder and enter the feet below'),
    'the no-stops explanation tells the carrier to do a footage count');
  assert.ok(today.includes('Entering your total stops in setup gives a more accurate count'),
    'the explanation names setup stops as the more accurate count');
  assert.ok(today.includes('figured as an estimate'), 'the footage credit is labeled an estimate in the copy');
  assert.ok(today.includes('casedBoxholderFeet: todayInputs.dailyLog?.casedBoxholderFeet || 0'),
    'the prediction input reads the feet from daily_log');
  assert.ok(today.includes('casedBoxholderFeet: feet'), 'the feet entry writes into daily_log');
  assert.ok(today.includes('casedBoxholderUsesFootage(getCurrentRouteConfig()?.stops)'),
    'the screen decides the footage path from the route stops count');
}
console.log('cased boxholder wiring ok');

// Multiple cased boxholders (Dec 27, 2026, checklist item 59): the
// day can carry a cased count. The stops path credits one piece
// per stop PER boxholder cased. The footage path does not
// multiply: the feet the carrier enters are the total for all of
// them, so the count leaves that path exactly as it was. A
// missing or invalid count reads as one, the pre-count behavior.
{
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, casedBoxholderCount: 2, ...PER_FOOT }),
    { flatsPieces: 1700, lettersPieces: 0, pieces: 1700, source: 'stops' },
    'two cased on the stops path credit two pieces per stop');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'letters', routeStops: 850, casedBoxholderFeet: 0, casedBoxholderCount: 3, ...PER_FOOT }),
    { flatsPieces: 0, lettersPieces: 2550, pieces: 2550, source: 'stops' },
    'three cased on the stops path credit three pieces per stop');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, casedBoxholderCount: 1, ...PER_FOOT }),
    { flatsPieces: 850, lettersPieces: 0, pieces: 850, source: 'stops' },
    'a count of one is the old behavior');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, ...PER_FOOT }),
    { flatsPieces: 850, lettersPieces: 0, pieces: 850, source: 'stops' },
    'no count at all is the old behavior');
  for (const bad of [0, -2, 'x', NaN]) {
    assert.equal(
      casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, casedBoxholderCount: bad, ...PER_FOOT }).pieces,
      850, `an invalid count (${String(bad)}) reads as one`);
  }
  // Footage: total feet already aggregate, count or no count.
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: true, casedBoxholderType: 'flats', routeStops: 0, casedBoxholderFeet: 2, casedBoxholderCount: 2, ...PER_FOOT }),
    { flatsPieces: 230, lettersPieces: 0, pieces: 230, source: 'footage' },
    'the footage path never multiplies by the count');
  assert.deepEqual(
    casedBoxholderPieces({ casedBoxholder: false, casedBoxholderType: 'flats', routeStops: 850, casedBoxholderFeet: 0, casedBoxholderCount: 2, ...PER_FOOT }),
    { flatsPieces: 0, lettersPieces: 0, pieces: 0, source: null },
    'not cased, no credit, whatever the count says');
}
console.log('cased boxholder counts ok');

// Wiring for the count: the prediction resolves the day's
// effective cased count and passes it into the helper.
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const prediction = read('../src/services/predictionService.js');
  assert.ok(prediction.includes('casedBoxholderCount: effectiveBoxholderCount(todayMail.casedBoxholderCount, todayMail.casedBoxholder)'),
    'prediction passes the day\'s effective cased count into the helper');
}
console.log('cased boxholder count wiring ok');
