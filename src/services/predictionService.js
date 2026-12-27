import { TIME_CONSTANTS } from '../utils/constants';
import { USPS_STANDARDS } from '../utils/uspsConstants';
import { parseTime, addMinutes, timeDifference } from '../utils/time';
import { getDayType, canExceedStreetTimeLimit } from '../utils/holidays';
import { findSimilarDays } from './similarDayService';
import { calculatePerRouteModelPrediction, selectDecemberPool } from './perRouteModelService';
import { estimateReturnTime, predictWaypointTimesDetailed } from './waypointPredictionService';
import { officeResidualsFromHistory, computeDepartTimes, morningDeviations, officePaceFromHistory, applyOfficeBasis, splitDayProjection, MIN_OFFICE_PACE_DAYS } from '../utils/departPrediction';
import { typicalPmOfficeMinutes } from '../utils/paidCrossings';
import { withHelpAdjustedStreet } from '../utils/assistance';
import { isSidewaysDay } from '../utils/sideways';
import { isSplitDay } from '../utils/splitDay';
import { casedBoxholderPieces } from '../utils/casedBoxholder';

function getStreetTime(day) {
  if (day.streetTimeNormalized != null && day.streetTimeNormalized > 0) {
    return day.streetTimeNormalized;
  }
  if (day.streetTime != null && day.streetTime > 0) {
    return day.streetTime;
  }
  if (day.streetHours != null && day.streetHours > 0) {
    return day.streetHours * 60;
  }
  if (day.routeTime != null && day.routeTime > 0) {
    return day.routeTime;
  }
  return 0;
}

function toDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function detectDayType(date = new Date()) {
  // Use Dana's day-type rules (day-after-holiday, Saturday, Monday, normal)
  return getDayType(toDateString(date));
}

function isWithinLast30Days(date) {
  const now = new Date();
  const daysDiff = (now - date) / (1000 * 60 * 60 * 24);
  return daysDiff <= 30;
}

const MIN_VALID_STREET_MINUTES = 120; // ignore obvious bad data like 5 minutes
const MAX_VALID_STREET_MINUTES = 720; // 12 hour hard limit (normal days)
const MAX_VALID_STREET_MINUTES_PEAK = 840; // 14 hour limit for day-after-holiday or peak season
const MAX_PM_OFFICE_MINUTES = 60; // 1 hour hard limit for PM office (744)
const MAX_AM_OFFICE_MINUTES = 180; // 3 hour hard limit for AM office (722)

function filterValidHistory(history) {
  return (history || []).filter((day) => {
    const st = getStreetTime(day);
    const pm = Number(day.pmOfficeTime ?? day.pm_office_time ?? 0) || 0;
    const am = Number(day.officeTime ?? day.office_time ?? 0) || 0;
    const date = day.date;

    // Reject excluded days (marked exclude_from_averages or excludeFromAverages)
    if (day.exclude_from_averages || day.excludeFromAverages) return false;

    // Reject sideways days (utils/sideways.js): the route ran out of
    // order, so the day teaches the prediction model nothing.
    if (isSidewaysDay(day)) return false;

    // Reject split days (utils/splitDay.js): the street ran in two
    // pieces around a trip back to the office, so the street total
    // teaches the street model nothing. Office learning still counts
    // the day; that pool lives in departPrediction and does not read
    // this filter.
    if (isSplitDay(day)) return false;

    // Reject street time outliers (with exception for day-after-holiday / peak season)
    if (st < MIN_VALID_STREET_MINUTES) return false;
    
    const isExceptionalDay = canExceedStreetTimeLimit(date);
    const maxStreetTime = isExceptionalDay ? MAX_VALID_STREET_MINUTES_PEAK : MAX_VALID_STREET_MINUTES;
    if (st > maxStreetTime) return false;

    // Reject PM office outliers
    if (pm > MAX_PM_OFFICE_MINUTES) return false;

    // Reject AM office outliers
    if (am > MAX_AM_OFFICE_MINUTES) return false;

    // Reject suspicious "PM office only" days (no street time but high PM office)
    if (st === 0 && pm > 30) return false;

    return true;
  });
}

export function calculateSimplePrediction(history) {
  if (!history || history.length === 0) {
    return null;
  }

  // Same cleaning as the model (Dec 17, 2026): help days in at 1.15x,
  // excluded / blank-minutes help / sanity-gate days out. The old
  // fallback averaged help days raw, so a new tester's number sagged
  // every time they got help. Idempotent on already-adjusted copies.
  const valid = filterValidHistory(withHelpAdjustedStreet(history));
  const base = valid;
  if (!base.length) return null;
  // History is ordered date DESC (newest first). slice(0, 15) = most recent 15 days.
  // Bug fix: was slice(-15) which returned the OLDEST 15 entries.
  const recentDays = base.slice(0, 15);
  const avgStreetTime = recentDays.reduce((sum, day) => {
    const streetTime = getStreetTime(day);
    return sum + streetTime;
  }, 0) / recentDays.length;

  return {
    streetTime: Math.round(avgStreetTime),
    dayType: 'any',
    matchesUsed: recentDays.length,
    confidence: recentDays.length >= 15 ? 'good' : 'medium',
    badge: recentDays.length >= 15 ? '🍏' : '🌱',
    method: 'simple'
  };
}

function calculateVolumeWeightedPrediction(days, todayMail, dayType, routeConfig) {
  // Boxholder days require separate prediction (longer street times due to extra door-to-door delivery).
  // Only use boxholder-specific history if available; don't mix with non-boxholder days.
  // Bug fix G5: coerce both sides to boolean — Supabase may return null/string instead of true/false,
  // which would cause strict === to always fail and silently skip boxholder matching.
  const todayIsBoxholder = !!todayMail.hasBoxholder;
  const boxholderFiltered = days.filter(day => !!day.hasBoxholder === todayIsBoxholder);
  
  let daysToUse;
  if (boxholderFiltered.length >= 3) {
    // Boxholder days available: use most recent 5 if available, otherwise all 3+.
    // History is ordered date DESC, so slice(0, 5) = newest 5.
    // Bug fix: was slice(-5) which returned the OLDEST 5 entries.
    daysToUse = boxholderFiltered.length > 5 ? boxholderFiltered.slice(0, 5) : boxholderFiltered;
  } else {
    // Not enough boxholder-specific data, cannot safely predict
    return null;
  }

  const similar = findSimilarDays(daysToUse, todayMail, routeConfig, new Date(), { topN: 10, maxCandidates: 120 });

  if (!similar.topMatches.length) return null;

  // Weighted average street time from the matched days
  const byDate = new Map(daysToUse.map((d) => [d.date, d]));
  const totalWeight = similar.topMatches.reduce((s, m) => s + m.weight, 0) || 1;
  const weightedStreetTime = similar.topMatches.reduce((s, m) => {
    const day = byDate.get(m.date);
    const st = day ? getStreetTime(day) : 0;
    return s + (st * m.weight);
  }, 0) / totalWeight;

  const bestScore = similar.topMatches[0]?.matchScore || 0;

  let confidence, badge;
  if (similar.topMatches.length >= 8 && bestScore > 0.85) {
    confidence = 'high';
    badge = '';
  } else if (similar.topMatches.length >= 5 && bestScore > 0.70) {
    confidence = 'good';
    badge = '🍏';
  } else {
    confidence = 'medium';
    badge = '🌱';
  }

  return {
    streetTime: Math.round(weightedStreetTime),
    dayType,
    matchesUsed: similar.topMatches.length,
    confidence,
    badge,
    topMatch: similar.topDay,
    matchedDates: similar.topMatches,
    method: 'volume-similarity',
    boxholderMatched: boxholderFiltered.length >= 3,
  };
}

export function calculateSmartPrediction(todayMail, history, routeConfig, weatherCtx = null) {
  // TEST BUILD (per-route-model-test branch): per-route model first.
  // The prediction is fitted from THIS route's own clean history (its own
  // DPS / pieces / boxholder / day-type weights, December pool per the
  // Dec 13, 2026 rule below). When the route does not have enough clean
  // history yet, the
  // model returns null and the original similar-day logic below runs
  // unchanged.
  try {
    const modelPrediction = calculatePerRouteModelPrediction(todayMail, history, toDateString(), weatherCtx);
    if (modelPrediction) return modelPrediction;
  } catch (err) {
    console.warn('[PREDICTION] Per-route model failed, falling back to similar-day matching:', err);
  }

  const todayDayType = detectDayType();

  // Thin-route fallback, same cleaning as the model: help-adjusted
  // copies (flags cleared, so similar-day matching keeps them),
  // excluded and blank-minutes help out. Never the raw history.
  const historyToUse = filterValidHistory(withHelpAdjustedStreet(history));
  // Same December selector as the per-route model, run on this fallback's
  // own cleaned days, and carried out on the prediction so the Today
  // December line reports the pool that actually ran (Dana, Dec 18, 2026).
  const decemberPool = selectDecemberPool(historyToUse, toDateString());
  const withPool = (pred) => (pred ? { ...pred, poolInfo: decemberPool.poolInfo } : pred);

  if (!historyToUse || historyToUse.length < 3) {
    return withPool(calculateSimplePrediction(historyToUse))
      || { streetTime: 0, method: 'estimate', matchesUsed: 0, poolInfo: decemberPool.poolInfo };
  }

  // G1 Fix: For rare day types (day-after-holiday, saturday, monday) the 30-day
  // window almost never contains enough matches — post-holidays appear at most ~11/year.
  // Search ALL available history for same-type days, not just the last 30 days.
  // For normal days we still keep the 30-day recency guard to stay relevant.
  const isRareDayType = todayDayType === 'day-after-holiday'
    || todayDayType === 'saturday'
    || todayDayType === 'monday';

  // Dana's December rule (Dec 13, 2026): a route needs a minimum of
  // MIN_DECEMBER_DAYS of its own December days before December street
  // times are used for that route; at or above the minimum, all of its
  // December days are the pool. Before the minimum, a December
  // prediction falls back to previous months (non-December days).
  // December days never leak into rest-of-year predictions. This is the
  // similar-day fallback path; the per-route model above applies the
  // same rule when the route has enough clean history for the model.
  const predictionSource = decemberPool.daysUsed;

  const pickSameType = (source) => source
    .filter(day => {
      const dayType = day.dayType || detectDayType(new Date(day.date));
      return dayType === todayDayType;
    })
    .filter(day => isRareDayType ? true : isWithinLast30Days(new Date(day.date)));

  let similarDayTypes = pickSameType(predictionSource);

  if (similarDayTypes.length < 2) {
    // Not enough same-type history — fall back to recent days of any type.
    // History is ordered date DESC; slice(0,15) = most recent 15.
    // Bug fix: was slice(-15) which returned the OLDEST 15 entries.
    const recentDays = predictionSource
      .filter(day => isWithinLast30Days(new Date(day.date)))
      .slice(0, 15);

    if (recentDays.length < 3) {
      return withPool(calculateSimplePrediction(predictionSource));
    }

    const weighted = calculateVolumeWeightedPrediction(recentDays, todayMail, todayDayType, routeConfig);
    // If boxholder filtering returned null (insufficient boxholder data), fall back to simple
    return withPool(weighted || calculateSimplePrediction(recentDays));
  }

  const weighted = calculateVolumeWeightedPrediction(similarDayTypes, todayMail, todayDayType, routeConfig);
  // If boxholder filtering returned null (insufficient boxholder data), fall back to simple
  return withPool(weighted || calculateSimplePrediction(similarDayTypes));
}

export async function calculateFullDayPrediction(todayMail, routeConfig, history, waypoints = null, routeId = null, waypointPauseMinutes = 0, breakStatus = null, weatherCtx = null, options = {}) {
  let streetPrediction = calculateSmartPrediction(todayMail, history, routeConfig, weatherCtx);
  let totalStreetTime;

  // Dana requirement: keep a stable default street-time until we have at least 3 days of CLEAN history.
  // "Clean" = passes filterValidHistory() (valid, non-excluded, sane values).
  const cleanHistoryCount = (filterValidHistory(history) || []).length;
  const useHistoricalPrediction = cleanHistoryCount >= 3 && streetPrediction && streetPrediction.streetTime > 30;

  if (!useHistoricalPrediction) {
    let estimatedStreetTime;
    let confidence;
    let badge;
    let method;

    if (routeConfig?.evaluatedStreetTime) {
      estimatedStreetTime = routeConfig.evaluatedStreetTime * 60;
      confidence = 'evaluation';
      badge = '📋';
      method = 'evaluation';
    } else if (routeConfig?.manualStreetTime) {
      estimatedStreetTime = routeConfig.manualStreetTime;
      confidence = 'manual';
      badge = '✋';
      method = 'manual';
    } else {
      // Default street-time estimate when we have no usable history (or not enough clean history)
      // and no route-specific defaults.
      // 7.5 hours = 450 minutes
      estimatedStreetTime = 450;
      confidence = 'estimate';
      badge = '📊';
      method = 'estimate';
    }

    totalStreetTime = estimatedStreetTime;
    streetPrediction = {
      streetTime: estimatedStreetTime,
      confidence: confidence,
      badge: badge,
      method: method,
      matchesUsed: 0,
      // Keep the December pool the history path saw, so Today can say
      // honestly that history is not being used yet (Dec 18, 2026).
      poolInfo: streetPrediction?.poolInfo || null,
    };
  } else {
    totalStreetTime = streetPrediction.streetTime;
  }

  const effectiveFlatsFeet = Math.max(0, Number(todayMail.flats || 0) - Number(todayMail.curtailedFlats || 0));
  const effectiveLettersFeet = Math.max(0, Number(todayMail.letters || 0) - Number(todayMail.curtailedLetters || 0));

  let flatsInPieces = effectiveFlatsFeet * TIME_CONSTANTS.FLATS_PER_FOOT;
  let lettersInPieces = effectiveLettersFeet * TIME_CONSTANTS.LETTERS_PER_FOOT;

  // Cased boxholder credit: if the carrier cased an EDDM/boxholder, it
  // counts as pieces merged into the letters/flats piece totals so the
  // Office Time Breakdown reflects it. The piece count comes from
  // casedBoxholderPieces (utils/casedBoxholder.js): one piece per stop
  // when the route has total stops on file, or an estimate from the
  // carrier's footage count when it does not.
  const stops = Math.max(0, Math.round(Number(todayMail.routeStops || 0) || 0));
  const boxholderCredit = casedBoxholderPieces({
    casedBoxholder: todayMail.casedBoxholder,
    casedBoxholderType: todayMail.casedBoxholderType,
    routeStops: stops,
    casedBoxholderFeet: todayMail.casedBoxholderFeet,
    flatsPerFoot: TIME_CONSTANTS.FLATS_PER_FOOT,
    lettersPerFoot: TIME_CONSTANTS.LETTERS_PER_FOOT,
  });
  flatsInPieces += boxholderCredit.flatsPieces;
  lettersInPieces += boxholderCredit.lettersPieces;

  const flatsCaseTime = flatsInPieces / TIME_CONSTANTS.FLATS_CASE_RATE;
  const lettersCaseTime = lettersInPieces / TIME_CONSTANTS.LETTERS_CASE_RATE;
  const sprsCaseTime = (todayMail.sprs || 0) / TIME_CONSTANTS.FLATS_CASE_RATE;

  const totalCasedPieces = flatsInPieces + lettersInPieces + (todayMail.sprs || 0);
  const pullDownTime = totalCasedPieces / USPS_STANDARDS.PULLDOWN_RATE;

  const caseTime = flatsCaseTime + lettersCaseTime + sprsCaseTime;

  const fixedOfficeTime = TIME_CONSTANTS.FIXED_OFFICE_TIME;
  const safetyTalk = todayMail.safetyTalk || 0;

  // FIXED: Boxholder does NOT add to office time - it affects street time through historical matching
  const formulaOfficeTime = fixedOfficeTime + caseTime + pullDownTime + safetyTalk;

  // Office-time basis (board decision, Dec 23, 2026): the carrier
  // picks 'standard' (the 18-and-8 formula above, what the app has
  // always run) or 'ownAverage' (the formula scaled by their own
  // pace factor from this route's usable history). The average only
  // takes over at MIN_OFFICE_PACE_DAYS usable days; below that the
  // standard runs and officeBasis.learning says so. Everything
  // downstream (leave, depart, clock-out, deviations) uses the
  // APPLIED office time, the number the carrier actually saw.
  // officeTimeFormula keeps the raw formula for the history record:
  // stored predicted_office_time must stay the formula value or the
  // residuals and the pace factor would chase their own tail.
  const officeBasisPref = options?.officeTimeBasis === 'ownAverage' ? 'ownAverage' : 'standard';
  const officePace = officePaceFromHistory(history);
  const officeApplied = applyOfficeBasis(formulaOfficeTime, officeBasisPref, officePace);
  const totalOfficeTime = officeApplied.minutes;
  const officeBasis = {
    preference: officeBasisPref,
    used: officeApplied.basisUsed,
    learning: officeApplied.learning,
    factor: officePace.factor,
    daysUsed: officePace.daysUsed,
    minDays: MIN_OFFICE_PACE_DAYS,
    standardMinutes: formulaOfficeTime,
    ownAverageMinutes: officePace.ready && officePace.factor > 0 ? formulaOfficeTime * officePace.factor : null,
  };

  // FIXED (Feb 25, 2026): Use actual measured load truck time from timer if available
  // Otherwise, fall back to formula estimate
  // Dec 14, 2026: between actual and formula, prefer the history-based
  // estimate when the caller supplies one (breakStatus.estimatedLoadMinutes,
  // from smart-load-monitor's load pool — December loads draw on December
  // loading history only). loadTruckTimeSource tells the UI whether the
  // load number it shows is the recorded load or an estimate.
  let loadTruckTime;
  let loadTruckTimeSource;
  if (breakStatus && breakStatus.loadTruckTime > 0) {
    // Convert seconds to minutes
    loadTruckTime = Math.round(breakStatus.loadTruckTime / 60);
    loadTruckTimeSource = 'actual';
  } else if (breakStatus && breakStatus.estimatedLoadMinutes > 0) {
    // History-based estimate for today's package count
    loadTruckTime = Math.round(breakStatus.estimatedLoadMinutes);
    loadTruckTimeSource = 'estimate';
  } else {
    // Formula fallback: estimate based on package count
    loadTruckTime = ((todayMail.parcels || 0) + (todayMail.sprs || 0)) * USPS_STANDARDS.LOAD_TRUCK_TIME;
    loadTruckTimeSource = 'estimate';
  }

  const breakdown = {
    dps: {
      pieces: todayMail.dps || 0,
      excluded: false,
    },
    flats: {
      feet: effectiveFlatsFeet,
      pieces: Math.round(flatsInPieces),
      time: flatsCaseTime,
    },
    letters: {
      feet: effectiveLettersFeet,
      pieces: Math.round(lettersInPieces),
      time: lettersCaseTime,
    },
    sprs: {
      pieces: todayMail.sprs || 0,
      time: sprsCaseTime,
    },
    casedMail: {
      totalPieces: Math.round(totalCasedPieces),
      pullDownTime: pullDownTime,
    },
    parcels: {
      count: todayMail.parcels || 0,
      loadTime: loadTruckTime,
      excluded: false,
    },
  };

  const startTime = parseTime(routeConfig.startTime);

  // Split day (Dana, Dec 24, 2026): when Back to Office split the
  // day, the carrier ran a street segment in the middle of the
  // office morning, so start + office estimate is stale — Dana's
  // leave time sat at the morning guess (8:15) after he had
  // already carted back out well past it. The caller passes the
  // day's real shape in options.splitDay; the projection re-anchors
  // office-done at the back-in time plus the office minutes still
  // owed, which shifts leave, depart, and clock-out later by the
  // street segment, exactly once. No split info (every normal day)
  // leaves the morning projection untouched.
  const splitProjection = splitDayProjection({
    startTime,
    totalOfficeMinutes: totalOfficeTime,
    backToOfficeTime: options?.splitDay?.backToOfficeTime || null,
    morningOfficeMinutes: options?.splitDay?.morningOfficeMinutes || 0,
    middayOfficeMinutes: options?.splitDay?.middayOfficeMinutes || 0,
  });
  const leaveOfficeTime = splitProjection
    ? splitProjection.officeDoneTime
    : addMinutes(startTime, totalOfficeTime);

  // Safe morning number (TEST BUILD, Dec 16, 2026): when the per-route
  // model supplied a safe (late-biased) street time, the headline
  // clock-out — the number the carrier gives the supervisor — is built
  // from it. The honest point estimate stays available as
  // pointClockOutTime for the smaller secondary display. Waypoint live
  // updates below are unchanged and still override the headline as the
  // day actually unfolds.
  const headlineStreetTime =
    streetPrediction?.safeEstimate?.applied && Number.isFinite(streetPrediction?.safeStreetTime)
      ? streetPrediction.safeStreetTime
      : totalStreetTime;

  // Projected depart is the headline morning time (Dana, Dec 17,
  // 2026; line added Dec 14). leaveOfficeTime is when the 722 office
  // work is done, but the actual last move to the street comes after
  // the load block — move to 721, load the truck, come back to finish
  // office work, then leave for good. The Dec 17 analysis: Dana beats
  // the office formula by ~12 min on an average day, yet December
  // departure ran ~28 min later than the leave time said, because
  // load (~35 min in December) was missing from it. So depart =
  // office done + load, load included exactly once, and the headline
  // is the SAFE depart: point + the P80 of (office residual + load
  // residual), same late-biased philosophy as the safe clock-out.
  // Method, fallbacks and tests: utils/departPrediction.
  const { pointDepartTime, safeDepartTime, safeDepart } = computeDepartTimes({
    officeDoneTime: leaveOfficeTime,
    loadMinutes: loadTruckTime,
    officeResiduals: officeResidualsFromHistory(history),
    loadResiduals: breakStatus?.loadResiduals || [],
    loadKnown: loadTruckTimeSource === 'actual',
  });
  // Existing consumers read projectedDepartTime; it is now the safe
  // headline. The point estimate stays available, smaller.
  const projectedDepartTime = safeDepartTime;

  // Clock out = leave + street time. The full load is deliberately
  // NOT added: historical street time already includes a typical
  // load, so adding it would double-count. What street history has
  // NOT seen is today running longer than typical — Dec 17, 2026 the
  // actual load was 45.1 min against a ~38 min December-pool fit, and
  // the morning clock-out never moved for it. So once actuals are
  // recorded, clock-out moves by the DEVIATIONS only: (actual load -
  // estimated load) + (actual 722 - formula 722). Typical morning =
  // zero change. The estimated load must be the history estimate, not
  // the 0.4-min/piece formula (which runs ~20 min over a December
  // fit and would invent a negative deviation), so the deviation is
  // only taken when the caller supplied a history estimate.
  const rawDeviations = morningDeviations({
    actualLoadMinutes: loadTruckTimeSource === 'actual' ? loadTruckTime : 0,
    estimatedLoadMinutes: breakStatus?.estimatedLoadMinutes || 0,
    actualOfficeMinutes: breakStatus?.actualOfficeMinutes || 0,
    predictedOfficeMinutes: totalOfficeTime,
  });

  // Split day: the office deviation must NOT ride on top of the
  // re-anchored office-done. That anchor already contains the
  // morning actual (remaining = estimate - morning actual), so
  // applying (morning actual - estimate) again would subtract the
  // morning's early finish twice — and on a split day the "early
  // finish" was never saved time anyway, it was spent on the
  // street run and the casing still owed mid-day. The load
  // deviation still applies; it is a different part of the day.
  // With the office term zeroed, clock-out below (office-done +
  // street estimate + deviations) shifts by exactly the street
  // segment: the street estimate added after the new anchor is
  // the remaining street work, the mail run, and the segment
  // enters exactly once, through the anchor.
  const deviations = splitProjection
    ? {
        ...rawDeviations,
        officeDeviationMinutes: 0,
        totalDeviationMinutes: rawDeviations.loadDeviationMinutes,
      }
    : rawDeviations;

  let clockOutTime = addMinutes(leaveOfficeTime, headlineStreetTime + deviations.totalDeviationMinutes);
  let pointClockOutTime = addMinutes(leaveOfficeTime, totalStreetTime + deviations.totalDeviationMinutes);

  // Estimate PM office (744) from history: the point estimate is
  // the route MEDIAN of the recent plausible samples (prediction
  // study recommendation 3, Dec 27, 2026: the median's median
  // absolute error was 2.0 minutes against 5.5 for the P85 figure,
  // which overpredicts a typical day by about 4 to 5), and samples
  // over the app's 60-minute 744 validity limit are left out, so
  // "helping others" outliers and timer accidents reach neither
  // figure. P85 is still computed, but only as the safe headline's
  // cushion (the add at the end of this function).
  // FIXED Dec 17, 2026: this used to be skipped entirely when
  // breakStatus.allBreaksDone — which TodayScreen set true after ANY
  // break was taken and finished — so taking a 10-minute break made
  // PM office vanish from clock-out. 744 is work waiting back at the
  // office; breaks on the street do not make it go away. The old
  // 60-minute-gap worry behind that gate is handled by the sample
  // limit here, not by dropping 744.
  const pmOffice = typicalPmOfficeMinutes(history);
  const pmOfficeAvg = pmOffice.avg;
  const pmOfficeMedian = pmOffice.median;
  const pmOfficeP85 = pmOffice.p85;
  const pmOfficeUsed = pmOffice.used;

  let waypointEnhanced = false;
  let returnTimeEstimate = null;
  let waypointInfo = null;

  if (waypoints && waypoints.length > 0 && routeId) {
    const similarDates = streetPrediction?.matchedDates?.map((m) => m.date) || null;
    // Anchor (fixed Dec 17, 2026): historical waypoint segment
    // durations are measured from waypoint #0, the ACTUAL physical
    // departure (waypointHistoryService groupDeliveriesByDate starts
    // at the seq-0 "Leave Post Office" delivery_time), and the
    // Waypoints screen anchors the same way. This path used to anchor
    // those segments at leaveOfficeTime — 722 done, load missing — so
    // a December morning chain started a whole load (~35 min) early.
    // That, plus the override below, is how the morning headline
    // could say ~5:00 PM while the live waypoint screen said ~5:30.
    // Anchor at the point depart (the middle estimate; the safe
    // margin belongs to the headline, not to segment chaining).
    // Once waypoints are completed their actual times take over the
    // chain, so the anchor only matters before departure.
    // Similar-volume segments + live pace (Dana, Dec 17, 2026): the
    // chain's segments come from this route's own closest days by
    // volume, matched with this route's fitted weights (the model's
    // when it ran), and the rest of the route stretches or eases with
    // today's actual pace. The morning headline above is unchanged —
    // the chain still only takes over once a waypoint is completed,
    // it just no longer jumps to average-day segments when it does.
    const { predictions, info } = await predictWaypointTimesDetailed(
      waypoints, pointDepartTime, routeId, waypointPauseMinutes, similarDates,
      {
        todayMail,
        history,
        targetDateStr: toDateString(),
        breakEvents: breakStatus?.breakEvents || [],
        weights: streetPrediction?.modelWeights || null,
      }
    );
    waypointInfo = info;
    returnTimeEstimate = estimateReturnTime(waypoints, predictions, pointDepartTime);

    if (returnTimeEstimate && returnTimeEstimate.predictedReturnTime) {
      const hasCompletedWaypoints = waypoints.some(wp => wp.status === 'completed');

      // DEFENSIVE FIX: Validate waypoint prediction before using it
      // NOTE: predictedReturnTime is a "return to office" estimate (not ET). We'll add PM office later.
      const waypointReturn = returnTimeEstimate.predictedReturnTime;
      const timeBasedClockOut = clockOutTime;

      const isBeforeLeave = waypointReturn < pointDepartTime;
      const isSuspiciouslyEarly = (timeBasedClockOut - waypointReturn) > (120 * 60 * 1000); // 2 hours in ms

      if (isBeforeLeave || isSuspiciouslyEarly) {
        console.warn('[PREDICTION] Rejecting waypoint prediction - unreasonable time:', {
          waypointPrediction: waypointReturn.toLocaleTimeString(),
          timeBasedPrediction: timeBasedClockOut.toLocaleTimeString(),
          leaveTime: leaveOfficeTime.toLocaleTimeString(),
          isBeforeLeave,
          isSuspiciouslyEarly
        });
      } else if (hasCompletedWaypoints) {
        // Live actuals win once the day is actually unfolding — and
        // only then (Dec 17, 2026). This used to also override on
        // `confidence !== 'low'`, which is true on any route with a
        // few weeks of waypoint history, so the MORNING headline was
        // silently the waypoint chain: last-30-days average segments,
        // no volume adjustment, no December pool, no weather, no safe
        // margin, anchored before the load. The per-route safe model
        // above is the morning number; the chain takes over from the
        // first completed waypoint, when it is anchored to reality.
        // No deviation adjustment on top: actual waypoint times
        // already contain today's load and office morning.
        clockOutTime = waypointReturn;
        waypointEnhanced = true;
      }
    }
  }

  // Add PM office time (744) at the end, split by estimate kind
  // (recommendation 3): the point clock-out gets the median, the
  // expected 744. The safe headline gets the P85 figure instead,
  // as its labeled cushion, so the supervisor number cannot move
  // earlier through this change: before, both numbers carried
  // min(avg, P85), and P85 is never below that.
  if (pmOfficeUsed > 0) {
    pointClockOutTime = addMinutes(pointClockOutTime, pmOfficeUsed);
  }
  if (pmOfficeP85 > 0) {
    clockOutTime = addMinutes(clockOutTime, pmOfficeP85);
  }

  const tourLengthMinutes = routeConfig.tourLength * 60;
  const endTour = addMinutes(startTime, tourLengthMinutes);
  const overtime = timeDifference(endTour, clockOutTime);

  return {
    officeTime: totalOfficeTime,
    officeTimeFormula: formulaOfficeTime,
    officeBasis,
    streetTime: totalStreetTime,
    headlineStreetTime,
    pointClockOutTime,
    loadTruckTime: loadTruckTime,
    loadTruckTimeSource: loadTruckTimeSource,
    projectedDepartTime: projectedDepartTime,
    pointDepartTime,
    safeDepartTime,
    safeDepart,
    morningDeviations: deviations,
    splitDayProjection: splitProjection
      ? {
          remainingOfficeMinutes: splitProjection.remainingOfficeMinutes,
          shiftMinutes: splitProjection.shiftMinutes,
        }
      : null,
    estimatedLoadMinutes: breakStatus?.estimatedLoadMinutes || null,
    estimatedLoadPool: breakStatus?.estimatedLoadPool || null,
    leaveOfficeTime,
    clockOutTime,
    overtime,
    pmOfficeTime: pmOfficeUsed,
    pmOfficeTimeMedian: pmOfficeMedian,
    pmOfficeTimeAvg: pmOfficeAvg,
    pmOfficeTimeP85: pmOfficeP85,
    prediction: streetPrediction,
    breakdown,
    components: {
      fixedOfficeTime,
      caseTime,
      pullDownTime,
      safetyTalk,
    },
    waypointEnhanced,
    returnTimeEstimate,
    waypointInfo,
  };
}
