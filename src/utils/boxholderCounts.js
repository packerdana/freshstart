/**
 * Boxholder counts (Dec 27, 2026, checklist item 59).
 *
 * A carrier can get two, sometimes three, boxholders on the same
 * day. The day used to record only a yes/no for each kind (street
 * and cased); now it also records how many. This helper is the one
 * place the effective count is figured, for both kinds:
 *
 *   effective count = the stored count when one is present,
 *                     else 1 when the day's boolean is set,
 *                     else 0.
 *
 * Rows saved before the count columns existed carry no count, so
 * they read exactly as they always have: a boxholder day counts
 * as one. The same value is what a save writes back, so the
 * stored count and the boolean can never disagree on a row the
 * current app saved: a positive count always rides with the
 * boolean set, and no boxholder stores 0.
 */
export function effectiveBoxholderCount(storedCount, present) {
  const n = Math.round(Number(storedCount));
  if (Number.isFinite(n) && n > 0) return n;
  return present ? 1 : 0;
}
