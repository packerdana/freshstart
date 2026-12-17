/**
 * endOfTour — shared End of Tour (clock-out) computation.
 *
 * Extracted from EndOfTourPredictionCard so the Waypoints screen's next
 * stop card shows the number computed exactly the same way:
 *
 *   base      = the waypoint-based return-to-PO time when available
 *               (last delivery prediction + avg duration back to the PO),
 *               else start + returnToPOMinutes, else start + street
 *               time + 45 min standard office allowance.
 *   earliest  = base (remaining breaks/lunch taken during the route)
 *   latest    = base + remaining break/lunch minutes (50 total:
 *               30 lunch + 2× 10 breaks, minus what breakEvents record
 *               as already taken)
 *
 * @param {object} prediction      Object with returnToPOTime (Date),
 *                                 returnToPOMinutes, and/or streetTime.
 * @param {string|Date} routeStartTime  "HH:MM" or a Date.
 * @param {Array} breakEvents      breakStore events ({ kind, seconds }).
 * @returns {{ baseClock: Date|null, earliest: Date|null, latest: Date|null,
 *             remainingBreakLunchMinutes: number, completedBreakMinutes: number }}
 */
export function computeEndOfTourTimes(prediction, routeStartTime, breakEvents = []) {
  if (!prediction || !routeStartTime) {
    return { baseClock: null, earliest: null, latest: null, remainingBreakLunchMinutes: 0, completedBreakMinutes: 0 };
  }

  let startMs = null;
  if (typeof routeStartTime === 'string') {
    const [h, m] = routeStartTime.split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    startMs = d.getTime();
  } else if (routeStartTime instanceof Date) {
    startMs = routeStartTime.getTime();
  }

  let baseClock = null;
  if (prediction.returnToPOTime instanceof Date && !isNaN(prediction.returnToPOTime.getTime())) {
    baseClock = new Date(prediction.returnToPOTime);
  } else if (prediction.returnToPOMinutes && typeof prediction.returnToPOMinutes === 'number') {
    baseClock = new Date(startMs + prediction.returnToPOMinutes * 60 * 1000);
  } else {
    // Final fallback: streetTime + standard office time (for old data;
    // a bare-number prediction is treated as street minutes, as before).
    const basePredictedMinutes =
      typeof prediction === 'number' ? prediction : prediction.streetTime || 0;
    const officeMinutes = 45; // Standard: 30 min lunch + 15 min office
    baseClock = new Date(startMs + (basePredictedMinutes + officeMinutes) * 60 * 1000);
  }

  const lunchMinutesTotal = 30;
  const breakMinutesTotal = 20; // 2× 10-min breaks

  const completedBreakSeconds = (breakEvents || []).reduce((sum, b) => {
    if (b.kind === 'break' || b.kind === 'lunch') {
      return sum + (b.seconds || 0);
    }
    return sum;
  }, 0);
  const completedBreakMinutes = completedBreakSeconds / 60;

  const remainingBreakLunchMinutes = (lunchMinutesTotal + breakMinutesTotal) - completedBreakMinutes;

  const earliestClock = new Date(baseClock);
  const latestClock = new Date(baseClock.getTime() + Math.max(0, remainingBreakLunchMinutes) * 60 * 1000);

  return {
    baseClock,
    earliest: earliestClock,
    latest: latestClock,
    remainingBreakLunchMinutes: Math.max(0, remainingBreakLunchMinutes),
    completedBreakMinutes,
  };
}
