import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, TrendingUp, Timer, Target, Activity, Award, AlertTriangle, Package, Trophy } from 'lucide-react';
import { format } from 'date-fns';
import Card from '../shared/Card';
import { getRouteHistory } from '../../services/routeHistoryService';
import { offRouteService } from '../../services/offRouteService';
import { offRouteByDate } from '../../utils/offRoute';
import { casingService } from '../../services/casingService';
import { casingByDate, mergeCasingIntoOffRouteMap } from '../../utils/casing';
import { computeRouteStatsSummary, computeAverageTimes, computeAverageOvertime, routeDayDonutSlices } from '../../utils/routePanelStats';
import { formatMinutesAsTime, formatTimeAMPM, parseLocalDate } from '../../utils/time';
import { MIN_DAYS_FOR_MODEL, getRouteImpactSummary } from '../../services/perRouteModelService';
import { listDayFlags } from '../../services/dayFlagsService';
import { activeDayFlags } from '../../utils/dayFlags';
import { overEightByWeekday } from '../../utils/routeStats';
import { predictionAccuracyFromCaptures } from '../../utils/predictionAccuracy';
import { examinationDaysFromHistory, typicalDayForExamination, EXAMINATION_PULL_OUT_TITLE } from '../../utils/examinationDay';
import { countingMinutesOf } from '../../utils/countMark';
import { routeProtectionService } from '../../services/routeProtectionService';
import { calculateRouteAverages } from '../../services/routeAveragesService';
import { daysOnOrAfterRouteChange, formatRouteChangeDate } from '../../utils/routeChange';
import { calculateRecordDays, formatRecordValue, formatRecordDate } from '../../services/recordStatsService';
import { helpAdjustedStreetMinutes, meanOfUsable } from '../../utils/assistance';
import useFixDayStore from '../../stores/fixDayStore';

function formatDurationMinutes(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return '--';
  const abs = Math.abs(Math.round(totalMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

// The route-day donut's slice colors (checklist item 107): the
// app's own accents, one per part, far enough apart to tell at a
// glance on the light cards and the dark gradient cards alike.
// Color is never the only carrier: the legend names every part
// with its minutes and its share of the day.
const DONUT_COLORS = { office: '#4F46E5', street: '#16A34A', pm: '#D97706' };

// Per-route Stats panel (checklist item 102, Build 1; team memo
// team-review-route-stats-and-history-tab-2026-12-30.md). Opened
// from the Stats button on a route card, for THAT route, without
// switching the active route: this screen holds only its own local
// state and makes only read-only fetches, so the carrier's day in
// progress is never disturbed by looking.
//
// The figures are the Stats tab's own computations
// (utils/routePanelStats.js), fed this route's latest 90 history
// rows (the identical load the store makes for the Stats tab), this
// route's lunch length, its street-reset stamp, and its recorded
// helping by date. No new math and no second definition of any
// average: what this panel says about a route is what Stats says
// about it when the route is selected.
//
// route_history has no carrier column, so a route record's rows are
// its owner's days only. The standing line below says so on its
// face: "Your days on this route." For a regular that is invisible
// truth; for a T6 it is the difference between the app informing
// her and the app misleading her.
export default function RouteStatsScreen({ route, onBack, todayInputs = null, isCurrentRoute = false }) {
  const [rows, setRows] = useState(null);
  const [offRouteMap, setOffRouteMap] = useState({});
  // Casing another route (build .111): the pay paths below read
  // the merged map (casing help minutes are paid, inside
  // "Helping other routes"); the accuracy card reads the casing
  // map on its own, never merged.
  const [casingMap, setCasingMap] = useState({});
  const [loadFailed, setLoadFailed] = useState(false);
  // Build 2 (2026.12.101): the route-level cards that used to stack
  // on the History tab live here now, as their only home. The
  // headline cards render under the Build 1 tiles; the long tail
  // sits behind the same fold the History tab used.
  const [showMore, setShowMore] = useState(false);
  const [dayFlagRows, setDayFlagRows] = useState([]);
  const [protectionStatus, setProtectionStatus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setOffRouteMap({});
    setLoadFailed(false);
    if (!route?.id) return undefined;
    getRouteHistory(route.id, 90)
      .then((r) => { if (!cancelled) setRows(Array.isArray(r) ? r : []); })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    offRouteService.fetchOffRouteRows(route.id)
      .then((r) => { if (!cancelled) setOffRouteMap(offRouteByDate(r)); })
      .catch(() => {});
    casingService.fetchCasingRows(route.id)
      .then((r) => { if (!cancelled) setCasingMap(casingByDate(r)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [route?.id]);

  const payHelpMap = useMemo(
    () => mergeCasingIntoOffRouteMap(offRouteMap, casingMap),
    [offRouteMap, casingMap]
  );

  const summary = useMemo(() => {
    if (!rows) return null;
    return computeRouteStatsSummary(rows, {
      streetResetDate: route?.streetResetDate ?? null,
      tourMinutes: Math.round(Number(route?.tourLength ?? 8.5) * 60),
    });
  }, [rows, route]);

  const times = useMemo(() => {
    if (!rows) return null;
    return computeAverageTimes(rows, {
      streetResetDate: route?.streetResetDate ?? null,
      offRouteMap: payHelpMap,
      lunchMinutes: Number(route?.lunchDuration ?? 30) || 0,
    });
  }, [rows, route, payHelpMap]);

  // The route-day donut (checklist item 107, build .104): slices
  // read straight off the composition above, and the center figure
  // is the pay path's average overtime over the same loaded rows
  // (utils/routePanelStats.js). The donut is a drawing of the
  // tiles, not a new set of numbers.
  const donutSlices = useMemo(() => (times ? routeDayDonutSlices(times) : null), [times]);

  const donutOvertime = useMemo(() => {
    if (!rows) return null;
    return computeAverageOvertime(rows, {
      lunchMinutes: Number(route?.lunchDuration ?? 30) || 0,
      offRouteMap: payHelpMap,
    });
  }, [rows, route, payHelpMap]);

  useEffect(() => {
    let cancelled = false;
    setDayFlagRows([]);
    setProtectionStatus(null);
    if (!route?.id) return undefined;
    listDayFlags(route.id)
      .then((r) => { if (!cancelled) setDayFlagRows(Array.isArray(r) ? r : []); })
      .catch(() => {});
    routeProtectionService.getRouteProtectionStatus(route.id)
      .then((s) => { if (!cancelled) setProtectionStatus(s); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [route?.id]);

  const lunchMinutes = Number(route?.lunchDuration ?? 30) || 0;
  const tourMinutes = Math.round(Number(route?.tourLength ?? 8.5) * 60);

  // The moved cards' computations, ported with their Stats-tab
  // definitions intact and fed this route's rows, flags, and
  // off-route map: the same functions, the same inputs, a route id
  // further in. Nothing below is a re-derivation.
  const routeImpact = useMemo(() => {
    if (!rows) return null;
    try {
      return getRouteImpactSummary(
        rows,
        activeDayFlags(dayFlagRows).map((f) => ({ id: f.id, name: f.name })),
        { streetResetDate: route?.streetResetDate ?? null }
      );
    } catch {
      return null;
    }
  }, [rows, dayFlagRows, route?.streetResetDate]);

  const overEight = useMemo(() => {
    if (!rows) return null;
    return overEightByWeekday(rows, new Date(), undefined, lunchMinutes, payHelpMap);
  }, [rows, lunchMinutes, payHelpMap]);

  const predictionAccuracy = useMemo(
    () => (rows ? predictionAccuracyFromCaptures(rows || [], offRouteMap, { casingMap }) : null),
    [rows, offRouteMap, casingMap],
  );

  // The 3999 pull-out (build .118, checklist item 132): every
  // examination day on this route, kept, opening on the most
  // recent. The Accuracy card above skips these days in its
  // average (the miss was the watched day, not the app), so
  // this card is where the day gets its own reading: how long
  // the route took, how far over its own frozen morning number
  // it ran, the split, the packages, the volumes, and the same
  // day laid against the carrier's typical day at similar
  // mail. Adjustments mirror the Accuracy card's: off-route
  // minutes out of the actual side, casing out of both sides,
  // and a same-day 1838-C count graded on both sides.
  const [examIndex, setExamIndex] = useState(0);
  useEffect(() => { setExamIndex(0); }, [route?.id]);
  const examDays = useMemo(() => {
    if (!rows) return [];
    const adjustmentsByDate = {};
    for (const d of rows) {
      if (!d?.date) continue;
      adjustmentsByDate[d.date] = {
        offRouteMinutes: offRouteMap?.[d.date]?.minutes || 0,
        casingMinutes: casingMap?.[d.date]?.helpMinutes ?? casingMap?.[d.date]?.minutes ?? 0,
        finalCountingMinutes: countingMinutesOf(d),
        frozenCountingMinutes: d?.dailyLog?.morningPrediction?.inputs?.countingMinutes || 0,
      };
    }
    return examinationDaysFromHistory(rows, adjustmentsByDate);
  }, [rows, offRouteMap, casingMap]);
  const examDay = examDays.length
    ? examDays[Math.min(examIndex, examDays.length - 1)]
    : null;
  const examTypical = useMemo(
    () => (examDay && rows ? typicalDayForExamination(rows, examDay) : null),
    [examDay, rows],
  );

  // The dead second "Average Times" card's day-type figures (item
  // 102, Build 2): the store averages' own computation
  // (calculateRouteAverages over days on or after the route
  // change), folded into the street line under the tiles above.
  // One Average Times card survives (the composition card below);
  // this is not a second one, just the street figures by day type,
  // in the minute-number shape the store averages have always had.
  const dayTypeAverages = useMemo(() => {
    if (!rows) return null;
    try {
      return calculateRouteAverages(daysOnOrAfterRouteChange(rows, route?.streetResetDate ?? null));
    } catch {
      return null;
    }
  }, [rows, route?.streetResetDate]);

  const suspiciousDays = useMemo(() => {
    const safeHistory = (rows || []).filter(Boolean);
    if (!safeHistory.length) return [];

    const out = [];
    for (const day of safeHistory) {
      const st = Number(day.streetTimeNormalized ?? day.street_time_normalized ?? day.streetTime ?? day.street_time ?? 0) || 0;
      const am = Number(day.officeTime ?? day.office_time ?? 0) || 0;
      const pm = Number(day.pmOfficeTime ?? day.pm_office_time ?? 0) || 0;
      const total = st + am + pm;

      const flags = [];
      if (st > 0 && st < 120) flags.push(`721 low (${st}m)`);
      if (st > 720) flags.push(`721 high (${st}m)`);
      if (am > 240) flags.push(`722 high (${am}m)`);
      if (pm > 120) flags.push(`744 high (${pm}m)`);
      if (total > 14 * 60) flags.push(`total high (${total}m)`);
      if (tourMinutes && (total - tourMinutes) > 240) flags.push(`OT huge (+${total - tourMinutes}m)`);

      if (flags.length) {
        out.push({
          date: day.date,
          flags,
        });
      }
    }

    return out.slice(0, 10);
  }, [rows, tourMinutes]);

  const performanceMetrics = useMemo(() => {
    if (!summary || !rows || rows.length < 5) return null;

    // Help-adjusted, gate referenced to the whole history, then sliced.
    const adjusted = helpAdjustedStreetMinutes(rows);
    const recentAvg = meanOfUsable(adjusted.slice(0, 5));
    const olderAvg = meanOfUsable(adjusted.slice(5, 10));
    if (!recentAvg || !olderAvg) return null;

    const improvement = olderAvg - recentAvg;
    const improvementPercent = ((improvement / olderAvg) * 100).toFixed(1);

    return {
      improving: improvement > 0,
      improvement,
      improvementPercent,
    };
  }, [summary, rows]);

  const recordDays = useMemo(() => (rows ? calculateRecordDays(rows) : null), [rows]);

  const casingStats = useMemo(() => {
    if (!rows || rows.length === 0) return null;

    const daysWithLeaveTimesData = rows.filter(day =>
      day.predicted_leave_time && day.actual_leave_time
    );

    if (daysWithLeaveTimesData.length === 0) return null;

    const parseTimeToMinutes = (timeStr) => {
      if (!timeStr) return null;
      const [hours, minutes] = timeStr.split(':').map(Number);
      return hours * 60 + minutes;
    };

    let totalVariance = 0;
    let earlyCount = 0;
    let lateCount = 0;
    let onTimeCount = 0;

    const detailedDays = daysWithLeaveTimesData.map(day => {
      const predictedMins = parseTimeToMinutes(day.predicted_leave_time);
      const actualMins = parseTimeToMinutes(day.actual_leave_time);

      if (predictedMins === null || actualMins === null) return null;

      const variance = actualMins - predictedMins;
      totalVariance += variance;

      if (variance < -5) earlyCount++;
      else if (variance > 5) lateCount++;
      else onTimeCount++;

      return {
        id: day.id,
        date: day.date,
        predictedTime: day.predicted_leave_time,
        actualTime: day.actual_leave_time,
        variance,
        predictedOfficeTime: day.predicted_office_time,
        actualOfficeTime: day.actual_office_time,
      };
    }).filter(Boolean);

    const avgVariance = totalVariance / detailedDays.length;

    return {
      totalDays: detailedDays.length,
      avgVariance: Math.round(avgVariance),
      earlyCount,
      lateCount,
      onTimeCount,
      accuracy: ((onTimeCount / detailedDays.length) * 100).toFixed(0),
      recentDays: detailedDays.slice(0, 5)
    };
  }, [rows]);

  // Today's Route Active (the tail card): the parent passes
  // todayInputs only when this panel's route is the selected one,
  // so the card can only ever describe the route actually in
  // progress. Its Stats-tab test was any morning volume entered.
  const hasActiveRoute = Boolean(todayInputs && (
    todayInputs.dps ||
    todayInputs.flats ||
    todayInputs.letters ||
    todayInputs.parcels ||
    todayInputs.sprs ||
    todayInputs.scannerTotal
  ));

  const span = useMemo(() => {
    if (!rows || rows.length === 0) return null;
    const dates = rows.map((r) => r?.date).filter(Boolean).sort();
    if (dates.length === 0) return null;
    const fmt = (s) => {
      const d = parseLocalDate(s);
      return d ? format(d, 'MMM d, yyyy') : s;
    };
    return { from: fmt(dates[0]), to: fmt(dates[dates.length - 1]) };
  }, [rows]);

  const learning = (count) => count < MIN_DAYS_FOR_MODEL;

  // The donut draws all three parts at once, so it waits for the
  // slowest of them: it is still learning while either count the
  // parts stand on (the composition's days, its street days) is
  // under the floor, and the line below names the smaller count,
  // the one actually holding the chart back.
  const donutLearning = times != null && (learning(times.days) || learning(times.streetDays));

  return (
    <div className="p-4 max-w-4xl mx-auto pb-20">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900 mb-4"
      >
        <ArrowLeft size={18} />
        <span>Back to routes</span>
      </button>

      <h1 className="text-2xl font-bold text-gray-800">Route {route?.routeNumber} Stats</h1>
      <p className="text-gray-700 mt-1 font-medium">Your days on this route.</p>
      {span && (
        <p className="text-gray-600 mt-1">
          Your last {rows.length} logged {rows.length === 1 ? 'day' : 'days'} on this route, {span.from} to {span.to}.
        </p>
      )}

      {loadFailed ? (
        <Card className="mt-6">
          <p className="text-gray-700">Could not load this route's days. Check your connection and try again.</p>
        </Card>
      ) : rows == null ? (
        <Card className="mt-6">
          <p className="text-gray-600">Loading…</p>
        </Card>
      ) : (
        <>
          {/* The route-day donut (checklist item 107, build .104):
              the visual summary of the tiles below, drawn from
              their own figures. Overtime is not a slice: it is
              time past eight already inside the street and PM
              minutes, so it sits in the center (Dana's ruling,
              Dec 30, 2026). On a route with no logged days this
              card does not render at all: times is null and the
              panel's empty state below stands. */}
          {times && (
            <Card className="mt-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-gray-900">Your route day</h3>
                <span className="text-sm text-gray-600">{times.days} days</span>
              </div>
              {donutLearning ? (
                <p className="text-base font-semibold text-gray-700">
                  still learning, {Math.min(times.days, times.streetDays)} of {MIN_DAYS_FOR_MODEL} days
                </p>
              ) : donutSlices ? (
                <>
                  <div className="flex items-center gap-4">
                    <div className="relative shrink-0" style={{ width: 148, height: 148 }}>
                      <svg viewBox="0 0 120 120" className="block w-full h-full">
                        <g transform="rotate(-90 60 60)">
                          {(() => {
                            const C = 2 * Math.PI * 48;
                            let acc = 0;
                            return donutSlices.map((p) => {
                              const len = p.share * C;
                              const seg = Math.max(0, len - 1.5);
                              const el = (
                                <circle
                                  key={p.key}
                                  cx="60"
                                  cy="60"
                                  r="48"
                                  fill="none"
                                  stroke={DONUT_COLORS[p.key]}
                                  strokeWidth="16"
                                  strokeDasharray={`${seg} ${C - seg}`}
                                  strokeDashoffset={-acc}
                                />
                              );
                              acc += len;
                              return el;
                            });
                          })()}
                        </g>
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                        <p className="text-[11px] font-medium text-gray-500 leading-tight">Avg overtime</p>
                        <p className="text-lg font-bold text-gray-900 leading-tight">
                          {donutOvertime ? formatDurationMinutes(donutOvertime.avgOvertime) : '--'}
                        </p>
                        <p className="text-[11px] text-gray-500 leading-tight">per day</p>
                      </div>
                    </div>
                    <div className="flex-1 space-y-2">
                      {donutSlices.map((p) => (
                        <div key={p.key} className="flex items-center gap-2">
                          <span
                            className="inline-block w-3 h-3 rounded-sm shrink-0"
                            style={{ backgroundColor: DONUT_COLORS[p.key] }}
                          />
                          <span className="text-sm text-gray-700 flex-1">{p.label}</span>
                          <span className="text-sm font-bold text-gray-900">{p.minutes}m</span>
                          <span className="text-sm text-gray-500 w-10 text-right">{Math.round(p.share * 100)}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 mt-3">
                    Overtime is part of the street and PM office time, so it sits in the middle
                    instead of getting its own slice.
                    {donutOvertime
                      ? ` Figured over your ${donutOvertime.days} paid ${donutOvertime.days === 1 ? 'day' : 'days'}.`
                      : ''}
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
              )}
            </Card>
          )}

          <Card className="mt-6">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Stops</p>
                <p className="text-xl font-bold text-gray-900">{route?.stops ?? '—'}</p>
                <p className="text-sm text-gray-500 mt-1">Route setup</p>
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average DPS</p>
                {summary ? (
                  <>
                    <p className="text-xl font-bold text-gray-900">{summary.avgDPS}</p>
                    <p className="text-sm text-gray-500 mt-1">{summary.totalDays} {summary.totalDays === 1 ? 'day' : 'days'}</p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average flats (feet)</p>
                {summary ? (
                  <>
                    <p className="text-xl font-bold text-gray-900">{summary.avgFlats.toFixed(1)}</p>
                    <p className="text-sm text-gray-500 mt-1">{summary.totalDays} {summary.totalDays === 1 ? 'day' : 'days'}</p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average street time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.streetDays) ? (
                  <>
                    <p className="text-base font-semibold text-gray-700">still learning, {times.streetDays} of {MIN_DAYS_FOR_MODEL} days</p>
                    {route?.streetResetDate && times.streetDays === 0 ? (
                      <p className="text-sm text-gray-500 mt-1">No street days since the change yet</p>
                    ) : null}
                  </>
                ) : times.street721 == null ? (
                  <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.street721}m</p>
                    <p className="text-sm text-gray-500 mt-1">Help-adjusted, lunch out. {times.streetDays} {times.streetDays === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average office time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.am722}m</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average PM office</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.pm744Used}m</p>
                    <p className="text-sm text-gray-500 mt-1">Typical day (median). Average: {times.pm744}m</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4 border border-indigo-200">
                <p className="text-sm text-gray-600 mb-1">Average Route Time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : times.total == null ? (
                  <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-indigo-700">{formatMinutesAsTime(times.total)}</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>
              {/* Item 100 (not yet approved): the route-day vs paid-day
                  comparison lands directly under Average Route Time
                  here, this figure's final home, when Dana gives it
                  its word. Nothing of it is in this build. */}
            </div>

            {dayTypeAverages && (dayTypeAverages.normal != null || dayTypeAverages.monday != null) && (
              <div className="mt-3 pt-3 border-t border-gray-200">
                <p className="text-sm font-semibold text-gray-900 mb-1">Average street time by day type</p>
                <div className="space-y-1 text-sm text-gray-700">
                  {dayTypeAverages.normal != null && (
                    <p className="flex items-center justify-between"><span>Normal Day</span><span className="font-bold text-gray-900">{formatMinutesAsTime(dayTypeAverages.normal)}</span></p>
                  )}
                  {dayTypeAverages.monday != null && (
                    <p className="flex items-center justify-between"><span>Monday</span><span className="font-bold text-gray-900">{formatMinutesAsTime(dayTypeAverages.monday)}</span></p>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Street time by the kind of day, from this route's days since your last route change.
                  These figures used to sit in a second card also titled Average Times; the card is
                  gone and the figures live with this route's street line here.
                </p>
              </div>
            )}
          </Card>

          {/* Build 2 headline cards (2026.12.101): the route-level
              cards from the old Stats tab, moved here with their
              JSX and wording as they stood, now fed this route's
              own rows, flags, and captures. This panel is their
              only home. */}
          <Card className="mt-4 bg-gradient-to-br from-indigo-50 to-blue-50 border-2 border-indigo-300">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-lg font-bold text-gray-900">What moves your street time</h3>
            </div>
            {routeImpact && !routeImpact.insufficient ? (
              <>
                <p className="text-base font-semibold text-indigo-900 mb-2">
                  On this route, {routeImpact.biggestDriver.label}{' '}
                  {routeImpact.biggestDriver.key === 'dps' ? 'moves' : 'move'} street time the most.{' '}
                  {routeImpact.biggestDriver.key === 'dps' ? 'Its' : 'Their'} count swings the most from
                  day to day.
                </p>
                <p className="text-sm text-gray-600 mb-3">
                  Everything below compares with your average day, shown at the bottom of this card.
                </p>
                <div className="space-y-1.5 mb-4">
                  {routeImpact.lines.map((l) => (
                    <p key={l.key} className="text-sm text-gray-800 bg-white/70 rounded-lg px-3 py-2">{l.text}</p>
                  ))}
                  {routeImpact.lines.length === 0 && (
                    <p className="text-sm text-gray-700">No single factor stands out yet on this route. Most days run close to its average.</p>
                  )}
                </div>
                <p className="text-sm font-semibold text-gray-700 mb-2">Your average day</p>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="bg-white/70 rounded-lg p-2">
                    <p className="text-xs text-gray-600">Average DPS</p>
                    <p className="text-base font-bold text-gray-900">{routeImpact.averages.dps}</p>
                  </div>
                  <div className="bg-white/70 rounded-lg p-2">
                    <p className="text-xs text-gray-600">Average parcels</p>
                    <p className="text-base font-bold text-gray-900">{routeImpact.averages.parcels}</p>
                  </div>
                  <div className="bg-white/70 rounded-lg p-2">
                    <p className="text-xs text-gray-600">Average SPRs</p>
                    <p className="text-base font-bold text-gray-900">{routeImpact.averages.sprs}</p>
                  </div>
                  <div className="bg-white/70 rounded-lg p-2">
                    <p className="text-xs text-gray-600">Average street</p>
                    <p className="text-base font-bold text-gray-900">{formatMinutesAsTime(routeImpact.averages.streetTime)}</p>
                  </div>
                </div>
                <p className="text-sm text-gray-500 mt-3">
                  From {routeImpact.cleanDays} days of this route's own history, help days included help-adjusted (assistance minutes added back at 1.15×).
                  Letters and flats don't move street time on any route with enough data. They're office time.
                </p>
                {routeImpact.streetResetDate ? (
                  <p className="text-sm text-gray-500 mt-1">
                    Counted since the route changed on {formatRouteChangeDate(routeImpact.streetResetDate)}: street
                    learning restarted that day, so only days since then are in these numbers.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-gray-700">
                The test model is still learning this route — it needs {routeImpact?.daysNeeded ?? 15} clean
                days of history and has {routeImpact?.cleanDays ?? 0} so far. The numbers below still work as before.
                {routeImpact?.streetResetDate ? (
                  <> Those are days since the route changed on {formatRouteChangeDate(routeImpact.streetResetDate)}.</>
                ) : null}
              </p>
            )}
          </Card>

          {overEight && overEight.rows.length > 0 && (
            <Card className="mt-4">
              <h3 className="text-lg font-bold text-gray-900 mb-1">How often this route goes over 8</h3>
              <p className="text-sm text-gray-600 mb-3">
                Last {overEight.last30.days} logged days: over 8 paid hours on {overEight.last30.overDays}
                {overEight.last30.overDays > 0 ? `, by ${overEight.last30.avgMinutesOver} min on average` : ''}.
              </p>
              <div className="space-y-1.5">
                {overEight.rows.map((r) => (
                  <p key={r.weekday} className="text-sm text-gray-800 bg-gray-50 rounded-lg px-3 py-2">
                    <span className="font-semibold">{r.label}:</span>{' '}
                    {r.overDays > 0
                      ? `over 8 on ${r.overDays} of the last ${r.days}, avg ${r.avgMinutesOver} min over`
                      : `inside 8 on the last ${r.days}`}
                    {' '}(avg day {formatDurationMinutes(r.avgPaidMinutes)})
                  </p>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-3">
                Paid time = 722 + 721 + 744 minus lunch, from your logged timers. Lunch comes out
                only on days over six hours, and not at all on a day marked No lunch taken.
                {overEight.assistanceLeftOut > 0 ? ` ${overEight.assistanceLeftOut} assistance day(s) left out of this paid-hours count — this card is hours you actually worked; the model and street averages include those days help-adjusted.` : ''}
                {' '}Your route's days only; nobody is being scored.
              </p>
            </Card>
          )}

          {times && (
            <Card className="mt-4 bg-gradient-to-br from-slate-50 to-indigo-50 border-2 border-slate-200">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Timer className="w-5 h-5 text-indigo-600" />
                  <h3 className="font-bold text-gray-900">Average Times</h3>
                </div>
                <span className="text-sm text-gray-600">{times.days} days</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">722 AM Office</p>
                  <p className="text-xl font-bold text-gray-900">{times.am722}m</p>
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">721 Street (minus lunch)</p>
                  {times.street721 != null ? (
                    <>
                      <p className="text-xl font-bold text-gray-900">{times.street721}m</p>
                      <p className="text-sm text-gray-500 mt-1">Help-adjusted: {times.street721Raw}m</p>
                    </>
                  ) : (
                    <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
                  )}
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">744 PM Office</p>
                  <p className="text-xl font-bold text-gray-900">{times.pm744Used}m</p>
                  <p className="text-sm text-gray-500 mt-1">Typical day (median). Average: {times.pm744}m</p>
                  {times.pm744P85 ? (
                    <p className="text-sm text-gray-500 mt-1">P85 cushion: {times.pm744P85}m</p>
                  ) : null}
                </div>
                <div className="bg-white/70 rounded-lg p-4 border border-indigo-200">
                  <p className="text-sm text-gray-600 mb-1">Average Route Time</p>
                  <p className="text-xl font-bold text-indigo-700">{times.total != null ? formatMinutesAsTime(times.total) : '—'}</p>
                  <p className="text-sm text-gray-500 mt-1">(722 + 721 − 30 + 744)</p>
                  {times.pm744P85 ? (
                    <p className="text-sm text-gray-500 mt-1">Your prediction figures the return with this typical 744. The safe headline adds the P85 cushion on top.</p>
                  ) : null}
                </div>
              </div>
              {times.streetResetDate ? (
                <p className="text-xs text-gray-600 mt-3">
                  Street average counts your {times.streetDays} {times.streetDays === 1 ? 'day' : 'days'} since
                  the route changed on {formatRouteChangeDate(times.streetResetDate)}. Office averages still use
                  all your days: the change did not touch your office work.
                </p>
              ) : null}
            </Card>
          )}

          <Card className="mt-4 bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-200">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-emerald-700" />
                <h3 className="font-bold text-gray-900">Prediction Accuracy</h3>
              </div>
              {predictionAccuracy ? (
                <span className="text-sm text-gray-700">last {predictionAccuracy.rows.length} days</span>
              ) : (
                <span className="text-sm text-gray-700">not enough data yet</span>
              )}
            </div>

            {!predictionAccuracy ? (
              <div className="bg-white/70 rounded-lg p-4">
                <p className="text-sm font-semibold text-gray-900 mb-1">Complete a day to start tracking accuracy</p>
                <p className="text-sm text-gray-700">
                  RouteWise freezes your prediction when you leave the office in the morning and saves your actual clock-out when you finish.
                  After that, this chart will show how close the morning number was.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">Avg Error (abs)</p>
                  <p className="text-xl font-bold text-gray-900">{predictionAccuracy.avgAbsError}m</p>
                  <p className="text-sm text-gray-600 mt-1">Within 5m: {predictionAccuracy.within5}/{predictionAccuracy.rows.length}</p>
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">What this is</p>
                  <p className="text-sm text-gray-700">
                    Your morning prediction, frozen when you left the office, vs route-only clock-out. Recorded work off route (helping another route / collections) is taken out.
                  </p>
                </div>
              </div>

              <div className="bg-white/70 rounded-lg p-4">
                <svg viewBox="0 0 360 140" className="w-full h-36">
                  {(() => {
                    const rows = predictionAccuracy.rows;
                    const minY = predictionAccuracy.minY;
                    const maxY = predictionAccuracy.maxY;
                    const padL = 26;
                    const padR = 10;
                    const padT = 10;
                    const padB = 22;
                    const W = 360;
                    const H = 140;
                    const innerW = W - padL - padR;
                    const innerH = H - padT - padB;
                    const span = Math.max(1, maxY - minY);

                    const x = (i) => padL + (rows.length === 1 ? innerW / 2 : (i * innerW) / (rows.length - 1));
                    const y = (mins) => padT + innerH - ((mins - minY) / span) * innerH;

                    const pathFor = (key) =>
                      rows
                        .map((r, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(r[key]).toFixed(1)}`)
                        .join(' ');

                    const fmt = (mins) => {
                      const h = Math.floor(mins / 60) % 24;
                      const m = mins % 60;
                      const hh = String(h).padStart(2, '0');
                      const mm = String(m).padStart(2, '0');
                      return `${hh}:${mm}`;
                    };

                    return (
                      <>
                        {/* axes */}
                        <line x1={padL} y1={padT} x2={padL} y2={H - padB} stroke="#9CA3AF" strokeWidth="1" />
                        <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="#9CA3AF" strokeWidth="1" />

                        {/* y labels */}
                        <text x={0} y={padT + 10} fontSize="10" fill="#6B7280">{fmt(maxY)}</text>
                        <text x={0} y={H - padB} fontSize="10" fill="#6B7280">{fmt(minY)}</text>

                        {/* predicted line */}
                        <path d={pathFor('predicted')} fill="none" stroke="#2563EB" strokeWidth="2" />
                        {/* actual line */}
                        <path d={pathFor('actual')} fill="none" stroke="#16A34A" strokeWidth="2" />

                        {/* points */}
                        {rows.map((r, i) => (
                          <g key={r.date || i}>
                            <circle cx={x(i)} cy={y(r.predicted)} r="3" fill="#2563EB" />
                            <circle cx={x(i)} cy={y(r.actual)} r="3" fill="#16A34A" />
                          </g>
                        ))}

                        {/* x labels (first + last) */}
                        <text x={padL} y={H - 6} fontSize="10" fill="#6B7280">{rows[0]?.date || ''}</text>
                        <text x={W - padR} y={H - 6} fontSize="10" fill="#6B7280" textAnchor="end">{rows[rows.length - 1]?.date || ''}</text>

                        {/* legend */}
                        <rect x={padL} y={padT} width="8" height="8" fill="#2563EB" />
                        <text x={padL + 12} y={padT + 8} fontSize="10" fill="#374151">Predicted</text>
                        <rect x={padL + 80} y={padT} width="8" height="8" fill="#16A34A" />
                        <text x={padL + 92} y={padT + 8} fontSize="10" fill="#374151">Actual</text>
                      </>
                    );
                  })()}
                </svg>
              </div>
              </>
            )}
          </Card>

          {examDay && (
            <Card className="mt-4 bg-gradient-to-br from-violet-50 to-purple-50 border-2 border-violet-200">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Target className="w-5 h-5 text-violet-700" />
                  <h3 className="font-bold text-gray-900">{EXAMINATION_PULL_OUT_TITLE}</h3>
                </div>
                <span className="text-sm text-gray-700">
                  {format(parseLocalDate(examDay.date), 'EEE, MMM d, yyyy')}
                </span>
              </div>

              <p className="text-sm text-gray-700 mb-3">
                This day ran under an examiner, so it stays out of your street averages and the
                Prediction Accuracy average above. Here is the day on its own.
              </p>

              <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">Route time</p>
                  <p className="text-xl font-bold text-gray-900">{formatDurationMinutes(examDay.totalMinutes)}</p>
                  <p className="text-sm text-gray-500 mt-1">
                    Office {examDay.officeMinutes}m · Street {examDay.streetMinutes}m · PM office {examDay.pmOfficeMinutes}m
                  </p>
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">Against the morning number</p>
                  {examDay.overMinutes != null ? (
                    <>
                      <p className={`text-xl font-bold ${examDay.overMinutes > 0 ? 'text-red-700' : 'text-green-700'}`}>
                        {examDay.overMinutes > 0 ? `${examDay.overMinutes}m over` : examDay.overMinutes < 0 ? `${Math.abs(examDay.overMinutes)}m under` : 'Right on it'}
                      </p>
                      <p className="text-sm text-gray-500 mt-1">
                        Morning number {formatTimeAMPM(new Date(2026, 0, 1, Math.floor(examDay.morningNumberMinutes / 60), examDay.morningNumberMinutes % 60))} ·
                        back {formatTimeAMPM(new Date(2026, 0, 1, Math.floor(examDay.backByMinutes / 60), examDay.backByMinutes % 60))}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-gray-500 mt-1">No frozen morning number on this day to grade against.</p>
                  )}
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">Packages</p>
                  <p className="text-xl font-bold text-gray-900">{examDay.packages}</p>
                  <p className="text-sm text-gray-500 mt-1">{examDay.parcels} parcels · {examDay.sprs} SPRs</p>
                </div>
                <div className="bg-white/70 rounded-lg p-4">
                  <p className="text-sm text-gray-600 mb-1">Mail</p>
                  <p className="text-sm font-semibold text-gray-900 mt-1">
                    DPS {examDay.dps} · Flats {examDay.flats} ft · Letters {examDay.letters} ft
                  </p>
                  {examDay.pieces && (
                    <p className="text-sm text-gray-500 mt-1">
                      Counted by hand: {examDay.pieces.letters} letters, {examDay.pieces.flats} flats
                    </p>
                  )}
                  {examDay.helpMinutes > 0 && (
                    <p className="text-sm text-gray-500 mt-1">Help received: {examDay.helpMinutes} min</p>
                  )}
                </div>
              </div>

              {examTypical && (
                <div className="bg-white/70 rounded-lg p-4 mb-3">
                  <p className="text-sm text-gray-600 mb-1">Your typical day at this much mail</p>
                  <p className="text-sm font-semibold text-gray-900">
                    Street {formatDurationMinutes(examTypical.streetMinutes)}
                    {examTypical.clockOutMinutes != null
                      ? ` · back by ${formatTimeAMPM(new Date(2026, 0, 1, Math.floor(examTypical.clockOutMinutes / 60), examTypical.clockOutMinutes % 60))}`
                      : ''}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">
                    This day: street {formatDurationMinutes(examDay.streetMinutes)}
                    {examDay.backByMinutes != null
                      ? ` · back ${formatTimeAMPM(new Date(2026, 0, 1, Math.floor(examDay.backByMinutes / 60), examDay.backByMinutes % 60))}`
                      : ''}
                    {' '}· from your {examTypical.daysUsed} closest days
                  </p>
                </div>
              )}

              {(examDay.breaksTaken != null || examDay.lunchTaken != null) && (
                <p className="text-sm text-gray-600 mb-3">
                  Out on the route: {examDay.breaksTaken ?? 0} {examDay.breaksTaken === 1 ? 'break' : 'breaks'} taken ·
                  lunch {examDay.lunchTaken ? 'taken' : 'not taken'}
                </p>
              )}

              {examDays.length > 1 && (
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={examIndex >= examDays.length - 1}
                    onClick={() => setExamIndex((i) => Math.min(i + 1, examDays.length - 1))}
                    className="px-3 py-2 rounded-lg border border-violet-300 bg-white text-sm font-semibold text-violet-800 disabled:opacity-40"
                  >
                    ← Older
                  </button>
                  <span className="text-sm text-gray-600">
                    {examIndex + 1} of {examDays.length} examination days
                  </span>
                  <button
                    type="button"
                    disabled={examIndex <= 0}
                    onClick={() => setExamIndex((i) => Math.max(i - 1, 0))}
                    className="px-3 py-2 rounded-lg border border-violet-300 bg-white text-sm font-semibold text-violet-800 disabled:opacity-40"
                  >
                    Newer →
                  </button>
                </div>
              )}
            </Card>
          )}

          {protectionStatus?.needsAttention && (
            <Card className="mt-4 bg-gradient-to-br from-orange-50 to-red-50 border-2 border-orange-300">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-orange-600 flex-shrink-0 mt-1" />
                <div className="flex-1">
                  <h3 className="font-bold text-gray-900 mb-1">Route Protection Alert</h3>
                  <p className="text-sm text-gray-700 mb-3">{protectionStatus.summary}</p>
                  {protectionStatus.rule3of5.qualifies && (
                    <div className="bg-white rounded p-2 mb-2 text-sm">
                      <p className="font-semibold text-red-700">3/5 Rule: {protectionStatus.rule3of5.message}</p>
                    </div>
                  )}
                  {protectionStatus.overburdened.isOverburdened && (
                    <div className="bg-white rounded-lg p-3 text-sm">
                      <p className="font-semibold text-red-700">
                        Route overburdened by {protectionStatus.overburdened.variance.toFixed(0)} minutes
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          )}

          {summary && (
            <Card className="mt-4">
              <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                <Package className="w-5 h-5" />
                Average Mail Volume
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-gray-50 rounded-lg p-4 text-center">
                  <p className="text-sm text-gray-600 mb-1">DPS</p>
                  <p className="text-xl font-bold text-gray-900">{summary.avgDPS}</p>
                </div>
                <div className="bg-gray-50 rounded-lg p-4 text-center">
                  <p className="text-sm text-gray-600 mb-1">Flats</p>
                  <p className="text-xl font-bold text-gray-900">{summary.avgFlats.toFixed(1)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg p-4 text-center">
                  <p className="text-sm text-gray-600 mb-1">Parcels</p>
                  <p className="text-xl font-bold text-gray-900">{summary.avgParcels}</p>
                </div>
              </div>
            </Card>
          )}

          {rows.length === 0 && (
            <p className="text-gray-600 mt-4">
              No days logged on this route yet. Your averages start with your first finished day.
            </p>
          )}

          {/* Build 2 toggle tail (2026.12.101): the secondary cards
              follow the headline cards behind the fold, the same
              fold they hid behind on the old Stats tab. */}
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="mt-4 w-full rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-gray-700"
          >
            {showMore ? 'Hide the extra numbers ↑' : 'Show more numbers ↓'}
          </button>

          {showMore && (
            <>
              {hasActiveRoute && (
                <Card className="mt-4 bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-bold text-gray-900">Today's Route Active</h3>
                    <Activity className="w-6 h-6 text-green-600 animate-pulse" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {todayInputs.dps > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <p className="text-sm text-gray-600 mb-1">DPS</p>
                        <p className="text-xl font-bold text-gray-900">{todayInputs.dps}</p>
                      </div>
                    )}
                    {todayInputs.flats > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <p className="text-sm text-gray-600 mb-1">Flats</p>
                        <p className="text-xl font-bold text-gray-900">{todayInputs.flats.toFixed(1)} ft</p>
                      </div>
                    )}
                    {todayInputs.letters > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <p className="text-sm text-gray-600 mb-1">Letters</p>
                        <p className="text-xl font-bold text-gray-900">{todayInputs.letters.toFixed(1)} ft</p>
                      </div>
                    )}
                    {todayInputs.parcels > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <p className="text-sm text-gray-600 mb-1">Parcels</p>
                        <p className="text-xl font-bold text-gray-900">{todayInputs.parcels}</p>
                      </div>
                    )}
                  </div>
                </Card>
              )}

              {casingStats && (
                <Card className="mt-4 bg-gradient-to-br from-violet-50 to-purple-50 border-2 border-violet-200">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                        <Timer className="w-5 h-5 text-violet-600" />
                        Casing Performance
                      </h3>
                      <p className="text-sm text-gray-600 mt-1">Predicted vs Actual Leave Times</p>
                    </div>
                    <span className="text-2xl">📦</span>
                  </div>

                  <div className="grid grid-cols-3 gap-3 mb-4">
                    <div className="bg-white/70 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-600 mb-1">Days Tracked</p>
                      <p className="text-2xl font-bold text-violet-600">{casingStats.totalDays}</p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-600 mb-1">Avg Variance</p>
                      <p className={`text-2xl font-bold ${
                        Math.abs(casingStats.avgVariance) <= 5 ? 'text-green-600' :
                        casingStats.avgVariance > 0 ? 'text-red-600' : 'text-blue-600'
                      }`}>
                        {casingStats.avgVariance > 0 ? '+' : ''}{casingStats.avgVariance}m
                      </p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-4 text-center">
                      <p className="text-sm text-gray-600 mb-1">Accuracy</p>
                      <p className="text-2xl font-bold text-violet-600">{casingStats.accuracy}%</p>
                      <p className="text-sm text-gray-500">±5 min</p>
                    </div>
                  </div>

                  <div className="bg-white/70 rounded-lg p-4 mb-3">
                    <div className="grid grid-cols-3 gap-2 text-center text-sm">
                      <div>
                        <p className="text-green-600 font-bold text-lg">{casingStats.earlyCount}</p>
                        <p className="text-sm text-gray-600">Left Early</p>
                      </div>
                      <div>
                        <p className="text-blue-600 font-bold text-lg">{casingStats.onTimeCount}</p>
                        <p className="text-sm text-gray-600">On Time</p>
                      </div>
                      <div>
                        <p className="text-red-600 font-bold text-lg">{casingStats.lateCount}</p>
                        <p className="text-sm text-gray-600">Left Late</p>
                      </div>
                    </div>
                  </div>

                  {casingStats.recentDays && casingStats.recentDays.length > 0 && (
                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-2">Recent Days</h4>
                      <div className="space-y-2">
                        {casingStats.recentDays.map((day, index) => (
                          <div key={index} className="bg-white/70 rounded-lg p-3 text-sm">
                            <div className="flex justify-between items-center gap-2">
                              <span className="font-medium text-gray-700">
                                {format(parseLocalDate(day.date), 'MMM d')}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className={`font-bold ${
                                  Math.abs(day.variance) <= 5 ? 'text-green-600' :
                                  day.variance > 0 ? 'text-red-600' : 'text-blue-600'
                                }`}>
                                  {day.variance > 0 ? '+' : ''}{day.variance}m
                                </span>
                                {/* The Fix button opens the editor bound to
                                    the selected route (Build 2 gating, same
                                    rule as History's Edit this day), so it
                                    renders only when this panel's route is
                                    the selected one. */}
                                {isCurrentRoute && (
                                  <button
                                    className="text-xs font-semibold text-blue-700 underline"
                                    onClick={() => { void useFixDayStore.getState().openDay(day.date); }}
                                  >
                                    Fix
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex justify-between text-gray-600 mt-1">
                              <span>Predicted: {day.predictedTime}</span>
                              <span>Actual: {day.actualTime}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {performanceMetrics && (
                <Card className={`mt-4 bg-gradient-to-br ${
                  performanceMetrics.improving
                    ? 'from-green-50 to-emerald-50 border-2 border-green-200'
                    : 'from-orange-50 to-amber-50 border-2 border-orange-200'
                }`}>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <TrendingUp className={`w-5 h-5 ${performanceMetrics.improving ? 'text-green-600' : 'text-orange-600'}`} />
                      Performance Trend
                    </h3>
                    <span className="text-2xl">{performanceMetrics.improving ? '📈' : '📊'}</span>
                  </div>
                  <div className="bg-white/70 rounded-lg p-4 text-center">
                    <p className="text-sm text-gray-600 mb-2">Last 5 routes vs previous 5</p>
                    <p className={`text-3xl font-bold ${performanceMetrics.improving ? 'text-green-600' : 'text-orange-600'}`}>
                      {performanceMetrics.improving ? '-' : '+'}{Math.abs(Math.round(performanceMetrics.improvement))} min
                    </p>
                    <p className="text-sm text-gray-600 mt-1">
                      {performanceMetrics.improving ? 'Faster' : 'Slower'} by {Math.abs(performanceMetrics.improvementPercent)}%
                    </p>
                  </div>
                </Card>
              )}

              {summary?.bestDay && (
                <Card className="mt-4 bg-gradient-to-br from-amber-50 to-yellow-50 border-2 border-amber-200">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                      <Award className="w-5 h-5 text-amber-600" />
                      Best Performance
                    </h3>
                    <span className="text-2xl">🏆</span>
                  </div>
                  <div className="bg-white/70 rounded-lg p-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <p className="text-sm text-gray-600">
                          {format(parseLocalDate(summary.bestDay.date), 'EEEE, MMM d')}
                        </p>
                        <p className="text-sm text-gray-500 mt-1">
                          {summary.bestDay.dps} DPS • {summary.bestDay.flats} flats • {summary.bestDay.parcels} parcels
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-2xl font-bold text-amber-600">
                          {formatMinutesAsTime(summary.bestDay.streetTime || summary.bestDay.street_time || 0)}
                        </p>
                        <p className="text-sm text-gray-600">street time</p>
                      </div>
                    </div>
                  </div>
                </Card>
              )}

              {summary && (
                <Card className="mt-4">
                  <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                    <Target className="w-5 h-5" />
                    Overview
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-gray-50 rounded-lg p-4">
                      <p className="text-sm text-gray-600 mb-1">Total Days Tracked</p>
                      <p className="text-2xl font-bold text-gray-900">{summary.totalDays}</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg p-4">
                      <p className="text-sm text-gray-600 mb-1">Last 30 Days</p>
                      <p className="text-2xl font-bold text-gray-900">{summary.last30Days}</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg p-4">
                      <p className="text-sm text-gray-600 mb-1">Avg Overtime</p>
                      <p className={`text-xl font-bold ${summary.avgOvertime > 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {summary.avgOvertime > 0 ? `+${formatMinutesAsTime(summary.avgOvertime)}` : 'None'}
                      </p>
                    </div>
                    <div className="bg-gray-50 rounded-lg p-4">
                      <p className="text-sm text-gray-600 mb-1">Total Overtime</p>
                      <p className={`text-xl font-bold ${summary.totalOvertime > 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {summary.totalOvertime > 0 ? `+${formatMinutesAsTime(summary.totalOvertime)}` : 'None'}
                      </p>
                    </div>
                  </div>
                </Card>
              )}

              {suspiciousDays.length > 0 && (
                <Card className="mt-4 bg-gradient-to-br from-amber-50 to-yellow-50 border-2 border-amber-200">
                  <h3 className="text-lg font-bold text-gray-900 mb-2 flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-700" />
                    Data Quality
                  </h3>
                  <p className="text-sm text-amber-800 mb-3">
                    These days have unusual time values and can hurt prediction accuracy.
                  </p>
                  <div className="space-y-2">
                    {suspiciousDays.slice(0, 5).map((d) => {
                      let label = String(d.date || '');
                      try {
                        if (d.date && /^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) {
                          label = format(parseLocalDate(d.date), 'EEE, MMM d');
                        }
                      } catch {}

                      return (
                        <div key={String(d.date || Math.random())} className="bg-white/70 rounded-lg p-4 border border-amber-200">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-sm font-semibold text-gray-800">{label}</div>
                            <div className="text-sm text-amber-800">{d.flags.join(' • ')}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-amber-700 mt-3">
                    Tip: If one of these was a bad/partial day, delete it so it doesn’t poison your averages.
                  </p>
                </Card>
              )}

              {recordDays && (
                <Card className="mt-4 bg-gradient-to-br from-purple-50 to-pink-50 border-2 border-purple-200">
                  <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-purple-600" />
                    Record Day Performance
                  </h3>
                  <div className="space-y-3">
                    {recordDays.dps.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">DPS</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.dps.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.dps.value, 'dps')}
                          </p>
                        </div>
                      </div>
                    )}
                    {recordDays.letters.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">Letters</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.letters.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.letters.value, 'letters')}
                          </p>
                        </div>
                      </div>
                    )}
                    {recordDays.flats.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">Flats</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.flats.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.flats.value, 'flats')}
                          </p>
                        </div>
                      </div>
                    )}
                    {recordDays.packages.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">Packages</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.packages.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.packages.value, 'packages')}
                          </p>
                        </div>
                      </div>
                    )}
                    {recordDays.parcels.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">Parcels</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.parcels.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.parcels.value, 'parcels')}
                          </p>
                        </div>
                      </div>
                    )}
                    {recordDays.spurs.value > 0 && (
                      <div className="bg-white/70 rounded-lg p-4">
                        <div className="flex justify-between items-start">
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-gray-700 mb-1">SPRs</p>
                            <p className="text-sm text-gray-600">
                              {formatRecordDate(recordDays.spurs.date)}
                            </p>
                          </div>
                          <p className="text-xl font-bold text-purple-600">
                            {formatRecordValue(recordDays.spurs.value, 'spurs')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
