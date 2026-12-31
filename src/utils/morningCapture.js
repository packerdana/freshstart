/**
 * morningCapture: the immutable morning prediction record
 * (prediction study recommendation 7, Dec 27, 2026; Dana
 * authorized it the same night).
 *
 * The problem the study found is a measurement problem. The
 * prediction a day ended up judged against was whatever estimate
 * happened to be live when the day was saved, not the number the
 * carrier was given in the morning: the stored predicted_clock_out
 * is a later saved prediction (on the December days where a
 * genuine morning snapshot survives in daily_log, the stored value
 * matches neither the snapshot point nor its headline), and only
 * 11 days in a year of history held a true morning pair, so the
 * headline's calibration could not be scored honestly at all.
 *
 * The Dec 17, 2026 snapshot (dailyLog.morningPrediction) already
 * froze a morning number, but it kept updating while the morning's
 * inputs were still changing, and it never recorded the inputs
 * that produced the number. This module makes the capture
 * write-once and complete:
 *
 *  - buildMorningCapture freezes the point estimate, the safe
 *    headline, the projected depart, and the component minutes,
 *    in the same field shape the Dec 17 snapshot used, plus an
 *    `inputs` record of the mail volumes and start time that
 *    produced them, so the record explains itself and every
 *    existing reader (End of Day cards, insights, the
 *    recovered-day close) keeps working unchanged.
 *  - applyMorningCapture installs a capture only when the day's
 *    log holds none for that date. First capture wins: no later
 *    recompute, save, or screen revisit can overwrite the morning
 *    number or its inputs. A capture left over from a different
 *    date is stale and is replaced.
 *
 * WHEN it freezes moved on Dec 27, 2026 (build .62, Dana's
 * ruling): not at the first morning prediction, but at the Leave
 * Post Office tap. Some carriers load their parcels after they
 * hit 721, so their counts keep climbing until they actually
 * leave; the graded number is the estimate as it stood at
 * leaving, with the inputs as they stood at that moment
 * (including the parcel/SPR split and its splitSource mark,
 * 'estimated' or 'entered', the same mark build .60 saves with
 * the day). A day that never gets the tap (a no-waypoint route,
 * or a day where it simply never happens) freezes instead at
 * End Tour, with whatever stands then, so every completed day
 * ends with exactly one capture. The first freeze still wins:
 * on a sideways day the carrier leaves, comes back for more
 * parcels, and leaves again, and the capture stays at the first
 * leave. The wiring lives at those two moments only (the
 * Waypoints tap handler and the Today completion save); nothing
 * in the prediction path builds a capture anymore.
 *
 * The prediction itself is untouched: same computation, same
 * numbers on screen, all day. This module only decides what gets
 * RECORDED as the morning number, and when.
 */

const hhmm = (d) => (d instanceof Date && Number.isFinite(d.getTime()))
  ? d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' })
  : null;

/**
 * Build the morning capture from a computed prediction and the
 * mail inputs that produced it. Returns null when the prediction
 * carries no usable clock-out (nothing worth recording).
 *
 * `mail` is the todayMail object (built the same way on Today and
 * on Waypoints); only the recorded subset is kept, so the capture
 * stays a plain JSON record. `splitSource` is the day's split
 * mark at the freeze moment (utils/sprSplit.splitSourceFor):
 * 'estimated' while the parcel/SPR split is still the auto-split
 * of the scanner total, 'entered' once the carrier typed the
 * parcel count, null when the day carries no split at all.
 */
export function buildMorningCapture({ prediction, mail, startTime, date, capturedAt, splitSource } = {}) {
  if (!prediction || !(prediction.clockOutTime instanceof Date) || !Number.isFinite(prediction.clockOutTime.getTime())) {
    return null;
  }
  const m = mail || {};
  return {
    clockOut: hhmm(prediction.clockOutTime),
    pointClockOut: hhmm(prediction.pointClockOutTime),
    depart: hhmm(prediction.projectedDepartTime),
    officeMinutes: Math.round(prediction.officeTime || 0) || null,
    streetMinutes: Math.round(prediction.streetTime || 0) || null,
    estimatedLoadMinutes: prediction.estimatedLoadMinutes || null,
    pmOfficeMinutes: prediction.pmOfficeTime || null,
    inputs: {
      dps: m.dps || 0,
      flats: m.flats || 0,
      letters: m.letters || 0,
      parcels: m.parcels || 0,
      sprs: m.sprs || 0,
      curtailedLetters: m.curtailedLetters || 0,
      curtailedFlats: m.curtailedFlats || 0,
      safetyTalk: m.safetyTalk || 0,
      // Line 23 counting minutes as they stood at the freeze
      // (build .117, item 134): the frozen number contains this
      // figure (the pass-through put it there), so grading
      // removes it from the frozen side and the day's final
      // figure from the actual side — the two can differ when
      // the carrier corrected the count after leaving.
      countingMinutes: m.countingMinutes || 0,
      hasBoxholder: !!m.hasBoxholder,
      casedBoxholder: !!m.casedBoxholder,
      casedBoxholderType: m.casedBoxholderType || '',
      casedBoxholderFeet: m.casedBoxholderFeet || 0,
      routeStops: m.routeStops || 0,
      startTime: startTime || null,
      dayFlags: Array.isArray(m.dayFlags) ? [...m.dayFlags] : [],
      splitSource: splitSource || null,
    },
    date: date || null,
    capturedAt: capturedAt || new Date().toISOString(),
  };
}

/**
 * Install a capture into a day's daily_log, write-once per date.
 * Returns the SAME dailyLog reference when a capture for the
 * capture's date already exists (first capture wins, nothing to
 * write), a new dailyLog object when the capture is installed,
 * and the input unchanged when the capture is unusable.
 */
export function applyMorningCapture(dailyLog, capture) {
  if (!capture || !capture.date || !capture.clockOut) return dailyLog;
  const log = dailyLog && typeof dailyLog === 'object' ? dailyLog : {};
  const existing = log.morningPrediction;
  if (existing && existing.date === capture.date) return dailyLog;
  return { ...log, morningPrediction: capture };
}
