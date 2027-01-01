import { useState, useEffect, useMemo } from 'react';
import { format } from 'date-fns';
import Card from '../shared/Card';
import Button from '../shared/Button';
import StreetTimeHistoryScreen from './StreetTimeHistoryScreen';
import useRouteStore from '../../stores/routeStore';
import useFixDayStore from '../../stores/fixDayStore';
import useBreakStore from '../../stores/breakStore';
import { formatMinutesAsTime, parseLocalDate, formatTimeAMPM, getLocalDateString } from '../../utils/time';
import { workweekHours, recentWorkweeks } from '../../utils/routeStats';
// Office Performance (% to Standard) removed (was confusing/inaccurate)
import { calculateFullDayPrediction } from '../../services/predictionService';
import useAuthStore from '../../stores/authStore';
import { loadSetupProfile, officeTimeBasisOf } from '../../utils/setupProfile';
import { effectiveBoxholderCount } from '../../utils/boxholderCounts';
import { getRouteHistory } from '../../services/routeHistoryService';
import { getOperationCodesForDate } from '../../services/streetTimeHistoryService';
import { formatUtcAsChicago } from '../../utils/timezone';
import { deriveOfficeTimeMinutes, findFirst721 } from '../../utils/deriveOfficeTime';
import { offRouteService } from '../../services/offRouteService';
import { offRouteByDate } from '../../utils/offRoute';
import { casingService } from '../../services/casingService';
import { casingByDate, carveOfficeMinutes, mergeCasingIntoOffRouteMap } from '../../utils/casing';
import { carveCountingMinutes, countingMinutesOf } from '../../utils/countMark';
import { Clock, AlertTriangle, DollarSign } from 'lucide-react';
import { estimatePaycheckTotals, formatMoney } from '../../utils/payEstimate';
import { ARTICLE_8_QA_URL } from '../../utils/resourceShelf';
import DocumentViewer from '../shared/DocumentViewer';
import AddMissedDay from '../shared/AddMissedDay';

function formatDurationMinutes(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return '--';
  const abs = Math.abs(Math.round(totalMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

// The History tab (checklist item 102, Build 2; the tab's internal id
// stays 'stats', its label is History since 2026.12.101). What lives
// here: the carrier's day list across every route they have a record
// for (StreetTimeHistoryScreen, carrier-level since this build), the
// Today card, and the pay cards. The pay cards' scope is the SELECTED
// route's days only, exactly as their computation has always been;
// each card says so on its face, because the day list above them now
// spans routes and the two scopes must never blur. Every route-level
// card that used to stack below the pay cards moved to the per-route
// Stats panel on the Routes tab in this build; that panel is their
// only home now.
export default function StatsScreen() {
  const { history, currentRoute, todayInputs, loading, error, getCurrentRouteConfig, currentRouteId, waypoints, routes, loadRouteHistory } = useRouteStore();

  const [currentTime, setCurrentTime] = useState(new Date());
  // The Paycheck card's Article 8 document, open in the in-app
  // viewer (build .123, checklist item 143).
  const [showArticle8Doc, setShowArticle8Doc] = useState(false);
  // Recorded 732/736 by date: out of every clock-out accuracy number.
  const [offRouteMap, setOffRouteMap] = useState({});
  // Casing another route by date (build .111): kept OUT of the
  // accuracy map above (the live prediction contains the casing
  // minutes, so the error math must not subtract them a second
  // time), and merged into a pay-only map below, because the
  // minutes ARE paid and belong inside "Helping other routes".
  const [casingMap, setCasingMap] = useState({});
  // Hours by Week needs more than the store's latest 90 rows can
  // guarantee, so Stats reads 200 rows for that card. The Paycheck
  // card's year-to-date needs every logged day since January 1,
  // so the same fetch asks for enough rows to reach January 1
  // (at most one row per day), never fewer than the 200.
  const [hoursHistory, setHoursHistory] = useState(null);
  // Add a missed day (checklist item 60): the Paycheck card's
  // entry point. Saving bumps hoursRefreshTick so this screen's
  // own hours fetch reruns and every pay surface on it (Hours by
  // Week, the workweek card, the Paycheck totals) picks the new
  // day up at once.
  const [showAddMissedDay, setShowAddMissedDay] = useState(false);
  const [hoursRefreshTick, setHoursRefreshTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const nowForLimit = new Date();
    const daysSinceJan1 = Math.round(
      (Date.UTC(nowForLimit.getFullYear(), nowForLimit.getMonth(), nowForLimit.getDate())
        - Date.UTC(nowForLimit.getFullYear(), 0, 1)) / 86400000,
    );
    const historyLimit = Math.max(200, daysSinceJan1 + 1);
    if (currentRouteId) getRouteHistory(currentRouteId, historyLimit)
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setHoursHistory(rows); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentRouteId, hoursRefreshTick]);
  useEffect(() => {
    let cancelled = false;
    if (currentRouteId) offRouteService.fetchOffRouteRows(currentRouteId)
      .then((rows) => { if (!cancelled) setOffRouteMap(offRouteByDate(rows)); });
    return () => { cancelled = true; };
  }, [currentRouteId]);
  useEffect(() => {
    let cancelled = false;
    if (currentRouteId) casingService.fetchCasingRows(currentRouteId)
      .then((rows) => { if (!cancelled) setCasingMap(casingByDate(rows)); });
    return () => { cancelled = true; };
  }, [currentRouteId]);
  const [todayPrediction, setTodayPrediction] = useState(null);

  // Today's timeline
  const [todayOps, setTodayOps] = useState([]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Ensure history is loaded when visiting History (mobile users often jump here first)
  useEffect(() => {
    if (!currentRouteId) return;
    if (loading) return;
    if (history && history.length > 0) return;
    if (typeof loadRouteHistory !== 'function') return;

    loadRouteHistory(currentRouteId);
  }, [currentRouteId, loading, history?.length, loadRouteHistory]);

  useEffect(() => {
    async function loadPrediction() {
      const hasInput = todayInputs.dps || todayInputs.flats || todayInputs.letters || todayInputs.parcels || todayInputs.sprs;
      if (!hasInput) {
        setTodayPrediction(null);
        return;
      }

      const todayMail = {
        dps: todayInputs.dps || 0,
        flats: todayInputs.flats || 0,
        letters: todayInputs.letters || 0,
        parcels: todayInputs.parcels || 0,
        sprs: todayInputs.sprs || 0,
        curtailed: 0,
        safetyTalk: todayInputs.safetyTalk || 0,
        hasBoxholder: todayInputs.hasBoxholder || false,
        boxholderCount: effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder),
        casedBoxholderCount: effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder),
      };

      const routeConfig = getCurrentRouteConfig?.() || {};
      const effectiveStartTime = todayInputs.startTimeOverride || routeConfig?.startTime || '07:30';
      const routeConfigForPrediction = { ...routeConfig, startTime: effectiveStartTime };

      try {
        const pred = await calculateFullDayPrediction(
          todayMail,
          routeConfigForPrediction,
          history || [],
          waypoints || [],
          currentRouteId,
          Math.round((useBreakStore.getState().waypointPausedSeconds || 0) / 60),
          // Timestamped breaks, so live waypoint pace never counts a
          // break or lunch as slow pace (Dec 17, 2026).
          { breakEvents: useBreakStore.getState().breakEvents || [] },
          null,
          // Same office-time basis the carrier picked (Today /
          // Settings), so History never shows a different morning
          // number than Today does (Dec 23, 2026). Today's casing
          // minutes ride too (build .111), so this prediction
          // holds them exactly like Today's does and the error
          // below stays own-route only. Today's Line 23 counting
          // minutes ride the same way (build .117, item 134).
          { officeTimeBasis: officeTimeBasisOf(loadSetupProfile(useAuthStore.getState().user)), casingMinutes: casingMap[getLocalDateString()]?.helpMinutes || 0, countingMinutes: countingMinutesOf(todayInputs?.dailyLog) }
        );
        setTodayPrediction(pred);
      } catch (e) {
        console.warn('[StatsScreen] Failed to calculate today prediction:', e?.message || e);
        setTodayPrediction(null);
      }
    }

    loadPrediction();
  }, [todayInputs, history, waypoints, currentRouteId, getCurrentRouteConfig, casingMap]);

  useEffect(() => {
    async function loadTodayOps() {
      if (!currentRouteId) return;
      const today = getLocalDateString();
      try {
        const rows = await getOperationCodesForDate(currentRouteId, today);
        setTodayOps(Array.isArray(rows) ? rows : []);
      } catch (e) {
        console.warn('[StatsScreen] Failed to load today operation codes:', e?.message || e);
        setTodayOps([]);
      }
    }

    loadTodayOps();
  }, [currentRouteId]);

  const todayStats = useMemo(() => {
    const predClockOut = todayPrediction?.clockOutTime ? new Date(todayPrediction.clockOutTime) : null;

    // Actual clock-out (set when the user ends the day). Stored as HH:MM.
    let actualClockOut = null;
    const actualClockOutStr = String(todayInputs.actualClockOut || '').trim();
    if (actualClockOutStr && /^\d{1,2}:\d{2}$/.test(actualClockOutStr)) {
      const [hh, mm] = actualClockOutStr.split(':').map(Number);
      const base = new Date(currentTime);
      base.setHours(hh, mm, 0, 0);
      actualClockOut = base;
    }

    // Minutes until predicted clock-out. Negative means we're past predicted time.
    const minutesUntilClockOut = predClockOut ? Math.round((predClockOut - currentTime) / 1000 / 60) : null;

    // Prediction error once the day is ended (actual - predicted).
    const predictionErrorMinutes = (actualClockOut && predClockOut)
      ? Math.round((actualClockOut - predClockOut) / 1000 / 60) - (offRouteMap[getLocalDateString()]?.minutes || 0)
      : null;

    const officeMinutes = Number(todayInputs.actualOfficeTime || 0);
    const leaveOfficeTime = todayInputs.leaveOfficeTime || '';

    const stops = (() => {
      const route = currentRouteId ? routes?.[currentRouteId] : null;
      const n = route?.stops;
      return Number.isFinite(n) && n > 0 ? n : null;
    })();

    const predStreetMinutes = Number(todayPrediction?.streetTime || todayPrediction?.streetMinutes || todayPrediction?.predictedStreetMinutes || 0) || null;
    const paceMinPerStop = stops && predStreetMinutes ? (predStreetMinutes / stops) : null;

    return {
      predClockOut,
      actualClockOut,
      actualClockOutStr,
      minutesUntilClockOut,
      predictionErrorMinutes,
      officeMinutes,
      leaveOfficeTime,
      stops,
      predStreetMinutes,
      paceMinPerStop,
    };
  }, [todayPrediction, currentTime, todayInputs, currentRouteId, routes, offRouteMap]);

  // The pay cards (Dec 17, 2026): history only in the deps —
  // currentTime ticks every second and these do not need to.
  // Paid hours follow the one lunch rule (utils/dayMarks.js) at this
  // route's own lunch length, same as the History totals (Dec 25, 2026).
  // The off-route map rides into all three cards so the lunch floor
  // test sees the whole worked day, helping included (Dec 26, 2026).
  // Their inputs did not change in the History rename (item 102,
  // Build 2): the same deep history, the same lunch, the same map.
  const statsLunchMinutes = Number(getCurrentRouteConfig()?.lunchDuration ?? 30) || 0;
  // The pay map (build .111): off-route minutes plus casing
  // help minutes, so the workweek split reads them together
  // inside "Helping other routes" and the lunch floor sees the
  // whole worked day. The accuracy map above is never merged:
  // casing sits inside the predictions it grades against.
  const payHelpMap = useMemo(
    () => mergeCasingIntoOffRouteMap(offRouteMap, casingMap),
    [offRouteMap, casingMap]
  );
  const weekHours = useMemo(() => workweekHours(hoursHistory || history || [], new Date(), payHelpMap, statsLunchMinutes), [hoursHistory, history, payHelpMap, statsLunchMinutes]);
  const hoursByWeek = useMemo(() => recentWorkweeks(hoursHistory || history || [], new Date(), 10, payHelpMap, statsLunchMinutes), [hoursHistory, history, payHelpMap, statsLunchMinutes]);

  // Paycheck card (.67, checklist item 57): pay-period and
  // year-to-date estimated gross, summed by payEstimate off the
  // same deep history and the same lunch length as the cards
  // above, so every figure agrees with the EOD Estimated Pay
  // card and the pay export by construction. Null when pay is
  // not configured (no table, step, and anniversary date, no
  // estimate and no card, the EOD card's exact behavior).
  const user = useAuthStore((state) => state.user);
  const paycheck = useMemo(
    () => estimatePaycheckTotals(loadSetupProfile(user), hoursHistory || history || [], getLocalDateString(), statsLunchMinutes),
    [user, hoursHistory, history, statsLunchMinutes],
  );

  // The selected route's number, for the pay cards' scope labels:
  // the day list above spans every route, these cards count this
  // one, and the label names it so the two scopes cannot blur.
  const selectedRoute = Array.isArray(routes)
    ? routes.find((r) => r?.id === currentRouteId)
    : routes?.[currentRouteId];
  const selectedRouteNumber = selectedRoute?.routeNumber ?? selectedRoute?.route_number ?? currentRoute?.routeNumber ?? null;
  const routeScope = selectedRouteNumber ? ` (Route ${selectedRouteNumber})` : '';

  // The day list leads the tab on every return path, as it has
  // since it moved to the top of this screen on Dec 24, 2026.
  if (loading) {
    return (
      <>
        <StreetTimeHistoryScreen />
        <div className="p-4 max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">History</h2>
          <Card>
            <p className="text-center text-gray-600">Loading statistics...</p>
          </Card>
        </div>
      </>
    );
  }

  if (error && !(history && history.length > 0)) {
    return (
      <>
        <StreetTimeHistoryScreen />
        <div className="p-4 max-w-2xl mx-auto">
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-gray-900">History</h2>
          <p className="text-sm text-gray-500">{format(currentTime, 'h:mm:ss a')}</p>
        </div>

          <Card className="bg-red-50 border-2 border-red-300">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-700 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-lg font-bold text-red-900">History couldn’t load</h3>
                <p className="text-sm text-red-800 mt-1 break-words">{String(error)}</p>
                <Button className="mt-4" onClick={() => currentRouteId && loadRouteHistory?.(currentRouteId)}>
                  Retry
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <StreetTimeHistoryScreen />
      <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">History</h2>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">{format(currentTime, 'EEEE, MMMM d')}</p>
          <p className="text-sm font-mono text-gray-700">{format(currentTime, 'h:mm:ss a')}</p>
        </div>
      </div>

      {/* Pay cards (Dana, Dec 17, 2026). This route's own logged days
          only, definitions stated on the cards; math in
          utils/routeStats and utils/payEstimate. No pay period total
          is guessed on the workweek card: no anchor date exists in
          the data. The History rename (item 102, Build 2) changed
          none of the math; it made each card's this-route scope
          name the route, because the day list above now spans
          every route the carrier has a record for. */}
      <Card className="mb-4">
        <h3 className="text-lg font-bold text-gray-900 mb-1">This workweek so far</h3>
        <p className="text-sm text-gray-600 mb-3">
          {format(weekHours.weekStart, 'EEE MMM d')} – {format(weekHours.weekEnd, 'EEE MMM d')} (Sat–Fri service week),
          {' '}{weekHours.daysLogged} day(s) logged on this route{routeScope}
        </p>
        {weekHours.daysLogged > 0 ? (
          <>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-gray-50 rounded-lg p-2">
                <p className="text-xs text-gray-600">Paid</p>
                <p className="text-base font-bold text-gray-900">{formatDurationMinutes(weekHours.totalMinutes)}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-2">
                <p className="text-xs text-gray-600">Regular</p>
                <p className="text-base font-bold text-gray-900">{formatDurationMinutes(weekHours.regularMinutes)}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-2">
                <p className="text-xs text-gray-600">Overtime</p>
                <p className="text-base font-bold text-gray-900">{formatDurationMinutes(weekHours.overtimeMinutes)}</p>
              </div>
              <div className="bg-gray-50 rounded-lg p-2">
                <p className="text-xs text-gray-600">Penalty</p>
                <p className="text-base font-bold text-gray-900">{formatDurationMinutes(weekHours.penaltyMinutes)}</p>
              </div>
            </div>
            <p className="text-sm text-gray-700 mt-3">
              Longest day {formatDurationMinutes(weekHours.longestDayMinutes)} paid
              {weekHours.daysPast12 > 0 ? ` · ${weekHours.daysPast12} day(s) past 12 paid hours` : ''}
              {weekHours.minutesPast56 > 0
                ? ` · ${formatDurationMinutes(weekHours.minutesPast56)} past 56 for the week`
                : ` · ${formatDurationMinutes(Math.max(0, weekHours.minutesTo60))} short of 60`}
            </p>
            {/* Two-sided split (Dana, Dec 25, 2026): the paid total
                above is own-route time plus helping time, both paid.
                The two lines always add up to that total. */}
            <div className="mt-3 space-y-1">
              <p className="flex items-center justify-between text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2">
                <span>On your route</span>
                <span className="font-bold text-gray-900">{formatDurationMinutes(weekHours.routePaidMinutes)}</span>
              </p>
              <p className="flex items-center justify-between text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2">
                <span>Helping other routes</span>
                <span className="font-bold text-gray-900">{formatDurationMinutes(weekHours.offRouteMinutes)}</span>
              </p>
            </div>
          </>
        ) : (
          <p className="text-sm text-gray-700">No completed days logged on this route yet this week.</p>
        )}
        <p className="text-xs text-gray-500 mt-3">
          The paid total splits two ways, and both parts are paid: time on your own route (722 + 721 + 744
          minus lunch on days over six hours) and time helping other routes (recorded relay assistance and
          collections). Together they are the total above. A short day marked annual or sick leave counts a
          full paid 8 here, because the leave fills the rest of the day; a short day marked LWOP or left
          early counts the hours worked. NS-day work, leave and training are not in this
          log, so payroll can differ. Pay-period totals need one known pay period start date, so no period
          total is guessed here.
        </p>
      </Card>

      <Card className="mb-4">
        <h3 className="text-lg font-bold text-gray-900 mb-1">Hours by week</h3>
        <p className="text-sm text-gray-600 mb-3">Last 10 Sat–Fri service weeks on this route{routeScope}, newest first.</p>
        <div className="space-y-1.5">
          {hoursByWeek.map((w) => (
            <div key={w.startKey} className="bg-gray-50 rounded-lg px-3 py-2">
              <p className="text-sm text-gray-800">
                <span className="font-semibold">{format(w.weekStart, 'MMM d')} – {format(w.weekEnd, 'MMM d')}{w.isCurrent ? ' (this week so far)' : ''}:</span>{' '}
                {w.daysLogged > 0 ? <><span className="font-bold">{formatDurationMinutes(w.totalMinutes)} paid</span> · {w.daysLogged} day{w.daysLogged === 1 ? '' : 's'} worked · {formatDurationMinutes(w.overtimeMinutes)} overtime past 8 a day</> : 'no completed days logged'}
              </p>
              {w.daysLogged > 0 && (
                <p className="text-xs text-gray-600 mt-0.5">
                  {formatDurationMinutes(w.regularMinutes)} regular
                  {w.penaltyMinutes > 0 ? ` · ${formatDurationMinutes(w.penaltyMinutes)} penalty` : ''}
                  {w.offRouteMinutes > 0 ? ` · On your route ${formatDurationMinutes(w.routePaidMinutes)} · Helping other routes ${formatDurationMinutes(w.offRouteMinutes)}` : ''}
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-3">
          Paid hours split two ways, and both parts are paid: time on your own route (722 + 721 + 744
          minus lunch on days over six hours) and time helping other routes (recorded relay assistance
          and collections), because you worked that time. On a week with helping time, the split is
          shown under that week's total, and the two parts add up to it. Helping time is never counted
          as this route's street time. Overtime here is past 8 paid hours in a day. Excluded or
          incomplete days, NS-day work, leave and training are not in this log, so payroll can differ.
          A day marked No lunch taken keeps its full time.
        </p>
      </Card>

      {/* Paycheck (checklist item 57, .67): the pay-period view
          Dana went looking for on this screen. Estimated gross for
          the pay period in progress, the one before it, and the
          year to date, off the one shared paid rule, so the figures
          agree with the EOD Estimated Pay card and the pay export.
          The period math and its anchor live in utils/payEstimate.
          Renders only when pay is configured, exactly like the
          EOD card: no table, step, and anniversary date, no card. */}
      {paycheck && (
        <Card className="mb-4 bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200">
          <div className="flex items-center gap-2 mb-1">
            <DollarSign className="w-5 h-5 text-green-700" />
            <h3 className="text-lg font-bold text-gray-900">Paycheck</h3>
          </div>
          <p className="text-sm text-gray-600 mb-3">
            Estimated gross pay at {formatMoney(paycheck.rate)} an hour ({paycheck.summaryLabel}).
            Pay periods run Saturday through the second Friday, and the dates below are the
            periods being counted, so you can check them against your pay stub.
            Counted from days logged on this route{routeScope} only.
          </p>
          <div className="space-y-2">
            <div className="bg-white/70 rounded-lg px-3 py-2">
              <p className="text-sm text-gray-800">
                <span className="font-semibold">This pay period so far:</span>{' '}
                {format(parseLocalDate(paycheck.current.startKey), 'EEE MMM d, yyyy')} – {format(parseLocalDate(paycheck.current.endKey), 'EEE MMM d, yyyy')}
              </p>
              {paycheck.current.daysCounted > 0 ? (
                <p className="text-sm text-gray-800 mt-0.5">
                  <span className="text-base font-bold text-gray-900">{formatMoney(paycheck.current.gross)}</span>{' '}
                  estimated · {formatDurationMinutes(paycheck.current.paidMinutes)} paid · {paycheck.current.daysCounted} day{paycheck.current.daysCounted === 1 ? '' : 's'} counted
                </p>
              ) : (
                <p className="text-sm text-gray-700 mt-0.5">No completed days logged in this period yet.</p>
              )}
            </div>
            <div className="bg-white/70 rounded-lg px-3 py-2">
              <p className="text-sm text-gray-800">
                <span className="font-semibold">Last pay period:</span>{' '}
                {format(parseLocalDate(paycheck.previous.startKey), 'EEE MMM d, yyyy')} – {format(parseLocalDate(paycheck.previous.endKey), 'EEE MMM d, yyyy')}
              </p>
              {paycheck.previous.daysCounted > 0 ? (
                <p className="text-sm text-gray-800 mt-0.5">
                  <span className="text-base font-bold text-gray-900">{formatMoney(paycheck.previous.gross)}</span>{' '}
                  estimated · {formatDurationMinutes(paycheck.previous.paidMinutes)} paid · {paycheck.previous.daysCounted} day{paycheck.previous.daysCounted === 1 ? '' : 's'} counted
                </p>
              ) : (
                <p className="text-sm text-gray-700 mt-0.5">No completed days logged in that period.</p>
              )}
            </div>
            <div className="bg-white/70 rounded-lg px-3 py-2">
              <p className="text-sm text-gray-800">
                <span className="font-semibold">Year to date ({paycheck.yearToDate.year}):</span>
              </p>
              {paycheck.yearToDate.daysCounted > 0 ? (
                <p className="text-sm text-gray-800 mt-0.5">
                  <span className="text-base font-bold text-gray-900">{formatMoney(paycheck.yearToDate.gross)}</span>{' '}
                  estimated · {formatDurationMinutes(paycheck.yearToDate.paidMinutes)} paid · {paycheck.yearToDate.daysCounted} day{paycheck.yearToDate.daysCounted === 1 ? '' : 's'} counted
                </p>
              ) : (
                <p className="text-sm text-gray-700 mt-0.5">No completed days logged yet this year.</p>
              )}
            </div>
          </div>
          <div className="mt-3">
            <Button variant="secondary" onClick={() => setShowAddMissedDay(true)}>
              Add a missed day
            </Button>
            <p className="text-xs text-gray-500 mt-2">
              Worked, or were paid for, a day you never opened the app? Add it by hand and it
              counts in these totals, marked Added by hand in your History. It counts toward
              pay only; it never touches your averages, records, or predictions.
            </p>
          </div>
          <p className="text-xs text-gray-500 mt-3">
            RouteWise pay figures are ESTIMATED. They are figured from your logged minutes and the
            pay table and step in your RouteWise settings, the same way as the Estimated Pay card
            on your End of Day report and the pay export in Settings. An estimate only, before
            taxes and deductions; these are not official Postal Service pay figures, and your real
            check comes from the Postal Service. Days that are not in this log (NS-day work, leave
            or training not recorded here, and days with no usable times) are not counted, so
            payroll can differ. A day you add by hand with the button above is counted, at the
            hours you enter.
          </p>
          {/* Carrier resources (build .112, checklist item 130): the
              one link off the pay figures, to NALC's Article 8
              questions and answers (M-02011; the document itself
              since .116, not the MRS update page). The pay view is
              where the overtime questions land, so the backup sits
              here, one tap away. Build .123 (checklist item 143):
              the tap opens the document in the app's own viewer,
              under a header with an X that comes back here; it was
              a target=_blank anchor, and in the standalone PWA
              shell that view stranded the carrier outside the app.
              The app keeps no copy. */}
          <p className="text-sm mt-3">
            <button
              type="button"
              onClick={() => setShowArticle8Doc(true)}
              className="font-semibold text-blue-700 text-left"
            >
              Overtime questions? NALC&apos;s Article 8 questions and answers
            </button>{' '}
            <span className="text-xs text-gray-500">(M-02011, on NALC&apos;s MRS update page)</span>
          </p>
        </Card>
      )}

      {showArticle8Doc && (
        <DocumentViewer
          link={{ label: 'Article 8 questions and answers (M-02011)', detail: 'Opens the document (PDF)', url: ARTICLE_8_QA_URL }}
          onClose={() => setShowArticle8Doc(false)}
        />
      )}

      {showAddMissedDay && (
        <AddMissedDay
          routeId={currentRouteId}
          onClose={() => setShowAddMissedDay(false)}
          onSaved={async () => {
            setHoursRefreshTick((t) => t + 1);
            if (currentRouteId) await loadRouteHistory(currentRouteId);
            useFixDayStore.getState().markSaved();
          }}
        />
      )}

      <Card className="mb-4 bg-gradient-to-br from-slate-50 to-blue-50 border-2 border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Clock className="w-5 h-5 text-blue-600" />
            Today
          </h3>
          <span className="text-sm text-gray-600">live</span>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="bg-white/70 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Office Time So Far</p>
            <p className="text-xl font-bold text-gray-900">
              {Math.round(todayStats.officeMinutes)}m
            </p>
            {todayStats.leaveOfficeTime ? (
              <p className="text-sm text-gray-600 mt-1">Left office: {todayStats.leaveOfficeTime}</p>
            ) : (
              <p className="text-sm text-gray-500 mt-1">Leave time not set</p>
            )}
          </div>

          <div className="bg-white/70 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Actual Clock-Out</p>
            <p className="text-xl font-bold text-gray-900">
              {todayStats.actualClockOut ? formatTimeAMPM(todayStats.actualClockOut) : '--'}
            </p>
            <p className="text-sm text-gray-500 mt-1">(predicted removed)</p>
          </div>
        </div>

        <div className="bg-white/70 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold text-gray-900">Today timeline</p>
            <p className="text-sm text-gray-600">{getLocalDateString()}</p>
          </div>

          {todayOps.length === 0 ? (
            <p className="text-sm text-gray-700">No timers saved yet today.</p>
          ) : (
            <div className="space-y-2">
              {(() => {
                const routeStartHHMM = (routes?.[currentRouteId]?.startTime || todayInputs?.startTimeOverride || '07:30');
                const first721 = findFirst721(todayOps);
                const rawDerived722 = (first721?.start_time)
                  ? deriveOfficeTimeMinutes(routeStartHHMM, first721.start_time)
                  : 0;
                // Casing carve (build .111): this screen's own
                // derived morning is net of casing minutes too,
                // so it agrees with History's day detail.
                // Counting carve (build .117, item 134): on an
                // 1838-C marked day it is also net of today's
                // Line 23 minutes, off today's log stamp.
                const derived722 = rawDerived722 > 0
                  ? carveCountingMinutes(
                      carveOfficeMinutes(rawDerived722, todayOps,
                        new Date(`${getLocalDateString()}T${String(routeStartHHMM).split(':')[0].padStart(2, '0')}:${String(routeStartHHMM).split(':')[1].padStart(2, '0')}:00`).getTime(),
                        new Date(first721.start_time).getTime()),
                      todayInputs)
                  : rawDerived722;
                const has722 = todayOps.some((r) => r?.code === '722');

                const computed722Row = (!has722 && derived722 > 0 && first721?.start_time)
                  ? {
                      id: `derived-722-${getLocalDateString()}`,
                      code: '722',
                      code_name: 'AM Office (derived)',
                      duration_minutes: derived722,
                      start_time: `${getLocalDateString()}T${routeStartHHMM}:00`,
                      end_time: first721.start_time,
                      _derived: true,
                    }
                  : null;

                const displayRows = computed722Row ? [computed722Row, ...todayOps] : todayOps;

                return displayRows.map((row) => {
                  const mins = Number(row.duration_minutes || 0) || 0;
                  const label = row.code_name || row.code || 'Code';

                  const start = row?._derived
                    ? formatTimeAMPM(new Date(`${getLocalDateString()}T${routeStartHHMM}:00`))
                    : (row.start_time ? formatUtcAsChicago(row.start_time) : '--');
                  const end = row?._derived
                    ? (row.end_time ? formatUtcAsChicago(row.end_time) : '--')
                    : (row.end_time ? formatUtcAsChicago(row.end_time) : '--');

                  return (
                    <div key={row.id} className="flex items-center justify-between bg-white rounded-lg p-3 text-sm">
                      <div>
                        <p className="font-semibold text-gray-900">{row.code} — {label}</p>
                        <p className="text-sm text-gray-600">{start} → {end}</p>
                      </div>
                      <div className="font-mono text-gray-900">{formatMinutesAsTime(Math.round(mins))}</div>
                    </div>
                  );
                });
              })()}
            </div>
          )}
        </div>
      </Card>

      </div>
    </>
  );
}
