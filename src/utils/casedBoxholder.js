/**
 * Cased boxholder credit (Dana, Dec 26, 2026; team review
 * app-review-2026-12-26, Top 5 item 4).
 *
 * The office model credits a cased boxholder as pieces: the pieces
 * join the day's flats or letters totals (by the boxholder's size)
 * and case and pull down at the same rates as counted mail. This
 * helper is the one place that piece count is figured, and it has
 * two paths to it:
 *
 * - Total stops on file: one piece per stop. This is the exact
 *   count, the model the app has always run, unchanged.
 * - No total stops on file: the carrier does a footage count of
 *   the boxholder and enters the feet. Pieces are ESTIMATED as
 *   feet x pieces-per-foot for the boxholder's size, using the
 *   app's existing per-foot conventions (FLATS_PER_FOOT 115,
 *   LETTERS_PER_FOOT 227, the same constants that turn counted
 *   flats and letters footage into pieces).
 *
 * ASSUMPTION, flagged for Dana to sanity-check against real
 * boxholders: a foot of cased boxholder holds about as many
 * pieces as a foot of ordinary flats or letters of the same size.
 * Only the piece count is estimated on the footage path; the
 * casing rate and pulldown rate applied to those pieces are the
 * same ones the stops path uses.
 *
 * The stops path always wins when both are present: an exact
 * count beats an estimate.
 *
 * The per-foot values arrive as parameters, passed by
 * predictionService from the model's own TIME_CONSTANTS
 * (utils/constants.js), so the numbers still live in exactly one
 * place. This module does not import constants.js because the
 * Node test runner cannot load that file (its extensionless
 * re-export of uspsConstants only resolves under Vite). A missing
 * or invalid per-foot value earns no footage credit rather than
 * a guessed one.
 *
 * Multiple cased boxholders (Dec 27, 2026, checklist item 59):
 * the day can carry a cased count. On the stops path the credit
 * multiplies, one piece per stop per boxholder cased. On the
 * footage path the entered feet are the TOTAL feet of all the
 * day's cased boxholders (the carrier footage-counts what is
 * standing at the case), so the count does not multiply there;
 * the feet already aggregate. A missing or invalid count reads
 * as one, the pre-count behavior.
 */
export function casedBoxholderPieces({
  casedBoxholder,
  casedBoxholderType,
  routeStops,
  casedBoxholderFeet,
  flatsPerFoot,
  lettersPerFoot,
  casedBoxholderCount,
} = {}) {
  const none = { flatsPieces: 0, lettersPieces: 0, pieces: 0, source: null };
  if (!casedBoxholder) return none;

  const t = String(casedBoxholderType || '').toLowerCase();
  const isFlats = t === 'flats' || t === 'flat';
  const isLetters = t === 'letters' || t === 'letter';
  if (!isFlats && !isLetters) return none;

  const countRaw = Math.round(Number(casedBoxholderCount));
  const count = Number.isFinite(countRaw) && countRaw > 0 ? countRaw : 1;

  const stops = Math.max(0, Math.round(Number(routeStops || 0) || 0));
  if (stops > 0) {
    const pieces = stops * count;
    return isFlats
      ? { flatsPieces: pieces, lettersPieces: 0, pieces, source: 'stops' }
      : { flatsPieces: 0, lettersPieces: pieces, pieces, source: 'stops' };
  }

  const feet = Math.max(0, Number(casedBoxholderFeet || 0) || 0);
  if (feet > 0) {
    const perFoot = isFlats ? Number(flatsPerFoot) : Number(lettersPerFoot);
    if (!(perFoot > 0)) return none;
    const pieces = Math.round(feet * perFoot);
    return isFlats
      ? { flatsPieces: pieces, lettersPieces: 0, pieces, source: 'footage' }
      : { flatsPieces: 0, lettersPieces: pieces, pieces, source: 'footage' };
  }

  return none;
}

/**
 * True when this route has no total stops on file, so a cased
 * boxholder is credited by the footage path above and the Office
 * screen shows the footage entry instead of the per-stop note.
 */
export function casedBoxholderUsesFootage(routeStops) {
  return !(Math.max(0, Math.round(Number(routeStops || 0) || 0)) > 0);
}
