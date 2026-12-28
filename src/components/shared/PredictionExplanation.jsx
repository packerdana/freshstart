import { getDayTypeLabel } from '../../utils/holidays';
import { MIN_DAYS_FOR_MODEL } from '../../services/perRouteModelService';
import { effectiveBoxholderCount } from '../../utils/boxholderCounts';

/**
 * PredictionExplanation
 *
 * Renders a plain-language breakdown of HOW today's street time estimate was
 * computed. All the information already exists in the prediction object — this
 * component just makes it visible to the carrier.
 *
 * Props:
 *   prediction  — full return value from calculateFullDayPrediction()
 *   todayInputs — the mail-volume inputs entered by the carrier today
 */
export default function PredictionExplanation({ prediction, todayInputs }) {
  if (!prediction) return null;

  // The street-time prediction lives one level down when coming from
  // calculateFullDayPrediction(); unwrap it if needed.
  const p = prediction.prediction ?? prediction;
  if (!p) return null;

  const method        = p.method      || 'estimate';
  const dayType       = p.dayType     || 'normal';
  const dayTypeLabel  = getDayTypeLabel(dayType);
  const matchedDates  = p.matchedDates || [];
  const matchesUsed   = p.matchesUsed  || 0;
  const confidence    = p.confidence   || 'medium';
  const badge         = p.badge        || '📊';
  const boxholderMatched = !!p.boxholderMatched;
  const isBoxholderDay   = !!(todayInputs?.hasBoxholder);
  const todayBoxholderCount = effectiveBoxholderCount(todayInputs?.boxholderCount, todayInputs?.hasBoxholder);
  const isPostHoliday    = dayType === 'day-after-holiday';
  const isMonday         = dayType === 'monday';
  const isSaturday       = dayType === 'saturday';

  // ── Format helpers ────────────────────────────────────────────────────────

  function fmtDate(dateStr) {
    if (!dateStr) return '';
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-US', {
        weekday: 'short', month: 'short', day: 'numeric',
      });
    } catch {
      return dateStr;
    }
  }

  function fmtMins(mins) {
    if (!mins && mins !== 0) return '—';
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    return `${h}:${String(m).padStart(2, '0')}`;
  }

  function pct(score) {
    return `${Math.round((score || 0) * 100)}%`;
  }

  // ── Branch D — pre-history (evaluation / manual / default) ───────────────

  if (['evaluation', 'manual', 'estimate'].includes(method)) {
    const sourceLabel = {
      evaluation: `Route evaluation on file`,
      manual:     'Manually set by you',
      estimate:   'Default estimate — no personal history yet',
    }[method];

    return (
      <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs text-gray-700 space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-lg">📬</span>
          <span className="font-semibold text-sm text-gray-900">How today's estimate was calculated</span>
        </div>

        <div className="flex items-start gap-2">
          <span>📋</span>
          <div>
            <span className="font-medium">Source: </span>{sourceLabel}
          </div>
        </div>

        {method === 'estimate' && (
          <div className="flex items-start gap-2 text-blue-700">
            <span>🌱</span>
            <span>
              Complete a few routes and the app will start learning your actual
              times instead of using this default.
            </span>
          </div>
        )}
      </div>
    );
  }

  // ── Branch E — per-route model (TEST BUILD) ─────────────────────────────

  if (method === 'per-route-model') {
    const lines = p.modelBreakdown || [];
    const split = p.modelSplitDetail || [];
    const pool = p.poolInfo || {};
    const fmtSigned = (mins) => {
      if (mins == null) return '—';
      const sign = mins > 0 ? '+' : mins < 0 ? '−' : '';
      return `${sign}${fmtMins(Math.abs(mins))}`;
    };

    return (
      <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-gray-800 space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-lg">📬</span>
          <span className="font-semibold text-sm text-gray-900">How today's estimate was calculated</span>
        </div>

        <div className="flex items-start gap-2">
          <span>📐</span>
          <span>
            Fitted from <span className="font-medium">{matchesUsed} of this route's own days</span> —
            this route's own DPS, parcel/SPR, boxholder, and day-type weights,
            not a one-size-fits-all formula. Help days count help-adjusted: assistance minutes added back at 1.15×, because the route demanded that work whoever delivered it.
          </span>
        </div>

        <div className="rounded-lg border border-indigo-200 overflow-hidden">
          <table className="w-full text-xs">
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className={i % 2 === 0 ? 'bg-white' : 'bg-indigo-50'}>
                  <td className="px-2 py-1.5 text-gray-700">{l.label}</td>
                  <td className="px-2 py-1.5 text-right font-medium text-gray-800">
                    {l.key === 'base' ? fmtMins(l.minutes) : fmtSigned(l.minutes)}
                  </td>
                </tr>
              ))}
              <tr className="bg-indigo-100 font-semibold">
                <td className="px-2 py-1.5 text-indigo-900">Estimated street time</td>
                <td className="px-2 py-1.5 text-right text-indigo-900">{fmtMins(p.streetTime)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {split.length > 0 && (
          <div className="text-gray-600 leading-snug">
            Pieces detail (combined term above is what counts — the parcel/SPR
            split comes from one scan count and is unstable):{' '}
            {split.map((l) => `${l.label.trim()}: ${fmtSigned(l.minutes)}`).join(' · ')}
          </div>
        )}

        {p.weatherInfo && (() => {
          // Weather is always shown, counted or not (Dana, Dec 17, 2026:
          // snow overnight, slippery roads, and the app said nothing).
          const w = p.weatherInfo;
          const signedMin = (mins) =>
            `${mins < 0 ? '−' : '+'}${Math.abs(Math.round(mins || 0))} min`;
          const t = w.todayWeather;
          const conditions = t
            ? [
                t.snowfallIn
                  ? `yesterday + today snow ${Number(t.snowfallIn.toFixed(1))} in`
                  : 'no snow yesterday or today',
                t.precipIn ? `precip ${t.precipIn} in` : null,
                t.tempMinF != null ? `low ${Math.round(t.tempMinF)}°F` : null,
              ].filter(Boolean).join(', ')
            : null;
          let text;
          if (w.used) {
            text = (
              <>
                <span className="font-medium">Weather: {signedMin(w.adjustment)}.</span>{' '}
                {conditions}. Learned from {w.taggedDays} weather-tagged days in
                this route's full history and compared with a normal{' '}
                {w.poolName === 'December' ? 'December' : 'previous-months'} day,
                so ordinary {w.poolName === 'December' ? 'December' : 'seasonal'} snow
                is not counted twice.
                {w.slopes?.snowfallPerIn > 0 && (
                  <> Snow runs about {signedMin(w.slopes.snowfallPerIn)} per inch on this route.</>
                )}
              </>
            );
          } else if (w.status === 'unavailable') {
            text = (
              <>
                <span className="font-medium">Weather: +0 min</span> — today's
                weather could not be loaded, so weather is not counted in this
                estimate.
              </>
            );
          } else if (w.status === 'not-enough-pool') {
            text = (
              <>
                <span className="font-medium">Weather: +0 min</span> — not enough
                weather-tagged {w.poolName === 'December' ? 'December' : 'previous-months'} days
                yet ({w.poolTaggedDays} of {w.minPoolTaggedDays}), so weather is
                not counted yet.{conditions ? ` Today: ${conditions}.` : ''}{' '}
                Settings → Route Weather → Backfill weather history can fill in
                past days.
              </>
            );
          } else if (w.status === 'no-fit') {
            text = (
              <>
                <span className="font-medium">Weather: +0 min</span> — the app
                could not learn a clear weather effect from this route's days
                yet, so weather is not counted.
                {conditions ? ` Today: ${conditions}.` : ''}
              </>
            );
          } else {
            text = (
              <>
                <span className="font-medium">Weather: +0 min</span> — not enough
                weather-tagged days yet ({w.taggedDays} of {w.minDays} in this
                route's full history), so weather is not counted yet.
                {conditions ? ` Today: ${conditions}.` : ''}{' '}
                Settings → Route Weather → Backfill weather history can fill in
                past days.
              </>
            );
          }
          return (
            <div className="flex items-start gap-2">
              <span>🌦️</span>
              <span>{text}</span>
            </div>
          );
        })()}

        {(p.flagInfo || []).filter((f) => f.checkedToday).map((f) => (
          <div key={f.id} className="flex items-start gap-2">
            <span>🏷️</span>
            <span>
              {f.learned ? (
                <>
                  <span className="font-medium">{f.name} day: about {f.costMinutes} min on this route.</span>{' '}
                  Learned from {f.days} flagged days on this route, and already
                  counted in the estimate above — the headline stays one number.
                </>
              ) : (
                <>
                  <span className="font-medium">{f.name} day: still learning ({f.days} of {f.minDays} days logged).</span>{' '}
                  No cost is counted until this route has {f.minDays} flagged
                  days — a number built on two or three days would swing with
                  one bad day, so the app waits for a real one.
                </>
              )}
            </span>
          </div>
        ))}

        {p.safeEstimate?.applied && (
          <div className="flex items-start gap-2">
            <span>🛡️</span>
            <span>
              Safe morning number:{' '}
              <span className="font-medium">{fmtMins(p.safeStreetTime)}</span> —
              the estimate above {p.safeEstimate.biasMinutes >= 0 ? 'plus' : 'minus'}{' '}
              {fmtMins(Math.abs(p.safeEstimate.biasMinutes))}. That margin is the{' '}
              {p.safeEstimate.percentile}th percentile of how far this route's
              actual days landed from the model's estimate across the{' '}
              {p.safeEstimate.poolDays} days used, so the projected return on
              the Office screen is a time this route beats about 4 days out of 5.
            </span>
          </div>
        )}

        {(pool.usingDecember || pool.decemberFallback) && (
          <div className="flex items-start gap-2 text-indigo-800">
            <span>🗓️</span>
            <span>
              {pool.usingDecember ? (
                <>
                  December estimate: based on all {pool.decemberDays} of this
                  route's own December days. Other months and other routes
                  are not counted.
                </>
              ) : (
                <>
                  December estimate: this route has {pool.decemberDays} of the{' '}
                  {pool.minDecemberDays} December days needed, so for now the
                  estimate still comes from previous months ({pool.daysUsed}{' '}
                  days). Once it reaches {pool.minDecemberDays} December days,
                  the estimate switches to December days only.
                </>
              )}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1 border-t border-indigo-100">
          <span>{badge}</span>
          <span>
            Prediction confidence:{' '}
            <span className="font-medium">{confidence}</span>
          </span>
        </div>
      </div>
    );
  }

  // ── Branch C — cold start: the route's own running mean ─────────────────
  // A route under MIN_DAYS_FOR_MODEL clean days gets its own running
  // mean (prediction study recommendation 4, Dec 27, 2026): in week 1
  // the route's own average beat every borrowed number in the
  // backtest, and pooled similar days never won at any size, so there
  // is no matching step left to describe here.

  if (method === 'simple') {
    return (
      <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900 space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-lg">📬</span>
          <span className="font-semibold text-sm text-blue-900">How today's estimate was calculated</span>
        </div>

        <div className="flex items-start gap-2">
          <span>📊</span>
          <span>
            Your route's own average street time over your last{' '}
            <span className="font-medium">{matchesUsed} day(s)</span> of history.
            While a route is new, its own average is the most honest
            number there is.
          </span>
        </div>

        <div className="flex items-start gap-2 text-blue-700">
          <span>🌱</span>
          <span>
            Still learning your route, so confidence is low on purpose.
            The full per-route model takes over at{' '}
            <span className="font-medium">{MIN_DAYS_FOR_MODEL} days</span> of
            history and starts weighing your DPS, parcels and SPRs,
            boxholder, and day type.
          </span>
        </div>
      </div>
    );
  }

  // ── Branch A / B — volume-similarity match ────────────────────────────────

  // Build a lookup so we can show the street time each matched day actually took.
  // matchedDates entries: { date, weight, matchScore }
  const top = matchedDates.slice(0, 5);

  const dayTypeDescription = isPostHoliday
    ? 'Day-after-holiday (heavy mail day)'
    : isMonday
    ? 'Monday — compared against your past Mondays only'
    : isSaturday
    ? 'Saturday'
    : 'Normal weekday';

  const confidenceColor = {
    high:       'text-green-700',
    good:       'text-green-600',
    medium:     'text-yellow-700',
    low:        'text-orange-700',
    evaluation: 'text-purple-700',
    manual:     'text-purple-700',
  }[confidence] || 'text-gray-600';

  return (
    <div className="mt-3 rounded-xl border border-green-200 bg-green-50 p-4 text-xs text-gray-800 space-y-3">

      {/* Header */}
      <div className="flex items-center gap-2">
        <span className="text-lg">📬</span>
        <span className="font-semibold text-sm text-gray-900">How today's estimate was calculated</span>
      </div>

      {/* Day type */}
      <div className="flex items-start gap-2">
        <span>📅</span>
        <div className="space-y-0.5">
          <div>
            <span className="font-medium">Day type: </span>
            {isPostHoliday
              ? <span className="font-semibold text-orange-700">⚠️ Day-after-holiday</span>
              : <span className="font-medium">{dayTypeDescription}</span>
            }
          </div>
          <div className="text-gray-600">
            Compared against{' '}
            <span className="font-medium">{matchesUsed}</span>{' '}
            similar <span className="font-medium">{dayTypeLabel}</span>{' '}
            day(s) from your history.
          </div>
        </div>
      </div>

      {/* Post-holiday override notice */}
      {isPostHoliday && (
        <div className="flex items-start gap-2 rounded-lg bg-orange-50 border border-orange-200 p-2">
          <span>⚠️</span>
          <span className="text-orange-800">
            <span className="font-medium">Post-holiday override active.</span>{' '}
            These days run longer because mail piles up during the holiday.
            Street time cap raised to 14 hrs for today's validation.
          </span>
        </div>
      )}

      {/* Boxholder notice */}
      {isBoxholderDay && (
        <div className="flex items-start gap-2 rounded-lg bg-yellow-50 border border-yellow-200 p-2">
          <span>📦</span>
          <div className="text-yellow-900">
            <span className="font-medium">{todayBoxholderCount > 1 ? `Boxholder x${todayBoxholderCount} route today.` : 'Boxholder route today.'}</span>{' '}
            {boxholderMatched
              ? 'Only past days with boxholder mail were used — boxholder routes take longer due to door-to-door delivery.'
              : 'Not enough past boxholder days yet; used all recent days as a fallback.'}
          </div>
        </div>
      )}

      {/* Matched days table */}
      {top.length > 0 && (
        <div>
          <div className="flex items-center gap-1 mb-1.5 font-medium text-gray-700">
            <span>🗓️</span>
            <span>Best-matching past days used:</span>
          </div>
          <div className="rounded-lg border border-green-200 overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-green-100 text-green-800">
                  <th className="text-left px-2 py-1.5 font-semibold">Date</th>
                  <th className="text-right px-2 py-1.5 font-semibold">Mail similarity</th>
                  <th className="text-right px-2 py-1.5 font-semibold">Weight</th>
                </tr>
              </thead>
              <tbody>
                {top.map((m, i) => (
                  <tr
                    key={m.date}
                    className={i % 2 === 0 ? 'bg-white' : 'bg-green-50'}
                  >
                    <td className="px-2 py-1.5 text-gray-700">{fmtDate(m.date)}</td>
                    <td className="px-2 py-1.5 text-right font-medium text-green-700">
                      {pct(m.matchScore)}
                    </td>
                    <td className="px-2 py-1.5 text-right text-gray-500">
                      {pct(m.weight / (top.reduce((s, x) => s + x.weight, 0) || 1))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-gray-500 leading-snug">
            "Mail similarity" = how closely today's DPS, flats, letters, parcels,
            and SPRs matched that day. Closer = more weight in the average.
          </p>
        </div>
      )}

      {/* Confidence */}
      <div className="flex items-center gap-2 pt-1 border-t border-green-100">
        <span>{badge}</span>
        <span>
          Prediction confidence:{' '}
          <span className={`font-medium ${confidenceColor}`}>{confidence}</span>
        </span>
        <span className="text-gray-400">
          ({matchesUsed} day{matchesUsed !== 1 ? 's' : ''} matched)
        </span>
      </div>

    </div>
  );
}
