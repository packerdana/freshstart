/**
 * countMark: the 1838-C day mark and its Line 23 counting
 * minutes (build .117, checklist items 133 + 134; designed by
 * the team Dec 31, 2026 and ruled by Dana the same evening).
 *
 * ITEM 133 — the mark. Management sometimes runs a random
 * 1838-C on a carrier outside a full inspection: a one-day
 * office count to check casing time. The day is not a normal
 * morning — supervised, by-the-book casing, the count itself in
 * the work — and office learning has no learned-flag machinery
 * (the flag dummies live only in the street fit), so an observed
 * morning left unmarked teaches as a normal morning with no way
 * to ever learn its cost. The mark is one checkbox in Morning
 * Inputs. A marked day:
 *  - comes OUT of office learning only (departPrediction's
 *    usable office pairs, which feed the pace factor and the
 *    safe-depart residual margin). Street learning, volumes,
 *    pay, and the day's own End of Day grade are untouched.
 *  - is skipped by the Stats Prediction Accuracy card's running
 *    average (Dana ruled the skip for both the 3999 and the
 *    1838-C marks): the miss on a watched day comes from being
 *    watched, not from the app being wrong.
 *  - is labeled in History and on the End of Day Report, so
 *    months later the record says why that morning ran long.
 *  - STILL GETS ITS FULL MORNING ESTIMATE from the volumes the
 *    carrier enters, exactly like any other day (Dana's binding
 *    guardrail): the skip is scorekeeping only and never
 *    touches the day's own prediction.
 *
 * ITEM 134 — the counting minutes. During inspection week the
 * carriers count the mail themselves and fill out the 1838-C
 * worksheet. That time is Line 23 of the 1838-C ("Counting Mail
 * and filling out Form 1838-C worksheet," M-39 §222.215(j));
 * Lines 22 and 23 are deleted from the route's evaluated office
 * time, so the Postal Service gives no credit for it — but in
 * the app it used to hide inside the derived morning span and
 * read as slow casing. Dana's rulings shape the field:
 *  - It is revealed ONLY when the 1838-C box is checked (his
 *    gate ruling, over the team's counted-by-hand trigger), on
 *    the Safety/Training line of Morning Inputs, in RED so the
 *    carrier sees it plainly, with a question-mark help icon
 *    that teaches what Line 23 is.
 *  - ONE typed-minutes field, ONE bucket, Line 23 only (his
 *    scope ruling: "Just line 23"). No live timer. Its own
 *    labeled field — never folded into the Safety/Training
 *    number, because safety talk is credited office time priced
 *    inside the formula and Line 23 time is deleted time.
 *  - Carve-out treatment, the DCAS pattern: the minutes come
 *    out of derived office time at every surface the .111 carve
 *    touches, so stored office time is casing-only; minutes
 *    typed in the morning pass through to Leave, Depart, and
 *    clock-out by the full amount (predictionService's
 *    options.countingMinutes shift), so the number quoted to
 *    the supervisor carries the count; grading takes the final
 *    minutes out of the actual side and the entered-by-freeze
 *    figure out of the frozen side, so both sides of the day's
 *    own grade sit on the casing-only basis. The minutes remain
 *    PAID time throughout; only office time is carved.
 *
 * INTERACTION of the two items (ruled): because the field now
 * exists only on marked days, item 133's office-learning
 * exclusion governs the day as a whole, carved or not. Item
 * 134's earlier "the day stays in office learning on its carved
 * pair" point belonged to the team's counted-by-hand gate and
 * is superseded by Dana's gate ruling.
 *
 * Storage: one stamp on the day's daily_log, no migration (the
 * volumeCount / manualDay precedent):
 *   daily_log.countMark = { countingMinutes: <int >= 0> }
 * The stamp's presence IS the mark; countingMinutes is the
 * Line 23 figure (0 when the carrier marked the day but entered
 * none). Unchecking the box removes the stamp, and minutes
 * entered under a removed stamp have no effect anywhere.
 */

// Team working wording (Dana has not ruled the exact words;
// flagged in the .117 build record): the mark's checkbox, the
// field's label, its help text, and the report line.
export const COUNT_MARK_LABEL = '1838-C today';
export const COUNTING_FIELD_LABEL = 'Counting mail / 1838-C (min)';
export const COUNTING_HELP_TEXT = 'Line 23 on the 1838-C is the time you spent counting the mail and filling out the worksheet. That time is not casing, and the Postal Service takes it out of the route\u2019s evaluated office time. Put those minutes here and the app takes them out of your office time too, so today shows your real casing time. The minutes are still paid time.';
export const COUNT_MARK_DAY_LABEL = '1838-C count day';

const logOf = (dayOrLog) => {
  if (!dayOrLog || typeof dayOrLog !== 'object') return null;
  if (dayOrLog.countMark !== undefined || dayOrLog.morningPrediction !== undefined
    || dayOrLog.volumeCount !== undefined || dayOrLog.manualDay !== undefined) {
    return dayOrLog;
  }
  return dayOrLog.dailyLog ?? dayOrLog.daily_log ?? null;
};

const minutesOf = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

/**
 * The day's count-mark stamp, { countingMinutes }, or null when
 * the day is not marked. Accepts a daily_log object, a
 * todayInputs-shaped object, or a day record carrying dailyLog /
 * daily_log. A stamp that is not an object is no stamp; an
 * unreadable minutes figure reads as zero, never as a reason to
 * drop the mark.
 */
export function countMarkOf(dayOrLog) {
  const raw = logOf(dayOrLog)?.countMark;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return { countingMinutes: minutesOf(raw.countingMinutes) };
}

/** True when the day carries the 1838-C mark. */
export function isCountMarked(dayOrLog) {
  return countMarkOf(dayOrLog) !== null;
}

/** The day's Line 23 counting minutes (0 when unmarked or none
 *  entered). */
export function countingMinutesOf(dayOrLog) {
  return countMarkOf(dayOrLog)?.countingMinutes || 0;
}

/**
 * The todayInputs patch for setting the day's mark. Checking
 * writes the stamp (keeping any minutes already entered);
 * unchecking removes the stamp whole, so minutes entered under
 * it have no effect. Typing minutes on an unmarked day marks it
 * (the field only exists under the mark, so a minutes patch
 * always lands on a marked day). The rest of the day's log
 * rides through untouched.
 */
export function countMarkPatch(inputs, { marked, countingMinutes } = {}) {
  const log = { ...(inputs?.dailyLog || {}) };
  const existing = countMarkOf(log);
  if (marked === false) {
    delete log.countMark;
    return { dailyLog: log };
  }
  const minutes = countingMinutes !== undefined
    ? minutesOf(countingMinutes)
    : (existing?.countingMinutes || 0);
  log.countMark = { countingMinutes: minutes };
  return { dailyLog: log };
}

/**
 * The office-time carve for counting minutes: what a derived
 * morning office figure becomes once the day's Line 23 minutes
 * come out of it, so what remains is casing-only. Never below
 * zero. An unmarked day carves nothing.
 */
export function carveCountingMinutes(derivedMinutes, dayOrLog) {
  const derived = Math.max(0, Math.round(Number(derivedMinutes) || 0));
  return Math.max(0, derived - countingMinutesOf(dayOrLog));
}

/** The End of Day Report's Special Conditions line for the
 *  minutes, in the team's working shape. */
export function countingLineFor(minutes) {
  return `Counting mail (1838-C): ${minutesOf(minutes)} min`;
}
