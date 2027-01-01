import { useState, useEffect, useMemo, useRef } from 'react';
import { Search, Plus, Download, Trash2, MapPin, Check, Clock, TrendingUp, TrendingDown, Calendar, Copy, AlertCircle, Flag, ChevronDown, ChevronRight } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import useRouteStore from '../../stores/routeStore';
import { parseLocalDate, formatMinutesAsTime, getLocalDateString } from '../../utils/time';
import { isValidPredictedMinutes, applyLiveOffsetToPredictedTime, shouldApplyLiveOffset, applyExpectedTimeRolloverSanity } from '../../utils/liveExpected';
import { readLiveFinish, writeLiveFinish, liveFinishMatches, captureLiveFinish, liveFinishOffset } from '../../utils/liveFinish';
import { createLatestRunGuard } from '../../utils/latestRunGuard';
import { isReturnToOfficeWaypoint } from '../../utils/recoveredDay';
import { computeEndOfTourTimes } from '../../utils/endOfTour';
import { isFinalStopCompletion } from '../../utils/finishCard';
import { finalStopOf, forkDismissalKey } from '../../utils/finishCard';
import useStreetClock from '../../hooks/useStreetClock';
import { streetTimeService } from '../../services/streetTimeService';
import { FOCUS_STREET_STRIP_FLAG } from '../../utils/loadFork';

function hhmmFromDate(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}
import AddWaypointModal from '../shared/AddWaypointModal';
import DatePicker from '../shared/DatePicker';
import EndOfTourPredictionCard from '../shared/EndOfTourPredictionCard';
import { exportWaypointsToJSON, markWaypointCompleted, markWaypointPending, getWaypointsForRoute } from '../../services/waypointsService';
import { syncTemplateAfterDailyAdd, syncTemplateAfterDailyEdit, syncTemplateAfterDailyDelete } from '../../services/waypointTemplateService';
import { isAnchorsOnly } from '../../utils/waypointTemplateSync';
import useBreakStore from '../../stores/breakStore';
import { predictWaypointTimesDetailed } from '../../services/waypointPredictionService';
import { notEnoughInfoLine } from '../../services/similarWaypointService';
import { calculateFullDayPrediction } from '../../services/predictionService';
import { casingService } from '../../services/casingService';
import { casingHelpMinutes } from '../../utils/casing';
import { countingMinutesOf } from '../../utils/countMark';
import { buildMorningCapture, applyMorningCapture } from '../../utils/morningCapture';
import { splitSourceFor } from '../../utils/sprSplit';
import { effectiveBoxholderCount } from '../../utils/boxholderCounts';
import { activeDayFlags } from '../../utils/dayFlags';
import useAuthStore from '../../stores/authStore';
import { loadSetupProfile, officeTimeBasisOf } from '../../utils/setupProfile';
import { paidHourCrossings, describePaidCrossings, typicalPmOfficeMinutes } from '../../utils/paidCrossings';
import { forgotTag, segmentHasPlannedEstimate } from '../../utils/forgotLearning';
import { isSidewaysDay, isSidewaysActive, withSideways, isSidewaysAnchor, isOutOfOrderMark } from '../../utils/sideways';
import { isExaminationNoWaypoints, declaredPausesOf, EXAMINATION_NO_WAYPOINTS_REMINDER } from '../../utils/examinationDay';
import { hasSidewaysExplainerGotIt, markSidewaysExplainerGotIt, hasCompletedSidewaysDay, sidewaysExplainerStartsCollapsed } from '../../utils/sidewaysExplainer';
import { hasShownPauseRelearnNotice, markPauseRelearnNoticeShown, isCompletedHistoryDay, hasRecordedPauseEvent, shouldShowPauseRelearnNotice, PAUSE_RELEARN_NOTICE_TEXT } from '../../utils/pauseRelearnNotice';
import { upsertTodayVolumes } from '../../services/todayVolumesService';
import { getTodayRouteHistory } from '../../services/routeHistoryService';
import { fetchPaceBaselineForDate } from '../../services/waypointHistoryService';
import { copyWaypointsToToday, verifyHistoricalDataExists } from '../../services/waypointRecoveryService';
import { format } from 'date-fns';

/** @param {{ onOpenSettings?: () => void, onOpenToday?: () => void }} [props] */
export default function WaypointsScreen({ onOpenSettings, onOpenToday } = {}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showLiveHelp, setShowLiveHelp] = useState(true);
  // Pending is the default today (Dana, Dec 19): on route he wants what
  // is left, not to scroll past finished stops. The stop just tapped
  // done stays visible on Pending (justCompletedId below) so an
  // accidental tap can still be tapped again to undo it. Historical
  // dates switch to All, since a finished day has nothing pending.
  const [activeFilter, setActiveFilter] = useState('pending');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingWaypoint, setEditingWaypoint] = useState(null);
  const [viewMode, setViewMode] = useState('today');
  const [selectedDate, setSelectedDate] = useState(getLocalDateString());

  // Keep "Today" mode pinned to today’s date so it never shows "Viewing: yesterday".
  useEffect(() => {
    if (viewMode !== 'today') return;
    const today = getLocalDateString();
    if (selectedDate !== today) {
      setSelectedDate(today);
    }
  }, [viewMode, selectedDate]);
  const [historicalWaypoints, setHistoricalWaypoints] = useState([]);
  const [historicalLoading, setHistoricalLoading] = useState(false);
  const [dataVerification, setDataVerification] = useState(null);
  const [waypointPredictions, setWaypointPredictions] = useState([]);
  const [waypointInfo, setWaypointInfo] = useState(null);
  // One-yardstick live finish (build .81; checklist item 77): the
  // finish captured at each stop tap, graded against the chain price
  // the carrier was shown for that stop (utils/liveFinish). Stored
  // on the device only; the ref mirrors the state so the capture
  // effect below can thread several fresh completions in one pass.
  const [liveFinish, setLiveFinish] = useState(() => readLiveFinish());
  const liveFinishRef = useRef(null);
  if (liveFinishRef.current === null) {
    liveFinishRef.current = readLiveFinish();
  }
  const [anchorNote, setAnchorNote] = useState(null);
  // Stale-schedule race guard (Dec 26, 2026): the schedule effect
  // below is async and re-runs on every waypoint or input change,
  // so a slow earlier run can finish after a newer one. Only the
  // newest run may land its predictions.
  const scheduleRunGuardRef = useRef(null);
  if (!scheduleRunGuardRef.current) {
    scheduleRunGuardRef.current = createLatestRunGuard();
  }
  const [paceBaseline, setPaceBaseline] = useState(null);
  const [paceComparison, setPaceComparison] = useState(null);
  // Stop just tapped done this visit. Kept visible even on the Pending
  // filter so an accidental tap can be tapped again to undo it.
  const [justCompletedId, setJustCompletedId] = useState(null);
  const [undoBusyId, setUndoBusyId] = useState(null);

  // Expected time sanity: if computed expected times look like "yesterday" (e.g., after midnight),
  // auto-roll them forward by +24h. Banner offers a one-tap reset to route default.
  const [expectedTimeSanityEnabled, setExpectedTimeSanityEnabled] = useState(true);

  // Forgot waypoint UI (Spec v1)
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotWaypoint, setForgotWaypoint] = useState(null);
  const [forgotPrediction, setForgotPrediction] = useState(null);
  const [forgotManualTime, setForgotManualTime] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);

  const breakEvents = useBreakStore((state) => state.breakEvents || []);
  const waypointPausedSeconds = useBreakStore((state) => state.waypointPausedSeconds || 0);

  // Break/lunch timers on this screen (Dana, Dec 22, 2026): start a
  // break or lunch right from a waypoint card instead of switching to
  // the Breaks tab, and watch the countdown here while it runs. These
  // call the same store actions as the Breaks screen, so a timer that
  // finishes here marks the break/lunch taken exactly once.
  const lunchActive = useBreakStore((state) => state.lunchActive);
  const lunchTime = useBreakStore((state) => state.lunchTime);
  const breakActive = useBreakStore((state) => state.breakActive);
  const breakTime = useBreakStore((state) => state.breakTime);
  const breakType = useBreakStore((state) => state.breakType);
  const lunchTaken = useBreakStore((state) => state.lunchTaken);
  const break1Taken = useBreakStore((state) => state.break1Taken);
  const break2Taken = useBreakStore((state) => state.break2Taken);
  const startLunch = useBreakStore((state) => state.startLunch);
  const endLunch = useBreakStore((state) => state.endLunch);
  const cancelLunch = useBreakStore((state) => state.cancelLunch);
  const startBreak = useBreakStore((state) => state.startBreak);
  const endBreak = useBreakStore((state) => state.endBreak);
  const cancelBreak = useBreakStore((state) => state.cancelBreak);
  const comfortStops = useBreakStore((state) => state.comfortStops || []);
  const logComfortStop = useBreakStore((state) => state.logComfortStop);
  const endComfortStop = useBreakStore((state) => state.endComfortStop);
  // Package pickup timer (build .71): its own start/end toggle
  // beside Fuel on the street bar. NOT a comfort stop: pickup
  // minutes are street work, so they never enter the waypoint
  // pause accumulator; the pickup event and its PKUP row take the
  // time out of the segment's pace evidence and learned duration
  // instead (utils/pickupTimer.js).
  const pickupActive = useBreakStore((state) => state.pickupActive);
  const pickupStartTime = useBreakStore((state) => state.pickupStartTime);
  const startPickup = useBreakStore((state) => state.startPickup);
  const endPickup = useBreakStore((state) => state.endPickup);

  const formatTimer = (seconds) => {
    const s = Math.max(0, Math.round(seconds || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const anyTimerRunning = lunchActive || breakActive;
  const bothBreaksTaken = break1Taken && break2Taken;

  // Void a lunch started by mistake (build .107, checklist item
  // 110): the store's discard (cancelLunch, build .82) shipped
  // unwired, so a running lunch's only way out was End, which
  // records it as taken. This wires the discard to the orange
  // timer card below, lunch only. A running break's void is
  // build .110's handleVoidBreak below (checklist item 124).
  const handleVoidLunch = async () => {
    if (!confirm("Void this lunch? It comes out of today's record completely.")) return;
    await cancelLunch();
  };

  // Void a break started by mistake (build .110, checklist
  // item 124): the same discard for a running non-lunch break,
  // wired to the store's cancelBreak (the path startBreak's own
  // comment always pointed at). Before this build End was the
  // only exit from a fat-fingered break start, and End records
  // the break as taken.
  const handleVoidBreak = async () => {
    if (!confirm("Void this break? It comes out of today's record completely.")) return;
    await cancelBreak();
  };

  const pausedSecondsBefore = (tsMs) => {
    if (!tsMs || !Number.isFinite(tsMs)) return 0;
    let total = 0;
    for (const ev of breakEvents) {
      const end = ev?.endTime;
      const seconds = ev?.seconds;
      if (Number.isFinite(end) && Number.isFinite(seconds) && end <= tsMs) {
        total += seconds;
      }
    }
    // Fallback: if we have no events yet but we do have an accumulated pause (older data),
    // apply the total pause as-of-now.
    if (!breakEvents.length && waypointPausedSeconds) {
      total = waypointPausedSeconds;
    }
    return total;
  };

  // scheduleOffset is defined below after store values are available (avoids TDZ on refresh)

  const {
    waypoints,
    waypointsLoading,
    currentRouteId,
    getCurrentRouteConfig,
    history,
    todayInputs,
    updateTodayInputs,
    loadWaypoints,
    addWaypoint,
    updateWaypoint,
    deleteWaypoint,
    clearAllWaypoints,
    loadTemplates,
    autoPopulateWaypointsIfNeeded,
  } = useRouteStore();

  const routeConfig = getCurrentRouteConfig();

  // The "(live)" explainer card has done its job once the first real
  // stop (#1) is completed: the schedule is adjusting now, which is
  // all the card says. It disappears on its own at that point instead
  // of sitting on the screen until the carrier taps Hide (Dana,
  // Dec 29, 2026; build .79). Derived from today's stops, so it stays
  // gone for the rest of the day and a fresh day starts with it back.
  const firstDeliveryDone = (waypoints || []).some(
    (w) => Number(w.sequence_number) >= 1 && w.status === 'completed'
  );

  // Sideways mode (board meeting Dec 23, 2026; Dana's placement call
  // the same night: the control lives HERE, on the screen the carrier
  // is looking at when a day goes sideways mid-route). The marker
  // rides todayInputs.dailyLog (utils/sideways.js), so Today, End
  // Tour, Day History and every learning pool read the same flag.
  const sidewaysOn = isSidewaysActive(todayInputs);
  // The no-waypoints 3999 day (build .118, checklist item 132):
  // the carrier answered No to the waypoints prompt on the
  // Office screen, so this screen presents the two taps the day
  // still needs — Leave for route and Return to office, the two
  // office anchors — instead of the stop list, and marking is
  // gated to those anchors exactly as sideways gates it. The
  // mark rides the same daily_log stamp; when the return
  // mistake door on the Office screen flips the answer back to
  // yes, this presentation lifts and the day runs normally.
  const examNoWaypoints = viewMode === 'today' && isExaminationNoWaypoints(todayInputs?.dailyLog);
  const examLeaveAnchor = examNoWaypoints
    ? (waypoints || []).find((w) => Number(w.sequence_number) === 0) || null
    : null;
  const examReturnAnchor = examNoWaypoints ? finalStopOf(waypoints) : null;
  // The stop list and its furniture stand down on a no-waypoints
  // day; the two-button card below is the whole street screen.
  const showStopList = !examNoWaypoints;
  const [sidewaysOfferShown, setSidewaysOfferShown] = useState(false);
  const sidewaysOfferKey = currentRouteId
    ? `rw-sideways-offer-dismissed:${currentRouteId}:${selectedDate}`
    : null;
  const sidewaysOfferDismissed = () => {
    if (!sidewaysOfferKey) return true;
    try { return localStorage.getItem(sidewaysOfferKey) === '1'; } catch { return false; }
  };
  const dismissSidewaysOffer = () => {
    setSidewaysOfferShown(false);
    if (!sidewaysOfferKey) return;
    try { localStorage.setItem(sidewaysOfferKey, '1'); } catch {}
  };

  // Sideways explainer collapse (Dana, Dec 24, 2026): the full
  // explainer text sits behind a tappable header bar because a carrier
  // who has read and understood it does not need it taking up the
  // Street screen every day. It starts expanded until the carrier
  // taps the Got it button at the bottom of the explainer or
  // completes a first sideways day, whichever comes first; from then
  // on it starts collapsed, and one tap on the bar reopens it any
  // time. The decision logic lives in utils/sidewaysExplainer.js: the
  // Got it fact is a per-carrier localStorage key, and the
  // completed-day signal is read from this route's history. A manual
  // tap on the bar only changes this view; it is not remembered, so
  // the starting state above is what greets the carrier next time.
  const authUser = useAuthStore((state) => state.user);
  const [explainerGotIt, setExplainerGotIt] = useState(false);
  const [explainerOpenOverride, setExplainerOpenOverride] = useState(null);
  useEffect(() => {
    setExplainerGotIt(
      hasSidewaysExplainerGotIt(
        typeof window !== 'undefined' ? window.localStorage : null,
        authUser?.id
      )
    );
  }, [authUser?.id]);
  const completedSidewaysDay = useMemo(
    () => hasCompletedSidewaysDay(history),
    [history]
  );
  const explainerStartsCollapsed = sidewaysExplainerStartsCollapsed({
    gotIt: explainerGotIt,
    completedSidewaysDay,
  });
  const explainerExpanded = explainerOpenOverride ?? !explainerStartsCollapsed;
  const handleExplainerGotIt = () => {
    markSidewaysExplainerGotIt(
      typeof window !== 'undefined' ? window.localStorage : null,
      authUser?.id
    );
    setExplainerGotIt(true);
    setExplainerOpenOverride(false);
  };

  // First recorded pause on an established route (Dec 27, 2026,
  // utils/pauseRelearnNotice.js): a carrier who ran for months
  // without the timer and starts recording gets one heads-up that
  // stop times may run late while the app relearns, because the
  // recorded pause can stack on segments that already contain it.
  // Warn once per route on this device, never block. Marked shown
  // when displayed; the Got it tap only closes it.
  const [showRelearnNotice, setShowRelearnNotice] = useState(false);
  useEffect(() => {
    if (viewMode !== 'today' || !currentRouteId) return;
    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    const completedDays = (history || []).filter(isCompletedHistoryDay).length;
    const show = shouldShowPauseRelearnNotice({
      completedDays,
      recordedToday: hasRecordedPauseEvent(breakEvents),
      alreadyShown: hasShownPauseRelearnNotice(storage, currentRouteId),
    });
    if (show) {
      markPauseRelearnNoticeShown(storage, currentRouteId);
      setShowRelearnNotice(true);
    }
  }, [viewMode, currentRouteId, history, breakEvents]);

  // One tap on, one tap off. Turning it on mid-day works the same as
  // in the morning. The store update is instant; the write-through
  // below makes the marker durable in route_history right away (the
  // volumes autosave on Today would carry it eventually, but a day
  // that goes sideways at noon should not depend on that). The
  // payload merges over the saved row: values the carrier entered
  // win, saved values fill the rest, so a toggle can never zero out
  // the morning's volumes.
  const handleSidewaysToggle = async (on) => {
    if (!currentRouteId) return;
    const nextLog = withSideways(todayInputs?.dailyLog, on, new Date().toISOString());
    updateTodayInputs({ dailyLog: nextLog });
    if (on) dismissSidewaysOffer();
    try {
      const inputs = useRouteStore.getState().todayInputs || {};
      const rh = await getTodayRouteHistory(currentRouteId, selectedDate).catch(() => null);
      const localHasVolumes = ['dps', 'flats', 'letters', 'parcels', 'sprs']
        .some((k) => Number(inputs[k] || 0) > 0);
      const src = localHasVolumes ? inputs : (rh || inputs);
      await upsertTodayVolumes({
        routeId: currentRouteId,
        date: selectedDate,
        dps: src.dps || 0,
        flats: src.flats || 0,
        letters: src.letters || 0,
        parcels: src.parcels || 0,
        sprs: src.sprs || 0,
        safetyTalk: src.safetyTalk || 0,
        hasBoxholder: src.hasBoxholder || false,
        casedBoxholder: src.casedBoxholder || false,
        casedBoxholderType: src.casedBoxholderType || '',
        curtailedLetters: src.curtailedLetters || 0,
        curtailedFlats: src.curtailedFlats || 0,
        dailyLog: { ...(rh?.dailyLog || {}), ...nextLog },
        dayFlags: Array.isArray(inputs.dayFlags) && inputs.dayFlags.length
          ? inputs.dayFlags
          : (rh?.dayFlags || []),
      });
    } catch (e) {
      console.warn('[Waypoints] Sideways write-through failed:', e?.message || e);
    }
  };

  // While sideways, the only markable stops are the two office
  // anchors, and they are marked from their list cards or the Next
  // Stop card: handleMarkCompleted itself refuses any other stop
  // while the mode is on. (The street bar used to walk the anchors
  // with its fourth slot; that slot is the Fuel toggle now, Dec 24,
  // 2026.)

  // First-open explanation, once per route, and only for a route with
  // nothing but the anchors. An established route is never nagged.
  const [introDismissed, setIntroDismissed] = useState(true);
  useEffect(() => {
    if (!currentRouteId) { setIntroDismissed(true); return; }
    try { setIntroDismissed(localStorage.getItem(`rw-waypoint-intro-${currentRouteId}`) === '1'); }
    catch { setIntroDismissed(false); }
  }, [currentRouteId]);
  const dismissIntro = () => {
    setIntroDismissed(true);
    try { localStorage.setItem(`rw-waypoint-intro-${currentRouteId}`, '1'); } catch {}
  };

  // For waypoint pacing comparisons ("ahead/behind expected"), we anchor to the moment you
  // physically leave the Post Office (waypoint #0) when available. This matches carrier reality.
  const departureTimeStr = (() => {
    try {
      const wp0 = (waypoints || []).find((w) => Number(w.sequence_number) === 0 && w.delivery_time);
      if (wp0?.delivery_time) {
        const dt = new Date(wp0.delivery_time);
        if (!isNaN(dt.getTime())) return hhmmFromDate(dt);
      }
    } catch {}
    return todayInputs.leaveOfficeTime || routeConfig?.startTime || '07:30';
  })();

  // Dynamic schedule offset: after each completed waypoint, shift the remaining expected times
  // by how far ahead/behind we are at the most recently completed waypoint.
  // NOTE: This drives the per-waypoint "Expected (live)" times.
  //
  // One yardstick (build .81; checklist item 77): when a stored live
  // finish covers the most recent completion, the offset is whatever
  // makes the chain's return time read as that finish. The finish
  // was graded at the tap against the chain price the carrier was
  // shown, so hitting the shown time leaves the finish unchanged
  // and the chain's live PACE re-pricing is absorbed here instead
  // of moving the finish on its own. Recorded PAUSES are no longer
  // absorbed (build .106; checklist item 109, Dana's ruling Dec 30,
  // 2026): the offset receives the day's current recorded-pause
  // total, and any pause recorded after the stored finish was
  // captured passes through, so the next stop's shown time and the
  // finish move later by the pause right when the pause ends. The
  // formula below is the fallback for when no stored finish
  // applies (start of day, a completion the capture never saw): it
  // grades the tap against the stop's predictedMinutes with
  // recorded pauses subtracted, the pre-.81 behavior, unchanged.
  const scheduleOffset = useMemo(() => {
    try {
      if (!waypoints?.length || !waypointPredictions?.length) return { minutes: 0, fromSeq: null };

      const completedSeqs = (waypoints || [])
        .filter((w) => w.status === 'completed' && w.delivery_time && Number(w.sequence_number || 0) >= 1)
        .map((w) => Number(w.sequence_number || 0));
      const lastCompletedSeq = completedSeqs.length ? Math.max(...completedSeqs) : 0;
      if (lastCompletedSeq >= 1) {
        const lf = liveFinishOffset({
          entry: liveFinish,
          predictions: waypointPredictions,
          date: getLocalDateString(),
          routeId: currentRouteId,
          lastCompletedSeq,
          // The day's recorded pause right now, in the same whole
          // minutes the chain's pauseMs is built from (build .106;
          // item 109): what landed after the stored finish was
          // captured passes through the offset instead of being
          // absorbed. This memo already re-runs when
          // waypointPausedSeconds changes, so the shift lands the
          // moment a pause ends, and unwinds when one is voided.
          currentPauseMinutes: Math.round((waypointPausedSeconds || 0) / 60),
        });
        if (lf) return lf;
      }

      const byId = new Map(waypointPredictions.map((p) => [p.id, p]));

      const completed = waypoints
        .filter((w) => w.status === 'completed' && w.delivery_time)
        .sort((a, b) => Number(b.sequence_number || 0) - Number(a.sequence_number || 0));

      if (!completed.length) return { minutes: 0, fromSeq: null };

      // Find the most recent completed waypoint that has a predictedMinutes baseline.
      const last = completed.find((w) => {
        const pred = byId.get(w.id);
        return isValidPredictedMinutes(pred?.predictedMinutes) && Number(w.sequence_number) !== 0;
      });

      if (!last) return { minutes: 0, fromSeq: null };

      const pred = byId.get(last.id);
      const startTimeStr = departureTimeStr || routeConfig?.startTime || '07:30';

      // Build startTime using the completed waypoint's date.
      const t = new Date(last.delivery_time);
      if (isNaN(t.getTime())) return { minutes: 0, fromSeq: null };

      const m = String(startTimeStr).match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return { minutes: 0, fromSeq: null };

      const s = new Date(t);
      s.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);

      const deliveryMs = t.getTime();
      const rawActualMinutes = Math.round((deliveryMs - s.getTime()) / (1000 * 60));
      const pausedMinutes = Math.round(pausedSecondsBefore(deliveryMs) / 60);
      const actualMinutes = rawActualMinutes - pausedMinutes;

      const offsetMinutes = Math.round(actualMinutes - Number(pred.predictedMinutes || 0));
      return { minutes: offsetMinutes, fromSeq: Number(last.sequence_number || 0) };
    } catch (e) {
      console.warn('[Waypoints] scheduleOffset failed:', e?.message || e);
      return { minutes: 0, fromSeq: null };
    }
  }, [waypoints, waypointPredictions, departureTimeStr, routeConfig, breakEvents, waypointPausedSeconds, liveFinish, currentRouteId]);

  // Compute end-of-tour prediction (final predicted clock-out time)
  const endOfTourPrediction = useMemo(() => {
    try {
      if (!waypointPredictions?.length) return null;

      /**
       * ✅ End of Tour = Return to Post Office Time
       * 
       * Why this is right:
       * End of Tour is when you clock out, which is exactly when you return to the Post Office.
       * No need to calculate — just use the Return to PO waypoint's predicted time (with live offset).
       */

      // Find the Return to Post Office waypoint with the one shared
      // finder (utils/recoveredDay): sequence 99, or a name carrying
      // both "return" and "post office". The headline estimate
      // (predictionService, through estimateReturnTime) uses the same
      // finder, so the headline and this screen can no longer point
      // at different stops (checklist item 8, Dec 27, 2026).
      const returnToPostOffice = waypointPredictions.find(p => isReturnToOfficeWaypoint(p));

      if (!returnToPostOffice || !returnToPostOffice.predictedTime) {
        return null;
      }

      // End of Tour time is simply the Return to Post Office predicted time
      const baseEndOfTourTime = returnToPostOffice.predictedTime instanceof Date
        ? new Date(returnToPostOffice.predictedTime)
        : new Date(returnToPostOffice.predictedTime);

      // Apply live offset to end of tour time (if ahead/behind schedule)
      const liveEndOfTourTime = applyLiveOffsetToPredictedTime(
        baseEndOfTourTime,
        returnToPostOffice.sequence_number,
        scheduleOffset
      );

      // Total time from start to end of tour
      const totalMinutes = returnToPostOffice.predictedMinutes || 0;

      return {
        streetTime: Math.round(totalMinutes),
        returnToPOTime: liveEndOfTourTime,
        returnToPOMinutes: returnToPostOffice.predictedMinutes,
        confidence: returnToPostOffice.confidence,
      };
    } catch (e) {
      console.warn('[Waypoints] endOfTourPrediction failed:', e?.message || e);
      return null;
    }
  }, [waypointPredictions, scheduleOffset]);

  // End of Tour on the next stop's card (Dana, Dec 16, 2026): the next
  // pending waypoint's card also shows the current estimated clock-out,
  // computed exactly like the EndOfTourPredictionCard above (shared util),
  // so there is no scrolling back up to check it. It recomputes whenever
  // the waypoint predictions or break events change — i.e. live, as
  // stops are completed.
  const nextPendingWaypointId = useMemo(() => {
    if (viewMode !== 'today') return null;
    const pending = (waypoints || [])
      .filter((w) => w.status === 'pending')
      .sort((a, b) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0));
    return pending.length ? pending[0].id : null;
  }, [waypoints, viewMode]);

  const nextStopEndOfTour = useMemo(
    () =>
      computeEndOfTourTimes(
        endOfTourPrediction,
        departureTimeStr || routeConfig?.startTime || '07:30',
        breakEvents,
        // Usual-pause credit (.72): same anchor picture the End of
        // Tour card uses, so the two numbers never disagree.
        // Declared pauses (build .118, item 132) ride along for a
        // no-waypoints 3999 day whose answers are on the stamp.
        {
          usualPauses: routeConfig?.usualPauses ?? null,
          waypoints,
          declaredPauses: declaredPausesOf(todayInputs?.dailyLog),
        }
      ),
    [endOfTourPrediction, departureTimeStr, routeConfig, breakEvents, waypoints]
  );

  // Next Stop Card (Dana, Dec 22, 2026): the big card at the top of
  // this screen shows this one stop and nothing else, so the next
  // tap out on the street needs no scrolling or hunting through the
  // list. It is the same waypoint object the list renders; completing
  // it from the big card goes through handleMarkCompleted, the exact
  // path a tap on the list card uses, so the card simply advances to
  // the following pending stop (including after a Forgot/Stuck pass).
  const nextPendingWaypoint = useMemo(() => {
    if (!nextPendingWaypointId) return null;
    return (waypoints || []).find((w) => w.id === nextPendingWaypointId) || null;
  }, [waypoints, nextPendingWaypointId]);

  // Same expected-time math the list card shows for this stop: live
  // offset applied to the prediction, then the rollover sanity pass.
  const nextStopExpectedTime = useMemo(() => {
    if (!nextPendingWaypoint) return null;
    const prediction = (waypointPredictions || []).find((p) => p.id === nextPendingWaypoint.id);
    if (!prediction?.predictedTime || prediction.confidence === 'none') return null;
    try {
      const predTime = new Date(prediction.predictedTime);
      if (isNaN(predTime.getTime())) return null;
      const seqNum = Number(nextPendingWaypoint.sequence_number || 0);
      const liveTime = applyLiveOffsetToPredictedTime(predTime, seqNum, scheduleOffset);
      if (!expectedTimeSanityEnabled) return liveTime;
      const res = applyExpectedTimeRolloverSanity(liveTime, new Date(), { maxPastMinutes: 60, maxDays: 2 });
      return res?.time instanceof Date ? res.time : liveTime;
    } catch {
      return null;
    }
  }, [nextPendingWaypoint, waypointPredictions, scheduleOffset, expectedTimeSanityEnabled]);

  // The next stop's raw prediction, for the no-estimate wording: when
  // the stop's own segment has no history (segmentSource 'none') the
  // card says so in Dana's words instead of showing any time.
  const nextStopPrediction = useMemo(() => {
    if (!nextPendingWaypoint) return null;
    return (waypointPredictions || []).find((p) => p.id === nextPendingWaypoint.id) || null;
  }, [nextPendingWaypoint, waypointPredictions]);

  // Eight-hour crossing (Dana, Dec 17, 2026): where the paid day
  // gets to 8 hours on the current chain — similar-day segments at
  // today's pace when available — plus 10 and 12 only when the
  // projection actually reaches them. Paid = clock-in to finish,
  // paused only for lunch, PM office time in. Plain information.
  const paidCrossingLines = useMemo(() => {
    if (viewMode !== 'today' || !waypointPredictions?.length) return [];
    const startStr = todayInputs.startTimeOverride || routeConfig?.startTime || '07:30';
    const m = String(startStr).match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return [];
    const start = new Date();
    start.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
    const stops = [...waypointPredictions]
      .sort((a, b) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0))
      .filter((w) => w.predictedTime)
      // Same live-offset times the stop cards show, so the crossing
      // never disagrees with the screen (lunch handling untouched).
      .map((w) => ({
        name: w.address || w.name,
        timeMs: applyLiveOffsetToPredictedTime(
          new Date(w.predictedTime), w.sequence_number, scheduleOffset
        ).getTime(),
      }));
    const result = paidHourCrossings({
      startMs: start.getTime(),
      stops,
      pmOfficeMinutes: typicalPmOfficeMinutes(history || []).used,
      breakEvents,
      nowMs: Date.now(),
      // Recorded events mean the carrier is using the break timers;
      // silence does not mean no breaks, so nothing is invented.
      breakStatusKnown: (breakEvents || []).length > 0,
    });
    return describePaidCrossings(result, (d) => format(d, 'h:mm a'));
  }, [viewMode, waypointPredictions, todayInputs.startTimeOverride, routeConfig, history, breakEvents, scheduleOffset]);

  // One-yardstick live finish capture (build .81; checklist item
  // 77). Runs in the same commit a completion lands, while
  // waypointPredictions still holds the pre-tap chain (the schedule
  // effect below only starts its async re-price here), so each fresh
  // completion is graded against the chain price the carrier was
  // actually shown for that stop. The stored finish then holds the
  // End of Tour steady against the chain's pace re-pricing, while
  // recorded pauses pass it by (build .106; item 109): each capture
  // is stamped with the pause total the pre-tap chain was priced
  // with, so a pause already inside that chain is never counted a
  // second time when it passes through the offset.
  useEffect(() => {
    if (!currentRouteId || !waypoints?.length || !waypointPredictions?.length) return;
    const date = getLocalDateString();
    let entry = liveFinishMatches(liveFinishRef.current, date, currentRouteId)
      ? liveFinishRef.current
      : null;

    const completedSeqs = (waypoints || [])
      .filter((w) => w.status === 'completed' && w.delivery_time && Number(w.sequence_number || 0) >= 1)
      .map((w) => Number(w.sequence_number || 0));
    const maxCompletedSeq = completedSeqs.length ? Math.max(...completedSeqs) : 0;

    // An undone tap rolls the marker back, so re-tapping that stop
    // captures fresh; the stored finish itself is re-derived by the
    // capture math, never trusted as the new base.
    if (entry && Number(entry.fromSeq || 0) > maxCompletedSeq) {
      entry = { ...entry, fromSeq: maxCompletedSeq };
      liveFinishRef.current = entry;
      writeLiveFinish(entry);
      setLiveFinish(entry);
    }

    const handled = entry ? Number(entry.fromSeq || 0) : 0;
    const fresh = (waypoints || [])
      .filter((w) => w.status === 'completed' && w.delivery_time && Number(w.sequence_number || 0) > handled)
      .sort((a, b) => Number(a.sequence_number || 0) - Number(b.sequence_number || 0));
    if (!fresh.length) return;

    let next = entry;
    for (const w of fresh) {
      next = captureLiveFinish({ predictions: waypointPredictions, waypoint: w, entry: next, date, routeId: currentRouteId, currentPauseMinutes: Math.round((waypointPausedSeconds || 0) / 60) });
    }
    if (next !== entry) {
      liveFinishRef.current = next;
      writeLiveFinish(next);
      setLiveFinish(next);
    }
  }, [waypoints, waypointPredictions, currentRouteId, waypointPausedSeconds]);

  useEffect(() => {
    // Every run takes the next id, including the empty-list run
    // below: starting a newer run supersedes any run still in
    // flight, whenever it happens to finish.
    const runId = scheduleRunGuardRef.current.begin();
    async function loadPredictions() {
      if (!waypoints || waypoints.length === 0 || !currentRouteId) {
        setWaypointPredictions([]);
        setWaypointInfo(null);
        return;
      }

      const todayMail = {
        dps: todayInputs.dps || 0,
        flats: todayInputs.flats || 0,
        letters: todayInputs.letters || 0,
        parcels: todayInputs.parcels || 0,
        sprs: todayInputs.sprs || 0,
        curtailedLetters: todayInputs.curtailedLetters || 0,
        curtailedFlats: todayInputs.curtailedFlats || 0,
        safetyTalk: todayInputs.safetyTalk || 0,
        hasBoxholder: todayInputs.hasBoxholder || false,
        boxholderCount: effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder),
        casedBoxholder: todayInputs.casedBoxholder || false,
        casedBoxholderType: todayInputs.casedBoxholderType || '',
        casedBoxholderCount: effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder),
        routeStops: routeConfig?.stops || 0,
      };
      const hasVolumes = todayMail.dps || todayMail.parcels || todayMail.sprs;
      const wp0Done = (waypoints || []).some(
        (w) => Number(w.sequence_number) === 0 && w.delivery_time
      );

      // Before departure (fixed Dec 17, 2026): this screen used to
      // anchor the whole chain to route start, so every expected time
      // sat an office morning plus a load too early and then snapped
      // correct at waypoint #0. With volumes in, anchor to the same
      // projected depart the Today screen computes (office done +
      // load, middle estimate). No volumes yet, no honest depart to
      // project, so the old start-time anchor stands and the note
      // says so. An actual leave time or waypoint #0 always wins.
      let startTimeForSchedule = departureTimeStr || routeConfig?.startTime || '07:30';
      let note = null;
      if (!wp0Done && !todayInputs.leaveOfficeTime) {
        if (hasVolumes && routeConfig) {
          try {
            // Same history-based load estimate Today uses, when the
            // load history is loaded; otherwise the prediction keeps
            // its formula fallback.
            let expectedLoadMinutes = 0;
            try {
              const info = await useBreakStore.getState()
                .getExpectedLoadTimeInfo((todayMail.parcels || 0) + (todayMail.sprs || 0));
              if (info?.pool && info.seconds > 0) expectedLoadMinutes = Math.round(info.seconds / 60);
            } catch { /* formula fallback */ }
            const pred = await calculateFullDayPrediction(
              todayMail,
              { ...routeConfig, startTime: todayInputs.startTimeOverride || routeConfig.startTime || '07:30' },
              history || [],
              null,
              null,
              0,
              {
                breakEvents,
                actualOfficeMinutes: todayInputs.actualOfficeTime || 0,
                loadTruckTime: useBreakStore.getState().loadTruckTime || 0,
                estimatedLoadMinutes: expectedLoadMinutes,
              },
              null,
              // Same office-time basis the carrier picked (Today /
              // Settings), so the projected depart anchoring this
              // schedule matches Today's morning number (Dec 23, 2026).
              { officeTimeBasis: officeTimeBasisOf(loadSetupProfile(useAuthStore.getState().user)), casingMinutes: await casingMinutesForPrediction(), countingMinutes: countingMinutesOf(todayInputs.dailyLog) }
            );
            if (pred?.pointDepartTime) {
              startTimeForSchedule = pred.pointDepartTime;
              note = `Not out the door yet, so these times run off your projected depart, about ${format(new Date(pred.pointDepartTime), 'h:mm a')}. They lock onto reality at waypoint #0.`;
            }
          } catch (e) {
            console.warn('[Waypoints] Projected depart unavailable:', e?.message || e);
          }
        }
        if (!note) {
          note = 'No volumes in yet, so these times still run off route start. Put today\'s mail in and they will run off your projected depart.';
        }
      }
      // A newer run started while this one was computing: its
      // schedule wins. Drop this stale one silently, before it can
      // set the anchor note or the predictions below.
      if (!scheduleRunGuardRef.current.isNewest(runId)) return;
      setAnchorNote(note);

      try {
        const pauseMinutes = Math.round((waypointPausedSeconds || 0) / 60);
        const { predictions, info } = await predictWaypointTimesDetailed(
          waypoints, startTimeForSchedule, currentRouteId, pauseMinutes, null,
          {
            todayMail,
            history: history || [],
            breakEvents,
            streetResetDate: routeConfig?.streetResetDate ?? null,
            // Usual breaks and lunch anchors (Dec 27, 2026): the
            // anchored segments sit out the live pace evidence.
            usualPauses: routeConfig?.usualPauses ?? null,
          }
        );
        if (!scheduleRunGuardRef.current.isNewest(runId)) return;
        setWaypointPredictions(predictions);
        setWaypointInfo(info);
      } catch (error) {
        // A superseded run that fails must not clear the newer
        // run's schedule either.
        if (!scheduleRunGuardRef.current.isNewest(runId)) return;
        console.error('[UI] Error loading predictions:', error);
        setWaypointPredictions([]);
        setWaypointInfo(null);
      }
    }

    loadPredictions();
    // routeConfig is rebuilt by the store; the fields that matter are
    // covered by currentRouteId and todayInputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waypoints, currentRouteId, departureTimeStr, waypointPausedSeconds, breakEvents, todayInputs, history]);

  // Pace baseline (compare to your own last 10 similar days)
  // Load this AFTER today's waypoints render so the screen feels instant.
  useEffect(() => {
    let cancelled = false;

    async function loadPaceBaseline() {
      if (!currentRouteId || viewMode !== 'today') {
        setPaceBaseline(null);
        return;
      }

      // Don't even start until today's waypoints are loaded.
      if (waypointsLoading) return;

      try {
        // Let the UI paint first.
        await new Promise((r) => setTimeout(r, 0));

        const baseline = await fetchPaceBaselineForDate(currentRouteId, selectedDate, 10, 240);
        if (!cancelled) setPaceBaseline(baseline);
      } catch (e) {
        console.error('[UI] Error loading pace baseline:', e);
        if (!cancelled) setPaceBaseline(null);
      }
    }

    loadPaceBaseline();
    return () => {
      cancelled = true;
    };
  }, [currentRouteId, selectedDate, viewMode, waypointsLoading]);

  // Compute current pace comparison (only updates when a waypoint is completed)
  useEffect(() => {
    if (!paceBaseline?.avgBySequence || !waypoints || waypoints.length === 0) {
      setPaceComparison(null);
      return;
    }

    const completed = waypoints
      .filter(w => w.status === 'completed' && w.delivery_time)
      .sort((a, b) => (b.sequence_number || 0) - (a.sequence_number || 0));

    if (completed.length === 0) {
      setPaceComparison(null);
      return;
    }

    const last = completed[0];
    const seq = Number(last.sequence_number);
    const avgElapsed = paceBaseline.avgBySequence.get(seq);
    if (avgElapsed === undefined) {
      setPaceComparison(null);
      return;
    }

    // For pace comparisons, anchor to physical departure (waypoint #0) when available.
    const startTimeStr = departureTimeStr || routeConfig?.startTime || '07:30';
    let startTime = null;
    try {
      const t = new Date(last.delivery_time);
      if (!isNaN(t.getTime())) {
        const m = String(startTimeStr).match(/^(\d{1,2}):(\d{2})$/);
        if (m) {
          const s = new Date(t);
          s.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
          startTime = s;
        }
      }
    } catch {}

    if (!startTime) {
      setPaceComparison(null);
      return;
    }

    const elapsed = Math.round((new Date(last.delivery_time) - startTime) / (1000 * 60));
    const delta = elapsed - avgElapsed; // + = behind, - = ahead

    setPaceComparison({
      dayType: paceBaseline.dayType,
      sampleSize: paceBaseline.sampleSize,
      sequence: seq,
      elapsed,
      avgElapsed,
      delta
    });
  }, [paceBaseline, waypoints, departureTimeStr, routeConfig]);

  useEffect(() => {
    if (!currentRouteId) return;
    // No Load Template button any more: if today is empty, the route's
    // saved stops load by themselves (brand-new routes get the anchors).
    (async () => {
      const rows = await loadWaypoints();
      loadTemplates();
      if (!rows || rows.length === 0) await autoPopulateWaypointsIfNeeded();
    })();
  }, [currentRouteId, loadWaypoints, loadTemplates, autoPopulateWaypointsIfNeeded]);

  // Today's Add/Edit/Delete keep the route's saved stops in step, so the
  // stop is there next time without any template buttons. Only today:
  // historical rows have no Edit/Delete here, and status, delivery times
  // and skipped/assistance never sync. A sync failure never loses today.
  const syncSavedStops = async (fn) => {
    try { await fn(); }
    catch (e) {
      console.warn('[waypoints] saved-stop sync failed:', e?.message || e);
      alert('Saved for today, but the route’s saved stops could not be updated. Check Settings, My Routes, Waypoints when you get a chance.');
    }
  };

  const handleAddWaypoint = async (waypointData) => {
    try {
      const created = await addWaypoint(waypointData);
      if (viewMode === 'today') {
        await syncSavedStops(() => syncTemplateAfterDailyAdd(currentRouteId, created || waypointData));
      }
    } catch (error) {
      console.error('Failed to add waypoint:', error);
    }
  };

  const handleEditWaypoint = (waypoint) => {
    setEditingWaypoint(waypoint);
    setIsModalOpen(true);
  };

  const handleUpdateWaypoint = async (waypointData) => {
    const before = editingWaypoint;
    try {
      const updated = await updateWaypoint(before.id, waypointData);
      setEditingWaypoint(null);
      if (viewMode === 'today') {
        await syncSavedStops(() => syncTemplateAfterDailyEdit(currentRouteId, before, updated || { ...before, ...waypointData }));
      }
    } catch (error) {
      console.error('Failed to update waypoint:', error);
    }
  };

  const handleDeleteWaypoint = async (waypointId) => {
    const before = (waypoints || []).find((w) => w.id === waypointId);
    if (confirm('Delete this waypoint? It also comes off the route’s saved stops, so it will not be there next time.')) {
      try {
        await deleteWaypoint(waypointId);
        if (viewMode === 'today' && before) {
          await syncSavedStops(() => syncTemplateAfterDailyDelete(currentRouteId, before));
        }
      } catch (error) {
        console.error('Failed to delete waypoint:', error);
      }
    }
  };

  const parseManualTimeToISO = (timeStr, baseDate = new Date()) => {
    // Accept: "H:MM", "HH:MM", optional "AM/PM" (case-insensitive)
    const raw = String(timeStr || '').trim();
    const m = raw.match(/^(\d{1,2}):(\d{2})(?:\s*([aApP][mM]))?$/);
    if (!m) return null;

    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ampm = m[3] ? m[3].toUpperCase() : null;

    if (min < 0 || min > 59) return null;

    if (ampm) {
      if (h < 1 || h > 12) return null;
      if (ampm === 'PM' && h !== 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
    } else {
      if (h < 0 || h > 23) return null;
    }

    const d = new Date(baseDate);
    d.setHours(h, min, 0, 0);
    return d.toISOString();
  };

  const handleForgotWaypoint = (waypoint, prediction) => {
    if (!waypoint || waypoint.status !== 'pending') return;
    // Sideways: intermediate marking is suspended, anchors only.
    if (sidewaysOn && !isSidewaysAnchor(waypoint)) return;
    // No-waypoints 3999 day (build .118): the same suspension.
    if (examNoWaypoints && !isSidewaysAnchor(waypoint)) return;
    setForgotWaypoint(waypoint);
    setForgotPrediction(prediction || null);
    setForgotManualTime('');
    setShowForgotModal(true);
  };

  const applyForgotExpected = async () => {
    if (!forgotWaypoint) return;
    const basePred = forgotPrediction?.predictedTime;
    if (!basePred) {
      alert('No expected time available for this waypoint yet.');
      return;
    }

    // Use the same "live" expected time shown in the UI (includes scheduleOffset when applicable)
    // so tapping Forgot? doesn't create a weird jump.
    let expectedTime = new Date(basePred);
    try {
      const seqNum = Number(forgotWaypoint.sequence_number || 0);
      const shouldOffset = (scheduleOffset?.fromSeq != null && seqNum > scheduleOffset.fromSeq);
      if (shouldOffset) {
        expectedTime = new Date(expectedTime.getTime() + Number(scheduleOffset.minutes || 0) * 60000);
      }
    } catch {}

    // Guard: if expected time is in the future, confirm. This prevents accidental huge jumps.
    const now = new Date();
    if (expectedTime.getTime() - now.getTime() > 5 * 60 * 1000) {
      const ok = confirm(
        `That expected time is in the future (${format(expectedTime, 'h:mm a')}).\n\nOK = use it anyway\nCancel = I'll mark it at the current time.`
      );
      if (!ok) {
        expectedTime = now;
      }
    }

    try {
      setForgotBusy(true);
      await markWaypointCompleted(forgotWaypoint.id, expectedTime.toISOString());
      // Learning rule (Dec 23, 2026): this mark may teach the segment
      // only if the expected time rests on a planned estimate from
      // real history. On a no-history segment the app shows no
      // prediction at all (Dana's rule, Dec 23/26, 2026), so the tag
      // says "no estimate" and history building leaves the segment
      // out (forgotLearning.js).
      const tag = forgotTag('expected', segmentHasPlannedEstimate(forgotPrediction));
      const newNotes = forgotWaypoint.notes ? `${forgotWaypoint.notes} • ${tag}` : tag;
      await updateWaypoint(forgotWaypoint.id, { notes: newNotes });
      await loadWaypoints();
      setShowForgotModal(false);
    } catch (error) {
      console.error('Failed to apply forgot expected:', error);
      alert('Could not update waypoint. Please try again.');
    } finally {
      setForgotBusy(false);
    }
  };

  const applyForgotManual = async () => {
    if (!forgotWaypoint) return;
    const iso = parseManualTimeToISO(forgotManualTime, new Date());
    if (!iso) {
      alert('Could not understand that time. Try like 9:07 AM or 09:07.');
      return;
    }

    try {
      setForgotBusy(true);
      await markWaypointCompleted(forgotWaypoint.id, iso);
      // Same learning rule as the expected path: on a segment with no
      // planned estimate yet, a typed-in time teaches nothing either.
      const tag = forgotTag('manual', segmentHasPlannedEstimate(forgotPrediction));
      const newNotes = forgotWaypoint.notes ? `${forgotWaypoint.notes} • ${tag}` : tag;
      await updateWaypoint(forgotWaypoint.id, { notes: newNotes });
      await loadWaypoints();
      setShowForgotModal(false);
    } catch (error) {
      console.error('Failed to apply forgot manual:', error);
      alert('Could not update waypoint. Please try again.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleClearAll = async () => {
    if (confirm('Are you sure you want to delete all waypoints for today?')) {
      try {
        await clearAllWaypoints();
      } catch (error) {
        console.error('Failed to clear waypoints:', error);
      }
    }
  };

  const handleExport = async () => {
    try {
      await exportWaypointsToJSON(currentRouteId);
    } catch (error) {
      console.error('Failed to export waypoints:', error);
    }
  };

  // Casing-another-route minutes for the prediction calls on
  // this screen (build .111, item 129): today's recorded help
  // blocks, read fresh at each call site so the projected depart
  // and the frozen morning number each hold the actual casing
  // minutes exactly once. A failed read prices zero: the day
  // still anchors and freezes.
  const casingMinutesForPrediction = async () => {
    try {
      const rows = await casingService.fetchTodayCasingRows();
      return casingHelpMinutes(rows);
    } catch { return 0; }
  };

  // Morning capture freeze (Dec 27, 2026, build .62): the day's
  // graded morning number freezes HERE, at the Leave Post Office
  // tap, not at the first morning prediction (Dana's ruling: some
  // carriers load their parcels after they hit 721, so their
  // counts keep climbing until they actually leave; the graded
  // number is the estimate as it stood at leaving). The prediction
  // is computed fresh from the inputs as they stand at this
  // moment, the parcel/SPR split and its estimated/entered mark
  // ride along, and applyMorningCapture keeps the freeze
  // write-once: a sideways day's second leave never replaces the
  // first one. Any failure is swallowed by the caller; the mark
  // itself never depends on this. A day that never gets the tap
  // freezes at End Tour instead (TodayScreen's completion save).
  const freezeMorningCaptureAtLeave = async () => {
    const state = useRouteStore.getState();
    const inputs = state.todayInputs || {};
    const todayStr = getLocalDateString();
    const existing = inputs.dailyLog?.morningPrediction;
    if (existing && existing.date === todayStr) return;

    const routeConfig = state.getCurrentRouteConfig ? state.getCurrentRouteConfig() : null;
    const todayMail = {
      dps: inputs.dps || 0,
      flats: inputs.flats || 0,
      letters: inputs.letters || 0,
      parcels: inputs.parcels || 0,
      sprs: inputs.sprs || 0,
      curtailedLetters: inputs.curtailedLetters || 0,
      curtailedFlats: inputs.curtailedFlats || 0,
      safetyTalk: inputs.safetyTalk || 0,
      hasBoxholder: inputs.hasBoxholder || false,
      boxholderCount: effectiveBoxholderCount(inputs.boxholderCount, inputs.hasBoxholder),
      casedBoxholder: inputs.casedBoxholder || false,
      casedBoxholderType: inputs.casedBoxholderType || '',
      casedBoxholderCount: effectiveBoxholderCount(inputs.casedBoxholderCount, inputs.casedBoxholder),
      casedBoxholderFeet: inputs.dailyLog?.casedBoxholderFeet || 0,
      // Line 23 counting minutes at the freeze (build .117,
      // item 134): the capture's inputs record the figure the
      // frozen number contains.
      countingMinutes: countingMinutesOf(inputs.dailyLog),
      dayFlags: inputs.dayFlags || [],
      flagDefs: activeDayFlags(state.routeDayFlags || []).map((f) => ({ id: f.id, name: f.name })),
      routeStops: routeConfig?.stops || 0,
    };
    const effectiveStartTime = inputs.startTimeOverride || routeConfig?.startTime || '07:30';

    // Same history-based load estimate the schedule anchor uses,
    // when the load history backs one; otherwise the prediction
    // keeps its formula fallback.
    let expectedLoadMinutes = 0;
    try {
      const info = await useBreakStore.getState()
        .getExpectedLoadTimeInfo((todayMail.parcels || 0) + (todayMail.sprs || 0));
      if (info?.pool && info.seconds > 0) expectedLoadMinutes = Math.round(info.seconds / 60);
    } catch { /* formula fallback */ }

    const pred = await calculateFullDayPrediction(
      todayMail,
      { ...routeConfig, startTime: effectiveStartTime },
      state.history || [],
      state.waypoints || [],
      state.currentRouteId,
      Math.round((waypointPausedSeconds || 0) / 60),
      {
        breakEvents,
        actualOfficeMinutes: inputs.actualOfficeTime || 0,
        loadTruckTime: useBreakStore.getState().loadTruckTime || 0,
        estimatedLoadMinutes: expectedLoadMinutes,
      },
      null,
      { officeTimeBasis: officeTimeBasisOf(loadSetupProfile(useAuthStore.getState().user)), casingMinutes: await casingMinutesForPrediction(), countingMinutes: countingMinutesOf(inputs.dailyLog) }
    );

    const capture = buildMorningCapture({
      prediction: pred,
      mail: todayMail,
      startTime: effectiveStartTime,
      date: todayStr,
      splitSource: splitSourceFor({
        scannerTotal: inputs.scannerTotal || 0,
        parcels: inputs.parcels || 0,
        sprs: inputs.sprs || 0,
        packagesManuallyUpdated: !!inputs.packagesManuallyUpdated,
      }),
    });
    const currentLog = inputs.dailyLog || null;
    const nextLog = applyMorningCapture(currentLog, capture);
    if (nextLog && nextLog !== currentLog) {
      updateTodayInputs({ dailyLog: nextLog });
    }
  };

  const handleMarkCompleted = async (waypointId) => {
    // Sideways suspension: while the mode is on, only the two office
    // anchors can be marked. Any other completion path (list tap,
    // Next Stop card) stops here.
    if (sidewaysOn) {
      const target = (waypoints || []).find((w) => w.id === waypointId);
      if (target && target.status === 'pending' && !isSidewaysAnchor(target)) return;
    }
    // No-waypoints 3999 suspension (build .118, item 132): the
    // same gate — the day's only marks are the Leave and Return
    // anchors, tapped from the two-button card above.
    if (examNoWaypoints) {
      const target = (waypoints || []).find((w) => w.id === waypointId);
      if (target && target.status === 'pending' && !isSidewaysAnchor(target)) return;
    }
    // Out-of-order offer: remember whether THIS mark broke the route
    // order (checked against the pre-mark list); the offer is shown
    // after the mark lands, never instead of it.
    const outOfOrderMark = viewMode === 'today' && !sidewaysOn && isOutOfOrderMark(waypoints, waypointId);
    try {
      const updated = await markWaypointCompleted(waypointId);

      await updateWaypoint(waypointId, {
        status: updated.status,
        delivery_time: updated.delivery_time,
      });

      // Leave Post Office (sequence 0) just got tapped: freeze the
      // morning capture with the inputs as they stand right now
      // (build .62, above). Today view only: a mark on a past day
      // is not this morning's leave. The freeze is best-effort and
      // never blocks or breaks the mark.
      if (viewMode === 'today') {
        try {
          const tapped = (waypoints || []).find((w) => w.id === waypointId);
          if (Number(tapped?.sequence_number) === 0) {
            await freezeMorningCaptureAtLeave();
          }
        } catch (e) { console.warn('[Waypoints] Morning capture freeze skipped:', e?.message || e); }
      }

      // Pace vs historical average (updates only when a waypoint is completed)
      try {
        const wp = waypoints.find((w) => w.id === waypointId);
        const seq = wp?.sequence_number;

        const leaveStart = todayInputs?.streetTimerStartTime;
        const completedAt = updated?.delivery_time;

        if (seq != null && leaveStart && completedAt) {
          const elapsed = Math.round((new Date(completedAt) - new Date(leaveStart)) / 60000);

          const isMonday = parseLocalDate(selectedDate).getDay() === 1;
          const targetType = isMonday ? 'monday' : 'normal';

          const isCleanDay = (d) => {
            const aux = !!(d.auxiliaryAssistance ?? d.auxiliary_assistance);
            const mnd = !!(d.mailNotDelivered ?? d.mail_not_delivered);
            const ns = !!(d.isNsDay ?? d.is_ns_day);
            return !aux && !mnd && !ns;
          };

          const dayTypeOf = (d) => (parseLocalDate(d.date).getDay() === 1 ? 'monday' : 'normal');

          const baselineDays = (history || [])
            .filter((d) => d?.date)
            .filter(isCleanDay)
            .filter((d) => dayTypeOf(d) === targetType)
            .slice(0, 30); // scan a bit deeper, then pick last 10 with timing for this stop

          const elapsedSamples = [];
          for (const d of baselineDays) {
            const timings = d.waypointTimings || d.waypoint_timings;
            if (!Array.isArray(timings)) continue;
            const t = timings.find((x) => Number(x.order) === Number(seq) || Number(x.sequence_number) === Number(seq));
            if (!t) continue;
            const m = Number(t.elapsedMinutes);
            if (Number.isFinite(m) && m > 0) elapsedSamples.push(m);
            if (elapsedSamples.length >= 10) break;
          }

          if (elapsedSamples.length >= 3) {
            const avg = elapsedSamples.reduce((a, b) => a + b, 0) / elapsedSamples.length;
            const delta = Math.round(elapsed - avg);

            setPaceComparison({
              sequence: seq,
              elapsed,
              avgElapsed: Math.round(avg),
              delta,
              sampleSize: elapsedSamples.length,
              dayType: targetType,
            });
          } else {
            // Not enough clean data yet.
            setPaceComparison(null);
          }
        }
      } catch (e) {
        console.warn('Could not compute pace comparison:', e);
      }

      setJustCompletedId(waypointId);
      await loadWaypoints();

      // The mark is in. If it broke the route order and the carrier
      // has not already waved the offer off today, offer sideways
      // mode once (utils/sideways.js holds the trigger rule).
      if (outOfOrderMark && !sidewaysOfferDismissed()) {
        setSidewaysOfferShown(true);
      }

      // Last waypoint of the day (board meeting Dec 23, 2026): the
      // back-to-office stop is the highest-sequence stop on the route.
      // Completing it means the carrier is back and the next job is
      // 744 (holds and markups), so go straight to Today positioned at
      // the Start 744 area: leave the flag TodayScreen checks on mount
      // (same handoff pattern as rw-focus-parcels) and switch tabs.
      // Intermediate stops never do this. The final-stop test itself
      // lives in utils/finishCard (build .83) so the finish fork on
      // the Office side reads off the same definition.
      try {
        if (viewMode === 'today' && onOpenToday) {
          if (isFinalStopCompletion(waypoints, waypointId)) {
            try { sessionStorage.setItem('rw-focus-744', '1'); } catch {}
            // Finish fork (build .83 as a once-a-day card, revised
            // to Dana's fork in build .84, checklist item 80; the
            // trigger build .99, checklist item 101): this tap IS
            // the fork's trigger. The tab switch lands the carrier
            // on the Office screen with the three-door fork
            // already standing, and nothing here touches the
            // street timer, so the 721 keeps counting until the
            // carrier picks a door. No flag is left for the fork
            // itself: TodayScreen reads the state on landing
            // (final stop completed, day unsaved, no 744 running)
            // and the same state rule brings the fork back on any
            // later Office landing for a carrier who left without
            // choosing.
            onOpenToday();
          }
        }
      } catch {}
    } catch (error) {
      console.error('Failed to mark waypoint completed:', error);
      alert('Could not mark that stop done. Check your connection and try again.');
    }
  };

  const handleMarkPending = async (waypoint) => {
    const waypointId = waypoint?.id ?? waypoint;
    if (!waypointId || undoBusyId) return;
    try {
      setUndoBusyId(waypointId);
      const updated = await markWaypointPending(waypointId);
      // A Forgot? completion left an "Estimated" tag in the notes; take
      // it back off, or the real tap later would still read Estimated.
      const notes = typeof waypoint?.notes === 'string'
        ? waypoint.notes.replace(/\s*•?\s*Estimated \(Forgot: [^)]+\)/g, '').trim() || null
        : waypoint?.notes ?? null;
      await updateWaypoint(waypointId, {
        status: updated.status,
        delivery_time: updated.delivery_time,
        notes,
      });
      // Expected (live), End of Tour and pace are all computed from the
      // completed stops, so reloading puts every time back on its own.
      // Only the pace card is held in state; drop it if it was this stop.
      if (Number(paceComparison?.sequence) === Number(waypoint?.sequence_number)) {
        setPaceComparison(null);
      }
      if (justCompletedId === waypointId) setJustCompletedId(null);
      await loadWaypoints();
    } catch (error) {
      console.error('Failed to undo waypoint:', error);
      alert('Could not undo that stop. It is still marked done. Check your connection and tap it again.');
    } finally {
      setUndoBusyId(null);
    }
  };

  // Dana, Dec 19, 2026: tap a stop to mark it done, tap the same stop
  // again to undo it. The row tap already toggled, but nothing on the
  // card said so (the old Uncomplete button was removed), a failed undo
  // was silent, and on the Pending filter the stop vanished before it
  // could be tapped again. One confirm, so a stray tap while scrolling
  // cannot wipe a real time.
  const handleToggleWaypoint = (waypoint) => {
    if (viewMode !== 'today' || undoBusyId) return;
    // Sideways: tapping a waiting route stop does nothing (marking is
    // suspended); the anchors still toggle, and a stop marked before
    // the mode went on can still be undone.
    if (sidewaysOn && waypoint.status !== 'completed' && !isSidewaysAnchor(waypoint)) return;
    // No-waypoints 3999 day (build .118): the same suspension.
    if (examNoWaypoints && waypoint.status !== 'completed' && !isSidewaysAnchor(waypoint)) return;
    if (waypoint.status === 'completed') {
      const undoIt = () => {
        const when = waypoint.delivery_time ? format(new Date(waypoint.delivery_time), 'h:mm a') : null;
        const ok = confirm(
          `Undo #${waypoint.sequence_number} ${waypoint.address}?` +
          (when ? `\n\nIts ${when} time comes off and the stop goes back to not delivered.` : '')
        );
        if (ok) handleMarkPending(waypoint);
      };
      // Build .110 (checklist item 127): tapping the completed
      // FINAL stop while the day is still open routes to the
      // finish fork instead of the undo confirm. The tap clears
      // the fork's Cancel dismissal and lands on the Office
      // tab, where the fork re-opens; its Mistake door carries
      // the undo. Once the day is saved the fork is gone for
      // good, so the tap falls through to the plain undo.
      if (onOpenToday && finalStopOf(waypoints)?.id === waypoint.id) {
        (async () => {
          const rh = await getTodayRouteHistory(currentRouteId, getLocalDateString()).catch(() => null);
          if (!rh?.actualClockOut) {
            try { window.localStorage.removeItem(forkDismissalKey(currentRouteId, getLocalDateString())); } catch { /* best effort */ }
            onOpenToday();
          } else {
            undoIt();
          }
        })();
        return;
      }
      undoIt();
    } else {
      handleMarkCompleted(waypoint.id);
    }
  };

  const loadHistoricalWaypoints = async (date) => {
    if (!currentRouteId) return;

    setHistoricalLoading(true);
    try {
      const data = await getWaypointsForRoute(currentRouteId, date);
      setHistoricalWaypoints(data);

      const verification = await verifyHistoricalDataExists(currentRouteId, date);
      setDataVerification(verification);
    } catch (error) {
      console.error('Failed to load historical waypoints:', error);
      setHistoricalWaypoints([]);
      setDataVerification(null);
    } finally {
      setHistoricalLoading(false);
    }
  };

  const handleDateChange = (newDate) => {
    setSelectedDate(newDate);
    const today = getLocalDateString();
    if (newDate === today) {
      setViewMode('today');
      setActiveFilter('pending');
    } else {
      setViewMode('historical');
      // A past day is mostly or all completed; Pending would open empty.
      setActiveFilter('all');
      loadHistoricalWaypoints(newDate);
    }
  };

  const handleCopyToToday = async () => {
    const today = getLocalDateString();
    if (selectedDate === today) {
      alert('You are already viewing today\'s waypoints');
      return;
    }

    if (!confirm(`Copy ${historicalWaypoints.length} waypoints from ${format(new Date(selectedDate), 'MMMM d, yyyy')} to today? This will replace today's waypoints.`)) {
      return;
    }

    try {
      const result = await copyWaypointsToToday(currentRouteId, selectedDate);
      alert(`Successfully recovered ${result.count} waypoints to today!`);

      setViewMode('today');
      setActiveFilter('pending');
      setSelectedDate(today);
      await loadWaypoints();
    } catch (error) {
      console.error('Failed to copy waypoints:', error);
      alert('Failed to copy waypoints. Please try again.');
    }
  };

  useEffect(() => {
    if (viewMode === 'historical' && selectedDate) {
      loadHistoricalWaypoints(selectedDate);
    }
  }, [currentRouteId]);

  const displayWaypoints = viewMode === 'today' ? waypoints : historicalWaypoints;
  const isLoading = viewMode === 'today' ? waypointsLoading : historicalLoading;

  const filters = [
    { id: 'pending', label: `Pending (${displayWaypoints.filter(w => w.status === 'pending').length})` },
    { id: 'completed', label: `Done (${displayWaypoints.filter(w => w.status === 'completed').length})` },
    { id: 'all', label: `All (${displayWaypoints.length})` },
  ];

  const filteredWaypoints = displayWaypoints.filter(waypoint => {
    if (activeFilter === 'completed' && waypoint.status !== 'completed') return false;
    if (activeFilter === 'pending' && waypoint.status !== 'pending' && waypoint.id !== justCompletedId) return false;
    if (searchQuery && !waypoint.address.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    return true;
  });

  const expectedRolloverSummary = useMemo(() => {
    try {
      if (viewMode !== 'today') return { didAdjust: false, count: 0, rolledDaysMax: 0 };
      if (!expectedTimeSanityEnabled) return { didAdjust: false, count: 0, rolledDaysMax: 0 };
      if (!displayWaypoints?.length || !waypointPredictions?.length) return { didAdjust: false, count: 0, rolledDaysMax: 0 };

      const byId = new Map(waypointPredictions.map((p) => [p.id, p]));
      const now = new Date();

      let count = 0;
      let rolledDaysMax = 0;

      for (const w of displayWaypoints) {
        if (!w || w.status === 'completed') continue;
        const pred = byId.get(w.id);
        if (!pred?.predictedTime) continue;

        const base = new Date(pred.predictedTime);
        if (isNaN(base.getTime())) continue;

        const seqNum = Number(w.sequence_number || 0);
        const live = applyLiveOffsetToPredictedTime(base, seqNum, scheduleOffset);

        const res = applyExpectedTimeRolloverSanity(live, now, { maxPastMinutes: 60, maxDays: 2 });
        if (res?.didAdjust) {
          count += 1;
          rolledDaysMax = Math.max(rolledDaysMax, res.rolledDays || 0);
        }
      }

      return { didAdjust: count > 0, count, rolledDaysMax };
    } catch {
      return { didAdjust: false, count: 0, rolledDaysMax: 0 };
    }
  }, [viewMode, expectedTimeSanityEnabled, displayWaypoints, waypointPredictions, scheduleOffset]);

  // One-thumb street bar (today's working view only): extra bottom
  // padding while it is visible so it never covers the stop list.
  // The street bar hides on a no-waypoints 3999 day (build .118):
  // its break/lunch/pickup starts are exactly the phone use the
  // carrier told the app he would not do under the examiner,
  // and the day's breaks are accounted by the End of Day
  // questions instead.
  const streetBarVisible = viewMode === 'today' && !examNoWaypoints;

  // Bathroom Break on the street bar (board meeting Dec 23, 2026): a
  // plain start/end toggle on the existing comfort-stop machinery
  // (logComfortStop/endComfortStop), so the time lands in the waypoint
  // pause accumulator exactly like a break: out of the current segment,
  // still counted in the day's street time. No fixed duration. Guard:
  // past 15 minutes open, the bar area asks "Did you forget to end
  // bathroom break?" until it is ended or dismissed for that stop.
  const openBathroomIndex = (comfortStops || []).findIndex((s) => s && !s.endTime && s.type === 'bathroom');
  const openBathroom = openBathroomIndex >= 0 ? comfortStops[openBathroomIndex] : null;
  // Fuel on the street bar (Dana, Dec 24, 2026): the same comfort-stop
  // toggle as Bathroom, in the slot Stop done used to hold. Marking a
  // stop from its card or the Next Stop card is the same completion
  // path Stop done called, so nothing is lost; fueling used to vanish
  // into street time and inflate the segment it fell inside. A fuel
  // stop rides the comfort machinery (utils/fuelStop.js): out of the
  // segment, still in the day's street total. No forgotten-fuel
  // nudge in v1, deliberately (Bathroom has one, fuel does not).
  const openFuelIndex = (comfortStops || []).findIndex((s) => s && !s.endTime && s.type === 'fuel');
  const openFuel = openFuelIndex >= 0 ? comfortStops[openFuelIndex] : null;
  const [barNow, setBarNow] = useState(Date.now());

  // Street-time strip (build .88, checklist item 87): the one
  // street clock, seen from the page the carrier lives on. The
  // hook reads the same session and totals the Office card
  // reads, through the same shared math, so the two windows
  // cannot disagree. Display only: every control stays on the
  // Office page, where it has always lived.
  const streetClock = useStreetClock(currentRouteId);
  const [stripHighlight, setStripHighlight] = useState(false);

  // Fork-path landing (build .88, item 86): a Start Route run
  // from the Stop Loading fork lands here; flash the strip
  // with the amber-ring treatment (.86's landing language) so
  // the carrier's eye goes to the running clock.
  useEffect(() => {
    let wanted = null;
    try { wanted = sessionStorage.getItem(FOCUS_STREET_STRIP_FLAG); } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem(FOCUS_STREET_STRIP_FLAG); } catch {}
    const timer = setTimeout(() => {
      const el = document.getElementById('street-time-strip');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setStripHighlight(true);
      setTimeout(() => setStripHighlight(false), 2600);
    }, 350);
    return () => clearTimeout(timer);
  }, []);
  const [bathroomNudgeDismissedFor, setBathroomNudgeDismissedFor] = useState(null);
  useEffect(() => {
    if (!openBathroom && !openFuel && !pickupActive) return undefined;
    setBarNow(Date.now());
    const t = setInterval(() => setBarNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, [openBathroom?.startTime, openFuel?.startTime, pickupActive, pickupStartTime]); // eslint-disable-line react-hooks/exhaustive-deps
  const bathroomElapsedMinutes = openBathroom
    ? Math.max(0, Math.floor((barNow - openBathroom.startTime) / 60000))
    : 0;
  const fuelElapsedMinutes = openFuel
    ? Math.max(0, Math.floor((barNow - openFuel.startTime) / 60000))
    : 0;
  const pickupElapsedMinutes = pickupActive && pickupStartTime
    ? Math.max(0, Math.floor((barNow - pickupStartTime) / 60000))
    : 0;
  const showBathroomNudge = !!openBathroom
    && bathroomElapsedMinutes >= 15
    && bathroomNudgeDismissedFor !== openBathroom.startTime;

  return (
    <div className={`p-4 max-w-2xl mx-auto ${streetBarVisible ? (showBathroomNudge ? 'pb-64' : 'pb-44') : 'pb-20'}`}>
      <div className="mb-6 flex justify-between items-start">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Street</h2>
          <p className="text-sm text-gray-500">
            {viewMode === 'today'
              ? `Today: ${waypoints.length} stops`
              : `${format(new Date(selectedDate), 'MMM d, yyyy')}: ${displayWaypoints.length} stops`}
          </p>
        </div>
      </div>

      {/* Street-time strip (build .88, checklist item 87): one
          slim line under the header while a street session is
          open, PAUSED while off-route work holds the 721, gone
          when no session is open. It costs the list one line;
          the full timer card stays on the Office page (the .80
          lesson: a tall card here buries the stops). */}
      {viewMode === 'today' && streetClock.state !== 'hidden' && (
        <div
          id="street-time-strip"
          className={stripHighlight
            ? 'mb-4 rounded-lg ring-4 ring-amber-400 transition-shadow border border-amber-400 bg-white px-3 py-2 flex items-center justify-between shadow-sm'
            : 'mb-4 rounded-lg border border-gray-200 bg-white px-3 py-2 flex items-center justify-between shadow-sm'}
        >
          <span className="text-sm font-semibold text-gray-700">721 street time</span>
          <span className="font-mono tabular-nums text-base font-bold text-gray-900">
            {streetTimeService.formatDuration(streetClock.totalSeconds)}
            {streetClock.state === 'paused' ? ' • PAUSED' : ''}
          </span>
        </div>
      )}

      {/* The two-tap street screen (build .118, checklist item
          132): on a no-waypoints 3999 day this card replaces the
          stop list. The carrier said no to waypoints under the
          examiner, so the screen is the two taps the day still
          needs — Leave for route (which freezes the morning
          number, like any day's Leave tap) and Return to office
          (the final stop, whose tap hands off to the Office
          screen like any day's). Everything else on this screen
          stands down while the mode is on; if the return tap on
          the Office screen is voided as a mistake, the day flips
          back to waypoints and this card lifts. */}
      {examNoWaypoints && (
        <Card className="mb-4 border-2 border-violet-300 bg-violet-50">
          <p className="text-base font-bold text-gray-900">Examination day: no waypoints</p>
          <p className="text-sm text-gray-700 mt-1">{EXAMINATION_NO_WAYPOINTS_REMINDER}</p>
          {examLeaveAnchor || examReturnAnchor ? (
            <div className="space-y-3 mt-4">
              {examLeaveAnchor && (
                examLeaveAnchor.status === 'completed' ? (
                  <p className="w-full py-4 rounded-xl bg-green-100 border border-green-300 text-green-900 text-xl font-bold text-center">
                    Left at {examLeaveAnchor.delivery_time ? format(new Date(examLeaveAnchor.delivery_time), 'h:mm a') : ''}
                  </p>
                ) : (
                  <button
                    onClick={() => handleMarkCompleted(examLeaveAnchor.id)}
                    className="w-full py-4 rounded-xl bg-blue-600 text-white text-2xl font-bold text-center active:bg-blue-700"
                  >
                    Leave for route
                  </button>
                )
              )}
              {examReturnAnchor && (
                examReturnAnchor.status === 'completed' ? (
                  <p className="w-full py-4 rounded-xl bg-green-100 border border-green-300 text-green-900 text-xl font-bold text-center">
                    Back at {examReturnAnchor.delivery_time ? format(new Date(examReturnAnchor.delivery_time), 'h:mm a') : ''}
                  </p>
                ) : (
                  <button
                    onClick={() => handleMarkCompleted(examReturnAnchor.id)}
                    disabled={!!examLeaveAnchor && examLeaveAnchor.status !== 'completed'}
                    className="w-full py-4 rounded-xl bg-green-600 text-white text-2xl font-bold text-center active:bg-green-700 disabled:opacity-40"
                  >
                    Return to office
                  </button>
                )
              )}
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-sm text-gray-700">
                This route has no Leave / Return stops set up, so there is nothing to tap here.
                Your two taps today are Start Route and Start 744 on the Office screen.
              </p>
              {onOpenToday && (
                <Button className="w-full mt-3" onClick={onOpenToday}>
                  Open the Office screen
                </Button>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Sideways mode control (Dana, Dec 23, 2026): the toggle lives
          on this screen because this is where the carrier is when a
          day goes sideways mid-route. The explainer sits right at the
          control, not buried in help. Since Dec 24, 2026 the explainer
          text collapses behind its header bar once the carrier has
          read it or lived a sideways day (utils/sidewaysExplainer.js);
          the toggle itself always stays visible. */}
      {viewMode === 'today' && currentRouteId && !examNoWaypoints && (
        <Card className={sidewaysOn ? 'mb-4 border-2 border-amber-400 bg-amber-50' : 'mb-4 border-2 border-gray-300'}>
          <button
            type="button"
            onClick={() => setExplainerOpenOverride(!explainerExpanded)}
            aria-expanded={explainerExpanded}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <span className="text-base font-bold text-gray-900">
              Day went sideways? What this does
            </span>
            {explainerExpanded
              ? <ChevronDown className="w-5 h-5 text-gray-500 shrink-0" />
              : <ChevronRight className="w-5 h-5 text-gray-500 shrink-0" />}
          </button>
          {explainerExpanded && (
            <>
              <p className="text-sm text-gray-700 mt-1">
                Some days are not normal days. Half your DPS shows up, or you have to go back to
                the office to pick up packages, or something just happens and you have to run your
                route out of order. Marking those stops would screw up your waypoint averages, so
                flip this on instead.
              </p>
              <p className="text-sm text-gray-700 mt-2">
                While it is on, every waypoint is dimmed out. There is nothing to mark on this
                screen. Your street time still counts. Start Route (721) starts your street clock
                like always, and when you get back to the office, <strong>starting your PM office
                time (744) or hitting End Tour, both on the Office screen, stops your street clock
                and records your street time for the day</strong>. Log breaks and lunch the way
                you always do.
              </p>
              <p className="text-sm text-gray-700 mt-2">
                The day counts like any other day, it just does not teach the app any stop times.
                If the day straightens back out, turn it off and mark your stops like normal.
              </p>
              <button
                type="button"
                onClick={handleExplainerGotIt}
                className="w-full mt-3 py-3 rounded-xl border-2 border-gray-300 bg-white text-gray-800 text-base font-bold text-center active:bg-gray-100"
              >
                Got it
              </button>
            </>
          )}
          <button
            onClick={() => handleSidewaysToggle(!sidewaysOn)}
            className={sidewaysOn
              ? 'w-full mt-3 py-3 rounded-xl border-2 border-amber-500 bg-white text-amber-800 text-base font-bold text-center active:bg-amber-100'
              : 'w-full mt-3 py-3 rounded-xl bg-amber-500 text-white text-base font-bold text-center active:bg-amber-600'}
          >
            {sidewaysOn ? 'Turn sideways mode off' : 'Turn on sideways mode'}
          </button>
          {sidewaysOn && (
            <p className="text-xs text-gray-600 mt-2">
              Today still counts as a sideways day, so its stop times stay out of your
              averages.
            </p>
          )}
        </Card>
      )}

      {/* Out-of-order offer: shown once when a mark breaks the route
          order, never forced, and dismissing it silences it for the
          rest of the day. */}
      {viewMode === 'today' && sidewaysOfferShown && !sidewaysOn && !examNoWaypoints && (
        <Card className="mb-4 border-2 border-amber-400 bg-amber-50">
          <p className="text-base font-bold text-gray-900">This day is running out of order</p>
          <p className="text-sm text-gray-700 mt-1">
            Sideways mode stops the stop marking and just tracks your street time, so a day
            like this cannot teach the app the wrong times. You can turn it back off if the
            day recovers.
          </p>
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => handleSidewaysToggle(true)}
              className="flex-1 py-3 rounded-xl bg-amber-500 text-white text-base font-bold text-center active:bg-amber-600"
            >
              Turn on sideways mode
            </button>
            <button
              onClick={dismissSidewaysOffer}
              className="flex-1 py-3 rounded-xl border border-amber-400 bg-white text-amber-800 text-base font-semibold text-center active:bg-amber-100"
            >
              Not today
            </button>
          </div>
        </Card>
      )}

      {viewMode === 'today' && currentRouteId && !waypointsLoading && !introDismissed && isAnchorsOnly(waypoints) && !examNoWaypoints && (
        <Card className="mb-4 border-2 border-blue-200 bg-blue-50">
          <p className="text-base font-bold text-gray-900 mb-2">What waypoints are</p>
          <p className="text-sm text-gray-700 mb-2">
            A waypoint is a stop you tap as you get to it. Tap Leave Post Office when you
            pull out, then tap each stop along the way. That is how RouteWise tells you
            whether you are ahead or behind your usual day, and when you should finish.
          </p>
          <p className="text-sm text-gray-700 mb-3">
            You do not need a lot of them, and you do not have to set them all up now. Add
            one out here as you run the route with Add Waypoint, or lay them out in
            Settings, My Routes, this route, Waypoints. If you did not case today, street
            time alone is fine: tap Leave, your stops, and Return. Your stops are saved
            for this route and load by themselves next time.
          </p>
          <div className="flex gap-2">
            {onOpenSettings && (
              <Button
                className="flex-1"
                onClick={() => {
                  try { sessionStorage.setItem('rw-open-waypoint-setup', currentRouteId); } catch {}
                  dismissIntro();
                  onOpenSettings();
                }}
              >
                Set up my stops
              </Button>
            )}
            <Button variant="secondary" className="flex-1" onClick={dismissIntro}>
              Got it
            </Button>
          </div>
        </Card>
      )}

      {viewMode === 'today' && anyTimerRunning && !examNoWaypoints && (
        <Card className="mb-4 border-2 border-orange-300 bg-orange-50">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{lunchActive ? '🍽️' : '☕'}</span>
              <div>
                <p className="text-base font-bold text-gray-900">
                  {lunchActive ? 'Lunch' : (breakType?.label || 'Break')} timer running
                </p>
                <p className="text-sm text-gray-600">It marks itself taken when it finishes. No need to check it off too.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold text-orange-700 tabular-nums">
                {formatTimer(lunchActive ? lunchTime : breakTime)}
              </span>
              <button
                onClick={() => { if (lunchActive) { endLunch(); } else { endBreak(); } }}
                className="px-3 py-2.5 rounded-lg border border-orange-400 bg-white text-orange-700 text-sm font-semibold text-center active:bg-orange-100"
              >
                End
              </button>
            </div>
          </div>
          {lunchActive && (
            <div className="mt-2 flex justify-end">
              <button
                onClick={handleVoidLunch}
                className="px-3 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-600 text-sm font-semibold text-center active:bg-gray-100"
              >
                Started by mistake? Void it
              </button>
            </div>
          )}
          {!lunchActive && breakActive && (
            <div className="mt-2 flex justify-end">
              <button
                onClick={handleVoidBreak}
                className="px-3 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-600 text-sm font-semibold text-center active:bg-gray-100"
              >
                Started by mistake? Void it
              </button>
            </div>
          )}
        </Card>
      )}

      {/* Next Stop Card: ONE big card for the next pending stop, right
          under the header/countdown strip. Only in today's
          working view and only while a pending stop exists; historical
          views and the all-done state show no card. The stop list
          below stays as-is and secondary. Take Break / Take Lunch are
          deliberately NOT duplicated here: they stay on this stop's
          card in the list below, so there is exactly one set of timer
          buttons for the stop (the dd6dd68 guards would prevent a
          double record either way, but one visible set is clearer). */}
      {viewMode === 'today' && !sidewaysOn && !examNoWaypoints && nextPendingWaypoint && (
        <Card className="mb-4 border-2 border-green-600 bg-green-50">
          <p className="text-xs font-bold uppercase tracking-wide text-green-700">Next stop</p>
          <h3 className="text-2xl font-bold text-gray-900 mt-1">
            #{nextPendingWaypoint.sequence_number} {nextPendingWaypoint.address}
          </h3>
          {nextStopExpectedTime ? (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-2 leading-tight">
              <Clock className="w-6 h-6 flex-shrink-0 text-gray-700" />
              <span className="text-lg font-semibold text-gray-700">Expected:</span>
              <span className="text-3xl font-bold text-gray-900 tabular-nums">{format(nextStopExpectedTime, 'h:mm a')}</span>
              {shouldApplyLiveOffset(Number(nextPendingWaypoint.sequence_number || 0), scheduleOffset) && (
                <span className="text-base font-semibold text-blue-700">(live)</span>
              )}
            </div>
          ) : nextStopPrediction?.confidence === 'none' && nextStopPrediction?.segmentSource === 'none' ? (
            <p className="text-base font-semibold text-gray-700 mt-2">{notEnoughInfoLine(nextStopPrediction.sampleSize)}</p>
          ) : (
            <p className="text-base font-semibold text-gray-700 mt-2">No expected time yet for this stop</p>
          )}
          {nextStopEndOfTour.earliest && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1.5 leading-tight">
              <Flag className="w-6 h-6 flex-shrink-0 text-blue-800" />
              <span className="text-lg font-semibold text-blue-800">End of Tour:</span>
              <span className="text-2xl font-bold text-blue-900 tabular-nums">{format(nextStopEndOfTour.earliest, 'h:mm a')}</span>
              {nextStopEndOfTour.latest &&
                nextStopEndOfTour.earliest.getTime() !== nextStopEndOfTour.latest.getTime() &&
                nextStopEndOfTour.remainingBreakLunchMinutes > 0 && (
                  <span className="text-2xl font-bold text-blue-900 tabular-nums">
                    – {format(nextStopEndOfTour.latest, 'h:mm a')}
                  </span>
                )}
            </div>
          )}
          {nextPendingWaypoint.notes && (
            <p className="text-sm text-gray-500 mt-2">{nextPendingWaypoint.notes}</p>
          )}
          <button
            onClick={() => handleMarkCompleted(nextPendingWaypoint.id)}
            className="w-full mt-4 py-4 rounded-xl bg-green-600 text-white text-2xl font-bold text-center active:bg-green-700"
          >
            I&apos;m here
          </button>
        </Card>
      )}

      {viewMode === 'today' && !sidewaysOn && !examNoWaypoints && showLiveHelp && !firstDeliveryDone && (
        <Card className="mb-4 border border-blue-200 bg-blue-50">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-blue-700 mt-0.5" />
              <div className="text-sm text-blue-900">
                <div className="font-semibold">About “(live)” expected times</div>
                <div className="text-blue-800">
                  Waypoint #0 (Leave Post Office) sets your start time. The schedule won’t start adjusting until you complete your first real stop (#1).
                </div>
              </div>
            </div>
            <button
              onClick={() => setShowLiveHelp(false)}
              className="text-blue-800 hover:text-blue-900 text-sm font-semibold"
            >
              Hide
            </button>
          </div>
        </Card>
      )}

      {viewMode === 'today' && !sidewaysOn && !examNoWaypoints && paceComparison && (
        <Card className="mb-4 bg-gradient-to-br from-emerald-50 to-green-50 border-2 border-emerald-200">
          <div className="flex items-center justify-between gap-3">
            <div className="flex-1">
              <p className="text-xs text-gray-600">
                Pace vs your last {paceComparison.sampleSize} clean {paceComparison.dayType} day(s)
              </p>
              <p className="text-lg font-bold text-gray-900">
                {paceComparison.delta < 0 ? 'Ahead' : 'Behind'} {formatMinutesAsTime(Math.abs(paceComparison.delta))}
              </p>
              <p className="text-xs text-gray-600 mt-1">
                Stop #{paceComparison.sequence}: {formatMinutesAsTime(paceComparison.elapsed)} now • avg {formatMinutesAsTime(paceComparison.avgElapsed)}
              </p>
            </div>
            <div className={`text-2xl font-bold ${paceComparison.delta < 0 ? 'text-green-600' : 'text-red-600'}`}>
              {paceComparison.delta < 0 ? '⬇️' : '⬆️'}
            </div>
          </div>
        </Card>
      )}

      {viewMode === 'today' && showRelearnNotice && (
        <Card className="mb-4">
          <p className="text-sm text-gray-700">{PAUSE_RELEARN_NOTICE_TEXT}</p>
          <Button variant="secondary" onClick={() => setShowRelearnNotice(false)} className="w-full mt-3">
            Got it
          </Button>
        </Card>
      )}

      {viewMode === 'today' && !sidewaysOn && !examNoWaypoints && (waypointInfo?.lines?.length > 0 || anchorNote || paidCrossingLines.length > 0) && (
        <Card className="mb-4">
          {paidCrossingLines.length > 0 && (
            <div className="mb-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Paid hours on this projection</p>
              {paidCrossingLines.map((line, i) => (
                <p key={i} className={i === 0 ? 'text-base font-semibold text-gray-900 mt-1' : 'text-sm text-gray-700 mt-1'}>{line}</p>
              ))}
            </div>
          )}
          {anchorNote && <p className="text-sm text-gray-700 mt-1">{anchorNote}</p>}
          {(waypointInfo?.lines || []).map((line, i) => (
            <p key={i} className="text-sm text-gray-700 mt-1">{line}</p>
          ))}
        </Card>
      )}

      {viewMode === 'today' && !sidewaysOn && !examNoWaypoints && endOfTourPrediction && (
        <EndOfTourPredictionCard
          prediction={endOfTourPrediction}
          routeStartTime={departureTimeStr || routeConfig?.startTime || '07:30'}
          routeConfig={routeConfig}
        />
      )}

      <Card className="mb-4">
        <DatePicker
          selectedDate={selectedDate}
          onChange={handleDateChange}
          label="View Waypoints from Date"
        />

        {viewMode === 'historical' && dataVerification && (
          <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className="text-sm text-blue-800 font-medium">Historical Data Found</p>
                <p className="text-xs text-blue-700 mt-1">
                  {dataVerification.waypointCount} waypoint(s) from this date
                  {dataVerification.hasHistory && ' • Route history saved'}
                  {dataVerification.hasTimingData && ' • Timing data available'}
                </p>
              </div>
            </div>
            {displayWaypoints.length > 0 && (
              <Button
                onClick={handleCopyToToday}
                variant="secondary"
                className="w-full mt-3 flex items-center justify-center gap-2"
              >
                <Copy className="w-4 h-4" />
                Copy These Waypoints to Today
              </Button>
            )}
          </div>
        )}

        {viewMode === 'historical' && displayWaypoints.length === 0 && !isLoading && (
          <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <p className="text-sm text-amber-800 font-medium">No Waypoints Found</p>
            <p className="text-xs text-amber-700 mt-1">
              There are no waypoints saved for {format(new Date(selectedDate), 'MMMM d, yyyy')}
            </p>
          </div>
        )}
      </Card>

      {showStopList && (
      <Card className="mb-4">
        {!currentRouteId && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <p className="text-sm text-amber-800 mb-1 font-medium">No route configured</p>
            <p className="text-xs text-amber-700">
              Go to Settings to create your first route and start tracking waypoints
            </p>
          </div>
        )}

        {(
          <>
            {viewMode === 'today' && (
              <>
                <Button
                  onClick={() => {
                    setEditingWaypoint(null);
                    setIsModalOpen(true);
                  }}
                  className="mb-3 flex items-center justify-center gap-2 px-4 py-2 text-sm"
                  disabled={!currentRouteId}
                >
                  <Plus className="w-4 h-4" />
                  Add Waypoint
                </Button>

                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      if (!currentRouteId) return;

                      const completed = (waypoints || [])
                        .filter((w) => w?.status === 'completed')
                        .sort((a, b) => Number(b.sequence_number || 0) - Number(a.sequence_number || 0));

                      const lastCompletedSeq = completed.length ? Number(completed[0].sequence_number || 0) : null;
                      const defaultSeq = lastCompletedSeq != null ? lastCompletedSeq : 1;

                      const raw = prompt(
                        'Gave away the rest of your route?\n\nEnter the last waypoint number you personally delivered (example: 12).\n\nWe will mark everything after that as Skipped (assistance).',
                        String(defaultSeq)
                      );
                      if (raw == null) return;
                      const cutoff = Number(raw);
                      if (!Number.isFinite(cutoff)) {
                        alert('Please enter a valid waypoint number.');
                        return;
                      }

                      if (!confirm(`Mark all waypoints after #${cutoff} as Skipped (assistance)?`)) return;

                      const toSkip = (waypoints || []).filter((w) => {
                        const seq = Number(w.sequence_number || 0);
                        if (!Number.isFinite(seq)) return false;
                        if (seq <= cutoff) return false;
                        if (w.status === 'completed') return false;
                        return true;
                      });

                      await Promise.all(
                        toSkip.map((w) =>
                          updateWaypoint(w.id, {
                            status: 'skipped',
                            notes: w.notes ? `${w.notes} | Skipped (assistance)` : 'Skipped (assistance)',
                          })
                        )
                      );

                      // Reload to ensure UI reflects saved status
                      await loadWaypoints();
                    } catch (e) {
                      console.error('Failed to skip remaining waypoints:', e);
                      alert('Could not mark remaining waypoints as skipped.');
                    }
                  }}
                  className="w-full mb-3 flex items-center justify-center gap-2"
                  disabled={!currentRouteId || (waypoints || []).length === 0}
                >
                  Gave away rest of route (skip remaining)
                </Button>
              </>
            )}

          </>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
          <input
            type="text"
            placeholder="Search address..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
        </div>

      </Card>
      )}

      {showStopList && (
      <div className="flex gap-2 mb-4 overflow-x-auto">
        {filters.map((filter) => (
          <button
            key={filter.id}
            onClick={() => setActiveFilter(filter.id)}
            className={`px-4 py-2 rounded-lg whitespace-nowrap font-medium transition-colors ${
              activeFilter === filter.id
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>
      )}

      {viewMode === 'today' && showStopList && waypoints.length > 0 && (!history || history.length === 0) && (
        <Card className="mb-4 bg-blue-50 border-blue-200">
          <div className="flex items-start gap-2">
            <Clock className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-blue-900">Building Prediction Data</p>
              <p className="text-xs text-blue-700 mt-1">
                Complete your route today to start seeing delivery time predictions tomorrow.
                The system learns from your delivery patterns to provide accurate estimates.
              </p>
            </div>
          </div>
        </Card>
      )}

      {viewMode === 'today' && showStopList && expectedRolloverSummary.didAdjust && (
        <Card className="mb-4 bg-amber-50 border-amber-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-medium text-amber-900">Expected times were auto-corrected</p>
              <p className="text-xs text-amber-800 mt-1">
                Some expected times looked like they were from yesterday, so RouteWise rolled them forward by +24h.
              </p>
              <div className="mt-3">
                <Button
                  variant="secondary"
                  className="w-full bg-white/60 border-amber-300 text-amber-900 hover:bg-white"
                  onClick={() => setExpectedTimeSanityEnabled(false)}
                >
                  Reset to route default
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {!showStopList ? null : isLoading ? (
        <Card>
          <div className="text-center py-8">
            <p className="text-gray-600">Loading waypoints...</p>
          </div>
        </Card>
      ) : filteredWaypoints.length === 0 ? (
        <Card>
          <div className="text-center py-8">
            <MapPin className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-gray-600 mb-1">
              {displayWaypoints.length === 0
                ? 'No waypoints yet'
                : viewMode === 'today' && activeFilter === 'pending' && !searchQuery
                  ? 'All stops done'
                  : 'No waypoints match your filters'}
            </p>
            <p className="text-sm text-gray-500">
              {displayWaypoints.length === 0
                ? 'Add a stop as you run it, or set stops up in Settings, My Routes, Waypoints'
                : viewMode === 'today' && activeFilter === 'pending' && !searchQuery
                  ? 'Nothing pending. Tap Done or All above to see finished stops, or to undo one.'
                  : 'Try adjusting your search or filters'}
            </p>
          </div>
        </Card>
      ) : (
        <>
          <div className="space-y-3 mb-4">
            {filteredWaypoints.map((waypoint) => {
              const prediction = waypointPredictions.find(p => p.id === waypoint.id);
              const hasActualTime = waypoint.delivery_time && waypoint.status === 'completed';
              const hasPrediction = prediction &&
                                     prediction.predictedTime &&
                                     prediction.predictedTime !== null &&
                                     prediction.confidence !== 'none';

              if (waypoint.status !== 'completed') {
              }

              // Ahead/Behind predicted finish is shown ONLY in the top pace card (not per-waypoint)
              const showFinishDrift = false;
              const finishDriftMinutes = 0;

              // Sideways: waiting route stops are paused, not markable.
              const sidewaysPaused = sidewaysOn && viewMode === 'today'
                && waypoint.status !== 'completed' && !isSidewaysAnchor(waypoint);

              // rw-next-stop-card goes on the current/next stop's card only:
              // Sunlight Mode scales that card up (see src/index.css).
              return (
                <Card key={waypoint.id} className={`${waypoint.status === 'completed' ? 'bg-blue-200 border-2 border-blue-400' : ''}${waypoint.id === nextPendingWaypointId ? ' rw-next-stop-card' : ''}${sidewaysPaused ? ' opacity-60' : ''}`}>
                  <div className="flex items-start justify-between gap-3 cursor-pointer" onClick={() => handleToggleWaypoint(waypoint)} title={viewMode === 'today' ? (waypoint.status === 'completed' ? 'Tap to mark not completed' : 'Tap to mark completed') : undefined}>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        {waypoint.status === 'completed' ? (
                          <Check className="w-5 h-5 text-green-600 flex-shrink-0" />
                        ) : (
                          <span className="w-5 h-5 flex-shrink-0 flex items-center justify-center">
                            <span className="w-3 h-3 rounded-full border-2 border-gray-300"></span>
                          </span>
                        )}
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-gray-500">#{waypoint.sequence_number}</span>
                            <h3 className="font-semibold text-gray-900">{waypoint.address}</h3>
                          </div>

                          <div className="flex items-center gap-2 mt-1">
                            <p className="text-sm text-gray-500">
                              {(() => {
                                if (!waypoint.delivery_time) return 'Not delivered';
                                try {
                                  const deliveryTime = new Date(waypoint.delivery_time);
                                  if (isNaN(deliveryTime.getTime())) return 'Not delivered';
                                  const label = format(deliveryTime, 'h:mm a');
                                  const isEstimated = typeof waypoint.notes === 'string' && waypoint.notes.includes('Estimated (Forgot:');
                                  return isEstimated ? `${label} (Estimated)` : label;
                                } catch (e) {
                                  return 'Not delivered';
                                }
                              })()}
                            </p>

                            {showFinishDrift && (
                              <span className={`flex items-center gap-1 text-xs font-medium ${
                                finishDriftMinutes < -5 ? 'text-blue-600' : finishDriftMinutes > 5 ? 'text-amber-600' : 'text-gray-600'
                              }`}>
                                {finishDriftMinutes < -5 && <TrendingUp className="w-3 h-3" />}
                                {finishDriftMinutes > 5 && <TrendingDown className="w-3 h-3" />}
                                {Math.abs(finishDriftMinutes)}m {finishDriftMinutes < 0 ? 'ahead of predicted finish' : 'behind predicted finish'}
                              </span>
                            )}
                          </div>

                          {hasPrediction && !hasActualTime && (() => {
                            try {
                              const predTime = new Date(prediction.predictedTime);
                              if (isNaN(predTime.getTime())) return null;

                              const seqNum = Number(waypoint.sequence_number || 0);
                              const liveTime = applyLiveOffsetToPredictedTime(predTime, seqNum, scheduleOffset);

                              const finalTime = (() => {
                                if (!expectedTimeSanityEnabled) return liveTime;
                                const res = applyExpectedTimeRolloverSanity(liveTime, new Date(), { maxPastMinutes: 60, maxDays: 2 });
                                return res?.time instanceof Date ? res.time : liveTime;
                              })();

                              return (
                                <>
                                  {/* Big, high-contrast times (Dana, Dec 19, 2026): these
                                      two lines get read at a glance in the van, so the
                                      times run larger than the address, not smaller. */}
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-2 leading-tight">
                                    <Clock className="w-5 h-5 flex-shrink-0 text-gray-700" />
                                    <span className="text-base font-semibold text-gray-700">Expected:</span>
                                    <span className="text-xl font-bold text-gray-900 tabular-nums">{format(finalTime, 'h:mm a')}</span>
                                    {shouldApplyLiveOffset(seqNum, scheduleOffset) && (
                                      <span className="text-sm font-semibold text-blue-700">(live)</span>
                                    )}
                                  </div>
                                  {waypoint.id === nextPendingWaypointId && nextStopEndOfTour.earliest && (
                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1.5 leading-tight">
                                      <Flag className="w-5 h-5 flex-shrink-0 text-blue-800" />
                                      <span className="text-base font-semibold text-blue-800">End of Tour:</span>
                                      <span className="text-xl font-bold text-blue-900 tabular-nums">{format(nextStopEndOfTour.earliest, 'h:mm a')}</span>
                                      {nextStopEndOfTour.latest &&
                                        nextStopEndOfTour.earliest.getTime() !== nextStopEndOfTour.latest.getTime() &&
                                        nextStopEndOfTour.remainingBreakLunchMinutes > 0 && (
                                          <span className="text-xl font-bold text-blue-900 tabular-nums">
                                            – {format(nextStopEndOfTour.latest, 'h:mm a')}
                                          </span>
                                        )}
                                    </div>
                                  )}
                                </>
                              );
                            } catch (e) {
                              return null;
                            }
                          })()}

                          {/* No history for this stop's segment: no time is
                              shown at all (Dana's rule, Dec 23/26, 2026);
                              the stop says what it needs instead. Stops
                              past a gap keep their own segment's source,
                              so they stay silent here, not mislabeled. */}
                          {!hasPrediction && !hasActualTime && waypoint.status !== 'completed' &&
                            prediction?.confidence === 'none' && prediction?.segmentSource === 'none' && (
                            <p className="text-sm font-semibold text-gray-600 mt-2">
                              {notEnoughInfoLine(prediction.sampleSize)}
                            </p>
                          )}

                          {waypoint.notes && (
                            <p className="text-sm text-gray-400 mt-1">{waypoint.notes}</p>
                          )}
                          {sidewaysPaused && (
                            <p className="text-sm font-semibold text-amber-700 mt-1">
                              Paused while sideways. Only Leave and Return get marked today.
                            </p>
                          )}
                          {viewMode === 'today' && waypoint.status === 'completed' && (
                            <p className="text-base font-bold text-blue-900 mt-2">
                              {undoBusyId === waypoint.id ? 'Undoing…' : 'Tap this stop again to undo'}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                    {viewMode === 'today' && (
                      <div className="flex flex-col gap-2 min-w-[92px]" onClick={(e) => e.stopPropagation()}>
                        {waypoint.status !== 'completed' && !sidewaysPaused && (
                          <button
                            onClick={() => handleForgotWaypoint(waypoint, prediction)}
                            className="px-3 py-2.5 rounded-lg border border-purple-300 bg-purple-50 text-purple-700 text-sm font-semibold text-center active:bg-purple-100"
                          >
                            Forgot?
                          </button>
                        )}
                        <button
                          onClick={() => handleEditWaypoint(waypoint)}
                          className={waypoint.status === 'completed' ? 'px-3 py-2.5 rounded-lg border-2 border-blue-700 bg-white text-blue-800 text-sm font-semibold text-center active:bg-blue-100' : 'px-3 py-2.5 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 text-sm font-semibold text-center active:bg-blue-100'}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteWaypoint(waypoint.id)}
                          className={waypoint.status === 'completed' ? 'px-3 py-2.5 rounded-lg border-2 border-red-500 bg-white text-red-700 text-sm font-semibold text-center active:bg-red-100' : 'px-3 py-2.5 rounded-lg border border-red-300 bg-red-50 text-red-700 text-sm font-semibold text-center active:bg-red-100'}
                        >
                          Delete
                        </button>
                        {/* Take Break / Take Lunch right here on the current
                            stop's card (Dana, Dec 22, 2026), same buttons and
                            styling as Forgot/Edit/Delete. Starting one runs
                            the timer; the countdown strip at the top of this
                            screen shows it, and finishing marks it taken once. */}
                        {waypoint.id === nextPendingWaypointId && !anyTimerRunning && (
                          <>
                            <button
                              onClick={() => startBreak({ id: 'break', label: 'Break', icon: '☕', countDown: true, duration: 10 * 60 })}
                              disabled={bothBreaksTaken}
                              className={bothBreaksTaken
                                ? 'px-3 py-2.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-400 text-sm font-semibold text-center'
                                : 'px-3 py-2.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 text-sm font-semibold text-center active:bg-indigo-100'}
                            >
                              {bothBreaksTaken ? 'Breaks ✓' : 'Take Break'}
                            </button>
                            <button
                              onClick={() => startLunch()}
                              disabled={lunchTaken}
                              className={lunchTaken
                                ? 'px-3 py-2.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-400 text-sm font-semibold text-center'
                                : 'px-3 py-2.5 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 text-sm font-semibold text-center active:bg-blue-100'}
                            >
                              {lunchTaken ? 'Lunch ✓' : 'Take Lunch'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="flex gap-3">
            <Button
              variant="secondary"
              onClick={handleExport}
              className="flex-1 flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Export
            </Button>
            {viewMode === 'today' && (
              <Button
                variant="secondary"
                onClick={handleClearAll}
                className="flex-1 flex items-center justify-center gap-2 text-red-600 hover:text-red-700"
              >
                <Trash2 className="w-4 h-4" />
                Clear All
              </Button>
            )}
          </div>
        </>
      )}

      {/* One-thumb street bar, rebuilt to Dana's spec (board meeting
          Dec 23, 2026): four controls, fixed at the bottom of today's
          working view, stacked directly above the app's BottomNav
          (fixed bottom-0, h-16, so this bar sits at bottom-16). Hidden
          in historical views. The old Parcels jump button is gone.
          - Start Break: the same breakStore startBreak call (same
            argument object) as the Take Break button on the next stop's
            card; while the break timer runs, this slot IS the visible
            10-minute countdown. Once both breaks are taken it disables
            like that button. The countdown strip at the top of this
            screen still carries the End button.
          - Start Lunch: startLunch, same pattern, 30-minute countdown
            in this slot while lunch runs.
          Only one break/lunch timer can start at a time: while one
          runs, the other start disables.
          - Bathroom Break: a start/end toggle on the comfort-stop
            machinery (see openBathroom above). Past 15 minutes open, a
            banner over the bar asks "Did you forget to end bathroom
            break?" with an End it now button.
          - Fuel: the same comfort-stop toggle as Bathroom (see
            openFuel above), in the slot Stop done held until Dec 24,
            2026. Dana's call: Stop done only repeated the Next Stop
            Card's I'm here button and the tap on a stop's list card
            (all three call handleMarkCompleted), while fueling had no
            home at all and silently inflated the segment it fell in.
            No forgotten-fuel nudge in v1.
          - Pickup (build .71): the package pickup timer's own
            toggle (see the pickup selectors above), a fifth slot
            added beside Fuel. Not a comfort stop: its minutes are
            street work and never pause the accumulator; its event
            and PKUP row take the time out of the segment instead.
            No forgotten-pickup nudge in v1. In sideways mode the Leave
            Office / Return to PO anchors are marked from their list
            cards now; handleMarkCompleted still gates marking to
            those two while the mode is on. */}
      {streetBarVisible && (
        <div className="fixed bottom-16 left-0 right-0 z-30 bg-white border-t-2 border-gray-300 shadow-[0_-2px_8px_rgba(0,0,0,0.10)]">
          {showBathroomNudge && (
            <div className="max-w-2xl mx-auto px-3 pt-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2">
                <p className="text-sm font-bold text-amber-800">
                  Did you forget to end bathroom break? ({bathroomElapsedMinutes}m)
                </p>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => endComfortStop(openBathroomIndex)}
                    className="px-3 py-2 rounded-lg bg-amber-500 text-white text-sm font-bold text-center active:bg-amber-600"
                  >
                    End it now
                  </button>
                  <button
                    onClick={() => setBathroomNudgeDismissedFor(openBathroom.startTime)}
                    className="px-3 py-2 rounded-lg border border-amber-400 bg-white text-amber-700 text-sm font-semibold text-center active:bg-amber-100"
                  >
                    Still on it
                  </button>
                </div>
              </div>
            </div>
          )}
          <div className="flex gap-2 max-w-2xl mx-auto px-3 py-2">
            {breakActive ? (
              <button
                disabled
                className="flex-1 px-1 py-3.5 rounded-lg border border-orange-300 bg-orange-50 text-orange-700 text-sm font-bold text-center tabular-nums"
              >
                {breakType?.icon || '☕'} {formatTimer(breakTime)}
              </button>
            ) : (
              <button
                onClick={() => startBreak({ id: 'break', label: 'Break', icon: '☕', countDown: true, duration: 10 * 60 })}
                disabled={bothBreaksTaken || lunchActive}
                className={(bothBreaksTaken || lunchActive)
                  ? 'flex-1 px-1 py-3.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-400 text-sm font-bold text-center'
                  : 'flex-1 px-1 py-3.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 text-sm font-bold text-center active:bg-indigo-100'}
              >
                {bothBreaksTaken ? 'Breaks ✓' : '☕ Break'}
              </button>
            )}
            {lunchActive ? (
              <button
                disabled
                className="flex-1 px-1 py-3.5 rounded-lg border border-orange-300 bg-orange-50 text-orange-700 text-sm font-bold text-center tabular-nums"
              >
                🍽️ {formatTimer(lunchTime)}
              </button>
            ) : (
              <button
                onClick={() => startLunch()}
                disabled={lunchTaken || breakActive}
                className={(lunchTaken || breakActive)
                  ? 'flex-1 px-1 py-3.5 rounded-lg border border-gray-200 bg-gray-50 text-gray-400 text-sm font-bold text-center'
                  : 'flex-1 px-1 py-3.5 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 text-sm font-bold text-center active:bg-blue-100'}
              >
                {lunchTaken ? 'Lunch ✓' : '🍽️ Lunch'}
              </button>
            )}
            {openBathroom ? (
              <button
                onClick={() => endComfortStop(openBathroomIndex)}
                className="flex-1 px-1 py-3.5 rounded-lg bg-amber-500 text-white text-sm font-bold text-center active:bg-amber-600 tabular-nums"
              >
                🚽 End Bathroom ({bathroomElapsedMinutes}m)
              </button>
            ) : (
              <button
                onClick={() => logComfortStop('bathroom')}
                className="flex-1 px-1 py-3.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-700 text-sm font-bold text-center active:bg-amber-100"
              >
                🚽 Bathroom
              </button>
            )}
            {/* Fuel: a comfort-stop toggle like Bathroom, in the
                slot Stop done held until Dec 24, 2026 (see the bar
                comment above and openFuel). */}
            {openFuel ? (
              <button
                onClick={() => endComfortStop(openFuelIndex)}
                className="flex-1 px-1 py-3.5 rounded-lg bg-teal-600 text-white text-sm font-bold text-center active:bg-teal-700 tabular-nums"
              >
                ⛽ End Fuel ({fuelElapsedMinutes}m)
              </button>
            ) : (
              <button
                onClick={() => logComfortStop('fuel')}
                className="flex-1 px-1 py-3.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-700 text-sm font-bold text-center active:bg-teal-100"
              >
                ⛽ Fuel
              </button>
            )}
            {/* Package Pickup (build .71): a big pickup's own
                timer, one tap on and one tap off. While it runs,
                the waypoint timer is paused for that stretch and
                the street timer keeps counting; the ended pickup
                lands in Today's Breaks and the day's record with
                its minutes and the stop's name. No forgotten-pickup
                nudge in v1, deliberately, same as Fuel. */}
            {pickupActive ? (
              <button
                onClick={() => endPickup()}
                className="flex-1 px-1 py-3.5 rounded-lg bg-orange-600 text-white text-sm font-bold text-center active:bg-orange-700 tabular-nums"
              >
                📦 End Pickup ({pickupElapsedMinutes}m)
              </button>
            ) : (
              <button
                onClick={() => startPickup()}
                className="flex-1 px-1 py-3.5 rounded-lg border border-orange-300 bg-orange-50 text-orange-700 text-sm font-bold text-center active:bg-orange-100"
              >
                📦 Pickup
              </button>
            )}
          </div>
        </div>
      )}

      <AddWaypointModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingWaypoint(null);
        }}
        onSave={editingWaypoint ? handleUpdateWaypoint : handleAddWaypoint}
        editWaypoint={editingWaypoint}
        defaultSequenceNumber={(() => {
          // Suggest the next available sequence number between anchors.
          // Anchors use 0, 1, 98, 99. We default to 2 (or next free).
          try {
            const used = new Set((waypoints || []).map((w) => Number(w.sequence_number)));
            for (let i = 2; i <= 97; i++) {
              if (!used.has(i)) return i;
            }
            // If we somehow filled 2..97, just return 97.
            return 97;
          } catch {
            return 2;
          }
        })()}
      />

      {showForgotModal && forgotWaypoint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-gray-900">Forgot waypoint?</h3>
              <button
                className="text-gray-500 hover:text-gray-700"
                onClick={() => !forgotBusy && setShowForgotModal(false)}
              >
                ✕
              </button>
            </div>

            <p className="text-sm text-gray-700 mb-3">
              <span className="font-semibold">#{forgotWaypoint.sequence_number}</span> {forgotWaypoint.address}
            </p>

            <div className="space-y-3">
              <div className="p-3 bg-gray-50 rounded-lg">
                <p className="text-xs text-gray-600 mb-2">Option 1</p>
                <Button
                  onClick={applyForgotExpected}
                  className="w-full"
                  disabled={forgotBusy || !forgotPrediction?.predictedTime}
                >
                  Use expected time
                </Button>
                <p className="text-xs text-gray-500 mt-2">
                  {forgotPrediction?.predictedTime
                    ? `Expected: ${format(new Date(forgotPrediction.predictedTime), 'h:mm a')}`
                    : 'Expected time not available yet.'}
                </p>
              </div>

              <div className="p-3 bg-gray-50 rounded-lg">
                <p className="text-xs text-gray-600 mb-2">Option 2</p>
                <label className="text-sm font-medium text-gray-700">Enter time</label>
                <input
                  type="text"
                  value={forgotManualTime}
                  onChange={(e) => setForgotManualTime(e.target.value)}
                  placeholder="9:07 AM or 09:07"
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  disabled={forgotBusy}
                />
                <div className="mt-2">
                  <Button
                    variant="secondary"
                    onClick={applyForgotManual}
                    className="w-full"
                    disabled={forgotBusy}
                  >
                    Save manual time
                  </Button>
                </div>
              </div>

              <Button
                variant="secondary"
                onClick={() => setShowForgotModal(false)}
                className="w-full"
                disabled={forgotBusy}
              >
                Cancel
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
