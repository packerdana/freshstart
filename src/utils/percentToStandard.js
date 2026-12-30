/**
 * Calculate % to Standard (USPS DOIS formula)
 *
 * USPS Standards:
 * - Letters: 18 pieces per minute
 * - Flats: 8 pieces per minute
 * - Pull-down: 70 pieces per minute
 *
 * Formula: % to Standard = (Actual Time / Standard Time) × 100
 *
 * IMPORTANT:
 * DOIS "% to standard" is based on time to CASE + WITHDRAW mail.
 * RouteWise's "office time" (722) includes other fixed tasks (stand-up, accountables, etc.).
 * If we feed total 722 minutes into this formula, % will look wildly high.
 */

const toNum = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : 0;
};

/**
 * Convert feet to pieces using USPS standards
 */
export function convertToMailPieces(lettersFeet, flatsFeet, sprsCount = 0) {
  // RouteWise inputs letters/flats in feet (can be decimals).
  // Converting feet→pieces should NOT always round up, otherwise we inflate volume and skew % to standard.
  // DOIS uses actual piece counts; closest approximation here is rounding to nearest whole piece.
  const letterPieces = Math.round((lettersFeet || 0) * 227);
  const flatPiecesFromFeet = Math.round((flatsFeet || 0) * 115);

  // Dana rule: SPRs count as a "flat piece".
  const sprPieces = Math.max(0, Math.round(toNum(sprsCount)));

  const flatPieces = flatPiecesFromFeet + sprPieces;

  return {
    letterPieces,
    flatPieces,
    sprPieces,
    totalPieces: letterPieces + flatPieces,
  };
}

/**
 * Calculate standard office time based on mail volume (USPS DOIS formula)
 */
export function calculateStandardOfficeTime(lettersFeet, flatsFeet, sprsCount = 0) {
  const { letterPieces, flatPieces, totalPieces, sprPieces } = convertToMailPieces(lettersFeet, flatsFeet, sprsCount);
  
  // USPS casing standards
  const letterMinutes = letterPieces / 18;
  const flatMinutes = flatPieces / 8;
  const pullDownMinutes = totalPieces / 70;
  
  const standardTotal = letterMinutes + flatMinutes + pullDownMinutes;
  
  return {
    letterPieces,
    flatPieces,
    sprPieces,
    totalPieces,
    letterMinutes,
    flatMinutes,
    pullDownMinutes,
    standardTotal
  };
}

/**
 * Calculate % to Standard for office performance (722)
 * 
 * @param {number} lettersFeet - Letters in feet
 * @param {number} flatsFeet - Flats in feet
 * @param {number} actualMinutes - Actual office time in minutes
 * @param {number} predictedMinutes - Predicted office time (including all tasks, not just DOIS)
 * @returns {object} Performance metrics
 */
export function calculatePercentToStandard(lettersFeet, flatsFeet, actualMinutes, sprsCount = 0, predictedMinutes = null) {
  const standard = calculateStandardOfficeTime(lettersFeet, flatsFeet, sprsCount);

  const actual = toNum(actualMinutes);

  // Use provided predicted time as standard if available; otherwise fall back to DOIS formula
  const standardIsPredicted = !!(predictedMinutes && toNum(predictedMinutes) > 0);
  let standardTotal = standard.standardTotal;
  if (standardIsPredicted) {
    standardTotal = toNum(predictedMinutes);
  }

  // Guard against divide-by-zero
  if (!standardTotal || standardTotal <= 0 || actual <= 0) {
    return null;
  }

  // % to Standard: (ACTUAL / STANDARD) × 100
  const percentToStandard = (actual / standardTotal) * 100;

  // Variance (positive = slower, negative = faster)
  const variance = actual - standardTotal;
  const variancePercent = percentToStandard - 100;

  // Interpretation
  let interpretation = 'on-standard';
  let arrow = '➡️';

  if (percentToStandard < 95) {
    interpretation = 'fast';
    arrow = '⬇️';
  } else if (percentToStandard > 105) {
    interpretation = 'slow';
    arrow = '⬆️';
  }

  const letterMinutes = Math.round(standard.letterMinutes);
  const flatMinutes = Math.round(standard.flatMinutes);
  const pullDownMinutes = Math.round(standard.pullDownMinutes);
  const standardTotalRounded = Math.round(standardTotal);

  // Fixed tasks (Dana, Dec 27, 2026): the part of the standard used
  // that is not letters, flats, or pull-down. The predicted office
  // time used as the standard carries the fixed office work from the
  // prediction formula (TIME_CONSTANTS.FIXED_OFFICE_TIME: vehicle
  // check, hot case, accountables, and the like), which does not
  // grow with the mail, so the DOIS split alone never added up to
  // the total it was compared against. Computed from the same
  // rounded figures the End of Day table prints, so the itemized
  // rows plus this one equal the printed total exactly. Only
  // meaningful when the standard used is the predicted office time;
  // on the pure DOIS fallback the three components are the whole
  // standard, so this stays null and no row renders.
  const fixedTasksMinutes = standardIsPredicted
    ? Math.max(0, standardTotalRounded - (letterMinutes + flatMinutes + pullDownMinutes))
    : null;

  return {
    // Mail volume
    letterPieces: standard.letterPieces,
    flatPieces: standard.flatPieces,
    sprPieces: standard.sprPieces,
    totalPieces: standard.totalPieces,

    // Standard times (DOIS formula for reference)
    letterMinutes,
    flatMinutes,
    pullDownMinutes,
    doisStandardTotal: Math.round(standard.standardTotal),
    fixedTasksMinutes,

    // Actual standard used (either predicted or DOIS)
    standardTotal: standardTotalRounded,

    // Actual time
    actualMinutes: Math.round(actual),

    // Performance metrics
    percentToStandard: Math.round(percentToStandard),
    variance: Math.round(variance),
    variancePercent: Math.round(variancePercent),

    // Display helpers
    interpretation,
    arrow,
    isFast: percentToStandard < 100,
    isSlow: percentToStandard > 100,
    isOnStandard: percentToStandard >= 95 && percentToStandard <= 105,
  };
}
