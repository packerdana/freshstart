import { Crosshair } from 'lucide-react';
import Card from '../Card';
import { predictionScoreboard, routeOnlyAccuracy, clockToMinutes } from '../../../utils/endOfDayInsights';

const pretty = (v) => {
  const m = clockToMinutes(v);
  if (m === null) return v || '—';
  const h24 = Math.floor(m / 60); const min = String(m % 60).padStart(2, '0');
  return `${h24 % 12 || 12}:${min} ${h24 >= 12 ? 'PM' : 'AM'}`;
};
const missWords = (m) => (m === null ? '' : m === 0 ? 'right on it' : m > 0 ? `${m} min later than the number` : `${Math.abs(m)} min earlier than the number`);

/** Morning number scoreboard (Dana, Dec 17 2026). Standalone card:
 *  delete this file + its line in EndOfDayReport to remove it.
 *  Honesty rule: old stored predictions were the LAST LIVE estimate
 *  at completion, not the morning number, and are labeled that way. */
export default function MorningNumberScoreboardCard({ reportData }) {
  const i = reportData.insights || {};
  const board = predictionScoreboard(i.history || [], { todayDate: reportData.date, offRouteByDate: i.offRouteByDate || {}, casingByDate: i.casingByDate || {} });
  const morning = i.morningPrediction?.clockOut || null;
  const todayPredicted = morning || reportData.predictedClockOut;
  const acc = routeOnlyAccuracy(todayPredicted, reportData.actualClockOut, i.offRouteMinutes ?? reportData.workOffRouteTime ?? 0, i.casingMinutes ?? 0,
    { frozen: i.frozenCountingMinutes ?? i.countingMinutes ?? 0, final: i.countingMinutes ?? 0 });
  const todayMiss = acc ? acc.miss : null;
  const routeOnly = acc?.routeOnlyClockOutMinutes != null
    ? `${String(Math.floor(acc.routeOnlyClockOutMinutes / 60)).padStart(2, '0')}:${String(acc.routeOnlyClockOutMinutes % 60).padStart(2, '0')}` : null;
  if (todayMiss === null && !board.morning && !board.lastLive) return null;

  const Pool = ({ title, pool, note }) => pool && (
    <div className="bg-gray-50 rounded p-3">
      <div className="text-xs text-gray-600">{title} · last {pool.n} completed days</div>
      <div className="text-lg font-bold text-gray-900">
        Within 15 min {pool.within15} of {pool.n}
        <span className="text-sm font-semibold text-gray-600"> · average {pool.avgMiss > 0 ? `+${pool.avgMiss}` : pool.avgMiss} min</span>
      </div>
      <p className="text-xs text-gray-500 mt-1">{note}</p>
    </div>
  );

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <Crosshair className="w-5 h-5 text-gray-700" />
        <h3 className="font-bold text-gray-900">How Accurate Was the App?</h3>
      </div>
      {todayMiss !== null && (
        <p className="text-sm text-gray-800 mb-3">
          {morning ? 'Morning number' : 'Last live estimate'} <strong>{pretty(todayPredicted)}</strong>,
          clocked out <strong>{pretty(reportData.actualClockOut)}</strong>
          {acc.extraMinutes > 0 || acc.casingMinutes > 0 || acc.countingMinutes > 0
            ? <> — but {acc.extraMinutes > 0 && <><strong>{acc.extraMinutes} min</strong> of that was work off route (helping another route / collections), not counted</>}{acc.extraMinutes > 0 && (acc.casingMinutes > 0 || acc.countingMinutes > 0) && '; '}{acc.casingMinutes > 0 && <><strong>{acc.casingMinutes} min</strong> was casing another route, in the number and taken back out</>}{acc.casingMinutes > 0 && acc.countingMinutes > 0 && '; '}{acc.countingMinutes > 0 && <><strong>{acc.countingMinutes} min</strong> was counting mail for the 1838-C, taken back out of the day</>}. Route-only clock-out <strong>{pretty(routeOnly)}</strong>, {missWords(todayMiss)}.</>
            : <> — {missWords(todayMiss)}.</>}
          {!morning && ' No morning snapshot for today; that starts with the next day you run.'}
        </p>
      )}
      <div className="space-y-2">
        <Pool title="Morning number" pool={board.morning}
          note="The number frozen before you left the office. This is the real scoreboard; it fills in as snapshots accumulate." />
        <Pool title="Older days, last live estimate" pool={board.lastLive}
          note="Before snapshots, the app only saved what it last said at the end of the day, after waypoints and breaks had moved it. That flatters the app, so it is kept separate." />
      </div>
      <p className="text-xs text-gray-500 mt-2">Plus means the route ran later than the number. Recorded work off route is taken out of every day here. Assistance and excluded days left out.</p>
    </Card>
  );
}
