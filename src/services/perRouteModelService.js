import { getDayType, isDecemberDate } from '../utils/holidays';

/**
 * perRouteModelService — TEST BUILD (branch: per-route-model-test)
 *
 * Per-route street-time prediction engine (Dana's spec, Dec 12, 2026):
 * every route has its own personality, so the prediction for a route is
 * fitted from THAT route's own clean history — its own day-type pattern,
 * its own DPS weight, its own parcel/SPR (pieces) weight, and its own
 * boxholder cost — instead of one formula or one similar-day average
 * for everybody.
 *
 * How it works:
 *  1. Clean the route's history the same way the Dec 12, 2026 analysis did:
 *     drop days flagged exclude_from_averages, drop days with
 *     assistance_minutes > 0 (help days poison every average — each minute
 *     of help removes ~1.1 minutes of recorded street time), and drop
 *     broken rows (street time under the app's 120-minute validity floor).
 *  2. Fit an ordinary-least-squares model on the clean days:
 *       street ~ day type (normal / Monday / Saturday / day-after-holiday)
 *              + DPS + (parcels + SPRs combined) + boxholder
 *     Letters and flats get NO street weight: on every route with enough
 *     data they showed no street-time effect (they are office time).
 *     The parcels/SPRs combined term is used for the prediction because
 *     the split comes from one scan count and is unstable route to route;
 *     a separate split fit is still computed for the breakdown display.
 *  3. Shrinkage toward the pooled all-routes weights: a route's own slopes
 *     are blended with the pooled weights by w = n / (n + ROUTE_SHRINKAGE_K),
 *     so a thin route borrows the pooled pattern and a deep route stands
 *     on its own numbers. No invented weights.
 *  4. December pool rule (Dana, Dec 13, 2026): a route needs a minimum
 *     of 4 of its OWN December days before December street times are
 *     used for that route. Once it has 4 or more, ALL of its December
 *     days are used (more days = better average) and nothing else: the
 *     pool is that route's own days only, never routes combined, and
 *     no blending against full history. Before 4 December days, a
 *     December prediction falls back to the route's previous-months
 *     (non-December) days. December days likewise never leak into a
 *     rest-of-year prediction.
 *  5. The prediction is expressed against the route's own averages:
 *       prediction = route average street time
 *                  + day-type adjustment
 *                  + DPS weight x (today's DPS - route's average DPS)
 *                  + pieces weight x (today's pieces - route's average)
 *                  + boxholder adjustment
 *     and every line is returned in `modelBreakdown` so the carrier can
 *     see (and show) exactly where the number came from.
 */

// Pooled all-routes fallback weights. Source: Dec 12, 2026 analysis of the
// route_history table (780 rows, 664 clean), pooled regression with route
// fixed effects. These are FALLBACKS for shrinkage only — wherever a route
// has enough of its own history, its own fitted weights take over.
export const POOLED_WEIGHTS = {
  dpsPer100: 2.53, // minutes per 100 DPS pieces
  piecesPerPiece: 0.17, // minutes per parcel-or-SPR piece (combined term)
  parcelsPer: 0.115, // split view (unstable — display only)
  sprsPer: 0.24, // split view (unstable — display only)
  boxholderMin: 31.5, // minutes added on a boxholder day
  mondayMin: 24.9,
  saturdayMin: -2.0,
  dayAfterHolidayMin: 42.9,
};

// December pool rule (Dana, Dec 13, 2026): minimum of this route's own
// December days before December street times are used for the route.
// At or above the minimum, all of the route's December days are used.
export const MIN_DECEMBER_DAYS = 4;

// Route-vs-pooled weight blending: route weight = n / (n + ROUTE_SHRINKAGE_K).
export const ROUTE_SHRINKAGE_K = 30;

// Minimum clean days before the per-route model is used at all. Below this
// the caller falls back to the existing similar-day prediction.
export const MIN_DAYS_FOR_MODEL = 15;

// Street-time validity floor — matches filterValidHistory() in
// predictionService.js and the broken-row rule from the Dec 12 analysis
// (a "day" logged with street time under 120 minutes is a partial/broken
// entry, not a real route day).
const MIN_VALID_STREET_MINUTES = 120;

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

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Clean a route's history for model fitting — the Dec 12, 2026 analysis
 * rules. Returns normalized day objects.
 */
export function cleanHistoryForModel(history) {
  return (history || [])
    .filter((day) => {
      if (!day || !day.date) return false;
      if (day.excludeFromAverages || day.exclude_from_averages) return false;
      // Help days out: assistance records a shorter street time for the
      // carrier, not a faster route.
      if (num(day.assistanceMinutes ?? day.assistance_minutes) > 0) return false;
      const st = getStreetTime(day);
      if (!(st >= MIN_VALID_STREET_MINUTES)) return false;
      return true;
    })
    .map((day) => {
      const parcels = num(day.parcels);
      const sprs = num(day.sprs ?? day.spurs);
      return {
        date: day.date,
        dayType: day.dayType || getDayType(day.date),
        isDecember: isDecemberDate(day.date),
        streetTime: getStreetTime(day),
        dps: num(day.dps),
        parcels,
        sprs,
        pieces: parcels + sprs,
        hasBoxholder: !!day.hasBoxholder,
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ── Small OLS solver (normal equations + Gaussian elimination) ─────────────

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null; // singular
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]];
    const div = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function ols(rows, columns) {
  // rows: array of day objects; columns: array of functions day -> number.
  // Returns coefficient array aligned with columns, or null if not solvable.
  const k = columns.length;
  if (rows.length < k + 2) return null;
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (const day of rows) {
    const x = columns.map((f) => f(day));
    for (let i = 0; i < k; i++) {
      b[i] += x[i] * day.streetTime;
      for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j];
    }
  }
  return solveLinearSystem(A, b);
}

const DAY_TYPES = ['normal', 'monday', 'saturday', 'day-after-holiday'];

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

/**
 * Fit the per-route model on a set of clean days (one route, one pool or
 * all days). Returns null when there is nothing usable to fit.
 */
export function fitRouteModel(days) {
  if (!days || days.length === 0) return null;

  const n = days.length;
  const averages = {
    streetTime: mean(days.map((d) => d.streetTime)),
    dps: mean(days.map((d) => d.dps)),
    pieces: mean(days.map((d) => d.pieces)),
    parcels: mean(days.map((d) => d.parcels)),
    sprs: mean(days.map((d) => d.sprs)),
    boxholderShare: mean(days.map((d) => (d.hasBoxholder ? 1 : 0))),
    dayTypeShare: Object.fromEntries(
      DAY_TYPES.map((t) => [t, mean(days.map((d) => (d.dayType === t ? 1 : 0)))])
    ),
  };

  // Full model: intercept + DPS/100 + pieces + boxholder + day-type dummies
  // (normal is the baseline). Columns with no variance are dropped first so
  // small pools can still fit a simpler model.
  const hasVariance = (f) => {
    const first = f(days[0]);
    return days.some((d) => f(d) !== first);
  };
  const terms = [
    { key: 'dpsPer100', f: (d) => d.dps / 100 },
    { key: 'piecesPerPiece', f: (d) => d.pieces },
    { key: 'boxholderMin', f: (d) => (d.hasBoxholder ? 1 : 0) },
    { key: 'mondayMin', f: (d) => (d.dayType === 'monday' ? 1 : 0) },
    { key: 'saturdayMin', f: (d) => (d.dayType === 'saturday' ? 1 : 0) },
    { key: 'dayAfterHolidayMin', f: (d) => (d.dayType === 'day-after-holiday' ? 1 : 0) },
  ].filter((t) => hasVariance(t.f));

  let coef = null;
  const full = ols(days, [( ) => 1, ...terms.map((t) => t.f)]);
  if (full) {
    coef = { intercept: full[0] };
    terms.forEach((t, i) => { coef[t.key] = full[i + 1]; });
  }

  // Split fit (parcels and SPRs separately) — display only, and only when
  // the pool is deep enough for the split to mean anything.
  let splitCoef = null;
  if (n >= 40) {
    const splitTerms = [
      { key: 'parcelsPer', f: (d) => d.parcels },
      { key: 'sprsPer', f: (d) => d.sprs },
    ].filter((t) => hasVariance(t.f));
    if (splitTerms.length === 2) {
      const split = ols(days, [( ) => 1, (d) => d.dps / 100, ...splitTerms.map((t) => t.f)]);
      if (split) {
        splitCoef = { parcelsPer: split[2], sprsPer: split[3] };
      }
    }
  }

  // Shrinkage: blend fitted slopes toward the pooled weights by sample size.
  const w = n / (n + ROUTE_SHRINKAGE_K);
  const blend = (fitted, pooled) =>
    fitted == null || !Number.isFinite(fitted) ? pooled : w * fitted + (1 - w) * pooled;

  const weights = {
    dpsPer100: blend(coef?.dpsPer100, POOLED_WEIGHTS.dpsPer100),
    piecesPerPiece: blend(coef?.piecesPerPiece, POOLED_WEIGHTS.piecesPerPiece),
    boxholderMin: blend(coef?.boxholderMin, POOLED_WEIGHTS.boxholderMin),
    mondayMin: blend(coef?.mondayMin, POOLED_WEIGHTS.mondayMin),
    saturdayMin: blend(coef?.saturdayMin, POOLED_WEIGHTS.saturdayMin),
    dayAfterHolidayMin: blend(coef?.dayAfterHolidayMin, POOLED_WEIGHTS.dayAfterHolidayMin),
    parcelsPer: splitCoef ? blend(splitCoef.parcelsPer, POOLED_WEIGHTS.parcelsPer) : null,
    sprsPer: splitCoef ? blend(splitCoef.sprsPer, POOLED_WEIGHTS.sprsPer) : null,
  };

  return { n, averages, weights, routeWeight: w };
}

function dayTypeEffect(weights, dayType) {
  if (dayType === 'monday') return weights.mondayMin;
  if (dayType === 'saturday') return weights.saturdayMin;
  if (dayType === 'day-after-holiday') return weights.dayAfterHolidayMin;
  return 0;
}

/**
 * Predict from one fitted model, expressed against the fit's own averages.
 * Returns { streetTime, lines } where lines are the breakdown entries.
 */
function predictFromFit(fit, todayMail, dayType) {
  const { averages, weights } = fit;

  // Day-type adjustment relative to the average day-type mix in the fit,
  // so the lines sum exactly to the prediction.
  const avgTypeEffect = DAY_TYPES.reduce(
    (s, t) => s + (averages.dayTypeShare[t] || 0) * dayTypeEffect(weights, t),
    0
  );
  const dayTypeAdj = dayTypeEffect(weights, dayType) - avgTypeEffect;

  const dpsAdjustment = weights.dpsPer100 * ((num(todayMail.dps) - averages.dps) / 100);

  const todayParcels = num(todayMail.parcels);
  const todaySprs = num(todayMail.sprs ?? todayMail.spurs);
  const todayPieces = todayParcels + todaySprs;
  const piecesAdjustment = weights.piecesPerPiece * (todayPieces - averages.pieces);

  const boxholderAdjustment = weights.boxholderMin *
    ((todayMail.hasBoxholder ? 1 : 0) - averages.boxholderShare);

  const streetTime = averages.streetTime + dayTypeAdj + dpsAdjustment +
    piecesAdjustment + boxholderAdjustment;

  const lines = [
    { key: 'base', label: 'Route average street time', minutes: averages.streetTime },
    { key: 'dayType', label: `Day type (${dayType})`, minutes: dayTypeAdj },
    {
      key: 'dps',
      label: `DPS (${num(todayMail.dps)} vs avg ${Math.round(averages.dps)})`,
      minutes: dpsAdjustment,
    },
    {
      key: 'pieces',
      label: `Parcels + SPRs (${todayPieces} vs avg ${Math.round(averages.pieces)})`,
      minutes: piecesAdjustment,
    },
    {
      key: 'boxholder',
      label: todayMail.hasBoxholder ? 'Boxholder day' : 'Boxholder (none today)',
      minutes: boxholderAdjustment,
    },
  ];

  // Split view of the pieces line (display only — the combined term above
  // is what the total uses, because the split is unstable route to route).
  let splitDetail = null;
  if (weights.parcelsPer != null && weights.sprsPer != null) {
    splitDetail = [
      {
        key: 'parcels',
        label: `  of which parcels (${todayParcels} vs avg ${Math.round(averages.parcels)})`,
        minutes: weights.parcelsPer * (todayParcels - averages.parcels),
      },
      {
        key: 'sprs',
        label: `  of which SPRs (${todaySprs} vs avg ${Math.round(averages.sprs)})`,
        minutes: weights.sprsPer * (todaySprs - averages.sprs),
      },
    ];
  }

  return { streetTime, lines, splitDetail };
}

function stdDev(values, avg) {
  if (values.length < 2) return 0;
  const v = values.reduce((s, x) => s + (x - avg) * (x - avg), 0) / values.length;
  return Math.sqrt(v);
}

const fmtMin = (mins) => {
  const r = Math.round(mins);
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)} min`;
};

/**
 * Plain-language impact summary for the Stats page (test build): what
 * actually moves street time on THIS route, computed from the route's own
 * fitted weights and averages. Returns { insufficient: true, cleanDays }
 * when the route does not have enough clean history yet.
 */
export function getRouteImpactSummary(history) {
  const clean = cleanHistoryForModel(history);
  if (clean.length < MIN_DAYS_FOR_MODEL) {
    return { insufficient: true, cleanDays: clean.length, daysNeeded: MIN_DAYS_FOR_MODEL };
  }
  const fit = fitRouteModel(clean);
  if (!fit) return { insufficient: true, cleanDays: clean.length, daysNeeded: MIN_DAYS_FOR_MODEL };
  const { averages, weights } = fit;

  const lines = [];
  const dpsMin = weights.dpsPer100 * 5; // per +500 pieces
  if (dpsMin >= 2) {
    lines.push({ key: 'dps', text: `Heavy DPS: +500 pieces ≈ ${fmtMin(dpsMin)} on this route` });
  }
  const piecesMin = weights.piecesPerPiece * 50; // per +50 pieces
  if (piecesMin >= 2) {
    lines.push({ key: 'pieces', text: `Parcels & SPRs: +50 pieces ≈ ${fmtMin(piecesMin)}` });
  }
  if (weights.boxholderMin >= 2) {
    lines.push({ key: 'boxholder', text: `Boxholder day: ${fmtMin(weights.boxholderMin)} on this route` });
  }
  if (Math.abs(weights.mondayMin) >= 3) {
    lines.push({ key: 'monday', text: `Mondays: ${fmtMin(weights.mondayMin)} vs a normal day` });
  }
  if (Math.abs(weights.saturdayMin) >= 3) {
    lines.push({ key: 'saturday', text: `Saturdays: ${fmtMin(weights.saturdayMin)} vs a normal day` });
  }
  if (weights.dayAfterHolidayMin >= 5) {
    lines.push({ key: 'dayAfterHoliday', text: `Day after a holiday: ${fmtMin(weights.dayAfterHolidayMin)} vs a normal day` });
  }

  // Biggest driver = the input whose typical day-to-day swing (its standard
  // deviation across this route's own days) moves street time the most.
  const swings = [
    { key: 'dps', label: 'DPS', minutes: Math.abs(weights.dpsPer100 / 100) * stdDev(clean.map((d) => d.dps), averages.dps) },
    { key: 'pieces', label: 'Parcels & SPRs', minutes: Math.abs(weights.piecesPerPiece) * stdDev(clean.map((d) => d.pieces), averages.pieces) },
    { key: 'boxholder', label: 'Boxholder days', minutes: Math.abs(weights.boxholderMin) * stdDev(clean.map((d) => (d.hasBoxholder ? 1 : 0)), averages.boxholderShare) },
    { key: 'monday', label: 'Mondays', minutes: Math.abs(weights.mondayMin) * stdDev(clean.map((d) => (d.dayType === 'monday' ? 1 : 0)), averages.dayTypeShare.monday) },
  ].sort((a, b) => b.minutes - a.minutes);

  return {
    insufficient: false,
    cleanDays: clean.length,
    biggestDriver: swings[0],
    swings,
    lines,
    averages: {
      dps: Math.round(averages.dps),
      parcels: Math.round(averages.parcels),
      sprs: Math.round(averages.sprs),
      streetTime: Math.round(averages.streetTime),
    },
    weights,
  };
}

/**
 * Per-route model prediction.
 *
 * @param {object} todayMail  Today's volumes ({ dps, parcels, sprs, hasBoxholder, ... })
 * @param {Array}  history    The selected route's history (app camelCase rows)
 * @param {string} targetDateStr  YYYY-MM-DD of the day being predicted
 * @returns prediction object compatible with predictionService, or null when
 *          there is not enough clean history (caller falls back).
 */
export function calculatePerRouteModelPrediction(todayMail, history, targetDateStr) {
  const clean = cleanHistoryForModel(history);
  if (clean.length < MIN_DAYS_FOR_MODEL) return null;

  const dayType = getDayType(targetDateStr);
  const targetIsDecember = isDecemberDate(targetDateStr);

  // December pool rule (Dana, Dec 13, 2026): December street times are
  // used only once this route has MIN_DECEMBER_DAYS of its own December
  // days, and then ALL of its December days are used, with no blending
  // against full history and no other route's days. Before that minimum,
  // a December target falls back to this route's previous-months
  // (non-December) days. A rest-of-year target always uses non-December
  // days only, so December days never leak into the rest of the year.
  const decemberDays = clean.filter((d) => d.isDecember);
  const previousMonthsDays = clean.filter((d) => !d.isDecember);
  const usingDecember = targetIsDecember && decemberDays.length >= MIN_DECEMBER_DAYS;
  const daysUsed = usingDecember ? decemberDays : previousMonthsDays;

  const fit = fitRouteModel(daysUsed);
  if (!fit) return null;
  const final = predictFromFit(fit, todayMail, dayType);

  const poolInfo = {
    poolName: usingDecember ? 'December' : 'previous-months',
    decemberDays: decemberDays.length,
    minDecemberDays: MIN_DECEMBER_DAYS,
    daysUsed: daysUsed.length,
    usingDecember,
    // True when the target is in December but the route has not yet
    // reached the December minimum, so the estimate is still based on
    // previous months.
    decemberFallback: targetIsDecember && !usingDecember,
  };

  const n = clean.length;
  const confidence = n >= 60 ? 'high' : n >= 30 ? 'good' : 'medium';

  return {
    streetTime: Math.round(final.streetTime),
    dayType,
    matchesUsed: daysUsed.length,
    confidence,
    badge: '📐',
    method: 'per-route-model',
    modelBreakdown: final.lines.map((l) => ({ ...l, minutes: Math.round(l.minutes) })),
    modelSplitDetail: final.splitDetail
      ? final.splitDetail.map((l) => ({ ...l, minutes: Math.round(l.minutes) }))
      : null,
    modelWeights: fit.weights,
    poolInfo,
    boxholderMatched: !!todayMail.hasBoxholder,
  };
}
