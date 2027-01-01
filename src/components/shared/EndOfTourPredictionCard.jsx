import { useState, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronUp, Clock, Coffee, AlertCircle, CheckCircle2 } from 'lucide-react';
import Card from './Card';
import Button from './Button';
import useBreakStore from '../../stores/breakStore';
import useRouteStore from '../../stores/routeStore';
import { addMinutes, formatTimeAMPM, parseLocalDate, getLocalDateString } from '../../utils/time';
import { computeEndOfTourTimes } from '../../utils/endOfTour';
import { declaredPausesFromAnswers } from '../../utils/examinationDay';
import { useDisplayPref } from '../../utils/displayPrefs';

/**
 * EndOfTourPredictionCard
 * 
 * Floating sticky card that shows:
 * - Real-time break/lunch status (10/10 break, 30/30 lunch, etc.)
 * - Dynamic End-of-Tour prediction based on:
 *   1. Current predicted clock-out time from the route
 *   2. Remaining break/lunch time (affects the earliest possible finish)
 * - Warnings if break/lunch time will push finish past normal out
 * - Collapse/expand toggle for screen space on mobile
 */
export default function EndOfTourPredictionCard({ prediction, routeStartTime, routeConfig }) {
  // Folded state is remembered on this phone (build .80, checklist
  // item 71): the card starts expanded until the carrier folds it
  // once, and from then on it starts folded, with the finish time
  // still on the folded line. No stored choice means expanded, so a
  // new carrier still sees what is inside the card. Every toggle
  // writes the choice through the display-prefs pattern.
  const [isCollapsed, setIsCollapsed] = useDisplayPref('endOfTourCollapsed');
  const [showManualBreakOptions, setShowManualBreakOptions] = useState(false);
  
  // Break/lunch state
  const lunchTime = useBreakStore((state) => state.lunchTime);
  const lunchActive = useBreakStore((state) => state.lunchActive);
  const breakTime = useBreakStore((state) => state.breakTime);
  const breakActive = useBreakStore((state) => state.breakActive);
  const breakType = useBreakStore((state) => state.breakType);
  const todaysBreaks = useBreakStore((state) => state.todaysBreaks);
  const breakEvents = useBreakStore((state) => state.breakEvents || []);
  // Today's stops, for the usual-pause picture: an anchored break or
  // lunch counts as taken once its stop is completed (build .72).
  const waypoints = useRouteStore((state) => state.waypoints);
  // The day's declared pauses (build .118, item 132): on a
  // no-waypoints 3999 day the End of Day answers ride the day's
  // stamp, and the card credits from them instead of anchors.
  // During the day there are no answers yet, so this is null and
  // the card is exactly as before. The stamp's two primitives
  // are selected (not the built object) so the store subscription
  // stays referentially stable.
  const examBreaksTaken = useRouteStore((state) => state.todayInputs?.dailyLog?.examinationDay?.breaksTaken ?? null);
  const examLunchTaken = useRouteStore((state) => state.todayInputs?.dailyLog?.examinationDay?.lunchTaken ?? null);
  const declaredPauses = useMemo(
    () => declaredPausesFromAnswers(examBreaksTaken, examLunchTaken),
    [examBreaksTaken, examLunchTaken]
  );
  const completeLunch = useBreakStore((state) => state.completeLunch);
  const completeBreak = useBreakStore((state) => state.completeBreak);
  
  // USPS break allocation tracking (30-min lunch, 10-min break #1, 10-min break #2)
  const lunchTaken = useBreakStore((state) => state.lunchTaken);
  const break1Taken = useBreakStore((state) => state.break1Taken);
  const break2Taken = useBreakStore((state) => state.break2Taken);
  
  // Current time for calculations
  const [now, setNow] = useState(new Date());
  
  // Prediction calculations — shared with the Waypoints screen's next
  // stop card (utils/endOfTour) so both always show the same number.
  // The anchor picture goes in too (.72): the route's usual pauses
  // plus today's stops, so an anchored pause the carrier has already
  // passed comes out of the late number.
  const predictions = useMemo(
    () =>
      computeEndOfTourTimes(prediction, routeStartTime, breakEvents, {
        usualPauses: routeConfig?.usualPauses ?? null,
        waypoints,
        declaredPauses,
      }),
    [prediction, routeStartTime, breakEvents, routeConfig, waypoints, declaredPauses]
  );

  // Update time every 10 seconds for real-time updates
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);

  // Displayed taken state (.72): the store's flags say what was
  // RECORDED (they feed the recorded-pause logic and stay untouched);
  // the credited-slot set from the shared computation adds the
  // usual pauses already passed, so the status line shows an
  // anchored break as done without writing anything back to the
  // break store.
  const creditedSlots = useMemo(
    () => new Set(predictions.creditedSlots || []),
    [predictions]
  );
  const lunchShownTaken = lunchTaken || creditedSlots.has('lunch');
  const break1ShownTaken = break1Taken || creditedSlots.has('break1');
  const break2ShownTaken = break2Taken || creditedSlots.has('break2');
  const allBreaksShownTaken = lunchShownTaken && break1ShownTaken && break2ShownTaken;

  // Calculate break/lunch display text
  // FIXED: Now shows USPS allocation tracking (Lunch, Break #1, Break #2)
  const breakLunchStatus = useMemo(() => {
    const lunchStatus = lunchShownTaken ? '✓ Lunch done' : '☐ Lunch';
    const break1Status = break1ShownTaken ? '✓ Break #1 done' : '☐ Break #1';
    const break2Status = break2ShownTaken ? '✓ Break #2 done' : '☐ Break #2';

    return `${lunchStatus} • ${break1Status} • ${break2Status}`;
  }, [lunchShownTaken, break1ShownTaken, break2ShownTaken]);

  // Warning: check if remaining break/lunch time will push finish past config "usual out"
  const shouldWarn = useMemo(() => {
    if (!predictions.latest || !routeConfig?.expectedOutTime) {
      return false;
    }

    // Parse expected out time (format: "HH:MM")
    const [h, m] = routeConfig.expectedOutTime.split(':').map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    const expectedOutMs = d.getTime();

    return predictions.latest.getTime() > expectedOutMs;
  }, [predictions.latest, routeConfig]);

  if (!prediction || !routeStartTime) {
    return null;
  }

  const formatClock = (date) => {
    if (!date) return '--:--';
    return formatTimeAMPM(date);
  };

  return (
    <div className="sticky top-0 z-40 px-4 pt-4 pb-2">
      <Card
        className={`
          border-2 transition-all
          ${shouldWarn 
            ? 'border-amber-500 bg-white shadow-md' 
            : 'border-blue-600 bg-white shadow-md'
          }
        `}
      >
        <div
          className="flex items-center justify-between cursor-pointer py-3 px-4"
          onClick={() => setIsCollapsed(!isCollapsed)}
        >
          <div className="flex items-center gap-3 flex-1">
            <Clock className="w-5 h-5 text-blue-600" />
            <div>
              <div className="text-xs font-semibold text-gray-600">END OF TOUR</div>
              <div className="text-2xl font-bold text-gray-900">
                {formatClock(predictions.earliest)}
                {/* Only show range if breaks/lunch remain. Once consumed, show single time. */}
                {predictions.earliest && predictions.latest && 
                  predictions.earliest.getTime() !== predictions.latest.getTime() &&
                  predictions.remainingBreakLunchMinutes > 0 && (
                    <span className="text-sm font-normal text-gray-600 ml-2">
                      – {formatClock(predictions.latest)}
                    </span>
                  )
                }
              </div>
            </div>
          </div>
          
          <button
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              setIsCollapsed(!isCollapsed);
            }}
          >
            {isCollapsed ? (
              <ChevronDown className="w-5 h-5 text-gray-600" />
            ) : (
              <ChevronUp className="w-5 h-5 text-gray-600" />
            )}
          </button>
        </div>

        {!isCollapsed && (
          <div className="px-4 pb-3 border-t border-gray-200/50 pt-3 space-y-3">
            {/* Break/Lunch Status */}
            <div className="flex items-start gap-3">
              <Coffee className="w-4 h-4 text-amber-600 mt-1 flex-shrink-0" />
              <div className="flex-1">
                <div className="text-xs font-semibold text-gray-600 mb-1">BREAK/LUNCH STATUS</div>
                <div className="text-sm font-medium text-gray-900">
                  {breakLunchStatus}
                </div>
                {/* Manual break/lunch checkoff for non-timer users */}
                {!breakActive && !lunchActive && (
                  <div className="mt-2 space-y-1">
                    <button
                      onClick={() => setShowManualBreakOptions(!showManualBreakOptions)}
                      className="text-xs text-blue-600 hover:text-blue-700 font-medium"
                    >
                      {showManualBreakOptions ? '▼' : '▶'} Mark breaks manually
                    </button>
                    {showManualBreakOptions && (
                      <div className="pl-2 pt-1 border-l-2 border-blue-200 space-y-1">
                        <button
                          onClick={async () => {
                            const minutes = prompt('How many minutes for lunch?\n\n(Default: 30 min)', '30');
                            if (minutes === null) return;
                            const mins = Math.max(0, parseInt(minutes, 10) || 30);
                            if (mins > 0) {
                              // Create a manual lunch entry
                              const endTime = Date.now();
                              const startTime = endTime - (mins * 60 * 1000);
                              useBreakStore.setState((state) => ({
                                waypointPausedSeconds: (state.waypointPausedSeconds || 0) + (mins * 60),
                                waypointPauseDate: getLocalDateString(),
                                breakEvents: [
                                  ...(state.breakEvents || []),
                                  {
                                    kind: 'lunch',
                                    label: 'Lunch (manual)',
                                    startTime,
                                    endTime,
                                    seconds: mins * 60,
                                  },
                                ],
                                todaysBreaksDate: getLocalDateString(),
                                todaysBreaks: [
                                  ...state.todaysBreaks,
                                  {
                                    type: 'Lunch',
                                    icon: '🍔',
                                    time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
                                    duration: `${mins}m`,
                                  },
                                ],
                              }));
                              setShowManualBreakOptions(false);
                            }
                          }}
                          className="block w-full text-left px-2 py-1 text-xs bg-blue-50 hover:bg-blue-100 rounded text-blue-700 font-medium"
                        >
                          ✓ Mark Lunch Done
                        </button>
                        <button
                          onClick={async () => {
                            const minutes = prompt('How many minutes for breaks?\n\n(Default: 20 min)', '20');
                            if (minutes === null) return;
                            const mins = Math.max(0, parseInt(minutes, 10) || 20);
                            if (mins > 0) {
                              // Create a manual break entry
                              const endTime = Date.now();
                              const startTime = endTime - (mins * 60 * 1000);
                              useBreakStore.setState((state) => ({
                                waypointPausedSeconds: (state.waypointPausedSeconds || 0) + (mins * 60),
                                waypointPauseDate: getLocalDateString(),
                                breakEvents: [
                                  ...(state.breakEvents || []),
                                  {
                                    kind: 'break',
                                    label: 'Break (manual)',
                                    startTime,
                                    endTime,
                                    seconds: mins * 60,
                                  },
                                ],
                                todaysBreaksDate: getLocalDateString(),
                                todaysBreaks: [
                                  ...state.todaysBreaks,
                                  {
                                    type: 'Break',
                                    icon: '⏸️',
                                    time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
                                    duration: `${mins}m`,
                                  },
                                ],
                              }));
                              setShowManualBreakOptions(false);
                            }
                          }}
                          className="block w-full text-left px-2 py-1 text-xs bg-blue-50 hover:bg-blue-100 rounded text-blue-700 font-medium"
                        >
                          ✓ Mark Breaks Done
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Prediction Details */}
            {/* Show range only if breaks remain. Once all breaks used, show single prediction. */}
            {!allBreaksShownTaken ? (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-gray-50 border border-gray-200 rounded p-2">
                  <div className="text-gray-600 font-semibold">Earliest</div>
                  <div className="text-lg font-bold text-blue-600">
                    {formatClock(predictions.earliest)}
                  </div>
                  <div className="text-gray-600 text-xs mt-1">All breaks during route</div>
                </div>
                
                <div className="bg-gray-50 border border-gray-200 rounded p-2">
                  <div className="text-gray-600 font-semibold">Latest</div>
                  <div className="text-lg font-bold text-blue-600">
                    {formatClock(predictions.latest)}
                  </div>
                  <div className="text-gray-600 text-xs mt-1">
                    +{Math.round(predictions.remainingBreakLunchMinutes)}min
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-gray-50 border border-gray-200 rounded p-2 text-xs">
                <div className="text-gray-600 font-semibold">All breaks taken</div>
                <div className="text-lg font-bold text-green-600 mt-1">
                  {formatClock(predictions.earliest)}
                </div>
                <div className="text-gray-600 text-xs mt-1">✓ Your predicted clock-out time</div>
              </div>
            )}

            {/* Warning Banner - only show if breaks remain and would push past expected out time */}
            {shouldWarn && !allBreaksShownTaken && (
              <div className="bg-amber-100 border border-amber-300 rounded p-3 flex gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-amber-900">
                  <div className="font-semibold">Break/lunch may extend your day</div>
                  <div className="text-xs text-amber-800 mt-1">
                    Remaining time could push your finish to {formatClock(predictions.latest)} 
                    (vs usual {routeConfig?.expectedOutTime})
                  </div>
                </div>
              </div>
            )}

            {/* Smart Tips */}
            {!allBreaksShownTaken ? (
              <div className="text-xs text-gray-600 bg-gray-50 rounded p-2 italic">
                💡 Tip: Take breaks during your route to keep your earliest time stable
              </div>
            ) : (
              <div className="text-xs text-green-700 bg-green-50 rounded p-2 italic">
                ✓ All breaks taken. You're locked in at {formatClock(predictions.earliest)}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
