/**
 * volumeCount: the day's mail counted by hand (checklist item
 * 131, Dec 31, 2026; Dana's ruling the same day: "I like that
 * inspection mode switch. Can we build it and push it?").
 *
 * The facts, Dana's: during an inspection every piece of mail is
 * hand counted — every letter, flat, SPR, and parcel — while DPS
 * still comes off the machine count. On a regular day there is no
 * time to count piece by piece, so the app takes footage: letters
 * and flats in feet, converted at 227 letters and 115 flats per
 * foot (TIME_CONSTANTS). Inspections come maybe once a year.
 *
 * The switch is per day and lives on the Office tab's volume
 * entry: Footage (the everyday default) or Counted by hand.
 * Flipped on, the letters and flats fields — the received pair
 * and the curtailed pair, the four footage fields — take PIECE
 * COUNTS instead of feet, labels and units changing with the
 * mode so the two can never be mistaken. SPRs, parcels, and DPS
 * are already counts and never change.
 *
 * The record stores both truths, in the places each already
 * lives:
 *  - route_history.letters / .flats / .curtailed_letters /
 *    .curtailed_flats always hold FEET. On a hand-counted day
 *    they hold the effective footage (pieces / 227, pieces /
 *    115), so the prediction, the similar-day matching, and the
 *    nightly grade read the day exactly like a footage day and
 *    no downstream code changes at all.
 *  - The exact pieces ride the day's daily_log, its existing
 *    JSON store, as a stamp (daily_log.volumeCount), the
 *    manualDay precedent (item 60): no migration. The stamp is
 *    also the day's hand-counted flag, the mark that keeps the
 *    number from ever being mistaken for a footage estimate
 *    later, and the thing Fix This Day reads to reopen the day
 *    in piece fields instead of feet.
 *
 * Switching modes never loses the count: footage to pieces
 * starts the pieces at what the entered feet convert to, and
 * pieces to footage keeps the derived feet, rounded to the
 * tenth the footage entry itself uses. NOT built here, by
 * Dana's scope: the calibration comparison (the week's hand
 * counts against the route's real per-foot rates) and the
 * generated pre-filled Daily Log; both wait on their own
 * rulings.
 */

// The conversion standards, stated here: 227 letters and 115
// flats to the foot. These are the same numbers TIME_CONSTANTS
// carries (utils/constants.js), which is what the prediction
// multiplies the stored feet by; the two must never disagree,
// and the pin script checks them against each other. They are
// restated rather than imported because constants.js re-exports
// through a bundler-only extensionless path the node pin tests
// cannot load (the casedBoxholder precedent: the per-foot rates
// travel as plain numbers, never through that module).
export const LETTERS_PER_FOOT = 227;
export const FLATS_PER_FOOT = 115;

// The four footage fields, in the order the entry shows them.
// Every one of them is a letters-or-flats footage field, so
// every one of them follows the day's mode; a mixed-unit day
// (received in pieces, curtailed in feet) would corrupt the
// cased arithmetic (cased = received - curtailed) the Daily
// Log mapping relies on.
export const VOLUME_COUNT_FIELDS = ['letters', 'flats', 'curtailedLetters', 'curtailedFlats'];

const LETTER_FIELDS = new Set(['letters', 'curtailedLetters']);

/** Pieces per foot for a footage field: 227 letters, 115 flats. */
export function perFootFor(field) {
  return LETTER_FIELDS.has(field) ? LETTERS_PER_FOOT : FLATS_PER_FOOT;
}

/** The effective footage a hand count converts to. Exact. */
export function feetFromPieces(field, pieces) {
  const n = Number(pieces);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n / perFootFor(field);
}

/** The piece count an entered footage stands for, rounded. */
export function piecesFromFeet(field, feet) {
  const n = Number(feet);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * perFootFor(field));
}

const logOf = (dayOrLog) => {
  if (!dayOrLog || typeof dayOrLog !== 'object') return null;
  if (dayOrLog.volumeCount !== undefined || dayOrLog.morningPrediction !== undefined
    || dayOrLog.casedBoxholderFeet !== undefined || dayOrLog.manualDay !== undefined) {
    return dayOrLog;
  }
  return dayOrLog.dailyLog ?? dayOrLog.daily_log ?? null;
};

const countOf = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/**
 * The day's hand-count stamp, { letters, flats,
 * curtailedLetters, curtailedFlats } in exact pieces, or null
 * when the day was counted in footage. Accepts a daily_log
 * object, a todayInputs-shaped object, or a day record carrying
 * dailyLog / daily_log. A stamp that is not an object is no
 * stamp; a stamp's missing or unreadable counts read as zero,
 * never as a reason to drop the day's mode.
 */
export function volumeCountOf(dayOrLog) {
  const raw = logOf(dayOrLog)?.volumeCount;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return {
    letters: countOf(raw.letters),
    flats: countOf(raw.flats),
    curtailedLetters: countOf(raw.curtailedLetters),
    curtailedFlats: countOf(raw.curtailedFlats),
  };
}

/** True when the day's letters and flats were counted by hand. */
export function isHandCounted(dayOrLog) {
  return volumeCountOf(dayOrLog) !== null;
}

const feetOf = (inputs, field) => {
  const n = Number(inputs?.[field]);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const roundTenth = (n) => Math.round(n * 10) / 10;

/**
 * The todayInputs patch for flipping the day's count mode.
 * To 'pieces': the stamp is written from the feet on the day
 * (each field's pieces are what its feet convert to, the
 * carrier's starting point to correct against the hand count),
 * and the feet fields become the derived footage those pieces
 * price as, so the prediction never sees a seam. To 'footage':
 * the stamp comes off the day's log and the feet stay, rounded
 * to the tenth the footage entry uses. The rest of the day's
 * log (the morning capture, the delay reasons, every other
 * stamp) rides through untouched.
 */
export function volumeCountPatch(inputs, mode) {
  const log = { ...(inputs?.dailyLog || {}) };
  const patch = { dailyLog: log };
  if (mode === 'pieces') {
    const stamp = {};
    for (const field of VOLUME_COUNT_FIELDS) {
      stamp[field] = piecesFromFeet(field, feetOf(inputs, field));
      patch[field] = feetFromPieces(field, stamp[field]);
    }
    log.volumeCount = stamp;
    return patch;
  }
  delete log.volumeCount;
  for (const field of VOLUME_COUNT_FIELDS) {
    patch[field] = roundTenth(feetOf(inputs, field));
  }
  return patch;
}

/**
 * The todayInputs patch for typing a piece count in one field
 * while the day is counted by hand: the stamp takes the typed
 * pieces (whole pieces, never negative) and the field's feet
 * become the footage they convert to. A day with no stamp yet
 * gets one built from its feet first, the mode flip's starting
 * point, so a pieces edit can never land on a footage day.
 */
export function volumeCountPiecesPatch(inputs, field, rawPieces) {
  const base = volumeCountOf(inputs) ? inputs : { ...inputs, ...volumeCountPatch(inputs, 'pieces') };
  const stamp = { ...volumeCountOf(base) };
  stamp[field] = countOf(rawPieces);
  const log = { ...(base?.dailyLog || {}), volumeCount: stamp };
  return { dailyLog: log, [field]: feetFromPieces(field, stamp[field]) };
}
