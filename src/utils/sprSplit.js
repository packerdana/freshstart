/**
 * The parcel / SPR split (parcel and SPR counting study, Dec 27,
 * 2026; Dana's decisions on the phase 2 draft, same day).
 *
 * Three decided pieces live here, all pure:
 *
 * 1. The learned early split. The Morning Inputs auto-split used to
 *    price every route at a flat 56 percent SPRs. Dana's own route
 *    runs 55 percent on the year but 48 percent in December, so a
 *    flat number is wrongest exactly when the numbers matter most.
 *    The early split now uses the route's own share, learned from
 *    its saved days that carry both parcels and SPRs, and falls
 *    back to the flat 56 percent until the route has enough days
 *    of its own. The threshold follows the cold-start pattern
 *    (10 days, the same count the street model needs before it
 *    trusts a route's own history). The share is pooled over the
 *    most recent qualifying days: total SPRs over total pieces,
 *    so a heavy day weighs more than a light one, the same
 *    ratio-of-sums shape the office pace factor uses.
 *
 *    The split feeds the office formula and the two breakdown
 *    lines only. The street prediction runs on the combined count,
 *    as it always has: the split is a carrier judgment (Dana draws
 *    the line by caseability and mailbox knowledge, a T6 draws it
 *    slightly differently), so a street model fed on it would
 *    learn judgment habits, not the work.
 *
 * 2. The route's SPR handling answer (Dana's own proposal): does
 *    the carrier case their SPRs, or load them straight to the
 *    truck? Stored per route (routes.spr_handling, migration
 *    20261227040000). 'case' is the default everywhere: a missing
 *    column, a null, or an unanswered setup all read as 'case',
 *    which is exactly today's behavior. A 'load' route gets no
 *    SPR casing time in the office formula and no SPR pieces in
 *    the cased pieces driving pulldown, and Percent to Standard
 *    applies the same answer, so the morning estimate and the
 *    evening grade agree. There is deliberately no same-day
 *    override (Dana: "Always case" settles the route's answer).
 *
 * 3. The split-source mark. Each saved day now records whether its
 *    split came from the estimate or from entered parcels
 *    (route_history.split_source, migration 20261227050000),
 *    alongside the scanner total itself (scanner_total), which
 *    the app never saved before. Together they are the first
 *    ground truth for judging any split.
 */

export const SPR_SHARE_FALLBACK = 0.56;

// Cold-start pattern: a route's own days take over at 10, the
// count the street model's cold start uses for the same reason.
export const MIN_SPR_SHARE_DAYS = 10;

// The share is read off the most recent qualifying days, so a
// route whose mix shifts with the season is priced on its recent
// self, not its whole past.
export const SPR_SHARE_WINDOW_DAYS = 30;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Normalize a route's SPR handling answer. Anything that is not
 * an explicit 'load' reads as 'case': existing routes, older
 * clients, and unanswered setups all keep today's behavior.
 */
export function normalizeSprHandling(value) {
  return value === 'load' ? 'load' : 'case';
}

/**
 * The days that can teach the share: saved days carrying both
 * parcels and SPRs. A one-sided day (a zero on either side) is
 * not split evidence; phase 1 of the study found those read like
 * a total typed into the wrong box. History arrives newest
 * first (route_history loads date DESC); the window keeps the
 * most recent SPR_SHARE_WINDOW_DAYS of them.
 */
export function sprShareDays(history) {
  return (history || [])
    .filter((day) => num(day?.parcels) > 0 && num(day?.sprs) > 0)
    .slice(0, SPR_SHARE_WINDOW_DAYS);
}

/**
 * The route's learned SPR share.
 * Returns { share, daysUsed, learned }: below MIN_SPR_SHARE_DAYS
 * qualifying days, share is the flat fallback and learned is
 * false, so the UI can say honestly which number it used.
 */
export function learnedSprShare(history) {
  const days = sprShareDays(history);
  if (days.length < MIN_SPR_SHARE_DAYS) {
    return { share: SPR_SHARE_FALLBACK, daysUsed: days.length, learned: false };
  }
  let sprs = 0;
  let pieces = 0;
  for (const day of days) {
    sprs += num(day.sprs);
    pieces += num(day.parcels) + num(day.sprs);
  }
  if (pieces <= 0) {
    return { share: SPR_SHARE_FALLBACK, daysUsed: days.length, learned: false };
  }
  return { share: sprs / pieces, daysUsed: days.length, learned: true };
}

/**
 * Split a scanner total at a share, the Morning Inputs auto-split.
 * SPRs round, parcels take the remainder, so the two always add
 * back to the total the carrier typed.
 */
export function autoSplitPackages(total, share) {
  const t = Math.max(0, Math.round(num(total)));
  const s = Math.min(1, Math.max(0, num(share)));
  const sprs = Math.round(t * s);
  return { sprs, parcels: t - sprs };
}

/**
 * The SPR count the office side may price. A carrier who loads
 * SPRs straight to the truck never cases them, so the office
 * formula and Percent to Standard both see zero: no SPR casing
 * time, and no SPR pieces in the cased pieces driving pulldown.
 * The street side never reads this; it runs on the combined
 * count either way.
 */
export function sprsForOffice(sprs, sprHandling) {
  return normalizeSprHandling(sprHandling) === 'load' ? 0 : Math.max(0, num(sprs));
}

/**
 * The split-source mark saved with the day: 'entered' when the
 * carrier typed a parcel count (the packagesManuallyUpdated
 * path, including a parcels-only entry with no scanner total),
 * 'estimated' while the split is still the auto-split of the
 * scanner total, and null when the day carries no package split
 * at all.
 */
export function splitSourceFor({ scannerTotal = 0, parcels = 0, sprs = 0, packagesManuallyUpdated = false } = {}) {
  if (packagesManuallyUpdated) return 'entered';
  if (num(parcels) > 0 || num(sprs) > 0) {
    return num(scannerTotal) > 0 ? 'estimated' : 'entered';
  }
  return null;
}

/**
 * The todayInputs patch a Load Truck package count makes
 * (build .90, checklist item 90, Dana, Dec 29, 2026): "when
 * you put in the package count, that also updates the
 * packages on the scanner total under morning inputs." The
 * count a carrier types at the truck IS the Parcels number
 * under Morning Inputs (the bigger-than-SPR pieces scanned
 * in Load Truck), so starting a load writes it there too:
 * one entry instead of two.
 *
 * The patch is the Parcels field's own patch, shared so the
 * load start and the field can never land the day in
 * different states: with a scanner total on the day, parcels
 * take the count, SPRs take the remainder of the total, and
 * the split is marked entered; with no total yet, only
 * parcels moves, exactly as a parcels-only field entry does.
 * The count REPLACES (the .69 latest-total rule), never
 * adds. The scanner total itself is never in the patch: it
 * is the scanner's number, SPRs derive from it, and writing
 * the load count into it would corrupt the split.
 */
export function parcelsPatchForLoadCount(inputs, count) {
  const parcels = Math.max(0, Math.round(num(count)));
  const scannerTotal = Math.max(0, Math.round(num(inputs?.scannerTotal)));
  if (scannerTotal > 0) {
    return {
      parcels,
      sprs: Math.max(0, scannerTotal - parcels),
      packagesManuallyUpdated: true,
    };
  }
  return { parcels };
}
