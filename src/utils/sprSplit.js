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
 * The todayInputs patch for setting the day's scanner total,
 * shared verbatim by the Scanner Total field's own change
 * handler and the Load Truck start (build .93, checklist
 * item 94). Dana phone-checked build .90, which wrote the
 * load count into parcels, and corrected what the count IS:
 * "I want to be able to put my total package number into the
 * load truck timer. And then have that total packages go
 * into the scanner total because those are all just packages,
 * parcels and SPRs. So it's not going to screw up the manual
 * split." He is right, and this function is why: the load
 * start now writes the total through the very patch a typed
 * total produces, so the downstream split is whatever manual
 * total entry produces today, in each mode:
 *
 * - Estimated split (no parcels entered yet): the total is
 *   split at the route's learned share (autoSplitPackages),
 *   parcels and SPRs both estimated, mark stays estimated.
 * - Entered split (parcels typed by hand): the carrier's
 *   parcels are KEPT (clamped only if they exceed the new
 *   total, exactly as the field clamps) and SPRs recompute
 *   as the remainder of the new total; the mark stays
 *   entered. The manual split is never re-estimated.
 * - Zero or invalid total: everything zeroes, the field's
 *   own clear. The load path never reaches this branch,
 *   because breakStore refuses a count of zero or less and
 *   the start handler gates on its awaited result.
 *
 * The count REPLACES the total, never adds (the .69
 * latest-total rule). This helper replaces build .90's
 * parcelsPatchForLoadCount, which wrote the count into
 * parcels directly; that patch and its call sites are gone,
 * and the load path names neither parcels nor sprs itself.
 */
export function scannerTotalPatchForValue(inputs, value, share) {
  const total = Math.max(0, Math.trunc(num(value)) || 0);
  if (total <= 0) {
    return { scannerTotal: 0, parcels: 0, sprs: 0, packagesManuallyUpdated: false };
  }
  const existingParcels = parseInt(inputs?.parcels, 10) || 0;
  if (inputs?.packagesManuallyUpdated && existingParcels > 0) {
    const parcels = Math.min(existingParcels, total);
    return {
      scannerTotal: total,
      parcels,
      sprs: Math.max(0, total - parcels),
      packagesManuallyUpdated: true,
    };
  }
  const { sprs, parcels } = autoSplitPackages(total, share);
  return { scannerTotal: total, sprs, parcels, packagesManuallyUpdated: false };
}
