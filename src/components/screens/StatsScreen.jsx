import { useState, useEffect, useMemo } from 'react';
import { format } from 'date-fns';
import Card from '../shared/Card';
import Button from '../shared/Button';
import Input from '../shared/Input';
import StreetTimeHistoryScreen from './StreetTimeHistoryScreen';
import useRouteStore from '../../stores/routeStore';
import useBreakStore from '../../stores/breakStore';
// pmOfficeService removed (744 PM Office Time card removed)
import { routeProtectionService } from '../../services/routeProtectionService';
import { formatMinutesAsTime, parseLocalDate, formatTimeAMPM, getLocalDateString } from '../../utils/time';
import { overEightByWeekday, workweekHours, recentWorkweeks, bestPerformanceDay } from '../../utils/routeStats';
import { helpAdjustedStreetMinutes, meanOfUsable } from '../../utils/assistance';
import { calculateRecordDays, formatRecordValue, formatRecordDate } from '../../services/recordStatsService';
// Office Performance (% to Standard) removed (was confusing/inaccurate)
// import { calculateAveragePerformance } from '../../utils/percentToStandard';
import { calculateFullDayPrediction } from '../../services/predictionService';
import useAuthStore from '../../stores/authStore';
import { loadSetupProfile, officeTimeBasisOf } from '../../utils/setupProfile';
import { getRouteImpactSummary } from '../../services/perRouteModelService';
import { listDayFlags } from '../../services/dayFlagsService';
import { activeDayFlags } from '../../utils/dayFlags';
import { ensureRouteHistoryDay, updateRouteHistory, moveDayToRoute, getRouteHistory } from '../../services/routeHistoryService';
import { getStreetTimeSummaryByDate, getOperationCodesForDate } from '../../services/streetTimeHistoryService';
import { syncPmOfficeToHistory } from '../../services/pmOfficeSyncService';
import { formatUtcAsChicago } from '../../utils/timezone';
import { deriveOfficeTimeMinutes, findFirst721 } from '../../utils/deriveOfficeTime';
import { buildExpandedDayHistoryRows, shouldUseFixedCoreRows } from '../../utils/dayHistoryDisplay';
import { isSidewaysDay } from '../../utils/sideways';
import { lunchDeduction, isNoLunch, grossDayMinutes } from '../../utils/dayMarks';
import { typicalPmOfficeMinutes } from '../../utils/paidCrossings';
import { isSalvagedDay } from '../../utils/recoveredDay';
import { isBeforeRouteChange, formatRouteChangeDate } from '../../utils/routeChange';
import { offRouteService } from '../../services/offRouteService';
import { offRouteByDate } from '../../utils/offRoute';
import { Clock, TrendingUp, Calendar, Package, Timer, Target, Activity, Award, AlertTriangle, Shield, Trophy, History as HistoryIcon } from 'lucide-react';

function formatDurationMinutes(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return '--';
  const abs = Math.abs(Math.round(totalMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h <= 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export default function StatsScreen() {
  const { history, averages, currentRoute, todayInputs, loading, error, activeRoute, getCurrentRouteConfig, currentRouteId, waypoints, routes, loadRouteHistory } = useRouteStore();

  // Route change (checklist item 52): the route's street_reset_date
  // stamp, when it has one. Street figures on this screen count
  // post-change days only; office figures keep the whole history.
  const routeChangeStamp = getCurrentRouteConfig?.()?.streetResetDate ?? null;

  const [fixDayOpen, setFixDayOpen] = useState(false);
  const [fixDaySaving, setFixDaySaving] = useState(false);
  const [fixDayMoving, setFixDayMoving] = useState(false);
  const [fixDayMoveRouteId, setFixDayMoveRouteId] = useState('');
  const [fixDayRecord, setFixDayRecord] = useState(null);
  const [fixDayForm, setFixDayForm] = useState({
    dps: '',
    flats: '',
    letters: '',
    parcels: '',
    sprs: '',
    safetyTalk: '',
    amOfficeTime: '',
    streetTime: '',
    pmOfficeTime: '',
    hasBoxholder: false,
    excludeFromAverages: false,
    assistance: false,
    assistanceMinutes: '',
    notes: '',
  });
  const [currentTime, setCurrentTime] = useState(new Date());
  // Recorded 732/736 by date: out of every clock-out accuracy number.
  const [offRouteMap, setOffRouteMap] = useState({});
  // Hours by Week needs more than the store's latest 90 rows can
  // guarantee, so Stats reads 200 rows for that card only.
  const [hoursHistory, setHoursHistory] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (currentRouteId) getRouteHistory(currentRouteId, 200)
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setHoursHistory(rows); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [currentRouteId]);
  useEffect(() => {
    let cancelled = false;
    if (currentRouteId) offRouteService.fetchOffRouteRows(currentRouteId)
      .then((rows) => { if (!cancelled) setOffRouteMap(offRouteByDate(rows)); });
    return () => { cancelled = true; };
  }, [currentRouteId]);
  const [todayPrediction, setTodayPrediction] = useState(null);
  // PM Office stats removed
  const [protectionStatus, setProtectionStatus] = useState(null);

  // Today's timeline
  const [todayOps, setTodayOps] = useState([]);

  // Day History (operation codes)
  const [daySummaries, setDaySummaries] = useState([]);
  const [dayDetails, setDayDetails] = useState({});
  const [expandedDay, setExpandedDay] = useState(null);
  // TEST BUILD (per-route-model-test): the old stats page stacked ~14 cards.
  // The redesign leads with what matters in the morning (per-route impacts,
  // Today, Day History) and tucks the rest behind this toggle.
  const [showMoreStats, setShowMoreStats] = useState(false);


  // Daily Volume Log (debugging volumes saved to Supabase)
  const [expandedVolumeDate, setExpandedVolumeDate] = useState(null);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    loadProtectionData();
  }, [activeRoute?.id]);

  useEffect(() => {
    // Load day summaries for the current route (recent days)
    async function loadDaySummaries() {
      if (!currentRouteId) return;
      try {
        const summary = await getStreetTimeSummaryByDate(currentRouteId);
        setDaySummaries(Array.isArray(summary) ? summary.slice(0, 14) : []);
      } catch (e) {
        console.warn('[StatsScreen] Failed to load day summaries:', e?.message || e);
        setDaySummaries([]);
      }
    }

    loadDaySummaries();
  }, [currentRouteId]);

  // Ensure history is loaded when visiting Stats (mobile users often jump here first)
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
          // Settings), so Stats never shows a different morning
          // number than Today does (Dec 23, 2026).
          { officeTimeBasis: officeTimeBasisOf(loadSetupProfile(useAuthStore.getState().user)) }
        );
        setTodayPrediction(pred);
      } catch (e) {
        console.warn('[StatsScreen] Failed to calculate today prediction:', e?.message || e);
        setTodayPrediction(null);
      }
    }

    loadPrediction();
  }, [todayInputs, history, waypoints, currentRouteId, getCurrentRouteConfig]);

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

  // PM office stats section removed

  const loadProtectionData = async () => {
    if (!activeRoute?.id) return;

    try {
      const status = await routeProtectionService.getRouteProtectionStatus(activeRoute.id);

      setProtectionStatus(status);
    } catch (error) {
      console.error('Error loading protection data:', error);
    }
  };


  // Day-flag definitions for the active route, so the impact summary
  // can fit and report each flag's learned cost (or still-learning
  // count) next to the other drivers.
  const [statsDayFlags, setStatsDayFlags] = useState([]);
  useEffect(() => {
    let cancelled = false;
    if (!activeRoute?.id) {
      setStatsDayFlags([]);
      return;
    }
    (async () => {
      const flags = await listDayFlags(activeRoute.id);
      if (!cancelled) setStatsDayFlags(flags);
    })();
    return () => { cancelled = true; };
  }, [activeRoute?.id]);

  // TEST BUILD: per-route impact summary from this route's own fitted model.
  const routeImpact = useMemo(() => {
    try {
      return getRouteImpactSummary(
        history || [],
        activeDayFlags(statsDayFlags).map((f) => ({ id: f.id, name: f.name })),
        { streetResetDate: routeChangeStamp }
      );
    } catch {
      return null;
    }
  }, [history, statsDayFlags, routeChangeStamp]);

  const volumeRows = useMemo(() => {
    // routeStore.loadRouteHistory loads ~90 days by default
    const rows = Array.isArray(history) ? history.slice(0, 90) : [];

    // Important: treat missing (null/undefined) as “not saved yet”, not as 0.
    // 0 is a real value; null means we don’t have data for that field/day.
    const numOrNull = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };

    return rows
      .filter((r) => r?.date)
      .map((r) => ({
        date: r.date,
        dps: numOrNull(r.dps),
        flats: numOrNull(r.flats),
        letters: numOrNull(r.letters),
        parcels: numOrNull(r.parcels),
        sprs: numOrNull(r.sprs),
        scannerTotal: numOrNull(r.scannerTotal),
        curtailedLetters: numOrNull(r.curtailedLetters) ?? 0,
        curtailedFlats: numOrNull(r.curtailedFlats) ?? 0,
        hasBoxholder: !!r.hasBoxholder,
        notes: r.notes || '',
      }));
  }, [history]);

  const hasActiveRoute = useMemo(() => {
    // Must be boolean; returning a number here can render a stray "0" in React when used like:
    // {hasActiveRoute && (...)}
    return !!(
      todayInputs.dps ||
      todayInputs.flats ||
      todayInputs.letters ||
      todayInputs.parcels ||
      todayInputs.sprs ||
      // Some users only enter scanner/package totals.
      todayInputs.scannerTotal
    );
  }, [todayInputs]);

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

  // 3996 / workweek cards (Dec 17, 2026): history only in the deps —
  // currentTime ticks every second and these do not need to.
  // Paid hours follow the one lunch rule (utils/dayMarks.js) at this
  // route's own lunch length, same as the History totals (Dec 25, 2026).
  // The off-route map rides into all three cards so the lunch floor
  // test sees the whole worked day, helping included (Dec 26, 2026).
  const statsLunchMinutes = Number(getCurrentRouteConfig()?.lunchDuration ?? 30) || 0;
  const overEight = useMemo(() => overEightByWeekday(history || [], new Date(), undefined, statsLunchMinutes, offRouteMap), [history, statsLunchMinutes, offRouteMap]);
  const weekHours = useMemo(() => workweekHours(hoursHistory || history || [], new Date(), offRouteMap, statsLunchMinutes), [hoursHistory, history, offRouteMap, statsLunchMinutes]);
  const hoursByWeek = useMemo(() => recentWorkweeks(hoursHistory || history || [], new Date(), 10, offRouteMap, statsLunchMinutes), [hoursHistory, history, offRouteMap, statsLunchMinutes]);

  const stats = useMemo(() => {
    try {
      if (!history || history.length === 0) {
        return null;
      }

      const safeHistory = (history || []).filter(Boolean);
      const totalDays = safeHistory.length;

      if (totalDays === 0) return null;

      const last30Days = safeHistory.filter(day => {
      const dayDate = new Date(day.date);
      const now = new Date();
      const diffDays = (now - dayDate) / (1000 * 60 * 60 * 24);
      return diffDays <= 30;
    });

    const avgDPS = Math.round(
      safeHistory.reduce((sum, day) => sum + (day.dps || 0), 0) / totalDays
    );
    const avgFlats = safeHistory.reduce((sum, day) => sum + (day.flats || 0), 0) / totalDays;
    const avgParcels = Math.round(
      safeHistory.reduce((sum, day) => sum + (day.parcels || 0), 0) / totalDays
    );
    // Street averages are help-adjusted, same cleaning as the model
    // (Dana, Dec 17, 2026): assistance back at 1.15x, excluded and
    // blank-minutes help out. Overtime below stays RAW -- time
    // actually worked. Best day is raw street too, but skips
    // assistance days entirely (Dana, Dec 25, 2026): a help day's low
    // street time is the helper's work, not the carrier's own best.
    // Route change (checklist item 52): on a changed route the
    // street averages and Best Performance read post-change days
    // only; the volume averages and overtime above and below keep
    // the whole history, they are not street figures.
    const streetHistory = routeChangeStamp
      ? safeHistory.filter((d) => !isBeforeRouteChange(d.date, routeChangeStamp))
      : safeHistory;
    const adjustedStreet = helpAdjustedStreetMinutes(streetHistory);
    const avgStreetTime = meanOfUsable(adjustedStreet);

    // Overtime: anything past tour length (default 8.5h) counts as OT.
    // We compute this from 722 (office) + 721 (street) + 744 (pm office) to avoid relying on saved overtime fields.
    const route = Array.isArray(routes)
      ? routes.find((r) => r?.id === currentRouteId)
      : routes?.[currentRouteId];
    const tourMinutes = Math.round(Number(route?.tourLength ?? route?.tour_length ?? 8.5) * 60);

    const getMinutes = (day) => {
      if (!day) return 0;
      const am722 = Number(day.officeTime ?? day.office_time ?? 0) || 0;
      const pm744 = Number(day.pmOfficeTime ?? day.pm_office_time ?? 0) || 0;
      const street721 = Number(day.streetTimeNormalized ?? day.street_time_normalized ?? day.streetTime ?? day.street_time ?? 0) || 0;
      return am722 + pm744 + street721;
    };

    const totalOvertime = safeHistory.reduce((sum, day) => {
      const ot = Math.max(0, getMinutes(day) - tourMinutes);
      return sum + ot;
    }, 0);

    const avgOvertime = totalOvertime / totalDays;

    const bestDay = bestPerformanceDay(safeHistory, { streetResetDate: routeChangeStamp });

    const avgLast7Street = meanOfUsable(streetHistory
      .map((day, i) => ({ day, street: adjustedStreet[i] }))
      .filter(({ day }) => (new Date() - new Date(day.date)) / (1000 * 60 * 60 * 24) <= 7)
      .map(({ street }) => street));

    return {
      totalDays,
      last30Days: last30Days.length,
      avgDPS,
      avgFlats,
      avgParcels,
      avgStreetTime,
      avgOvertime: Math.round(avgOvertime),
      totalOvertime: Math.round(totalOvertime),
      bestDay,
      avgLast7Street,
    };
    } catch (e) {
      console.error('[StatsScreen] stats calc failed:', e);
      return null;
    }
  }, [history, routes, currentRouteId, activeRoute?.id, currentRoute?.id, routeChangeStamp]);

  const suspiciousDays = useMemo(() => {
    const safeHistory = (history || []).filter(Boolean);
    if (!safeHistory.length) return [];

    const route = Array.isArray(routes)
      ? routes.find((r) => r?.id === currentRouteId)
      : routes?.[currentRouteId];
    const tourMinutes = Math.round(Number(route?.tourLength ?? route?.tour_length ?? 8.5) * 60);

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
  }, [history, routes, currentRouteId]);

  const performanceMetrics = useMemo(() => {
    if (!stats || !history || history.length < 5) return null;

    // Help-adjusted, gate referenced to the whole history, then sliced.
    const adjusted = helpAdjustedStreetMinutes(history);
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
  }, [stats, history]);

  const recentHistory = useMemo(() => {
    if (!history) return [];
    return history.slice(0, 10);
  }, [history]);

  const recordDays = useMemo(() => {
    return calculateRecordDays(history);
  }, [history]);

  const casingStats = useMemo(() => {
    if (!history || history.length === 0) return null;

    const daysWithLeaveTimesData = history.filter(day =>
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
  }, [history]);

  // Office Performance (% to Standard) removed (was confusing/inaccurate)
  // const officePerformanceStats = useMemo(() => {
  //   if (!history || history.length === 0) return null;
  //
  //   return calculateAveragePerformance(history);
  // }, [history]);

  const averageTimes = useMemo(() => {
    if (!history || history.length === 0) return null;

    const days = history.filter((d) => {
      // A salvaged day (street time dropped, finished parts kept)
      // is not an average full day: leaving it in would quietly
      // shrink this composition by a street time nobody claimed
      // (team proposal, Dec 27, 2026). Its office minutes still
      // count where office time is measured on its own (the
      // office pace pairs), just not in an all-in day average.
      if (isSalvagedDay(d)) return false;
      const st = d.streetTimeNormalized ?? d.street_time_normalized ?? d.streetTime ?? d.street_time;
      const hasAny = (d.officeTime ?? d.office_time ?? 0) > 0 || (st ?? 0) > 0 || (d.pmOfficeTime ?? d.pm_office_time ?? 0) > 0;
      return hasAny;
    });

    if (days.length === 0) return null;

    const avg = (arr) => arr.reduce((s, n) => s + n, 0) / (arr.length || 1);

    const am722 = avg(days.map((d) => Number(d.officeTime ?? d.office_time ?? 0) || 0));
    // 721 average help-adjusted (whole-history gate, then this subset);
    // 722/744 are the carrier's own office time either way.
    const adjustedAll = helpAdjustedStreetMinutes(history);
    const streetByDay = new Map(history.map((d, i) => [d, adjustedAll[i]]));
    // Route change (checklist item 52): the 721 line is a street
    // figure, so on a changed route it averages the post-change
    // days in this composition only; the 722/744 lines above and
    // below keep every day. With no post-change day yet the street
    // figure is null, not a number built on the old territory.
    const streetSubset = routeChangeStamp
      ? days.filter((d) => !isBeforeRouteChange(d.date, routeChangeStamp))
      : days;
    const street721Raw = streetSubset.length
      ? meanOfUsable(streetSubset.map((d) => streetByDay.get(d)))
      : null;
    // 744 the way the prediction itself figures it (aligned to
    // the .38 setup, Dec 27, 2026): the typical PM office is the
    // route MEDIAN of the last 30 days, from the one place the
    // rule lives (utils/paidCrossings.js typicalPmOfficeMinutes),
    // and P85 survives only as the labeled cushion the safe
    // headline adds on top. This block used to cap its own average
    // at its own inline P85, a second and different 744 rule; the
    // average is still returned for display, but the composition
    // below builds on the median, the figure the app itself uses.
    const pmTypical = typicalPmOfficeMinutes(days);
    const pm744 = pmTypical.avg;
    const pm744P85 = pmTypical.p85;

    // Lunch rule (Dana, Dec 25, 2026; utils/dayMarks.js): a day's
    // lunch comes out of its total only when the day ran over six
    // hours and is not marked No lunch taken. The deduction here is
    // the average of each day's own deduction at this route's lunch
    // length, not the old flat 30 off every day alike, so this total
    // reads the same way the History totals do.
    const routeLunch = Number(getCurrentRouteConfig()?.lunchDuration ?? 30) || 0;
    // The lunch average belongs to the street line it is taken
    // out of, so on a changed route it averages the same
    // post-change subset; unstamped it is every day, as before.
    const lunchAvg = avg(streetSubset.map((d) => lunchDeduction({
      // The floor test sees the WHOLE worked day (Dana, Dec 26,
      // 2026, .30): the shared grossDayMinutes over the day's
      // fields under their codes, the day's recorded helping
      // minutes (736) included, built exactly the way
      // paidMinutesOfDay builds it. This site used to test
      // own-route minutes only, so a day that crossed six hours
      // only with helping counted kept its lunch in this average
      // while History and the pay paths took it out.
      grossMinutes: grossDayMinutes({
        '722': Number(d.officeTime ?? d.office_time ?? 0) || 0,
        '721': Number(d.streetTime ?? d.street_time ?? 0) || 0,
        '744': Number(d.pmOfficeTime ?? d.pm_office_time ?? 0) || 0,
        '736': Number(offRouteMap?.[d.date]?.minutes || 0) || 0,
      }),
      lunchMinutes: routeLunch,
      noLunch: isNoLunch(d),
    })));
    const street721Adjusted = street721Raw == null ? null : Math.max(0, street721Raw - lunchAvg);

    const total = street721Adjusted == null ? null : am722 + street721Adjusted + pmTypical.used;

    return {
      days: days.length,
      streetDays: streetSubset.length,
      streetResetDate: routeChangeStamp,
      am722: Math.round(am722),
      street721Raw: street721Raw == null ? null : Math.round(street721Raw),
      street721: street721Adjusted == null ? null : Math.round(street721Adjusted),
      pm744: Math.round(pm744),
      pm744P85,
      pm744Used: pmTypical.used,
      total: total == null ? null : Math.round(total),
      lunchDeductedMinutes: Math.round(lunchAvg),
    };
  }, [history, routeChangeStamp, offRouteMap]);

  const predictionAccuracy = useMemo(() => {
    const safeHistory = (history || []).filter(Boolean);

    const toMins = (t) => {
      const s = String(t || '').trim();
      if (!/^\d{1,2}:\d{2}$/.test(s)) return null;
      const [hh, mm] = s.split(':').map(Number);
      if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
      return hh * 60 + mm;
    };

    // Use the most recent 14 records that have both times.
    const rows = safeHistory
      .filter((d) => (d?.predictedClockOut || d?.predictedReturnTime) && d?.actualClockOut)
      .slice(0, 30)
      .map((d) => {
        // Prefer true clock-out prediction when available.
        const predicted = toMins(d.predictedClockOut || d.predictedReturnTime);
        const actualRaw = toMins(d.actualClockOut);
        const actual = actualRaw == null ? null : actualRaw - (offRouteMap[d.date]?.minutes || 0);
        if (predicted == null || actual == null) return null;
        return {
          date: d.date,
          predicted,
          actual,
          error: actual - predicted,
          usedClockOut: !!d.predictedClockOut,
        };
      })
      .filter(Boolean)
      .slice(0, 14)
      .reverse();

    if (!rows.length) return null;

    const avgAbsError = Math.round(rows.reduce((s, r) => s + Math.abs(r.error), 0) / rows.length);
    const within5 = rows.filter((r) => Math.abs(r.error) <= 5).length;

    const minY = Math.min(...rows.flatMap((r) => [r.predicted, r.actual]));
    const maxY = Math.max(...rows.flatMap((r) => [r.predicted, r.actual]));

    return {
      rows,
      avgAbsError,
      within5,
      minY,
      maxY,
    };
  }, [history, offRouteMap]);

  // % to Standard uses total 722 time, so no extra setup data is required.
  const hasCasingWithdrawalData = true;

  // History lives at the top of Stats now (Dana, Dec 24, 2026): the
  // History tab left the bottom bar, and this screen opens with the
  // full History screen as its first section, stats content below it.
  if (loading) {
    return (
      <>
        <StreetTimeHistoryScreen />
        <div className="p-4 max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold text-gray-900 mb-6">Performance</h2>
          <Card>
            <p className="text-center text-gray-600">Loading statistics...</p>
          </Card>
        </div>
      </>
    );
  }

  if (!stats) {
    return (
      <>
        <StreetTimeHistoryScreen />
        <div className="p-4 max-w-2xl mx-auto">
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-gray-900">Performance</h2>
          <p className="text-sm text-gray-500">{format(currentTime, 'h:mm:ss a')}</p>
        </div>

        {error ? (
          <Card className="bg-red-50 border-2 border-red-300">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-700 mt-0.5" />
              <div className="flex-1">
                <h3 className="text-lg font-bold text-red-900">Stats couldn’t load</h3>
                <p className="text-sm text-red-800 mt-1 break-words">{String(error)}</p>
                <Button className="mt-4" onClick={() => currentRouteId && loadRouteHistory?.(currentRouteId)}>
                  Retry
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <Card className="bg-gradient-to-br from-blue-50 to-sky-50 border-2 border-blue-200">
            <div className="text-center py-8">
              <Package className="w-16 h-16 text-blue-500 mx-auto mb-4" />
              <h3 className="text-lg font-bold text-gray-900 mb-2">No Data Yet</h3>
              <p className="text-gray-700 mb-4">Complete your first route to start seeing statistics and insights.</p>
              <p className="text-sm text-gray-600">Your route averages and predictions will improve with each completed day.</p>
            </div>
          </Card>
        )}
        </div>
      </>
    );
  }

  const getDayDetail = async (date) => {
    if (!currentRouteId || !date) return;

    // Toggle collapse if clicking the open one
    if (expandedDay === date) {
      setExpandedDay(null);
      return;
    }

    setExpandedDay(date);

    if (dayDetails?.[date]) return;

    try {
      const rows = await getOperationCodesForDate(currentRouteId, date);
      setDayDetails((prev) => ({
        ...(prev || {}),
        [date]: rows || [],
      }));
    } catch (e) {
      console.warn('[StatsScreen] Failed to load operation codes for', date, e?.message || e);
      setDayDetails((prev) => ({
        ...(prev || {}),
        [date]: [],
      }));
    }
  };

  return (
    <>
      <StreetTimeHistoryScreen />
      <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Performance</h2>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">{format(currentTime, 'EEEE, MMMM d')}</p>
          <p className="text-sm font-mono text-gray-700">{format(currentTime, 'h:mm:ss a')}</p>
        </div>
      </div>

      {/* TEST BUILD: what moves street time on THIS route — plain language,
          computed from this route's own history by the per-route model. */}
      <Card className="mb-4 bg-gradient-to-br from-indigo-50 to-blue-50 border-2 border-indigo-300">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-lg font-bold text-gray-900">What moves your street time</h3>
        </div>
        {routeImpact && !routeImpact.insufficient ? (
          <>
            <p className="text-base font-semibold text-indigo-900 mb-3">
              On this route, {routeImpact.biggestDriver.label} moves street time the most.
            </p>
            <div className="space-y-1.5 mb-4">
              {routeImpact.lines.map((l) => (
                <p key={l.key} className="text-sm text-gray-800 bg-white/70 rounded-lg px-3 py-2">{l.text}</p>
              ))}
              {routeImpact.lines.length === 0 && (
                <p className="text-sm text-gray-700">No single factor stands out yet on this route — most days run close to its average.</p>
              )}
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="bg-white/70 rounded-lg p-2">
                <p className="text-xs text-gray-600">Typical DPS</p>
                <p className="text-base font-bold text-gray-900">{routeImpact.averages.dps}</p>
              </div>
              <div className="bg-white/70 rounded-lg p-2">
                <p className="text-xs text-gray-600">Typical parcels</p>
                <p className="text-base font-bold text-gray-900">{routeImpact.averages.parcels}</p>
              </div>
              <div className="bg-white/70 rounded-lg p-2">
                <p className="text-xs text-gray-600">Typical SPRs</p>
                <p className="text-base font-bold text-gray-900">{routeImpact.averages.sprs}</p>
              </div>
              <div className="bg-white/70 rounded-lg p-2">
                <p className="text-xs text-gray-600">Typical street</p>
                <p className="text-base font-bold text-gray-900">{formatMinutesAsTime(routeImpact.averages.streetTime)}</p>
              </div>
            </div>
            <p className="text-sm text-gray-500 mt-3">
              From {routeImpact.cleanDays} days of this route's own history, help days included help-adjusted (assistance minutes added back at 1.15×).
              Letters and flats don't move street time on any route with enough data — they're office time.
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

      {/* 3996 card + workweek hours (Dana, Dec 17, 2026). This route's
          own logged days only, definitions stated on the cards; math
          in utils/routeStats. No pay period: no anchor date exists in
          the data, and guessing one would put wrong hours on screen. */}
      {overEight.rows.length > 0 && (
        <Card className="mb-4">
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

      <Card className="mb-4">
        <h3 className="text-lg font-bold text-gray-900 mb-1">This workweek so far</h3>
        <p className="text-sm text-gray-600 mb-3">
          {format(weekHours.weekStart, 'EEE MMM d')} – {format(weekHours.weekEnd, 'EEE MMM d')} (Sat–Fri service week),
          {' '}{weekHours.daysLogged} day(s) logged on this route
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
                <p className="text-xs text-gray-600">Past 10/day</p>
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
        <p className="text-sm text-gray-600 mb-3">Last 10 Sat–Fri service weeks, newest first.</p>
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
                  {w.penaltyMinutes > 0 ? ` · ${formatDurationMinutes(w.penaltyMinutes)} past 10 a day` : ''}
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
                const derived722 = (first721?.start_time)
                  ? deriveOfficeTimeMinutes(routeStartHHMM, first721.start_time)
                  : 0;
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

      <Card className={`mb-4 bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-200 ${showMoreStats ? '' : 'hidden'}`}>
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
              When you finish a route, RouteWise saves the predicted time and your actual clock-out.
              After that, this chart will show how close the prediction was.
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
                Predicted clock-out vs route-only clock-out. Recorded work off route (helping another route / collections) is taken out.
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

      <Card className={`mb-4 bg-gradient-to-br from-indigo-50 to-slate-50 border-2 border-indigo-200 ${showMoreStats ? '' : 'hidden'}`}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-indigo-700" />
            <h3 className="font-bold text-gray-900">Daily Volume Log</h3>
          </div>
          <span className="text-sm text-gray-700">last {Math.min(90, volumeRows.length)} days • from Supabase</span>
        </div>

        {volumeRows.length === 0 ? (
          <div className="bg-white/70 rounded-lg p-4">
            <p className="text-sm text-gray-700">No saved volume history found yet.</p>
            <p className="text-sm text-gray-600 mt-1">This list shows what RouteWise actually saved to Supabase for each day.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {volumeRows.map((r) => {
              const isOpen = expandedVolumeDate === r.date;
              const display = (v) => (v === null || v === undefined ? '—' : v);
              const hasAnyVolume = [r.dps, r.flats, r.letters, r.parcels, r.sprs].some((v) => v !== null && v !== undefined);
              const total = (r.dps || 0) + (r.flats || 0) + (r.letters || 0) + (r.parcels || 0) + (r.sprs || 0);
              const today = getLocalDateString();
              const isToday = r.date === today;

              return (
                <div key={r.date} className={`bg-white rounded-lg p-3 border ${isToday ? 'border-red-300 bg-red-50' : 'border-indigo-100'}`}>
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => setExpandedVolumeDate((cur) => (cur === r.date ? null : r.date))}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className={`font-semibold ${isToday ? 'text-red-900' : 'text-gray-900'}`}>
                          {format(parseLocalDate(r.date), 'EEE MMM d')}
                          {isToday ? <span className="ml-2 text-red-700">(today)</span> : null}
                        </p>
                        <p className={`text-sm ${isToday ? 'text-red-700' : 'text-gray-600'}`}>
                          D {display(r.dps)} • F {display(r.flats)} • L {display(r.letters)} • P {display(r.parcels)} • SPR {display(r.sprs)}
                          {!hasAnyVolume ? <span className="ml-2 font-semibold text-amber-700">(not saved)</span> : null}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm text-gray-600">Total</p>
                        <p className={`font-mono text-sm ${isToday ? 'text-red-700 font-bold' : 'text-gray-900'}`}>
                          {hasAnyVolume ? total : '—'}
                        </p>
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className={`mt-3 pt-3 border-t ${isToday ? 'border-red-200' : 'border-indigo-100'} text-sm text-gray-800`}>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <p className="text-sm text-gray-600">DPS</p>
                          <p className="font-mono">{display(r.dps)}</p>
                        </div>
                        <div>
                          <p className="text-sm text-gray-600">Flats</p>
                          <p className="font-mono">{display(r.flats)}</p>
                        </div>
                        <div>
                          <p className="text-sm text-gray-600">Letters</p>
                          <p className="font-mono">{display(r.letters)}</p>
                        </div>
                        <div>
                          <p className="text-sm text-gray-600">Parcels</p>
                          <p className="font-mono">{display(r.parcels)}</p>
                        </div>
                        <div>
                          <p className="text-sm text-gray-600">SPRs</p>
                          <p className="font-mono">{display(r.sprs)}</p>
                        </div>
                        <div>
                          <p className="text-sm text-gray-600">Scanner Total</p>
                          <p className="font-mono">{display(r.scannerTotal)}</p>
                        </div>
                      </div>
                      <div className="mt-2 text-sm text-gray-600">
                        {r.hasBoxholder ? 'Boxholder: yes' : 'Boxholder: no'}
                        {(r.curtailedLetters || r.curtailedFlats) ? ` • Curtailed L ${r.curtailedLetters} / F ${r.curtailedFlats}` : ''}
                      </div>
                      {r.notes ? (
                        <p className="mt-2 text-sm text-gray-600 whitespace-pre-line">Notes: {r.notes}</p>
                      ) : null}
                      
                      {/* Edit this day button */}
                      <button
                        type="button"
                        className={`mt-3 w-full px-3 py-2 rounded-lg font-semibold text-sm transition ${
                          isToday
                            ? 'bg-red-600 text-white hover:bg-red-700'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                        onClick={async () => {
                          let record = (history || []).find((h) => h?.date === r.date) || null;
                          if (!record) {
                            try {
                              record = await ensureRouteHistoryDay(currentRouteId, r.date);
                              await loadRouteHistory(currentRouteId);
                            } catch (e) {
                              alert(e?.message || 'No saved day record found yet for that date.');
                              return;
                            }
                          }

                          setFixDayRecord(record);
                          setFixDayMoveRouteId(currentRouteId || '');
                          setFixDayForm({
                            dps: record.dps ?? '',
                            flats: record.flats ?? '',
                            letters: record.letters ?? '',
                            parcels: record.parcels ?? '',
                            sprs: record.sprs ?? '',
                            safetyTalk: record.safetyTalk ?? '',
                            amOfficeTime: record.officeTime ?? record.office_time ?? '',
                            streetTime: record.streetTimeNormalized ?? record.street_time_normalized ?? record.streetTime ?? record.street_time ?? '',
                            pmOfficeTime: record.pmOfficeTime ?? record.pm_office_time ?? '',
                            hasBoxholder: !!record.hasBoxholder,
                            excludeFromAverages: !!record.excludeFromAverages,
                            assistance: !!record.auxiliaryAssistance,
                            assistanceMinutes: record.assistanceMinutes ?? '',
                            notes: record.notes ?? '',
                          });
                          setFixDayOpen(true);
                        }}
                      >
                        ✏️ Edit this day
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {protectionStatus?.needsAttention && (
        <Card className={`mb-4 bg-gradient-to-br from-orange-50 to-red-50 border-2 border-orange-300 ${showMoreStats ? '' : 'hidden'}`}>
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

      {averageTimes && (
        <Card className={`mb-4 bg-gradient-to-br from-slate-50 to-indigo-50 border-2 border-slate-200 ${showMoreStats ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Timer className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-gray-900">Average Times</h3>
            </div>
            <span className="text-sm text-gray-600">{averageTimes.days} days</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white/70 rounded-lg p-4">
              <p className="text-sm text-gray-600 mb-1">722 AM Office</p>
              <p className="text-xl font-bold text-gray-900">{averageTimes.am722}m</p>
            </div>
            <div className="bg-white/70 rounded-lg p-4">
              <p className="text-sm text-gray-600 mb-1">721 Street (minus lunch)</p>
              {averageTimes.street721 != null ? (
                <>
                  <p className="text-xl font-bold text-gray-900">{averageTimes.street721}m</p>
                  <p className="text-sm text-gray-500 mt-1">Help-adjusted: {averageTimes.street721Raw}m</p>
                </>
              ) : (
                <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
              )}
            </div>
            <div className="bg-white/70 rounded-lg p-4">
              <p className="text-sm text-gray-600 mb-1">744 PM Office</p>
              <p className="text-xl font-bold text-gray-900">{averageTimes.pm744Used}m</p>
              <p className="text-sm text-gray-500 mt-1">Typical day (median). Average: {averageTimes.pm744}m</p>
              {averageTimes.pm744P85 ? (
                <p className="text-sm text-gray-500 mt-1">P85 cushion: {averageTimes.pm744P85}m</p>
              ) : null}
            </div>
            <div className="bg-white/70 rounded-lg p-4 border border-indigo-200">
              <p className="text-sm text-gray-600 mb-1">Average Route Time</p>
              <p className="text-xl font-bold text-indigo-700">{averageTimes.total != null ? formatMinutesAsTime(averageTimes.total) : '—'}</p>
              <p className="text-sm text-gray-500 mt-1">(722 + 721 − 30 + 744)</p>
              {averageTimes.pm744P85 ? (
                <p className="text-sm text-gray-500 mt-1">Your prediction figures the return with this typical 744. The safe headline adds the P85 cushion on top.</p>
              ) : null}
            </div>
          </div>
          {averageTimes.streetResetDate ? (
            <p className="text-xs text-gray-600 mt-3">
              Street average counts your {averageTimes.streetDays} {averageTimes.streetDays === 1 ? 'day' : 'days'} since
              the route changed on {formatRouteChangeDate(averageTimes.streetResetDate)}. Office averages still use
              all your days: the change did not touch your office work.
            </p>
          ) : null}
        </Card>
      )}

      {daySummaries && daySummaries.length > 0 && (
        <Card className="mb-4 bg-gradient-to-br from-white to-slate-50 border-2 border-slate-200">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <HistoryIcon className="w-5 h-5 text-slate-700" />
              <h3 className="font-bold text-gray-900">Day History</h3>
            </div>
            <span className="text-sm text-gray-600">tap a day to expand</span>
          </div>

          <div className="space-y-2">
            {daySummaries.map((d) => {
              const codes = d?.codes || {};

              // 722 is not always recorded as an operation code (often derived from clock-in -> 721 start).
              // route_history is normally the source of truth, BUT we must tolerate bad/partial rows
              // (e.g. if the browser lost state or End Tour never saved correctly).
              const hist = (history || []).find((h) => h?.date === d.date);

              const routeStartHHMM = (routes?.[currentRouteId]?.startTime || todayInputs?.startTimeOverride || '07:30');
              const first721StartUtc = d?.first_721_start || null;
              const derived722 = first721StartUtc ? deriveOfficeTimeMinutes(routeStartHHMM, first721StartUtc) : 0;

              const codes722 = Number(codes['722'] ?? 0) || 0;
              const codes721 = Number(codes['721'] ?? 0) || 0;
              const codes744 = Number(codes['744'] ?? 0) || 0;

              const hist722 = Number(hist?.officeTime ?? hist?.office_time ?? 0) || 0;
              const hist721 = Number(hist?.streetTimeNormalized ?? hist?.street_time_normalized ?? hist?.streetTime ?? hist?.street_time ?? 0) || 0;
              const hist744 = Number(hist?.pmOfficeTime ?? hist?.pm_office_time ?? 0) || 0;

              // Prefer history when it looks sane; otherwise fall back to operation_codes.
              // This fixes cases where timers show (e.g.) 7:12 street time but route_history shows 0:42.
              let m722 = hist722 || codes722 || 0;
              if (!m722 && derived722) m722 = derived722;

              const m721 = (hist721 > 0 && (codes721 <= 0 || hist721 >= Math.round(codes721 * 0.8)))
                ? hist721
                : (codes721 || hist721 || 0);

              const m744 = (hist744 > 0 && (codes744 <= 0 || hist744 >= Math.round(codes744 * 0.8)))
                ? hist744
                : (codes744 || hist744 || 0);

              // Same lunch rule as the History totals (utils/dayMarks.js):
              // out only over six hours, never on a No lunch taken day.
              // The floor test sees the WHOLE worked day (Dana, Dec 26,
              // 2026, .30): the shared grossDayMinutes over this day's
              // full code map, helping codes in and break rows out, the
              // same gross History itself stored for the day. This site
              // used to test 722 + 721 + 744 only, so a day that crossed
              // six hours only with helping counted kept its lunch in
              // this detail while the History total took it out.
              const lunch = lunchDeduction({
                grossMinutes: grossDayMinutes(codes),
                lunchMinutes: Number(routes?.[currentRouteId]?.lunchDuration ?? 30) || 0,
                noLunch: isNoLunch(hist),
              });
              const core = Math.max(0, m722 + m721 + m744 - lunch);

              const offRoute = Object.entries(codes)
                .filter(([code]) => !['722', '721', '744'].includes(code))
                .reduce((s, [, mins]) => s + (Number(mins) || 0), 0);

              const total = core + offRoute;

              const isOpen = expandedDay === d.date;

              const detailRows = (dayDetails?.[d.date] || []);

              // If the user has manually fixed minutes for this day (Fix this day modal), the
              // route_history minutes become the source of truth. The timer-based detail rows can be stale
              // (e.g. 721 shows 0:00) and should not be displayed for core codes.
              const useFixedCore = shouldUseFixedCoreRows({ hist, detailRows });

              // In timer mode, we sometimes synthesize a derived 722 row (clock-in -> first 721 start).
              const hasRecorded722 = detailRows.some((r) => String(r?.code) === '722');
              const computed722Row = (!useFixedCore && !hasRecorded722 && derived722 > 0 && first721StartUtc)
                ? {
                    id: `derived-722-${d.date}`,
                    code: '722',
                    code_name: 'AM Office (derived)',
                    duration_minutes: derived722,
                    start_time: `${d.date}T${routeStartHHMM}:00`,
                    end_time: first721StartUtc,
                    _derived: true,
                  }
                : null;

              const timerRows = computed722Row ? [computed722Row, ...detailRows] : detailRows;

              const { rows: displayRows } = buildExpandedDayHistoryRows({
                date: d.date,
                detailRows: timerRows,
                hist,
                codeNameByCode: {
                  '722': 'AM Office',
                  '721': 'Street Time',
                  '744': 'PM Office',
                },
                useFixed: useFixedCore,
              });

              return (
                <div key={d.date} className="bg-white/70 rounded-lg border border-slate-200 overflow-hidden">
                  <button
                    className="w-full text-left p-4"
                    onClick={() => getDayDetail(d.date)}
                    type="button"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-gray-900">
                          {format(parseLocalDate(d.date), 'EEEE, MMM d, yyyy')}
                        </p>
                        {isSidewaysDay(hist) ? (
                          <p className="inline-block text-xs font-bold text-amber-800 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5 mt-1">
                            Day went sideways
                          </p>
                        ) : null}
                        {isSalvagedDay(hist) ? (
                          <p className="inline-block text-xs font-bold text-teal-800 bg-teal-100 border border-teal-300 rounded px-1.5 py-0.5 mt-1 ml-1">
                            Salvaged day: street time not recorded
                          </p>
                        ) : null}
                        {routeChangeStamp && isBeforeRouteChange(d.date, routeChangeStamp) ? (
                          <p className="inline-block text-xs font-bold text-gray-700 bg-gray-100 border border-gray-300 rounded px-1.5 py-0.5 mt-1 ml-1">
                            Before the change
                          </p>
                        ) : null}
                        <p className="text-sm text-gray-600 mt-0.5">Route time: {formatMinutesAsTime(Math.round(total))}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm text-gray-600">722+721+744−30</p>
                        <p className="text-sm font-bold text-gray-900">{formatMinutesAsTime(Math.round(core))}</p>
                        {offRoute > 0 ? (
                          <p className="text-sm font-semibold text-orange-700 mt-0.5">Off-route: +{Math.round(offRoute)}m</p>
                        ) : null}
                      </div>
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="border-t border-slate-200 p-4">
                      <div className="flex items-center justify-between mb-2">
                        <button
                          className="text-sm font-semibold text-blue-700 underline"
                          onClick={async () => {
                            let record = (history || []).find((h) => h?.date === d.date) || null;
                            if (!record) {
                              try {
                                record = await ensureRouteHistoryDay(currentRouteId, d.date);
                                await loadRouteHistory(currentRouteId);
                              } catch (e) {
                                alert(e?.message || 'No saved day record found yet for that date.');
                                return;
                              }
                            }

                            setFixDayRecord(record);
                            setFixDayMoveRouteId(currentRouteId || '');
                            setFixDayForm({
                              dps: record.dps ?? '',
                              flats: record.flats ?? '',
                              letters: record.letters ?? '',
                              parcels: record.parcels ?? '',
                              sprs: record.sprs ?? '',
                              safetyTalk: record.safetyTalk ?? '',
                              amOfficeTime: record.officeTime ?? record.office_time ?? '',
                              streetTime: record.streetTimeNormalized ?? record.street_time_normalized ?? record.streetTime ?? record.street_time ?? '',
                              pmOfficeTime: record.pmOfficeTime ?? record.pm_office_time ?? '',
                              hasBoxholder: !!record.hasBoxholder,
                              excludeFromAverages: !!record.excludeFromAverages,
                              assistance: !!record.auxiliaryAssistance,
                              assistanceMinutes: record.assistanceMinutes ?? '',
                              notes: record.notes ?? '',
                            });
                            setFixDayOpen(true);
                          }}
                        >
                          Fix this day
                        </button>

                        <button
                          className="text-sm font-semibold text-slate-700 underline"
                          onClick={async () => {
                            try {
                              let record = (history || []).find((h) => h?.date === d.date) || null;
                              if (!record) {
                                record = await ensureRouteHistoryDay(currentRouteId, d.date);
                              }

                              // Compute minutes from the timers (operation_codes) for this day.
                              const c = d?.codes || {};
                              const routeStartHHMM = (routes?.[currentRouteId]?.startTime || todayInputs?.startTimeOverride || '07:30');
                              const first721StartUtc = d?.first_721_start || null;
                              const derived722 = first721StartUtc ? deriveOfficeTimeMinutes(routeStartHHMM, first721StartUtc) : 0;

                              const m722 = Number(c['722'] || 0) || derived722 || 0;
                              const m721 = Number(c['721'] || 0) || 0;
                              const m744 = Number(c['744'] || 0) || 0;

                              // ⚠️ Safety: "Sync from timers" should NOT erase a manually-fixed 744 (or other overrides)
                              // just because the timer session row is missing.
                              // Example: carrier starts 744 then hits End Tour (timer row fails to persist) → m744=0.
                              // In that case, keep the existing route_history.pm_office_time.
                              const existing722 = Number(record?.office_time || 0) || 0;
                              const existing721 = Number(record?.street_time || 0) || 0;
                              const existing744 = Number(record?.pm_office_time || 0) || 0;

                              const next722 = (m722 > 0) ? Math.round(m722) : existing722;
                              const next721 = (m721 > 0) ? Math.round(m721) : existing721;
                              const next744 = (m744 > 0) ? Math.round(m744) : existing744;

                              await updateRouteHistory(record.id, {
                                office_time: next722,
                                street_time: next721,
                                street_time_normalized: next721,
                                pm_office_time: next744,
                              });

                              await loadRouteHistory(currentRouteId);
                              alert('Synced this day from timers (operation codes).');
                            } catch (e) {
                              alert(e?.message || 'Could not sync from timers.');
                            }
                          }}
                          type="button"
                        >
                          Sync from timers
                        </button>
                      </div>
                      {displayRows.length === 0 ? (
                        <p className="text-sm text-gray-700">No detailed codes saved for this day.</p>
                      ) : (
                        <div className="space-y-2">
                          {displayRows.map((row) => {
                            const mins = Number(row.duration_minutes || 0) || 0;
                            const label = row.code_name || row.code || 'Code';
                            const start = row?._derived
                              ? formatTimeAMPM(new Date(`${d.date}T${routeStartHHMM}:00`))
                              : (row.start_time ? formatUtcAsChicago(row.start_time) : '--');
                            const end = row?._derived
                              ? (first721StartUtc ? formatUtcAsChicago(first721StartUtc) : '--')
                              : (row.end_time ? formatUtcAsChicago(row.end_time) : '--');

                            const subline = row?._fixed
                              ? 'fixed'
                              : `${start} → ${end}`;

                            return (
                              <div key={row.id} className="flex items-center justify-between bg-white rounded-lg p-3 text-sm">
                                <div>
                                  <p className="font-semibold text-gray-900">{row.code} — {label}{row?._fixed ? ' (fixed)' : ''}</p>
                                  <p className="text-sm text-gray-600">{subline}</p>
                                </div>
                                <div className="font-mono text-gray-900">{formatMinutesAsTime(Math.round(mins))}</div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* TEST BUILD: everything that used to stack up on this page —
          prediction accuracy, averages, workweek, volume log, trends —
          now lives behind this one toggle. */}
      <button
        type="button"
        onClick={() => setShowMoreStats((v) => !v)}
        className="mb-4 w-full rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-gray-700"
      >
        {showMoreStats ? 'Hide the extra numbers ↑' : 'Show more numbers (averages, workweek, accuracy, volume log…) ↓'}
      </button>



      {hasActiveRoute && (
        <Card className={`bg-gradient-to-br from-green-50 to-emerald-50 border-2 border-green-200 ${showMoreStats ? '' : 'hidden'}`}>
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

      {/* 744 PM Office Time removed */}

      {casingStats && (
        <Card className={`bg-gradient-to-br from-violet-50 to-purple-50 border-2 border-violet-200 ${showMoreStats ? '' : 'hidden'}`}>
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
                        <button
                          className="text-xs font-semibold text-blue-700 underline"
                          onClick={async () => {
                            let record = (history || []).find((h) => h.date === day.date) || null;
                            if (!record) {
                              try {
                                record = await ensureRouteHistoryDay(currentRouteId, day.date);
                                await loadRouteHistory(currentRouteId);
                              } catch (e) {
                                alert(e?.message || 'No saved day record found yet for that date.');
                                return;
                              }
                            }

                            setFixDayRecord(record);
                            setFixDayMoveRouteId(currentRouteId || '');
                            setFixDayForm({
                              dps: record.dps ?? '',
                              flats: record.flats ?? '',
                              letters: record.letters ?? '',
                              parcels: record.parcels ?? '',
                              sprs: record.sprs ?? '',
                              safetyTalk: record.safetyTalk ?? '',
                              amOfficeTime: record.officeTime ?? record.office_time ?? '',
                              streetTime: record.streetTimeNormalized ?? record.street_time_normalized ?? record.streetTime ?? record.street_time ?? '',
                              pmOfficeTime: record.pmOfficeTime ?? record.pm_office_time ?? '',
                              hasBoxholder: !!record.hasBoxholder,
                              excludeFromAverages: !!record.excludeFromAverages,
                              assistance: !!record.auxiliaryAssistance,
                              assistanceMinutes: record.assistanceMinutes ?? '',
                              notes: record.notes ?? '',
                            });
                            setFixDayOpen(true);
                          }}
                        >
                          Fix
                        </button>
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

      {/* Office Performance (% to Standard) removed (was confusing/inaccurate) */}

      {performanceMetrics && (
        <Card className={`bg-gradient-to-br ${
          performanceMetrics.improving
            ? 'from-green-50 to-emerald-50 border-2 border-green-200'
            : 'from-orange-50 to-amber-50 border-2 border-orange-200'
        } ${showMoreStats ? '' : 'hidden'}`}>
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

      {stats.bestDay && (
        <Card className={`bg-gradient-to-br from-amber-50 to-yellow-50 border-2 border-amber-200 ${showMoreStats ? '' : 'hidden'}`}>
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
                  {format(parseLocalDate(stats.bestDay.date), 'EEEE, MMM d')}
                </p>
                <p className="text-sm text-gray-500 mt-1">
                  {stats.bestDay.dps} DPS • {stats.bestDay.flats} flats • {stats.bestDay.parcels} parcels
                </p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold text-amber-600">
                  {formatMinutesAsTime(stats.bestDay.streetTime || stats.bestDay.street_time || 0)}
                </p>
                <p className="text-sm text-gray-600">street time</p>
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card className={`bg-gradient-to-br from-blue-50 to-sky-50 border-2 border-blue-200 ${showMoreStats ? '' : 'hidden'}`}>
        <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Clock className="w-5 h-5 text-blue-600" />
          Average Times
        </h3>
        <div className="space-y-3">
          <div className="bg-white/70 rounded-lg p-4">
            <div className="flex justify-between items-center">
              <span className="text-sm font-semibold text-gray-700">Street Time (help-adjusted)</span>
              <span className="text-xl font-bold text-blue-600">
                {formatMinutesAsTime(stats.avgStreetTime)}
              </span>
            </div>
          </div>
          {stats.avgLast7Street > 0 && (
            <div className="bg-white/70 rounded-lg p-4">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-gray-700">Last 7 Days</span>
                <span className="text-xl font-bold text-blue-600">
                  {formatMinutesAsTime(stats.avgLast7Street)}
                </span>
              </div>
            </div>
          )}
          {averages.normal && (
            <div className="bg-white/70 rounded-lg p-4">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-gray-700">Normal Day</span>
                <span className="text-xl font-bold text-blue-600">
                  {formatMinutesAsTime(averages.normal)}
                </span>
              </div>
            </div>
          )}
          {averages.monday && (
            <div className="bg-white/70 rounded-lg p-4">
              <div className="flex justify-between items-center">
                <span className="text-sm font-semibold text-gray-700">Monday</span>
                <span className="text-xl font-bold text-blue-600">
                  {formatMinutesAsTime(averages.monday)}
                </span>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card className={showMoreStats ? '' : 'hidden'}>
        <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Target className="w-5 h-5" />
          Overview
        </h3>
        <div className="grid grid-cols-2 gap-4">
          <div className="bg-gray-50 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Total Days Tracked</p>
            <p className="text-2xl font-bold text-gray-900">{stats.totalDays}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Last 30 Days</p>
            <p className="text-2xl font-bold text-gray-900">{stats.last30Days}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Avg Overtime</p>
            <p className={`text-xl font-bold ${stats.avgOvertime > 0 ? 'text-red-600' : 'text-green-600'}`}>
              {stats.avgOvertime > 0 ? `+${formatMinutesAsTime(stats.avgOvertime)}` : 'None'}
            </p>
          </div>
          <div className="bg-gray-50 rounded-lg p-4">
            <p className="text-sm text-gray-600 mb-1">Total Overtime</p>
            <p className={`text-xl font-bold ${stats.totalOvertime > 0 ? 'text-red-600' : 'text-green-600'}`}>
              {stats.totalOvertime > 0 ? `+${formatMinutesAsTime(stats.totalOvertime)}` : 'None'}
            </p>
          </div>
        </div>
      </Card>

      {suspiciousDays.length > 0 && (
        <Card className={`bg-gradient-to-br from-amber-50 to-yellow-50 border-2 border-amber-200 ${showMoreStats ? '' : 'hidden'}`}>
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

      <Card className={showMoreStats ? '' : 'hidden'}>
        <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Package className="w-5 h-5" />
          Average Mail Volume
        </h3>
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <p className="text-sm text-gray-600 mb-1">DPS</p>
            <p className="text-xl font-bold text-gray-900">{stats.avgDPS}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <p className="text-sm text-gray-600 mb-1">Flats</p>
            <p className="text-xl font-bold text-gray-900">{stats.avgFlats.toFixed(1)}</p>
          </div>
          <div className="bg-gray-50 rounded-lg p-4 text-center">
            <p className="text-sm text-gray-600 mb-1">Parcels</p>
            <p className="text-xl font-bold text-gray-900">{stats.avgParcels}</p>
          </div>
        </div>
      </Card>

      {recordDays && (
        <Card className={`bg-gradient-to-br from-purple-50 to-pink-50 border-2 border-purple-200 ${showMoreStats ? '' : 'hidden'}`}>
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

      {fixDayOpen && fixDayRecord && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-6 pb-0 shrink-0">
              <h2 className="text-xl font-bold text-gray-900 mb-1">Fix This Day</h2>
              <p className="text-sm text-gray-600">
                {format(parseLocalDate(fixDayRecord.date), 'EEEE, MMMM d, yyyy')}
              </p>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
              <div className="space-y-3">
                {/* T-6 / multi-route recovery: move this day to another route */}
                {Object.keys(routes || {}).length > 1 ? (
                  <div className="p-3 border border-gray-200 rounded-lg bg-gray-50">
                    <p className="font-semibold text-gray-900 text-sm">Route for this day</p>
                    <p className="text-sm text-gray-600 mb-2">If this day saved under the wrong route, move it here.</p>
                    <select
                      value={fixDayMoveRouteId || ''}
                      onChange={(e) => setFixDayMoveRouteId(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                    >
                      {Object.values(routes || {}).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.routeNumber ? `Route ${r.routeNumber}` : r.id}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2 mt-2">
                      <Button
                        variant="secondary"
                        className="flex-1"
                        disabled={fixDayMoving || fixDaySaving || !fixDayMoveRouteId || fixDayMoveRouteId === currentRouteId}
                        onClick={async () => {
                          if (!fixDayRecord?.date) return;
                          if (!fixDayMoveRouteId || fixDayMoveRouteId === currentRouteId) return;
                          const ok = window.confirm(
                            `Move ${fixDayRecord.date} from the current route to the selected route?\n\nThis will move BOTH the day totals and timers for that date.`
                          );
                          if (!ok) return;

                          try {
                            setFixDayMoving(true);

                            // If destination already has data, offer overwrite.
                            // We don't pre-check via API here; just ask if they want overwrite when needed.
                            let overwrite = window.confirm(
                              `If the selected route already has data for ${fixDayRecord.date}, should we overwrite it?\n\nOK = overwrite if needed\nCancel = do not overwrite`
                            );

                            await moveDayToRoute({
                              fromRouteId: currentRouteId,
                              toRouteId: fixDayMoveRouteId,
                              date: fixDayRecord.date,
                              overwrite,
                            });

                            alert('Moved day to the selected route.');
                            setFixDayOpen(false);
                            setFixDayRecord(null);
                            await loadRouteHistory(currentRouteId);
                          } catch (e) {
                            alert(e?.message || 'Failed to move day');
                          } finally {
                            setFixDayMoving(false);
                          }
                        }}
                      >
                        {fixDayMoving ? 'Moving…' : 'Move day'}
                      </Button>
                    </div>
                  </div>
                ) : null}

                <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
                  <input
                    type="checkbox"
                    checked={!!fixDayForm.excludeFromAverages}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, excludeFromAverages: e.target.checked }))}
                    className="w-5 h-5"
                  />
                  <div>
                    <p className="font-semibold text-gray-900">Exclude from averages</p>
                    <p className="text-sm text-gray-600">Use for bad data days so predictions stay clean.</p>
                  </div>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <Input label="DPS" type="number" value={fixDayForm.dps} onChange={(e) => setFixDayForm((s) => ({ ...s, dps: e.target.value }))} />
                  <Input label="Parcels" type="number" value={fixDayForm.parcels} onChange={(e) => setFixDayForm((s) => ({ ...s, parcels: e.target.value }))} />
                  <Input label="Flats (ft)" type="number" step="0.1" value={fixDayForm.flats} onChange={(e) => setFixDayForm((s) => ({ ...s, flats: e.target.value }))} />
                  <Input label="SPRs" type="number" value={fixDayForm.sprs} onChange={(e) => setFixDayForm((s) => ({ ...s, sprs: e.target.value }))} />
                  <Input label="Letters (ft)" type="number" step="0.1" value={fixDayForm.letters} onChange={(e) => setFixDayForm((s) => ({ ...s, letters: e.target.value }))} />
                  <Input label="Safety/Training (min)" type="number" value={fixDayForm.safetyTalk} onChange={(e) => setFixDayForm((s) => ({ ...s, safetyTalk: e.target.value }))} />
                  <Input label="AM Office 722 (min)" type="number" value={fixDayForm.amOfficeTime} onChange={(e) => setFixDayForm((s) => ({ ...s, amOfficeTime: e.target.value }))} />
                  <Input label="Street 721 (min)" type="number" value={fixDayForm.streetTime} onChange={(e) => setFixDayForm((s) => ({ ...s, streetTime: e.target.value }))} />
                  <Input label="PM Office 744 (min)" type="number" value={fixDayForm.pmOfficeTime} onChange={(e) => setFixDayForm((s) => ({ ...s, pmOfficeTime: e.target.value }))} />
                </div>

                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={!!fixDayForm.hasBoxholder}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, hasBoxholder: e.target.checked }))}
                    className="w-4 h-4"
                  />
                  Boxholder/ECRWSS
                </label>

                <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
                  <input
                    type="checkbox"
                    checked={!!fixDayForm.assistance}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, assistance: e.target.checked }))}
                    className="w-5 h-5"
                  />
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">Assistance / gave away part of route</p>
                    <p className="text-sm text-gray-600">If yes, enter the minutes of your street work someone else delivered, all helpers combined.</p>
                  </div>
                </label>

                {fixDayForm.assistance && (
                  <Input
                    label="Minutes of your street work someone else delivered (all helpers combined)"
                    type="number"
                    value={fixDayForm.assistanceMinutes}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, assistanceMinutes: e.target.value }))}
                  />
                )}

                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-2">Notes</label>
                  <textarea
                    value={fixDayForm.notes}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, notes: e.target.value }))}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-3 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white shrink-0">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={fixDaySaving}
                onClick={() => {
                  setFixDayOpen(false);
                  setFixDayRecord(null);
                }}
              >
                Cancel
              </Button>
              <Button
                  className="flex-1"
                  disabled={fixDaySaving}
                  onClick={async () => {
                    try {
                      setFixDaySaving(true);
                      const updates = {
                        dps: Number(fixDayForm.dps || 0) || 0,
                        flats: Number(fixDayForm.flats || 0) || 0,
                        letters: Number(fixDayForm.letters || 0) || 0,
                        parcels: Number(fixDayForm.parcels || 0) || 0,
                        spurs: Number(fixDayForm.sprs || 0) || 0,
                        safety_talk: Number(fixDayForm.safetyTalk || 0) || 0,
                        office_time: Number(fixDayForm.amOfficeTime || 0) || 0,
                        street_time: Number(fixDayForm.streetTime || 0) || 0,
                        street_time_normalized: Number(fixDayForm.streetTime || 0) || 0,
                        pm_office_time: Number(fixDayForm.pmOfficeTime || 0) || 0,
                        has_boxholder: !!fixDayForm.hasBoxholder,
                        exclude_from_averages: !!fixDayForm.excludeFromAverages,
                        auxiliary_assistance: !!fixDayForm.assistance,
                        assistance_minutes: fixDayForm.assistance ? (Number(fixDayForm.assistanceMinutes || 0) || 0) : 0,
                        notes: String(fixDayForm.notes || '').trim() || null,
                        updated_at: new Date().toISOString(),
                      };

                      await updateRouteHistory(fixDayRecord.id, updates);

                      // If the carrier fixed 744 minutes manually, backfill an operation_codes row so
                      // the History -> Daily Timeline can display 744.
                      try {
                        const fixed744 = Number(updates.pm_office_time || 0) || 0;
                        if (fixed744 > 0 && currentRouteId && fixDayRecord?.date) {
                          await syncPmOfficeToHistory({
                            routeId: currentRouteId,
                            date: fixDayRecord.date,
                            minutes: fixed744,
                            startedAt: null,
                            endedAt: null,
                          });
                        }
                      } catch (e) {
                        // Non-fatal; route_history already saved.
                        console.warn('[StatsScreen] Failed to backfill 744 operation code:', e?.message || e);
                      }

                      await loadRouteHistory(currentRouteId);
                      setFixDayOpen(false);
                      setFixDayRecord(null);
                    } catch (e) {
                      alert(e?.message || 'Failed to save day');
                    } finally {
                      setFixDaySaving(false);
                    }
                  }}
                >
                  {fixDaySaving ? 'Saving…' : 'Save'}
                </Button>
            </div>
          </div>
        </div>
      )}

      {/* Recent History removed */}
      </div>
    </>
  );
}
