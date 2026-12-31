import { Route } from 'lucide-react';
import Card from '../Card';
import { whereTheDayWent } from '../../../utils/endOfDayInsights';

/** Where the day went (Dana, Dec 17 2026). Standalone card:
 *  delete this file + its line in EndOfDayReport to remove it. */
export default function WhereTheDayWentCard({ reportData }) {
  const i = reportData.insights || {};
  const r = whereTheDayWent({
    actualOfficeMinutes: reportData.officeTime722,
    predictedOfficeMinutes: reportData.predictedOfficeTime,
    actualLoadMinutes: i.actualLoadMinutes,
    estimatedLoadMinutes: i.estimatedLoadMinutes,
    actualStreetMinutes: reportData.actualStreetTime,
    predictedStreetMinutes: reportData.predictedStreetTime,
    actualPmOfficeMinutes: reportData.officeTime744,
    predictedPmOfficeMinutes: i.predictedPmOfficeMinutes,
    predictedClockOut: i.morningPrediction?.clockOut || reportData.predictedClockOut,
    actualClockOut: reportData.actualClockOut,
    offRouteMinutes: i.offRouteMinutes ?? reportData.workOffRouteTime ?? 0,
    casingMinutes: i.casingMinutes ?? 0,
    counting: { frozen: i.frozenCountingMinutes ?? i.countingMinutes ?? 0, final: i.countingMinutes ?? 0 },
  });
  if (!r) return null;
  const signed = (m) => (m > 0 ? `+${m}` : `${m}`);
  const tone = (m) => (m > 0 ? 'text-amber-700' : m < 0 ? 'text-green-700' : 'text-gray-700');

  return (
    <Card>
      <div className="flex items-center gap-2 mb-2">
        <Route className="w-5 h-5 text-gray-700" />
        <h3 className="font-bold text-gray-900">Where the Day Went</h3>
      </div>
      <p className="text-sm text-gray-800 mb-3">
        {r.pieces.map((p) => `${p.label.split(' (')[0].toLowerCase()} ${signed(p.minutes)}`).join(', ')}.
      </p>
      <table className="w-full text-sm">
        <tbody>
          {r.pieces.map((p) => (
            <tr key={p.key} className="border-b border-gray-200">
              <td className="py-2 px-2 text-gray-700">{p.label}
                <span className="text-xs text-gray-500"> · {p.actual} actual vs {p.predicted} predicted</span>
              </td>
              <td className={`text-right py-2 px-2 font-bold tabular-nums ${tone(p.minutes)}`}>{signed(p.minutes)} min</td>
            </tr>
          ))}
          {r.remainder !== null && r.remainder !== 0 && (
            <tr className="border-b border-gray-200">
              <td className="py-2 px-2 text-gray-700">Everything else
                <span className="text-xs text-gray-500"> · safe margin in the headline, start time, gaps. Not a piece of work</span>
              </td>
              <td className="text-right py-2 px-2 font-semibold text-gray-600 tabular-nums">{signed(r.remainder)} min</td>
            </tr>
          )}
          {r.offRouteMinutes > 0 && (
            <tr className="border-b border-gray-200">
              <td className="py-2 px-2 text-gray-700">Work off route
                <span className="text-xs text-gray-500"> · helping another route / collections, not this route and not in the number</span>
              </td>
              <td className="text-right py-2 px-2 font-semibold text-gray-600 tabular-nums">{r.offRouteMinutes} min, left out</td>
            </tr>
          )}
          {r.casingMinutes > 0 && (
            <tr className="border-b border-gray-200">
              <td className="py-2 px-2 text-gray-700">Casing another route
                <span className="text-xs text-gray-500"> · in the morning number and in the day, taken out of both for the grade</span>
              </td>
              <td className="text-right py-2 px-2 font-semibold text-gray-600 tabular-nums">{r.casingMinutes} min, in and out</td>
            </tr>
          )}
          {r.countingMinutes > 0 && (
            <tr className="border-b border-gray-200">
              <td className="py-2 px-2 text-gray-700">Counting mail (1838-C)
                <span className="text-xs text-gray-500"> · Line 23 time, in the morning number and in the day, taken out of both for the grade</span>
              </td>
              <td className="text-right py-2 px-2 font-semibold text-gray-600 tabular-nums">{r.countingMinutes} min, in and out</td>
            </tr>
          )}
          <tr>
            <td className="py-2 px-2 font-semibold text-gray-900">
              {r.clockMiss === null ? 'Pieces total' : `${r.offRouteMinutes > 0 || r.casingMinutes > 0 || r.countingMinutes > 0 ? 'Route-only clock-out' : 'Clock-out'} vs ${i.morningPrediction?.clockOut ? 'morning number' : 'predicted'}`}
            </td>
            <td className="text-right py-2 px-2 font-bold text-gray-900 tabular-nums">
              {signed(r.clockMiss === null ? r.piecesTotal : r.clockMiss)} min
            </td>
          </tr>
        </tbody>
      </table>
      <p className="text-xs text-gray-500 mt-2">
        Plus ran longer than predicted, minus shorter. Load is split out of street, never counted twice.
        {r.missing.length > 0 && ` Not recorded today: ${r.missing.join(', ')}.`}
      </p>
    </Card>
  );
}
