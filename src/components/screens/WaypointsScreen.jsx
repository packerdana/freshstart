import { useState, useEffect, useMemo } from 'react';
import { Search, Plus, Download, Trash2, MapPin, Check, Clock, TrendingUp, TrendingDown, Save, RefreshCw, Calendar, Copy, AlertCircle, Wrench, Flag } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import useRouteStore from '../../stores/routeStore';
import { parseLocalDate, formatMinutesAsTime, getLocalDateString } from '../../utils/time';
import { isValidPredictedMinutes, applyLiveOffsetToPredictedTime, shouldApplyLiveOffset, applyExpectedTimeRolloverSanity } from '../../utils/liveExpected';
import { computeEndOfTourTimes } from '../../utils/endOfTour';

function hhmmFromDate(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}
import AddWaypointModal from '../shared/AddWaypointModal';
import VoiceWaypointButton from '../shared/VoiceWaypointButton';
import DatePicker from '../shared/DatePicker';
import WaypointDebugModal from '../shared/WaypointDebugModal';
import EndOfTourPredictionCard from '../shared/EndOfTourPredictionCard';
import { exportWaypointsToJSON, markWaypointCompleted, markWaypointPending, getWaypointsForRoute, removeDuplicateWaypoints, createQuickSetupWaypoints } from '../../services/waypointsService';
import useBreakStore from '../../stores/breakStore';
import { predictWaypointTimesDetailed } from '../../services/waypointPredictionService';
import { calculateFullDayPrediction } from '../../services/predictionService';
import { paidHourCrossings, describePaidCrossings, typicalPmOfficeMinutes } from '../../utils/paidCrossings';
import { fetchPaceBaselineForDate } from '../../services/waypointHistoryService';
import { copyWaypointsToToday, verifyHistoricalDataExists } from '../../services/waypointRecoveryService';
import { format } from 'date-fns';

export default function WaypointsScreen() {
  const [searchQuery, setSearchQuery] = useState('');
  const [showLiveHelp, setShowLiveHelp] = useState(true);
  const [activeFilter, setActiveFilter] = useState('all');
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
  const [isDebugModalOpen, setIsDebugModalOpen] = useState(false);
  const [waypointPredictions, setWaypointPredictions] = useState([]);
  const [waypointInfo, setWaypointInfo] = useState(null);
  const [anchorNote, setAnchorNote] = useState(null);
  const [paceBaseline, setPaceBaseline] = useState(null);
  const [paceComparison, setPaceComparison] = useState(null);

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
    hasTemplates,
    loadWaypoints,
    addWaypoint,
    updateWaypoint,
    deleteWaypoint,
    clearAllWaypoints,
    saveAsTemplate,
    loadFromTemplate,
    loadTemplates,
  } = useRouteStore();

  const routeConfig = getCurrentRouteConfig();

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
  const scheduleOffset = useMemo(() => {
    try {
      if (!waypoints?.length || !waypointPredictions?.length) return { minutes: 0, fromSeq: null };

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
  }, [waypoints, waypointPredictions, departureTimeStr, routeConfig, breakEvents, waypointPausedSeconds]);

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

      // Find Return to Post Office waypoint (seq 99, must include "return")
      const returnToPostOffice = waypointPredictions.find(p => {
        const seqNum = Number(p.sequence_number || 0);
        const name = (p.address || p.name || '').toLowerCase();
        // Be specific: must be seq 99 OR contain "return to" to avoid matching "Leave Post Office"
        return seqNum === 99 || (name.includes('return') && name.includes('post office'));
      });

      if (!returnToPostOffice || !returnToPostOffice.predictedTime) {
        console.log('[EndOfTour] No Return to Post Office waypoint found');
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

      console.log(
        '[EndOfTour] Return to Post Office @ ' +
        baseEndOfTourTime.toLocaleTimeString() +
        ' (live: ' + liveEndOfTourTime.toLocaleTimeString() + ')'
      );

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
        breakEvents
      ),
    [endOfTourPrediction, departureTimeStr, routeConfig, breakEvents]
  );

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

  useEffect(() => {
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
        casedBoxholder: todayInputs.casedBoxholder || false,
        casedBoxholderType: todayInputs.casedBoxholderType || '',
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
              }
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
      setAnchorNote(note);

      try {
        const pauseMinutes = Math.round((waypointPausedSeconds || 0) / 60);
        const { predictions, info } = await predictWaypointTimesDetailed(
          waypoints, startTimeForSchedule, currentRouteId, pauseMinutes, null,
          { todayMail, history: history || [], breakEvents }
        );
        setWaypointPredictions(predictions);
        setWaypointInfo(info);
      } catch (error) {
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
    if (currentRouteId) {
      loadWaypoints();
      loadTemplates();
    }
  }, [currentRouteId, loadWaypoints, loadTemplates]);

  const handleAddWaypoint = async (waypointData) => {
    try {
      await addWaypoint(waypointData);
    } catch (error) {
      console.error('Failed to add waypoint:', error);
    }
  };

  const handleEditWaypoint = (waypoint) => {
    setEditingWaypoint(waypoint);
    setIsModalOpen(true);
  };

  const handleUpdateWaypoint = async (waypointData) => {
    try {
      await updateWaypoint(editingWaypoint.id, waypointData);
      setEditingWaypoint(null);
    } catch (error) {
      console.error('Failed to update waypoint:', error);
    }
  };

  const handleDeleteWaypoint = async (waypointId) => {
    if (confirm('Are you sure you want to delete this waypoint?')) {
      try {
        await deleteWaypoint(waypointId);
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
      const tag = 'Estimated (Forgot: expected)';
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
      const tag = 'Estimated (Forgot: manual)';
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

  const handleSaveAsTemplate = async () => {
    if (waypoints.length === 0) {
      alert('Add some waypoints first before saving as a template');
      return;
    }

    if (confirm(`Save these ${waypoints.length} waypoints as your route template? This will replace any existing template.`)) {
      try {
        await saveAsTemplate();
        alert('Template saved! Your waypoints will auto-populate each day.');
      } catch (error) {
        console.error('Failed to save template:', error);
        alert('Failed to save template. Please try again.');
      }
    }
  };

  const handleLoadFromTemplate = async () => {
    if (!hasTemplates) {
      alert('No template found. Create waypoints and save them as a template first.');
      return;
    }

    if (waypoints.length > 0) {
      if (!confirm('This will replace your current waypoints. Continue?')) {
        return;
      }
      await clearAllWaypoints();
    }

    try {
      await loadFromTemplate();
      alert('Waypoints loaded from template!');
    } catch (error) {
      console.error('Failed to load from template:', error);
      alert('Failed to load waypoints from template. Please try again.');
    }
  };

  const handleQuickSetupWaypoints = async () => {
    if (!currentRouteId) return;

    const msg = waypoints.length === 0
      ? 'Create 4 quick setup waypoints (Leave Post Office, 1st Stop, Last Stop, Return to Post Office)?'
      : 'Add missing quick-setup anchors (won\'t delete your existing waypoints)?';

    if (!confirm(msg)) return;

    try {
      const result = await createQuickSetupWaypoints(currentRouteId, null, waypoints);
      await loadWaypoints();
      alert(result.created > 0
        ? `Added ${result.created} quick-setup waypoint(s).`
        : 'Quick setup already exists.');
    } catch (error) {
      console.error('Failed to quick-setup waypoints:', error);
      alert('Failed to create quick setup waypoints. Please try again.');
    }
  };

  const handleRemoveDuplicates = async () => {
    if (!currentRouteId) return;

    if (confirm('Remove duplicate waypoints? This will keep only the first occurrence of each sequence number.')) {
      try {
        const result = await removeDuplicateWaypoints(currentRouteId);
        await loadWaypoints();
        alert(`Removed ${result.removed} duplicates. ${result.remaining} waypoints remaining.`);
      } catch (error) {
        console.error('Failed to remove duplicates:', error);
        alert('Failed to remove duplicates. Please try again.');
      }
    }
  };

  const handleMarkCompleted = async (waypointId) => {
    try {
      const updated = await markWaypointCompleted(waypointId);

      await updateWaypoint(waypointId, {
        status: updated.status,
        delivery_time: updated.delivery_time,
      });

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

      await loadWaypoints();
    } catch (error) {
      console.error('Failed to mark waypoint completed:', error);
    }
  };

  const handleMarkPending = async (waypointId) => {
    try {
      const updated = await markWaypointPending(waypointId);
      await updateWaypoint(waypointId, {
        status: updated.status,
        delivery_time: updated.delivery_time
      });
      await loadWaypoints();
    } catch (error) {
      console.error('Failed to mark waypoint pending:', error);
    }
  };

  // TEST UX: tapping the main waypoint row toggles completion. (The old
  // Complete/Uncomplete button was removed; the row tap is the only toggle.)
  const handleToggleWaypoint = (waypoint) => {
    if (viewMode !== 'today') return;
    if (waypoint.status === 'completed') {
      handleMarkPending(waypoint.id);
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
    } else {
      setViewMode('historical');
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
    { id: 'all', label: `All (${displayWaypoints.length})` },
    { id: 'completed', label: `Done (${displayWaypoints.filter(w => w.status === 'completed').length})` },
    { id: 'pending', label: `Pending (${displayWaypoints.filter(w => w.status === 'pending').length})` },
  ];

  const filteredWaypoints = displayWaypoints.filter(waypoint => {
    if (activeFilter === 'completed' && waypoint.status !== 'completed') return false;
    if (activeFilter === 'pending' && waypoint.status !== 'pending') return false;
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

  return (
    <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6 flex justify-between items-start">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Waypoints</h2>
          <p className="text-sm text-gray-500">
            {viewMode === 'today'
              ? `Today: ${waypoints.length} stops`
              : `${format(new Date(selectedDate), 'MMM d, yyyy')}: ${displayWaypoints.length} stops`}
          </p>
        </div>
        {viewMode === 'today' && currentRouteId && (
          <button
            onClick={() => setIsDebugModalOpen(true)}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            title="Check & Fix Waypoint Data"
          >
            <Wrench className="w-4 h-4" />
            <span>Fix</span>
          </button>
        )}
      </div>

      {viewMode === 'today' && showLiveHelp && (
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

      {viewMode === 'today' && paceComparison && (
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

      {viewMode === 'today' && (waypointInfo?.lines?.length > 0 || anchorNote || paidCrossingLines.length > 0) && (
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

      {viewMode === 'today' && endOfTourPrediction && (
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

      <Card className="mb-4">
        {!currentRouteId && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
            <p className="text-sm text-amber-800 mb-1 font-medium">No route configured</p>
            <p className="text-xs text-amber-700">
              Go to Settings to create your first route and start tracking waypoints
            </p>
          </div>
        )}

        {hasTemplates && waypoints.length === 0 && (
          <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
            <p className="text-sm text-blue-800 mb-1 font-medium">Template Available</p>
            <p className="text-xs text-blue-700">
              Click "Load Template" below to auto-populate your waypoints for today
            </p>
          </div>
        )}

        {(
          <>
            <Button
              onClick={async () => {
                if (viewMode !== 'today') {
                  if (!confirm('Quick Setup creates today\'s 4 anchor waypoints. Switch to Today and continue?')) {
                    return;
                  }
                  const today = getLocalDateString();
                  setSelectedDate(today);
                  setViewMode('today');
                }
                await handleQuickSetupWaypoints();
              }}
              variant="secondary"
              className="w-full mb-3 flex items-center justify-center gap-2"
              disabled={!currentRouteId}
            >
              <MapPin className="w-5 h-5" />
              Quick Setup (4 Waypoints)
            </Button>

            {viewMode === 'today' && (
              <>
                <Button
                  onClick={() => {
                    setEditingWaypoint(null);
                    setIsModalOpen(true);
                  }}
                  className="w-full mb-3 flex items-center justify-center gap-2"
                  disabled={!currentRouteId}
                >
                  <Plus className="w-5 h-5" />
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

            <div className="flex gap-2 mb-4">
              <Button
                variant="secondary"
                onClick={handleLoadFromTemplate}
                className="flex-1 flex items-center justify-center gap-2"
                disabled={!currentRouteId || !hasTemplates}
              >
                <RefreshCw className="w-4 h-4" />
                Load Template
              </Button>
              <Button
                variant="secondary"
                onClick={handleSaveAsTemplate}
                className="flex-1 flex items-center justify-center gap-2"
                disabled={!currentRouteId || waypoints.length === 0}
              >
                <Save className="w-4 h-4" />
                Save as Template
              </Button>
            </div>

            {waypoints.length > 20 && (
              <Button
                variant="secondary"
                onClick={handleRemoveDuplicates}
                className="w-full mb-4 flex items-center justify-center gap-2 bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
                disabled={!currentRouteId}
              >
                <AlertCircle className="w-4 h-4" />
                Remove Duplicate Waypoints
              </Button>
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

        {viewMode === 'today' && (
          <VoiceWaypointButton
            waypoints={waypoints}
            disabled={!currentRouteId}
            onCompleteWaypoint={(waypoint) => handleMarkCompleted(waypoint.id)}
          />
        )}
      </Card>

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

      {viewMode === 'today' && waypoints.length > 0 && (!history || history.length === 0) && (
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

      {viewMode === 'today' && expectedRolloverSummary.didAdjust && (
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

      {isLoading ? (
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
              {waypoints.length === 0 ? 'No waypoints yet' : 'No waypoints match your filters'}
            </p>
            <p className="text-sm text-gray-500">
              {waypoints.length === 0
                ? 'Add waypoints to track your deliveries'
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
                console.log(`[UI] Waypoint ${waypoint.address}:`, {
                  hasPrediction,
                  predictionFound: !!prediction,
                  predictedTime: prediction?.predictedTime,
                  confidence: prediction?.confidence
                });
              }

              // Ahead/Behind predicted finish is shown ONLY in the top pace card (not per-waypoint)
              const showFinishDrift = false;
              const finishDriftMinutes = 0;

              return (
                <Card key={waypoint.id} className={waypoint.status === 'completed' ? 'bg-blue-200 border-2 border-blue-400' : ''}>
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
                                  <div className="flex items-center gap-1 text-xs text-gray-500 mt-1">
                                    <Clock className="w-3 h-3" />
                                    Expected: {format(finalTime, 'h:mm a')}
                                    {shouldApplyLiveOffset(seqNum, scheduleOffset) && (
                                      <span className="text-[10px] text-gray-400 ml-1">(live)</span>
                                    )}
                                  </div>
                                  {waypoint.id === nextPendingWaypointId && nextStopEndOfTour.earliest && (
                                    <div className="flex items-center gap-1 text-xs font-medium text-gray-600 mt-1">
                                      <Flag className="w-3 h-3" />
                                      End of Tour: {format(nextStopEndOfTour.earliest, 'h:mm a')}
                                      {nextStopEndOfTour.latest &&
                                        nextStopEndOfTour.earliest.getTime() !== nextStopEndOfTour.latest.getTime() &&
                                        nextStopEndOfTour.remainingBreakLunchMinutes > 0 && (
                                          <span className="font-normal text-gray-500">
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

                          {waypoint.notes && (
                            <p className="text-sm text-gray-400 mt-1">{waypoint.notes}</p>
                          )}
                        </div>
                      </div>
                    </div>
                    {viewMode === 'today' && (
                      <div className="flex flex-col gap-2 min-w-[92px]" onClick={(e) => e.stopPropagation()}>
                        {waypoint.status !== 'completed' && (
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
          // Quick Setup uses 0, 1, 98, 99. We default to 2 (or next free).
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

      <WaypointDebugModal
        isOpen={isDebugModalOpen}
        onClose={() => {
          setIsDebugModalOpen(false);
          loadWaypoints();
        }}
        routeId={currentRouteId}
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
