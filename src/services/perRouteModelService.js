import { getDayType, isDecemberDate } from '../utils/holidays.js';
import { helpAdjustedStreetMinutes, isAssistanceDay } from '../utils/assistance.js';
import { daysOnOrAfterRouteChange } from '../utils/routeChange.js';
import { effectiveBoxholderCount } from '../utils/boxholderCounts.js';
import { isManualDay } from '../utils/manualDay.js';
import { countDecemberExaminationDays } from '../utils/examinationDay.js';

/**
 * How many street boxholders a day carried, from either spelling
 * a day can arrive in: the converted history shape
 * (boxholderCount / hasBoxholder) or a raw row (boxholder_count /
 * has_boxholder). Days saved before the count columns existed
 * carry no count and resolve from the boolean, so a legacy
 * boxholder day counts as exactly one (Dec 27, 2026, item 59).
 */
function boxholderCountOf(day) {
  if (!day) return 0;
  return effectiveBoxholderCount(
    day.boxholderCount ?? day.boxholder_count,
    day.hasBoxholder ?? day.has_boxholder
  );
}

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
 *     drop days flagged exclude_from_averages and broken rows (street
 *     time under the app's 120-minute validity floor). Help days are
 *     INCLUDED help-adjusted (Dana, Dec 17, 2026: the route demanded
 *     the work whoever delivered it; dropping help days cut off the
 *     heaviest days). Assistance minutes go back at a fixed pooled
 *     1.15x — each logged minute removed ~1.16 recorded minutes, and
 *     1:1 tested worse than dropping. Checked-but-blank help and
 *     adjusted days outside a wide sanity band stay out.
 *     See utils/assistance.js.
 *  2. Fit an ordinary-least-squares model on the clean days:
 *       street ~ day type (normal / Monday / Saturday / day-after-holiday)
 *              + DPS + (parcels + SPRs combined) + boxholder
 *              + one dummy per LEARNED day flag (see MIN_FLAG_DAYS)
 *     A day-type dummy whose type has fewer than MIN_DAY_TYPE_DAYS
 *     days in the pool resolves to its pooled weight instead of the
 *     route's fitted number (see MIN_DAY_TYPE_DAYS).
 *     Letters and flats get NO street weight: on every route with enough
 *     data they showed no street-time effect (they are office time).
 *     The parcels/SPRs combined term is used for the prediction because
 *     the split comes from one scan count and is unstable route to route;
 *     a separate split fit is still computed for the breakdown display.
 *     When the fit is for a specific prediction day, past days are
 *     recency-weighted in the averages and the OLS (75-day half-life,
 *     see RECENCY_HALF_LIFE_DAYS), so the fit tracks the route as it is
 *     now rather than as it was months ago.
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
  boxholderMin: 31.5, // minutes added per boxholder on the day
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

// Recency weighting (prediction study recommendation 2, Dec 27, 2026):
// in the street fit for a specific prediction day, a past day's pull
// fades with age — a day 75 days before the target counts half, 150
// days a quarter — because routes change level over time (a route
// grows, a route lightens) and an unweighted fit keeps answering for
// the route as it was months ago. The expanding-window backtest in the
// Dec 27, 2026 prediction study measured street MedAE 14.8 to 14.4
// minutes with this half-life, improving all four main routes. Pool
// selection is NOT weighted: the December rule picks the pool exactly
// as before, and the weighting applies inside the chosen pool,
// relative to the day being predicted.
export const RECENCY_HALF_LIFE_DAYS = 75;

// Whole days from one YYYY-MM-DD to another (toStr minus fromStr),
// computed in UTC so daylight-saving shifts never make a "day" 23 or
// 25 hours long.
function daysBetweenDateStrs(fromStr, toStr) {
  const parse = (s) => {
    const [y, m, d] = String(s || '').split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  return Math.round((parse(toStr) - parse(fromStr)) / 86400000);
}

// A past day's weight in the street fit for a prediction on
// targetDateStr: 1 on the day itself, halving every
// RECENCY_HALF_LIFE_DAYS of age. No target date (fits that predict
// nothing, like the Stats impact summary) or an unparseable date means
// weight 1 — the unweighted fit, exactly as before. A day dated after
// the target clamps to 1: a weight above 1 would let a data error
// shout, and history never postdates the prediction in practice.
export function recencyWeight(dateStr, targetDateStr) {
  if (!dateStr || !targetDateStr) return 1;
  const age = daysBetweenDateStrs(dateStr, targetDateStr);
  if (!Number.isFinite(age) || age <= 0) return 1;
  return Math.pow(0.5, age / RECENCY_HALF_LIFE_DAYS);
}

// Minimum clean days before the per-route model is used at all. Below
// this the caller falls back to the route's own running mean (the
// cold-start path, prediction study recommendation 4, Dec 27, 2026).
// The minimum used to be 15. The study's cold-start backtest (history
// restricted to the first N clean days, the next 30 days predicted)
// found that at 5 days the route's own mean still wins (MedAE 23.7,
// against 26.1 for this model and 25.8 for pooled similar days), but
// by 10 days this model already leads (22.8), so the old 15-day entry
// was a few days late. The model takes over at 10; the mean carries
// the route until then.
export const MIN_DAYS_FOR_MODEL = 10;

// Day flags (Dana, Dec 22, 2026): a carrier-named marker on a day (a
// weekly newspaper, ADVO days) whose street cost the model learns the
// same way it learns the boxholder — flagged days vs unflagged days on
// THIS route, with everything else (DPS, pieces, boxholder, day type)
// already in the fit, so an ADVO flag checked on top of the boxholder
// learns only the leftover cost above an average boxholder day. A flag
// is a pure marker, never added volume. No cost is quoted or applied
// until the route has MIN_FLAG_DAYS flagged days in the fit pool: with
// 2 or 3 flagged days one snow or help day swings the "cost" by twenty
// minutes, and a made-up cost is worse than none. There is NO pooled
// fallback weight for a flag (unlike the boxholder's 31.5) — a flag is
// one route's own thing, and borrowing another route's number would be
// inventing one.
export const MIN_FLAG_DAYS = 5;

// Day-type effects (Monday / Saturday / day after a holiday) get a
// minimum-days guard of their own (Dana, Dec 28, 2026). Shrinkage
// blends every slope toward the pooled weights by the TOTAL pool
// size, so a day type with only a day or two in the pool still spoke
// at nearly its fitted strength: on Dec 28, 2026 the December pool
// (15 clean days) held exactly ONE Monday — Dec 21, the heaviest day
// of the season — and that one day set a +84-minute Monday line and
// 66 minutes of a 66-minute prediction miss. Below MIN_DAY_TYPE_DAYS
// raw days of that type in the fit pool, the term does not use the
// route's fitted number at all: it takes its pooled all-routes
// weight, the same fallback the other slopes shrink toward. Unlike a
// flag (above), a day type HAS a pooled weight, so there is always an
// honest number to fall back to. At or above the minimum, the fitted
// weight and the usual shrinkage run unchanged. The count is per fit,
// judged the way the flag gate judges per pool: the December fit and
// the previous-months fit are counted separately.
export const MIN_DAY_TYPE_DAYS = 3;

// December exception for the day after a holiday (Dana, Dec 28, 2026,
// later the same evening): Christmas is December's only federal
// holiday, so a December pool gains at most ONE day-after-holiday
// day per year, and the pool spans years to collect them. At the
// general minimum of 3, a carrier's own fitted day-after-Christmas
// weight would first price in their FOURTH December on the app —
// three Decembers of riding the pooled weight for the day type that
// defines the season. So in the December fit only, the day-after-
// holiday term earns its fitted weight at 2 pool days: two Decembers
// logged. One day still takes the pooled weight. Monday and
// Saturday keep 3 in both fits, and day after a holiday keeps 3 in
// the previous-months fit, where the type occurs all year long.
export const MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS = 2;

// Safe morning number (Dana, Dec 16, 2026): the headline estimate given to
// supervisors is biased late on purpose — point prediction + the 80th
// percentile of the model's in-sample residuals (actual − predicted) on
// the pool days, so it is a time the carrier beats on roughly 4 of 5
// similar days. Below MIN_DAYS_FOR_SAFE_BIAS pool days a percentile is
// meaningless, so the headline falls back to the plain point estimate.
export const SAFE_BIAS_PERCENTILE = 0.8;
export const MIN_DAYS_FOR_SAFE_BIAS = 8;

// Weather factor (Dec 16, 2026; fixed Dec 17, 2026): minimum usable
// weather-tagged days across ALL of this route's clean history before the
// weather adjustment is fitted. It is deliberately NOT a pool minimum:
// the December pool is December-only, so a 20-day pool minimum kept
// weather switched off for almost all of December — the month it matters
// most. The target pool still needs a few tagged days of its own (below)
// so today's weather can be compared with that pool's normal weather.
export const MIN_WEATHER_DAYS = 20;
export const MIN_WEATHER_REFERENCE_DAYS = 4;

// Guardrails, not fitted weights: the slopes come from this route's own
// days, but a thin or noisy history must not be able to say snow speeds
// the route up, or swing the supervisor number by hours. Snow is the
// two-day total (yesterday + the day itself, see effectiveWeather), so
// its per-inch cap is lower than a one-day snowfall cap would be.
export const WEATHER_SLOPE_LIMITS = {
  snowfallPerIn: [0, 30], // minutes per inch of two-day snow
  precipPerIn: [0, 60], // minutes per inch of precipitation that day
  tempMinPer10F: [-20, 20], // minutes per 10°F of overnight low
};
export const WEATHER_ADJUSTMENT_LIMITS = [-45, 90]; // minutes, total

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

function numOrNull(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalize a day's weather, wherever it was attached: a `weather` object
 * ({ snowfallIn, precipIn, tempMinF, tempMaxF, windMaxMph }) or flat
 * weather_* fields. Returns null when the day is not weather-tagged.
 * Values are never invented — a field the source did not report stays
 * null, and a day with no usable values is untagged.
 */
function normalizeWeather(day) {
  const w = day.weather || {};
  const out = {
    snowfallIn: numOrNull(w.snowfallIn ?? day.weatherSnowfallIn ?? day.weather_snowfall_in),
    precipIn: numOrNull(w.precipIn ?? day.weatherPrecipIn ?? day.weather_precip_in),
    tempMinF: numOrNull(w.tempMinF ?? day.weatherTempMinF ?? day.weather_temp_min_f),
    tempMaxF: numOrNull(w.tempMaxF ?? day.weatherTempMaxF ?? day.weather_temp_max_f),
    windMaxMph: numOrNull(w.windMaxMph ?? day.weatherWindMaxMph ?? day.weather_wind_max_mph),
  };
  if (
    out.snowfallIn == null && out.precipIn == null &&
    out.tempMinF == null && out.tempMaxF == null && out.windMaxMph == null
  ) {
    return null;
  }
  return out;
}

function shiftDateStr(dateStr, days) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function clamp(value, [lo, hi]) {
  return Math.min(hi, Math.max(lo, value));
}

/**
 * The weather a carrier actually drives in (Dana, Dec 17, 2026: it snowed
 * overnight, the roads were slippery, and a today-only forecast saw none
 * of it). Effective snow is yesterday's snowfall + the day's own snowfall.
 * Daily Open-Meteo totals cannot split "overnight" from yesterday daytime,
 * so the honest label everywhere is "yesterday + today", not a measured
 * overnight amount. Precipitation and temperature stay day-of: rain from
 * yesterday is mostly gone, snow on the road is not.
 *
 * The SAME construction is used for history days and for today, so the
 * learned snow effect matches how it is applied. A day whose own or prior
 * day's snowfall is unknown returns null (not usable for weather) rather
 * than quietly treating missing snow as zero.
 */
export function effectiveWeather(dayWeather, priorDayWeather) {
  if (!dayWeather || dayWeather.snowfallIn == null) return null;
  if (!priorDayWeather || priorDayWeather.snowfallIn == null) return null;
  return {
    ...dayWeather,
    snowfallIn: priorDayWeather.snowfallIn + dayWeather.snowfallIn,
    snowfallTodayIn: dayWeather.snowfallIn,
    snowfallYesterdayIn: priorDayWeather.snowfallIn,
  };
}

/**
 * Clean a route's history for model fitting — the Dec 12, 2026 analysis
 * rules. Returns normalized day objects.
 */
export function cleanHistoryForModel(history, opts = {}) {
  // includeAssistance: false is for waypoint segments only — stops were
  // skipped on a help day, so its segment times are not the route's.
  // A day added by hand (checklist item 60) never reaches the
  // model at all: it carries no measured times, only typed
  // hours, and it is pay-only by design (utils/manualDay.js).
  const list = (history || []).filter((day) => day && day.date && !isManualDay(day));
  const adjusted = helpAdjustedStreetMinutes(list, {
    includeAssistance: opts.includeAssistance !== false,
    // Non-help days keep the model's usual street reading; help days
    // start from RAW street inside the util's default getter, so an old
    // normalized value can never get help added twice. Passing no
    // getter here would lose streetTimeNormalized-only normal days, so
    // choose per day.
    getRawStreet: (day) => (isAssistanceDay(day)
      ? (num(day.streetTime ?? day.street_time) || getStreetTime(day))
      : getStreetTime(day)),
  });
  return list
    .map((day, i) => ({ day, street: adjusted[i] }))
    .filter(({ street }) => street != null && street >= MIN_VALID_STREET_MINUTES)
    .map(({ day, street }) => {
      const parcels = num(day.parcels);
      const sprs = num(day.sprs ?? day.spurs);
      return {
        date: day.date,
        dayType: day.dayType || getDayType(day.date),
        isDecember: isDecemberDate(day.date),
        streetTime: street,
        helpAdjusted: isAssistanceDay(day),
        dps: num(day.dps),
        parcels,
        sprs,
        pieces: parcels + sprs,
        hasBoxholder: !!day.hasBoxholder,
        boxholderCount: boxholderCountOf(day),
        dayFlags: Array.isArray(day.dayFlags)
          ? day.dayFlags.filter((id) => typeof id === 'string' && id)
          : [],
        weather: normalizeWeather(day),
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}


/**
 * The December pool, selected in ONE place (Dana, Dec 18, 2026: the Today
 * screen has to tell the carrier which numbers the estimate is using, and
 * that line must never be a recount that can drift from the model).
 *
 * The per-route model and the thin-route similar-day fallback both call
 * this on their own cleaned days, and the UI reads the poolInfo the
 * prediction actually used.
 *
 * Rule (Dana, Dec 13, 2026): December street times are used only once
 * this route has MIN_DECEMBER_DAYS of its own December days, and then ALL
 * of its December days are used, no blending and no other route's days.
 * Before that minimum a December target falls back to previous months.
 * A rest-of-year target always uses non-December days.
 */
export function selectDecemberPool(days, targetDateStr, opts = {}) {
  const list = days || [];
  const isDec = (d) => (d.isDecember != null ? !!d.isDecember : isDecemberDate(d.date));
  const decemberDays = list.filter(isDec);
  const previousMonthsDays = list.filter((d) => !isDec(d));
  const targetIsDecember = isDecemberDate(targetDateStr);
  // Examination days (build .118, checklist item 132): a 3999
  // day's street time is out of every fit, so the day itself
  // never reaches this list — but the route really has that
  // December day, and the ruled treatment counts it toward the
  // gate. Callers that hold the raw history pass the count in
  // (utils/examinationDay.countDecemberExaminationDays); the
  // gate test is the only place it lands. daysUsed stays the
  // fit days alone, and poolInfo.decemberDays stays the fit
  // count; decemberGateDays is the count the gate used.
  const extraDecemberDays = Math.max(0, Math.round(Number(opts.extraDecemberDays) || 0));
  const gateDecemberDays = decemberDays.length + extraDecemberDays;
  const usingDecember = targetIsDecember && gateDecemberDays >= MIN_DECEMBER_DAYS;
  const daysUsed = usingDecember ? decemberDays : previousMonthsDays;
  return {
    decemberDays,
    previousMonthsDays,
    daysUsed,
    targetIsDecember,
    usingDecember,
    poolInfo: {
      poolName: usingDecember ? 'December' : 'previous-months',
      decemberDays: decemberDays.length,
      decemberGateDays: gateDecemberDays,
      minDecemberDays: MIN_DECEMBER_DAYS,
      daysUsed: daysUsed.length,
      usingDecember,
      decemberFallback: targetIsDecember && !usingDecember,
    },
  };
}

/**
 * The quiet December line for Today (Dana, Dec 18, 2026). December only,
 * and scoped to STREET time on purpose: office time is a volume formula
 * with a depart correction that has no December pool, and load has its
 * own December pool of loading entries. Saying "using your December days
 * only" about the whole number would not be true.
 *
 * Weather note: in the per-route model the street base is December-only
 * once the minimum is met, while the weather effect is learned from
 * residuals of both pools, each day judged against its own pool. The line
 * says what the street days are, which is the part Dana asked about.
 */
export function decemberNumbersLine(poolInfo, targetDateStr, method = null) {
  if (!poolInfo || !isDecemberDate(targetDateStr)) return null;
  const n = Number(poolInfo.decemberDays) || 0;
  // The gate count (build .118): a December examination day
  // counts toward the minimum even though its street time is
  // out of the fit, so the progress lines count it; the
  // using-December line below keeps the fit count, because
  // that is how many days' street time is actually in use.
  const gateN = Number(poolInfo.decemberGateDays ?? poolInfo.decemberDays) || 0;
  const min = Number(poolInfo.minDecemberDays) || MIN_DECEMBER_DAYS;
  if (['evaluation', 'manual', 'estimate'].includes(method)) {
    return `December numbers: ${gateN} of ${min} December days on this route — the street estimate is not using history yet.`;
  }
  if (poolInfo.usingDecember) {
    return `December numbers: street time is using your December days only (${n} day${n === 1 ? '' : 's'}).`;
  }
  return `December numbers: street time is using normal days until you have ${min} December days (${gateN} of ${min}).`;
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

function ols(rows, columns, weights = null) {
  // rows: array of day objects; columns: array of functions day -> number.
  // weights: optional per-row recency weights (see recencyWeight);
  // the normal equations accumulate w * x * x and w * x * y, which is
  // the weighted least squares the prediction study tested. The
  // solvability guard stays on the RAW row count, as in the study.
  // Returns coefficient array aligned with columns, or null if not solvable.
  const k = columns.length;
  if (rows.length < k + 2) return null;
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  rows.forEach((day, idx) => {
    const wgt = weights ? weights[idx] : 1;
    const x = columns.map((f) => f(day));
    for (let i = 0; i < k; i++) {
      b[i] += wgt * x[i] * day.streetTime;
      for (let j = 0; j < k; j++) A[i][j] += wgt * x[i] * x[j];
    }
  });
  return solveLinearSystem(A, b);
}

const DAY_TYPES = ['normal', 'monday', 'saturday', 'day-after-holiday'];

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function weightedMean(values, weights) {
  let sw = 0;
  let sv = 0;
  for (let i = 0; i < values.length; i++) {
    sw += weights[i];
    sv += weights[i] * values[i];
  }
  return sw > 0 ? sv / sw : mean(values);
}

/**
 * Fit the per-route model on a set of clean days (one route, one pool or
 * all days). Returns null when there is nothing usable to fit.
 *
 * `flagDefs` is the route's day-flag definitions ([{ id, name }]). Each
 * flag with at least MIN_FLAG_DAYS flagged days in THIS pool joins the
 * fit as its own dummy term, exactly like the boxholder term; a flag
 * below the minimum is reported back as still learning and contributes
 * nothing. Flag coefficients are used as fitted — there is no pooled
 * weight to shrink them toward (see MIN_FLAG_DAYS).
 *
 * Day-type terms are guarded the same spirit, differently shaped
 * (see MIN_DAY_TYPE_DAYS): a type with fewer than MIN_DAY_TYPE_DAYS
 * raw days in THIS pool resolves to its pooled weight instead of the
 * fitted/shrunk route value. One scoped exception: in a December
 * pool the day-after-holiday term's minimum is
 * MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS (see that constant).
 *
 * `targetDateStr`, when given, recency-weights the fit (see
 * RECENCY_HALF_LIFE_DAYS): the pool averages and the OLS are weighted
 * by each day's age relative to the day being predicted. Shrinkage
 * stays on the raw day count, exactly as the study's backtest ran it.
 * Callers fitting for no particular day (the Stats impact summary)
 * omit it and get the unweighted fit, unchanged.
 */
export function fitRouteModel(days, flagDefs = [], targetDateStr = null) {
  if (!days || days.length === 0) return null;

  const n = days.length;
  const dayWeights = days.map((d) => recencyWeight(d.date, targetDateStr));
  const averages = {
    streetTime: weightedMean(days.map((d) => d.streetTime), dayWeights),
    dps: weightedMean(days.map((d) => d.dps), dayWeights),
    pieces: weightedMean(days.map((d) => d.pieces), dayWeights),
    parcels: weightedMean(days.map((d) => d.parcels), dayWeights),
    sprs: weightedMean(days.map((d) => d.sprs), dayWeights),
    // The pool's average boxholder COUNT (Dec 27, 2026, item 59):
    // the boxholder term is priced per boxholder, so its center
    // is the mean count, not the share of days with one. Legacy
    // days are all 0/1, where the two are the same number.
    boxholderShare: weightedMean(days.map((d) => boxholderCountOf(d)), dayWeights),
    dayTypeShare: Object.fromEntries(
      DAY_TYPES.map((t) => [t, weightedMean(days.map((d) => (d.dayType === t ? 1 : 0)), dayWeights)])
    ),
  };

  // Per-flag picture in this pool: how many flagged days, and whether
  // the flag has earned a fitted cost yet.
  const flagStats = (flagDefs || [])
    .filter((f) => f && f.id)
    .map((f) => {
      const count = days.reduce(
        (s, d) => s + (Array.isArray(d.dayFlags) && d.dayFlags.includes(f.id) ? 1 : 0),
        0
      );
      return {
        id: f.id,
        name: f.name || 'Flag',
        days: count,
        // The share is the flag term's average in the fit, so it takes
        // the same recency weights as every other average above. The
        // raw count above stays raw: the MIN_FLAG_DAYS learning gate
        // counts days, not weight.
        share: weightedMean(
          days.map((d) => (Array.isArray(d.dayFlags) && d.dayFlags.includes(f.id) ? 1 : 0)),
          dayWeights
        ),
        learned: count >= MIN_FLAG_DAYS,
        minutes: null,
      };
    });

  // Full model: intercept + DPS/100 + pieces + boxholder + day-type dummies
  // (normal is the baseline). Columns with no variance are dropped first so
  // small pools can still fit a simpler model.
  const hasVariance = (f) => {
    const first = f(days[0]);
    return days.some((d) => f(d) !== first);
  };
  const baseTerms = [
    { key: 'dpsPer100', f: (d) => d.dps / 100 },
    { key: 'piecesPerPiece', f: (d) => d.pieces },
    { key: 'boxholderMin', f: (d) => boxholderCountOf(d) },
    { key: 'mondayMin', f: (d) => (d.dayType === 'monday' ? 1 : 0) },
    { key: 'saturdayMin', f: (d) => (d.dayType === 'saturday' ? 1 : 0) },
    { key: 'dayAfterHolidayMin', f: (d) => (d.dayType === 'day-after-holiday' ? 1 : 0) },
  ].filter((t) => hasVariance(t.f));
  // A learned flag always has variance by construction (some days
  // flagged, and it cannot be ALL days or there is nothing to compare).
  const flagTerms = flagStats
    .filter((s) => s.learned && s.days < n)
    .map((s) => ({
      key: `flag:${s.id}`,
      flagId: s.id,
      f: (d) => (Array.isArray(d.dayFlags) && d.dayFlags.includes(s.id) ? 1 : 0),
    }))
    .filter((t) => hasVariance(t.f));

  let coef = null;
  let fittedFlagTerms = flagTerms;
  const full = ols(days, [( ) => 1, ...baseTerms.map((t) => t.f), ...flagTerms.map((t) => t.f)], dayWeights);
  if (full) {
    coef = { intercept: full[0] };
    baseTerms.forEach((t, i) => { coef[t.key] = full[i + 1]; });
    flagTerms.forEach((t, i) => { coef[t.key] = full[baseTerms.length + i + 1]; });
  } else if (flagTerms.length) {
    // The flag terms made the system unsolvable on this pool (too many
    // terms for the days available, or flags collinear with another
    // term). Degrade the way the weather fit does: drop the flag terms
    // and refit the base model, so flags simply stay unlearned rather
    // than taking the whole fit down with them.
    fittedFlagTerms = [];
    const baseOnly = ols(days, [( ) => 1, ...baseTerms.map((t) => t.f)], dayWeights);
    if (baseOnly) {
      coef = { intercept: baseOnly[0] };
      baseTerms.forEach((t, i) => { coef[t.key] = baseOnly[i + 1]; });
    }
  }

  const flags = flagStats.map((s) => {
    const term = fittedFlagTerms.find((t) => t.flagId === s.id);
    const minutes = term && coef ? coef[term.key] : null;
    return {
      ...s,
      learned: minutes != null && Number.isFinite(minutes),
      minutes: minutes != null && Number.isFinite(minutes) ? minutes : null,
    };
  });

  // Split fit (parcels and SPRs separately) — display only, and only when
  // the pool is deep enough for the split to mean anything.
  let splitCoef = null;
  if (n >= 40) {
    const splitTerms = [
      { key: 'parcelsPer', f: (d) => d.parcels },
      { key: 'sprsPer', f: (d) => d.sprs },
    ].filter((t) => hasVariance(t.f));
    if (splitTerms.length === 2) {
      const split = ols(days, [( ) => 1, (d) => d.dps / 100, ...splitTerms.map((t) => t.f)], dayWeights);
      if (split) {
        splitCoef = { parcelsPer: split[2], sprsPer: split[3] };
      }
    }
  }

  // Shrinkage: blend fitted slopes toward the pooled weights by sample size.
  const w = n / (n + ROUTE_SHRINKAGE_K);
  const blend = (fitted, pooled) =>
    fitted == null || !Number.isFinite(fitted) ? pooled : w * fitted + (1 - w) * pooled;

  // Day-type guard (MIN_DAY_TYPE_DAYS): the blend above keys on the
  // total pool size, so it cannot see that one TYPE inside the pool
  // may rest on a single day. Count each type's raw days in THIS
  // pool (raw, like the flag gate — not recency weight); a type below
  // the minimum resolves to its pooled weight outright, and a type at
  // or above it blends exactly as before.
  const countType = (t) => days.reduce((s, d) => s + (d.dayType === t ? 1 : 0), 0);
  const blendDayType = (fitted, pooled, count, minDays = MIN_DAY_TYPE_DAYS) =>
    count >= minDays ? blend(fitted, pooled) : pooled;

  // The December-fit exception (MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS):
  // this fit IS the December fit when its pool is all December days —
  // the same per-day test selectDecemberPool applies. Callers fit the
  // December pool and the previous-months pool separately, so the
  // pool itself says which fit this is; only the day-after-holiday
  // minimum drops, and only here.
  const isDecemberPool =
    days.length > 0 &&
    days.every((d) => (d.isDecember != null ? !!d.isDecember : isDecemberDate(d.date)));
  const dayAfterHolidayMinDays = isDecemberPool
    ? MIN_DECEMBER_DAY_AFTER_HOLIDAY_DAYS
    : MIN_DAY_TYPE_DAYS;

  const weights = {
    dpsPer100: blend(coef?.dpsPer100, POOLED_WEIGHTS.dpsPer100),
    piecesPerPiece: blend(coef?.piecesPerPiece, POOLED_WEIGHTS.piecesPerPiece),
    boxholderMin: blend(coef?.boxholderMin, POOLED_WEIGHTS.boxholderMin),
    mondayMin: blendDayType(coef?.mondayMin, POOLED_WEIGHTS.mondayMin, countType('monday')),
    saturdayMin: blendDayType(coef?.saturdayMin, POOLED_WEIGHTS.saturdayMin, countType('saturday')),
    dayAfterHolidayMin: blendDayType(
      coef?.dayAfterHolidayMin,
      POOLED_WEIGHTS.dayAfterHolidayMin,
      countType('day-after-holiday'),
      dayAfterHolidayMinDays
    ),
    parcelsPer: splitCoef ? blend(splitCoef.parcelsPer, POOLED_WEIGHTS.parcelsPer) : null,
    sprsPer: splitCoef ? blend(splitCoef.sprsPer, POOLED_WEIGHTS.sprsPer) : null,
  };

  return { n, averages, weights, routeWeight: w, flags };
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

  // Priced per boxholder (Dec 27, 2026, item 59): a day carrying
  // two is credited two of the learned per-boxholder minutes,
  // against the pool's average count.
  const todayBoxholderCount = boxholderCountOf(todayMail);
  const boxholderAdjustment = weights.boxholderMin *
    (todayBoxholderCount - averages.boxholderShare);

  // Day flags, expressed against the pool exactly like the boxholder:
  // a learned flag moves today's number by its fitted cost relative to
  // how often flagged days occur in the pool. A flag still learning
  // contributes nothing — no guessed cost, ever.
  const todayFlags = Array.isArray(todayMail.dayFlags) ? todayMail.dayFlags : [];
  const flagLines = [];
  const flagInfo = [];
  let flagsAdjustment = 0;
  for (const flag of fit.flags || []) {
    const checkedToday = todayFlags.includes(flag.id);
    let adjustment = 0;
    if (flag.learned) {
      adjustment = flag.minutes * ((checkedToday ? 1 : 0) - flag.share);
      flagsAdjustment += adjustment;
      flagLines.push({
        key: `flag:${flag.id}`,
        label: checkedToday ? `${flag.name} day` : `${flag.name} (none today)`,
        minutes: adjustment,
      });
    }
    flagInfo.push({
      id: flag.id,
      name: flag.name,
      days: flag.days,
      minDays: MIN_FLAG_DAYS,
      learned: flag.learned,
      costMinutes: flag.learned ? Math.round(flag.minutes) : null,
      checkedToday,
    });
  }

  const streetTime = averages.streetTime + dayTypeAdj + dpsAdjustment +
    piecesAdjustment + boxholderAdjustment + flagsAdjustment;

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
      label: todayBoxholderCount > 1
        ? `Boxholder x${todayBoxholderCount}`
        : todayBoxholderCount === 1 ? 'Boxholder day' : 'Boxholder (none today)',
      minutes: boxholderAdjustment,
    },
    ...flagLines,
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

  return { streetTime, lines, splitDetail, flagInfo };
}

function stdDev(values, avg) {
  if (values.length < 2) return 0;
  const v = values.reduce((s, x) => s + (x - avg) * (x - avg), 0) / values.length;
  return Math.sqrt(v);
}

// Wording shapes for the impact lines (checklist item 99; team review
// Candidate A, with Dana's word "average" wherever the candidate said
// "typical"). Three kinds of number live on this card and they must not
// wear the same shape: a rate over the route's average day says "extra
// pieces ... longer", a flat per-day effect says "adds ... that day",
// and a day type compares "than a normal day". The minutes are fitted
// averages from the route's own days, never a promise, so every line
// says "about". No plus signs, no symbols doing a word's job.
const aboutAbs = (mins) => Math.abs(Math.round(mins));
const longerText = (mins) => `about ${aboutAbs(mins)} min longer`;
const flatText = (mins) =>
  mins >= 0
    ? `adds about ${aboutAbs(mins)} min that day`
    : `about ${aboutAbs(mins)} min shorter that day`;
const dayTypeText = (label, mins) =>
  `${label}: ${mins >= 0 ? longerText(mins) : `about ${aboutAbs(mins)} min shorter`} than a normal day`;

/**
 * Plain-language impact summary for the Stats page (test build): what
 * actually moves street time on THIS route, computed from the route's own
 * fitted weights and averages. Returns { insufficient: true, cleanDays }
 * when the route does not have enough clean history yet.
 */
export function getRouteImpactSummary(history, flagDefs = [], opts = {}) {
  // Route change (checklist item 52): with a street_reset_date
  // stamp, the summary describes the changed route only, so the
  // clean set stops at the stamp. The stamp is echoed back so
  // Stats can label the card.
  const clean = daysOnOrAfterRouteChange(
    cleanHistoryForModel(history),
    opts.streetResetDate ?? null
  );
  if (clean.length < MIN_DAYS_FOR_MODEL) {
    return {
      insufficient: true,
      cleanDays: clean.length,
      daysNeeded: MIN_DAYS_FOR_MODEL,
      streetResetDate: opts.streetResetDate ?? null,
    };
  }
  const fit = fitRouteModel(clean, flagDefs);
  if (!fit) return { insufficient: true, cleanDays: clean.length, daysNeeded: MIN_DAYS_FOR_MODEL, streetResetDate: opts.streetResetDate ?? null };
  const { averages, weights } = fit;

  const lines = [];
  const dpsMin = weights.dpsPer100 * 5; // per 500 extra pieces over the average day
  if (dpsMin >= 2) {
    lines.push({ key: 'dps', text: `DPS: 500 extra pieces, ${longerText(dpsMin)} on the street` });
  }
  const piecesMin = weights.piecesPerPiece * 50; // per 50 extra pieces over the average day, parcels + SPRs counted together
  if (piecesMin >= 2) {
    lines.push({ key: 'pieces', text: `Parcels & SPRs: 50 extra pieces counted together, ${longerText(piecesMin)}` });
  }
  if (weights.boxholderMin >= 2) {
    lines.push({ key: 'boxholder', text: `Boxholder day: ${flatText(weights.boxholderMin)}` });
  }
  // Day flags: one Stats row per flag, learned or still learning, in
  // the same plain language. Counts here are this route's full clean
  // history — the same basis as every other line in this summary (the
  // morning number's own fit is pool-scoped, like the boxholder's).
  for (const flag of fit.flags || []) {
    if (flag.learned) {
      lines.push({
        key: `flag:${flag.id}`,
        text: `${flag.name} days: ${flatText(flag.minutes)} (from ${flag.days} days logged)`,
      });
    } else {
      lines.push({
        key: `flag:${flag.id}`,
        text: `${flag.name} day: still learning (${flag.days} of ${MIN_FLAG_DAYS} days logged)`,
      });
    }
  }
  if (Math.abs(weights.mondayMin) >= 3) {
    lines.push({ key: 'monday', text: dayTypeText('Mondays', weights.mondayMin) });
  }
  if (Math.abs(weights.saturdayMin) >= 3) {
    lines.push({ key: 'saturday', text: dayTypeText('Saturdays', weights.saturdayMin) });
  }
  if (weights.dayAfterHolidayMin >= 5) {
    lines.push({ key: 'dayAfterHoliday', text: dayTypeText('Day after a holiday', weights.dayAfterHolidayMin) });
  }

  // Biggest driver = the input whose typical day-to-day swing (its standard
  // deviation across this route's own days) moves street time the most.
  const swings = [
    { key: 'dps', label: 'DPS', minutes: Math.abs(weights.dpsPer100 / 100) * stdDev(clean.map((d) => d.dps), averages.dps) },
    { key: 'pieces', label: 'Parcels & SPRs', minutes: Math.abs(weights.piecesPerPiece) * stdDev(clean.map((d) => d.pieces), averages.pieces) },
    { key: 'boxholder', label: 'Boxholder days', minutes: Math.abs(weights.boxholderMin) * stdDev(clean.map((d) => boxholderCountOf(d)), averages.boxholderShare) },
    { key: 'monday', label: 'Mondays', minutes: Math.abs(weights.mondayMin) * stdDev(clean.map((d) => (d.dayType === 'monday' ? 1 : 0)), averages.dayTypeShare.monday) },
  ].sort((a, b) => b.minutes - a.minutes);

  return {
    insufficient: false,
    cleanDays: clean.length,
    streetResetDate: opts.streetResetDate ?? null,
    biggestDriver: swings[0],
    swings,
    lines,
    flags: (fit.flags || []).map((f) => ({
      id: f.id,
      name: f.name,
      days: f.days,
      minDays: MIN_FLAG_DAYS,
      learned: f.learned,
      costMinutes: f.learned ? Math.round(f.minutes) : null,
    })),
    averages: {
      dps: Math.round(averages.dps),
      parcels: Math.round(averages.parcels),
      sprs: Math.round(averages.sprs),
      streetTime: Math.round(averages.streetTime),
    },
    weights,
  };
}

// ── Safe-number residuals + weather adjustment ─────────────────────────────

function percentileNearestRank(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

function mailOfDay(day) {
  return {
    dps: day.dps,
    parcels: day.parcels,
    sprs: day.sprs,
    hasBoxholder: day.hasBoxholder,
    boxholderCount: day.boxholderCount,
    dayFlags: day.dayFlags || [],
  };
}

/**
 * In-sample residuals of a fit across its own pool days:
 * actual street minutes − the model's prediction for that day.
 */
function computeResiduals(fit, days) {
  return days.map((day) => {
    const predicted = predictFromFit(fit, mailOfDay(day), day.dayType).streetTime;
    return { day, residual: day.streetTime - predicted };
  });
}

/**
 * Weather adjustment, fitted as a second stage on base-model residuals:
 * how much longer (or shorter) than the mail model a day ran, explained
 * by that day's weather.
 *
 * Learned from ALL clean history, without letting December peak season
 * masquerade as a snow effect (Dec 17, 2026 fix):
 *  - Each day's residual comes from its OWN pool's base fit (December
 *    days vs the December fit, other days vs the previous-months fit),
 *    so December's heavier mail and longer days are already accounted
 *    for before weather sees anything. December days only join once the
 *    route has the December minimum, for the same reason.
 *  - Weather is centered within each pool (a December day is compared
 *    with normal December weather, a July day with normal non-December
 *    weather). The combined fit therefore learns the within-pool effect
 *    of a snowier-than-normal day, not "December is slow and snowy".
 *  - Today is then compared with the TARGET pool's normal weather, so
 *    an ordinary snowy December day does not get charged twice: once in
 *    the December average the base prediction starts from, and again as
 *    a weather add-on.
 *
 * `groupedResiduals` is [{ day, residual, poolKey }]. Returns
 * { fit, reason, taggedDays, poolTaggedDays }; fit is null with a plain
 * reason key when weather cannot be used yet.
 */
function fitWeatherAdjustment(groupedResiduals, targetPoolKey) {
  const tagged = groupedResiduals.filter((r) => r.day.weather);
  const poolTagged = tagged.filter((r) => r.poolKey === targetPoolKey);
  const base = { taggedDays: tagged.length, poolTaggedDays: poolTagged.length };
  if (tagged.length < MIN_WEATHER_DAYS) {
    return { fit: null, reason: 'not-enough-history', ...base };
  }
  if (poolTagged.length < MIN_WEATHER_REFERENCE_DAYS) {
    return { fit: null, reason: 'not-enough-pool', ...base };
  }

  const meansOf = (rows) => ({
    snowfallIn: mean(rows.map((r) => r.day.weather.snowfallIn ?? 0)),
    precipIn: mean(rows.map((r) => r.day.weather.precipIn ?? 0)),
    tempMinF: mean(rows.map((r) => r.day.weather.tempMinF ?? 0)),
  });
  const meansByPool = {};
  for (const r of tagged) {
    if (!meansByPool[r.poolKey]) {
      meansByPool[r.poolKey] = meansOf(tagged.filter((x) => x.poolKey === r.poolKey));
    }
  }

  const rows = tagged.map((r) => {
    const means = meansByPool[r.poolKey];
    return {
      streetTime: r.residual,
      _snow: (r.day.weather.snowfallIn ?? 0) - means.snowfallIn,
      _precip: (r.day.weather.precipIn ?? 0) - means.precipIn,
      _cold: ((r.day.weather.tempMinF ?? 0) - means.tempMinF) / 10,
    };
  });

  const hasVariance = (f) => {
    const first = f(rows[0]);
    return rows.some((r) => f(r) !== first);
  };
  const terms = [
    { key: 'snowfallPerIn', f: (r) => r._snow },
    { key: 'precipPerIn', f: (r) => r._precip },
    { key: 'tempMinPer10F', f: (r) => r._cold },
  ].filter((t) => hasVariance(t.f));
  if (!terms.length) return { fit: null, reason: 'no-fit', ...base };

  // Fit the full set; if the covariates are collinear on this route's
  // days (e.g. every snow day is also the coldest day), the system is
  // singular — drop terms from the end and retry so the fit degrades
  // to the covariates that can actually be separated.
  let fittedTerms = null;
  let coef = null;
  for (let k = terms.length; k >= 1; k--) {
    const attempt = terms.slice(0, k);
    const c = ols(rows, attempt.map((t) => t.f));
    if (c && c.every((v) => Number.isFinite(v))) {
      fittedTerms = attempt;
      coef = c;
      break;
    }
  }
  if (!fittedTerms) return { fit: null, reason: 'no-fit', ...base };

  const slopes = { snowfallPerIn: 0, precipPerIn: 0, tempMinPer10F: 0 };
  fittedTerms.forEach((t, i) => {
    slopes[t.key] = clamp(coef[i], WEATHER_SLOPE_LIMITS[t.key]);
  });

  return {
    fit: {
      slopes,
      // Today's weather is judged against the target pool's normal day.
      referenceMeans: meansByPool[targetPoolKey],
      means: meansByPool[targetPoolKey], // older callers / display
      taggedDays: tagged.length,
      poolTaggedDays: poolTagged.length,
    },
    reason: null,
    ...base,
  };
}

function weatherAdjustmentFor(fitWeather, todayWeather) {
  if (!fitWeather || !todayWeather) return 0;
  const { slopes, referenceMeans: means } = fitWeather;
  const raw =
    slopes.snowfallPerIn * ((todayWeather.snowfallIn ?? 0) - means.snowfallIn) +
    slopes.precipPerIn * ((todayWeather.precipIn ?? 0) - means.precipIn) +
    slopes.tempMinPer10F * (((todayWeather.tempMinF ?? 0) - means.tempMinF) / 10);
  return clamp(raw, WEATHER_ADJUSTMENT_LIMITS);
}

function describeWeather(w) {
  if (!w) return '';
  const parts = [];
  if (w.snowfallIn) {
    parts.push(`yesterday + today snow ${Number(w.snowfallIn.toFixed(1))} in`);
  }
  if (w.precipIn) parts.push(`precip ${w.precipIn} in`);
  if (w.tempMinF != null) parts.push(`low ${Math.round(w.tempMinF)}°F`);
  if (w.tempMaxF != null) parts.push(`high ${Math.round(w.tempMaxF)}°F`);
  return parts.join(', ');
}

/**
 * Per-route model prediction.
 *
 * @param {object} todayMail  Today's volumes ({ dps, parcels, sprs, hasBoxholder, ... })
 * @param {Array}  history    The selected route's history (app camelCase rows)
 * @param {string} targetDateStr  YYYY-MM-DD of the day being predicted
 * @param {object} [weatherCtx]  Optional weather context:
 *   { historyWeather: { 'YYYY-MM-DD': weatherDay },
 *     todayWeather: weatherDay, yesterdayWeather: weatherDay }
 *   historyWeather should include the calendar day before each logged
 *   day as well as the logged days themselves (the backfill stores both),
 *   because effective snow is yesterday + the day itself. todayWeather
 *   is today's forecast and yesterdayWeather yesterday's weather for the
 *   route location.
 * @returns prediction object compatible with predictionService, or null when
 *          there is not enough clean history (caller falls back).
 */
export function calculatePerRouteModelPrediction(todayMail, history, targetDateStr, weatherCtx = null, opts = {}) {
  // Route change (checklist item 52): with a street_reset_date
  // stamp on the route, only days on or after it exist for
  // street learning. This one filter covers the fit level, the
  // flag costs learned inside the fit, the December pool
  // selection below (the pool re-earns its 4 days from
  // post-change days), the weather stage, and the safe bias,
  // because all of them run on the cleaned set. The cold-start
  // gate below therefore counts post-change days only. No
  // office consumer reads the stamp (utils/routeChange.js).
  const clean = daysOnOrAfterRouteChange(
    cleanHistoryForModel(history),
    opts.streetResetDate ?? null
  );
  if (clean.length < MIN_DAYS_FOR_MODEL) return null;

  // Effective weather for every clean day: yesterday's snow + that day's
  // snow, from the stored weather map (which includes prior calendar
  // days). A day without both days' snowfall is not weather-usable; it
  // still counts in the mail model exactly as before.
  const weatherByDate = weatherCtx?.historyWeather || {};
  for (const day of clean) {
    const own = weatherByDate[day.date] || day.weather;
    const prior = weatherByDate[shiftDateStr(day.date, -1)];
    day.weather = effectiveWeather(own, prior);
  }

  const dayType = getDayType(targetDateStr);

  // December pool rule (Dana, Dec 13, 2026): December street times are
  // used only once this route has MIN_DECEMBER_DAYS of its own December
  // days, and then ALL of its December days are used, with no blending
  // against full history and no other route's days. Before that minimum,
  // a December target falls back to this route's previous-months
  // (non-December) days. A rest-of-year target always uses non-December
  // days only, so December days never leak into the rest of the year.
  // Examination days (build .118, item 132): out of the clean
  // set entirely (their street time teaches nothing), but a
  // December one still counts toward the December gate — the
  // count comes off the raw history handed in, and the gate is
  // the only place it lands: the December fit below still runs
  // on the fit days alone.
  const extraDecemberDays = countDecemberExaminationDays(history, {
    streetResetDate: opts.streetResetDate ?? null,
  });
  const { decemberDays, previousMonthsDays, daysUsed, usingDecember, poolInfo } =
    selectDecemberPool(clean, targetDateStr, { extraDecemberDays });

  const flagDefs = Array.isArray(todayMail.flagDefs) ? todayMail.flagDefs : [];
  const decemberFit =
    decemberDays.length + extraDecemberDays >= MIN_DECEMBER_DAYS ? fitRouteModel(decemberDays, flagDefs, targetDateStr) : null;
  const previousMonthsFit = previousMonthsDays.length
    ? fitRouteModel(previousMonthsDays, flagDefs, targetDateStr)
    : null;
  const fit = usingDecember ? decemberFit : previousMonthsFit;
  if (!fit) return null;
  const final = predictFromFit(fit, todayMail, dayType);

  // Pool residuals drive the safe morning number. Weather learning uses
  // residuals from BOTH pools, each day judged by its own pool's fit —
  // see fitWeatherAdjustment for why that keeps December peak volume
  // from being mistaken for a snow effect.
  const residuals = computeResiduals(fit, daysUsed);
  const targetPoolKey = usingDecember ? 'december' : 'previous-months';
  const weatherResiduals = [
    ...(previousMonthsFit
      ? computeResiduals(previousMonthsFit, previousMonthsDays).map((r) => ({
          ...r, poolKey: 'previous-months',
        }))
      : []),
    ...(decemberFit
      ? computeResiduals(decemberFit, decemberDays).map((r) => ({
          ...r, poolKey: 'december',
        }))
      : []),
  ];

  // ── Weather: always a visible line, used or not (Dana, Dec 17, 2026) ──
  const todayEffective = effectiveWeather(
    weatherCtx?.todayWeather,
    weatherCtx?.yesterdayWeather || weatherCtx?.priorDayWeather
  );
  const weatherResult = fitWeatherAdjustment(weatherResiduals, targetPoolKey);
  let weatherAdj = 0;
  let weatherStatus;
  if (!weatherCtx?.todayWeather || !todayEffective) {
    weatherStatus = 'unavailable';
  } else if (!weatherResult.fit) {
    weatherStatus = weatherResult.reason;
  } else {
    weatherStatus = 'used';
    weatherAdj = weatherAdjustmentFor(weatherResult.fit, todayEffective);
  }

  const poolLabel = usingDecember ? 'December' : 'previous-months';
  const weatherLabel =
    weatherStatus === 'used'
      ? `Weather (${describeWeather(todayEffective) || 'no snow or rain'})`
      : weatherStatus === 'unavailable'
        ? 'Weather (today\'s weather unavailable)'
        : weatherStatus === 'not-enough-pool'
          ? `Weather (not enough weather-tagged ${poolLabel} days yet, ${weatherResult.poolTaggedDays} of ${MIN_WEATHER_REFERENCE_DAYS})`
          : weatherStatus === 'no-fit'
            ? 'Weather (could not learn a weather effect yet)'
            : `Weather (not enough weather-tagged days yet, ${weatherResult.taggedDays} of ${MIN_WEATHER_DAYS})`;
  final.lines.push({ key: 'weather', label: weatherLabel, minutes: weatherAdj });
  final.streetTime += weatherAdj;

  const weatherInfo = {
    used: weatherStatus === 'used',
    status: weatherStatus,
    taggedDays: weatherResult.taggedDays,
    minDays: MIN_WEATHER_DAYS,
    poolDays: daysUsed.length,
    poolTaggedDays: weatherResult.poolTaggedDays,
    minPoolTaggedDays: MIN_WEATHER_REFERENCE_DAYS,
    poolName: poolLabel,
    adjustment: Math.round(weatherAdj),
    slopes: weatherResult.fit?.slopes || null,
    referenceMeans: weatherResult.fit?.referenceMeans || null,
    means: weatherResult.fit?.referenceMeans || null,
    todayWeather: todayEffective,
    todayRawWeather: weatherCtx?.todayWeather || null,
    yesterdayWeather: weatherCtx?.yesterdayWeather || weatherCtx?.priorDayWeather || null,
  };

  // ── Safe morning number: point prediction + P80 of residuals ──
  const pointStreetTime = final.streetTime;
  let safeBias = 0;
  let safeApplied = false;
  if (daysUsed.length >= MIN_DAYS_FOR_SAFE_BIAS) {
    safeBias = percentileNearestRank(residuals.map((r) => r.residual), SAFE_BIAS_PERCENTILE);
    safeApplied = true;
  }
  const safeStreetTime = pointStreetTime + safeBias;

  // poolInfo comes from selectDecemberPool above — the same object the
  // Today December line reads, so the line cannot drift from the model.

  const n = clean.length;
  const confidence = n >= 60 ? 'high' : n >= 30 ? 'good' : 'medium';

  return {
    streetTime: Math.round(pointStreetTime),
    pointStreetTime: Math.round(pointStreetTime),
    safeStreetTime: Math.round(safeStreetTime),
    safeEstimate: {
      applied: safeApplied,
      biasMinutes: Math.round(safeBias),
      percentile: Math.round(SAFE_BIAS_PERCENTILE * 100),
      poolDays: daysUsed.length,
      minDays: MIN_DAYS_FOR_SAFE_BIAS,
    },
    weatherInfo,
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
    // Day flags as the active pool's fit sees them: learned cost or the
    // honest still-learning count, per flag. The Today explanation
    // renders the plain line from this; nothing here is a second number.
    flagInfo: (final.flagInfo || []).map((f) => ({ ...f })),
  };
}
