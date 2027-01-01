import { CheckCircle, Package, Clock, Calendar, AlertCircle, FileText, TrendingUp, Target } from 'lucide-react';
import { formatMinutesAsTime } from '../../utils/time';
import { EXAMINATION_EOD_LINE } from '../../utils/examinationDay';
import { helpingSuffix } from '../../utils/offRoute';
import { calculatePercentToStandard } from '../../utils/percentToStandard';
import { sprsForOffice } from '../../utils/sprSplit';
import Card from './Card';
import Button from './Button';
import WhereTheDayWentCard from './eod/WhereTheDayWentCard';
import MorningNumberScoreboardCard from './eod/MorningNumberScoreboardCard';
import SlowestStretchCard from './eod/SlowestStretchCard';
import EstimatedPayCard from './eod/EstimatedPayCard';
import DayDetailsCard from './eod/DayDetailsCard';
import SegmentFlagsCard from './eod/SegmentFlagsCard';
import AutoEndedOffRouteCard from './eod/AutoEndedOffRouteCard';

export default function EndOfDayReport({ reportData, onClose }) {
  const {
    date,
    routeNumber,
    mailVolumes,
    predictedOfficeTime,
    actualOfficeTime,
    officeTime722,
    officeTime744,
    predictedStreetTime,
    actualStreetTime,
    evaluatedStreetTime,
    predictedClockOut,
    actualClockOut,
    officeTime,
    pmOfficeTime,
    overtime,
    penaltyOvertime,
    workOffRouteTime,
    helpingRoutes,
    casingBlocks,
    handCountedVolumes,
    countMarked,
    countingMinutes,
    examinationDay,
    auxiliaryAssistance,
    mailNotDelivered,
    notes,
    weekTotal,
    sprHandling,
  } = reportData;

  // Calculate % to Standard for office performance. SPRs enter
  // through the route's SPR handling answer (Dec 27, 2026): a
  // carrier who loads them straight to the truck never cased
  // them, so the evening grade prices zero, exactly as the
  // morning office estimate did. A missing answer reads 'case'.
  let officePerformance = null;
  if (mailVolumes && officeTime722 > 0 && (mailVolumes.letters > 0 || mailVolumes.flats > 0)) {
    officePerformance = calculatePercentToStandard(
      mailVolumes.letters,
      mailVolumes.flats,
      officeTime722,
      sprsForOffice(mailVolumes.sprs || 0, sprHandling),
      predictedOfficeTime // Use predicted time as the standard, not DOIS formula
    );
  }

  const formatDate = (dateString) => {
    const d = new Date(dateString + 'T00:00:00');
    return d.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric'
    });
  };

  const calculateVariance = (predicted, actual) => {
    if (predicted === null || predicted === undefined || actual === null || actual === undefined) return null;
    const diff = actual - predicted;
    return diff;
  };

  const formatVariance = (varianceMinutes) => {
    if (varianceMinutes === null || varianceMinutes === undefined) return null;
    const sign = varianceMinutes > 0 ? '+' : varianceMinutes < 0 ? '-' : '';
    return `${sign}${formatMinutesAsTime(Math.abs(varianceMinutes))}`;
  };

  const officeVariance = calculateVariance(predictedOfficeTime, actualOfficeTime);
  const streetVariance = calculateVariance(predictedStreetTime, actualStreetTime);
  // Dana, Dec 17 2026: street variance is actual vs predicted only.
  // Evaluated stays on the table for reference, it is not the variance base.
  const hasStreetVariance = streetVariance !== null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
                <CheckCircle className="w-7 h-7 text-green-600" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-gray-900">End of Day Report</h2>
                <p className="text-sm text-gray-600">Route {routeNumber || 'N/A'}</p>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-500">Date</div>
              <div className="text-sm font-semibold text-gray-900">{formatDate(date)}</div>
            </div>
          </div>

          <div className="space-y-4">
            <Card>
              <div className="flex items-center gap-2 mb-3">
                <Package className="w-5 h-5 text-gray-700" />
                <h3 className="font-bold text-gray-900">Mail Volumes</h3>
              </div>
              <div className="grid grid-cols-4 gap-2 text-sm">
                <div className="bg-gray-50 p-2 rounded text-center">
                  <div className="text-xs text-gray-600 mb-1">Parcels</div>
                  <div className="text-lg font-bold text-gray-900">{mailVolumes.parcels}</div>
                </div>
                <div className="bg-gray-50 p-2 rounded text-center">
                  <div className="text-xs text-gray-600 mb-1">Flats</div>
                  <div className="text-lg font-bold text-gray-900">{mailVolumes.flats}</div>
                </div>
                <div className="bg-gray-50 p-2 rounded text-center">
                  <div className="text-xs text-gray-600 mb-1">Letters</div>
                  <div className="text-lg font-bold text-gray-900">{mailVolumes.letters}</div>
                </div>
                <div className="bg-gray-50 p-2 rounded text-center">
                  <div className="text-xs text-gray-600 mb-1">SPRs</div>
                  <div className="text-lg font-bold text-gray-900">{mailVolumes.sprs}</div>
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-5 h-5 text-gray-700" />
                <h3 className="font-bold text-gray-900">USPS Operation Time Summary</h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b-2 border-gray-300">
                      <th className="text-left py-2 px-2 font-semibold text-gray-700">Operation Code</th>
                      <th className="text-right py-2 px-2 font-semibold text-gray-700">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {officeTime722 > 0 && (
                      <tr className="border-b border-gray-200">
                        <td className="py-2 px-2">
                          <div className="font-medium text-gray-900">722 - Office Time (AM)</div>
                          <div className="text-xs text-gray-500">Casing, pull down, safety talk</div>
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {formatMinutesAsTime(officeTime722)}
                        </td>
                      </tr>
                    )}
                    <tr className="border-b border-gray-200 bg-green-50">
                      <td className="py-2 px-2">
                        <div className="font-medium text-gray-900">721 - Street Time</div>
                        <div className="text-xs text-gray-500">Motorized delivery</div>
                      </td>
                      <td className="text-right py-2 px-2 font-semibold text-green-700 tabular-nums">
                        {actualStreetTime ? formatMinutesAsTime(actualStreetTime) : 'N/A'}
                      </td>
                    </tr>
                    {officeTime744 > 0 && (
                      <tr className="border-b border-gray-200">
                        <td className="py-2 px-2">
                          <div className="font-medium text-gray-900">744 - Office Time (PM)</div>
                          <div className="text-xs text-gray-500">Post-trip, vehicle inspection</div>
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {formatMinutesAsTime(officeTime744)}
                        </td>
                      </tr>
                    )}
                    {/* The old Work Off Route table row is gone
                        (Dana, Dec 27, 2026): it showed the same
                        helping minutes the Special Conditions card
                        below shows as "Helping other routes". One
                        place only. Display fold, no math changed. */}
                    {penaltyOvertime > 0 && (
                      <tr className="border-b-2 border-amber-300 bg-amber-50">
                        <td className="py-2 px-2">
                          <div className="font-medium text-amber-900">Penalty Overtime</div>
                          <div className="text-xs text-amber-600">Over 10 hrs or 56 hrs/week</div>
                        </td>
                        <td className="text-right py-2 px-2 font-bold text-amber-700 tabular-nums">
                          {formatMinutesAsTime(penaltyOvertime)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-5 h-5 text-gray-700" />
                <h3 className="font-bold text-gray-900">Time Comparisons</h3>
              </div>

              <div className="space-y-4">
                {(predictedOfficeTime !== null && predictedOfficeTime !== undefined) && (
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-sm font-semibold text-gray-700">Office Time</span>
                      {officeVariance !== null && (
                        <span className={`text-xs font-medium px-2 py-1 rounded ${
                          officeVariance > 0 ? 'bg-amber-100 text-amber-700' : officeVariance < 0 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                        }`}>
                          {formatVariance(officeVariance)}
                        </span>
                      )}
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-300">
                          <th className="text-left py-1 px-2 text-xs font-semibold text-gray-600">Type</th>
                          <th className="text-right py-1 px-2 text-xs font-semibold text-gray-600">Time</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-gray-200">
                          <td className="py-2 px-2 text-gray-700">Predicted</td>
                          <td className="text-right py-2 px-2 font-semibold text-blue-700 tabular-nums">
                            {formatMinutesAsTime(predictedOfficeTime)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2 px-2 text-gray-700">Actual</td>
                          <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                            {actualOfficeTime ? formatMinutesAsTime(actualOfficeTime) : 'N/A'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}

                <div>
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-sm font-semibold text-gray-700">Street Time</span>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-300">
                        <th className="text-left py-1 px-2 text-xs font-semibold text-gray-600">Type</th>
                        <th className="text-right py-1 px-2 text-xs font-semibold text-gray-600">Time</th>
                        {hasStreetVariance && <th className="text-right py-1 px-2 text-xs font-semibold text-gray-600">Variance vs Predicted</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {predictedStreetTime && (
                        <tr className="border-b border-gray-200">
                          <td className="py-2 px-2 text-gray-700">Predicted</td>
                          <td className="text-right py-2 px-2 font-semibold text-blue-700 tabular-nums">
                            {formatMinutesAsTime(predictedStreetTime)}
                          </td>
                          {hasStreetVariance && <td></td>}
                        </tr>
                      )}
                      <tr className={evaluatedStreetTime ? 'border-b border-gray-200' : ''}>
                        <td className="py-2 px-2 text-gray-700">Actual</td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {actualStreetTime ? formatMinutesAsTime(actualStreetTime) : 'N/A'}
                        </td>
                        {hasStreetVariance && (
                          <td className="text-right py-2 px-2">
                            <span className={`text-xs font-medium px-2 py-1 rounded ${
                              streetVariance > 0 ? 'bg-amber-100 text-amber-700' : streetVariance < 0 ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                            }`}>
                              {formatVariance(streetVariance)}
                            </span>
                          </td>
                        )}
                      </tr>
                      {evaluatedStreetTime && (
                        <tr className="bg-indigo-50">
                          <td className="py-2 px-2 text-indigo-900 font-medium">Evaluated</td>
                          <td className="text-right py-2 px-2 font-semibold text-indigo-700 tabular-nums">
                            {formatMinutesAsTime(evaluatedStreetTime)}
                          </td>
                          {hasStreetVariance && <td></td>}
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>

            {/* Dana Dec 17 2026: three standalone cards, remove any one by deleting its line + file. */}
            <WhereTheDayWentCard reportData={reportData} />
            <MorningNumberScoreboardCard reportData={reportData} />
            <SlowestStretchCard reportData={reportData} />
            {/* Estimated pay (Dana, Dec 23 2026): standalone card, renders nothing unless pay is fully set up. */}
            <EstimatedPayCard reportData={reportData} />
            {/* Day details (Dana, Dec 25 2026): lunch taken out, the No lunch taken switch, and the short-day leave marks. Standalone card. */}
            <DayDetailsCard reportData={reportData} />
            {/* Segment times that look off (Dana, Dec 26 2026): today's wild segment samples, flagged only, carrier taps to toss. Standalone card. */}
            <SegmentFlagsCard reportData={reportData} />
            {/* Off-route sessions the app ended on its own today (build .110, item 114): flagged by name, minutes fixable on the spot. Standalone card, renders nothing when there are none. */}
            <AutoEndedOffRouteCard items={reportData.autoEndedOffRoute} />

            {/* Today's timeline (Dana, Dec 24 2026): every timer block
                the day ran, in order, so a forgotten Back Out or any
                other missed tap is visible before the day is filed
                away. Plain list, read-only. */}
            {Array.isArray(reportData.timeline) && reportData.timeline.length > 0 && (
              <Card>
                <div className="flex items-center gap-2 mb-3">
                  <Clock className="w-5 h-5 text-gray-700" />
                  <h3 className="font-bold text-gray-900">Today's timeline</h3>
                </div>
                <div className="space-y-2">
                  {reportData.timeline.map((seg, i) => (
                    <div key={`${seg.code}-${seg.startTime}-${i}`} className="flex items-center justify-between text-sm border-b border-gray-100 pb-2 last:border-0 last:pb-0">
                      <div>
                        <span className="font-semibold text-gray-900">{seg.code} {seg.codeName}</span>
                        <span className="text-gray-500 ml-2">
                          {new Date(seg.startTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                          {' to '}
                          {seg.endTime
                            ? new Date(seg.endTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
                            : 'still running'}
                        </span>
                      </div>
                      <div className="font-semibold text-gray-900 tabular-nums">{seg.minutes} min</div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {officePerformance && (
              <Card className="bg-gradient-to-br from-indigo-50 to-blue-50 border-2 border-indigo-200">
                <div className="flex items-center gap-2 mb-4">
                  <Target className="w-5 h-5 text-indigo-600" />
                  <h3 className="font-bold text-gray-900">Office Performance (% to Standard)</h3>
                </div>

                <div className="bg-white/70 rounded-lg p-4 text-center mb-3">
                  <p className="text-xs text-gray-600 mb-2">USPS DOIS 18/8 Standard</p>
                  <p className={`text-4xl font-bold ${
                    officePerformance.isFast ? 'text-green-600' :
                    officePerformance.isSlow ? 'text-red-600' : 'text-blue-600'
                  }`}>
                    {officePerformance.percentToStandard}% {officePerformance.arrow}
                  </p>
                  <p className="text-sm text-gray-700 mt-2">
                    {officePerformance.isFast ? (
                      <span className="text-green-700 font-semibold">
                        {Math.abs(officePerformance.variance)} minutes faster than standard
                      </span>
                    ) : officePerformance.isSlow ? (
                      <span className="text-red-700 font-semibold">
                        {Math.abs(officePerformance.variance)} minutes slower than standard
                      </span>
                    ) : (
                      <span className="text-blue-700 font-semibold">
                        On standard
                      </span>
                    )}
                  </p>
                  {/* Dana Dec 17 2026: actual must sit next to the percent, not only
                      in the table's last row. The app captures ONE 722 total
                      (clock-in to leave-office, minus recorded load-truck time);
                      letters/flats/pull-down are never timed separately, so the
                      component Actual cells below are honestly dashes. */}
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <div className="bg-gray-50 rounded p-2">
                      <div className="text-xs text-gray-600">Your actual (722)</div>
                      <div className="text-xl font-bold text-gray-900 tabular-nums">{officePerformance.actualMinutes} min</div>
                    </div>
                    <div className="bg-gray-50 rounded p-2">
                      <div className="text-xs text-gray-600">{predictedOfficeTime > 0 ? 'Standard used (predicted office)' : 'Standard used (DOIS)'}</div>
                      <div className="text-xl font-bold text-gray-900 tabular-nums">{officePerformance.standardTotal} min</div>
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 mt-2">
                    Actual 722 is clock-in to leaving the office, minus recorded load-truck time. It includes casing, pull-down and fixed tasks, not PM office.
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b-2 border-gray-300">
                        <th className="text-left py-2 px-2 font-semibold text-gray-700">Component</th>
                        <th className="text-right py-2 px-2 font-semibold text-gray-700">Standard</th>
                        <th className="text-right py-2 px-2 font-semibold text-gray-700">Actual</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-gray-200">
                        <td className="py-2 px-2">
                          <div className="font-medium text-gray-900">Letters</div>
                          <div className="text-xs text-gray-500">{officePerformance.letterPieces} pcs @ 18/min</div>
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {officePerformance.letterMinutes} min
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          -
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200">
                        <td className="py-2 px-2">
                          <div className="font-medium text-gray-900">Flats</div>
                          <div className="text-xs text-gray-500">{officePerformance.flatPieces} pcs @ 8/min</div>
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {officePerformance.flatMinutes} min
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          -
                        </td>
                      </tr>
                      <tr className="border-b border-gray-200">
                        <td className="py-2 px-2">
                          <div className="font-medium text-gray-900">Pull-down</div>
                          <div className="text-xs text-gray-500">{officePerformance.totalPieces} pcs @ 70/min</div>
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          {officePerformance.pullDownMinutes} min
                        </td>
                        <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                          -
                        </td>
                      </tr>
                      {/* Fixed tasks row (Dana, Dec 27, 2026): the rest of
                          the standard used, so the itemized rows add up
                          to the Total below. The figure comes from
                          calculatePercentToStandard (total minus the
                          DOIS split); the Actual cell is a dash like the
                          other components, because the app records one
                          722 total and never times the pieces apart. */}
                      {officePerformance.fixedTasksMinutes > 0 && (
                        <tr className="border-b border-gray-200">
                          <td className="py-2 px-2">
                            <div className="font-medium text-gray-900">Fixed tasks</div>
                            <div className="text-xs text-gray-500">Vehicle check, hot case, accountables, and other fixed office work</div>
                          </td>
                          <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                            {officePerformance.fixedTasksMinutes} min
                          </td>
                          <td className="text-right py-2 px-2 font-semibold text-gray-900 tabular-nums">
                            -
                          </td>
                        </tr>
                      )}
                      <tr className="bg-indigo-50">
                        <td className="py-2 px-2">
                          <div className="font-bold text-indigo-900">Total</div><div className="text-xs text-gray-500">Standard used vs your actual 722</div>
                        </td>
                        <td className="text-right py-2 px-2 font-bold text-indigo-700 tabular-nums">
                          {officePerformance.standardTotal} min
                        </td>
                        <td className="text-right py-2 px-2 font-bold text-indigo-700 tabular-nums">
                          {officePerformance.actualMinutes} min
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 p-2 bg-blue-50 border border-blue-300 rounded text-xs">
                  <p className="text-blue-800">
                    <strong>Note:</strong> Letters, flats and pull-down above are the DOIS standard split.
                    Fixed tasks is the rest of the standard used, the fixed office work inside the predicted office time that does not grow with the mail.
                    The app records one 722 total, it does not time those pieces separately, so their Actual cells are dashes rather than invented numbers.
                    For carrier reference only, not contractually binding.
                  </p>
                </div>
              </Card>
            )}

            {!officePerformance && mailVolumes && (mailVolumes.letters > 0 || mailVolumes.flats > 0) && (
              <Card className="bg-gray-50 border border-gray-200">
                <div className="flex items-center gap-2 mb-2">
                  <Target className="w-5 h-5 text-gray-500" />
                  <h3 className="font-bold text-gray-900">Office Performance (% to Standard)</h3>
                </div>
                <p className="text-sm text-gray-700">Your actual (722): <span className="font-bold">—</span> No 722 time was captured today, so there is no percent to show.</p>
              </Card>
            )}

            {weekTotal > 0 && (
              <Card className="bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-semibold text-blue-900">Week Total Hours</span>
                  <span className="text-2xl font-bold text-blue-900">{formatMinutesAsTime(weekTotal)}</span>
                </div>
              </Card>
            )}

            {(auxiliaryAssistance || mailNotDelivered || workOffRouteTime > 0 || (casingBlocks && casingBlocks.length > 0) || handCountedVolumes || countMarked || examinationDay) && (
              <Card className="border-amber-200 bg-amber-50">
                <div className="flex items-center gap-2 mb-3">
                  <AlertCircle className="w-5 h-5 text-amber-700" />
                  <h3 className="font-bold text-amber-900">Special Conditions</h3>
                </div>
                <div className="space-y-2">
                  {auxiliaryAssistance && (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>Received auxiliary assistance</span>
                    </div>
                  )}
                  {/* Help given, beside help received (Dana, Dec 25,
                      2026): the day's recorded 736/732 time, with the
                      route named when it was entered at the relay
                      start. Both directions on the record, both paid. */}
                  {workOffRouteTime > 0 && (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>Helping other routes: {formatMinutesAsTime(workOffRouteTime)}{helpingSuffix(helpingRoutes)}</span>
                    </div>
                  )}
                  {/* Casing another route (build .111, item 129):
                      one line per morning block, in Dana's shape
                      ("Cased Route 24: 40 min"), naming the route
                      he picked or typed on the Office screen. A
                      block Start Route closed for him is flagged
                      on its line, the way .110 flags its backstop
                      closures. A folded block (he ended up carrying
                      the cased route) is his own office time and
                      does not appear here; TodayScreen passes only
                      the blocks that stayed help. */}
                  {(casingBlocks || []).map((block, idx) => (
                    <div key={`casing-${idx}`} className="flex items-start gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full mt-1.5"></div>
                      <span>
                        Cased {block.route}: {block.minutes} min
                        {block.autoEnded && (
                          <span className="block text-xs text-amber-700">
                            The timer was still running when you tapped Start Route, so the app closed it there.
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                  {/* Counted by hand (build .115, item 131): the
                      day's letters and flats were hand counted
                      piece by piece, inspection week, and the
                      volumes on this report are the footage those
                      pieces convert to. The line explains the day
                      to anyone reading it later, a steward
                      included. */}
                  {handCountedVolumes && (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>Volumes hand counted today</span>
                    </div>
                  )}
                  {/* The 1838-C mark (build .117, item 133): the
                      day is labeled on its own report, so the
                      record says the morning was counted. With
                      Line 23 minutes entered (item 134), the
                      counting line names them; the minutes are
                      out of the day's office time above and stay
                      paid time. */}
                  {countMarked && (countingMinutes > 0 ? (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>Counting mail (1838-C): {countingMinutes} min</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>1838-C count day</span>
                    </div>
                  ))}
                  {/* The 3999 mark (build .118, item 132): the
                      day ran under an examiner, and the report
                      says so on its face. The day's street time
                      is out of the street averages, and Stats
                      keeps a pull-out of the day. */}
                  {examinationDay && (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>{EXAMINATION_EOD_LINE}</span>
                    </div>
                  )}
                  {mailNotDelivered && (
                    <div className="flex items-center gap-2 text-sm text-amber-800">
                      <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                      <span>Mail brought back to office</span>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {notes && (
              <Card className="bg-gray-50">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="w-5 h-5 text-gray-700" />
                  <h3 className="font-bold text-gray-900">Notes</h3>
                </div>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{notes}</p>
              </Card>
            )}
          </div>

          <div className="mt-6 pt-6 border-t border-gray-200">
            <Button onClick={onClose} className="w-full">
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
