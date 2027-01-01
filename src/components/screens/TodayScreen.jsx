import { useState, useEffect, useMemo, useRef } from 'react';
import { format } from 'date-fns';
import { Clock, Pause, Play, FileText, Navigation } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import Input from '../shared/Input';
import HowAmIDoingSection from '../shared/HowAmIDoingSection';
import OfficeTimeBreakdown from '../shared/OfficeTimeBreakdown';
import RouteCompletionDialog from '../shared/RouteCompletionDialog';
import WorkOffRouteModal from '../shared/WorkOffRouteModal';
import EndOfDayReport from '../shared/EndOfDayReport';
import ForgotRouteDialog from '../shared/ForgotRouteDialog';
import Reason3996Modal from '../shared/Reason3996Modal';
import { confidenceToMinutes } from '../../utils/predictionConfidence';
import { createLatestRunGuard } from '../../utils/latestRunGuard';
import { buildMorningCapture, applyMorningCapture } from '../../utils/morningCapture';
import { finalStopCompleted, finishForkVisible } from '../../utils/finishCard';
import { finalStopOf } from '../../utils/finishCard';
import { forkDismissalKey, forkDismissalStamp, isForkDismissed } from '../../utils/finishCard';
import { getWaypointsForRoute, markWaypointPending, updateWaypoint } from '../../services/waypointsService';
import { buildStartRouteSnapshot } from '../../utils/startRouteSnapshot';
import { streetAccumulatedSeconds, streetDisplaySeconds } from '../../utils/streetClock';
import LoadForkModal from '../shared/LoadForkModal';
import { FORK_START_ROUTE_FLAG, FORK_START_ROUTE_MAX_AGE_MS, FOCUS_STREET_STRIP_FLAG } from '../../utils/loadFork';
import { hasLoadSessionToday, loadCountPrefill } from '../../utils/loadDay';
import { resolveCompletionClockOut } from '../../utils/completionClockOut';
import { applyExpectedTimeRolloverSanity } from '../../utils/liveExpected';
import { eodReviewPauseSlots } from '../../utils/endOfTour';
import { buildDayNotesSummary, mergeDayNotesSummary } from '../../utils/dayNotesSummary';
import useRouteStore from '../../stores/routeStore';
import { upsertTodayVolumes } from '../../services/todayVolumesService';
import { getTodayRouteHistory } from '../../services/routeHistoryService';
import useBreakStore from '../../stores/breakStore';
import useAuthStore from '../../stores/authStore';
import { calculateFullDayPrediction } from '../../services/predictionService';
import { getWeatherContextForPrediction, maybeAutoBackfillWeather } from '../../services/weatherBackfillService';
import { saveRouteHistory, getWeekTotalMinutes } from '../../services/routeHistoryService';
import { getDayType } from '../../utils/holidays';
import { pmOfficeService } from '../../services/pmOfficeService';
import { syncPmOfficeToHistory } from '../../services/pmOfficeSyncService';
import { streetTimeService } from '../../services/streetTimeService';
import { amOfficeService } from '../../services/amOfficeService';
import { getOperationCodeRowsForDate } from '../../services/streetTimeHistoryService';
import { withSplitDay, buildTimeline, totalOfficeMinutes, isSplitDay } from '../../utils/splitDay';
import { deriveOfficeTimeMinutes } from '../../utils/deriveOfficeTime';
import { offRouteService } from '../../services/offRouteService';
import { offRouteByDate, helpingRoutesOf } from '../../utils/offRoute';
import { casingService } from '../../services/casingService';
import { casingByDate, casingHelpMinutes, carveOfficeMinutes, casingRouteDisplay, casingRouteOf } from '../../utils/casing';
import { volumeCountOf, volumeCountPatch, volumeCountPiecesPatch, isHandCounted } from '../../utils/volumeCount';
import { countMarkOf, countMarkPatch, countingMinutesOf, carveCountingMinutes, COUNT_MARK_LABEL, COUNTING_FIELD_LABEL, COUNTING_HELP_TEXT } from '../../utils/countMark';
import {
  examinationOf, examinationPatch, isExaminationDay, isExaminationNoWaypoints, declaredPausesOf,
  EXAMINATION_DAY_LABEL, EXAMINATION_DAY_EXPLAINER, EXAMINATION_WAYPOINTS_PROMPT,
  EXAMINATION_NO_WAYPOINTS_REMINDER, EXAMINATION_HAND_COUNT_PROMPT,
  EXAMINATION_VOID_START_LABEL, EXAMINATION_VOID_START_CONFIRM,
  EXAMINATION_RETURN_MISTAKE_LABEL, EXAMINATION_RETURN_MISTAKE_CONFIRM,
} from '../../utils/examinationDay';
import { grossDayMinutes, clockAnchoredTotal, lunchDeduction, isNoLunch, PAID_DAY_MINUTES } from '../../utils/dayMarks';
import { casedBoxholderUsesFootage } from '../../utils/casedBoxholder';
import { effectiveBoxholderCount } from '../../utils/boxholderCounts';
import { DEFAULT_ROUTE_CONFIG } from '../../utils/constants';
import { getLocalDateString, formatTimeAMPM, parseLocalDate } from '../../utils/time';
import { supabase } from '../../lib/supabase';
import PredictionExplanation from '../shared/PredictionExplanation';
import VolumeWheel from '../shared/VolumeWheel';
import BucketCounter from '../shared/BucketCounter';
import { DayNoteModal } from '../shared/DayNotes';
import { decemberNumbersLine } from '../../services/perRouteModelService';
import { listDayFlags, createDayFlag } from '../../services/dayFlagsService';
import { getSegmentReviewForDate } from '../../services/segmentTossService';
import CloseYesterdayCard from '../shared/CloseYesterdayCard';
import StalePmOfficeCard from '../shared/StalePmOfficeCard';
import { isStalePmSession, stalePmKeepKey } from '../../utils/pmOfficeStale';
import { findOrphanedStreetDays } from '../../services/recoveredDayService';
import { orphanSnoozeKey, isOrphanSnoozed, orphanSnoozeStamps, unfinishedDaysLine, unfinishedLineVisible } from '../../utils/recoveredDay';
import { loadSetupProfile, saveSetupProfile, blankSetupProfile, officeTimeBasisOf } from '../../utils/setupProfile';
import { activeDayFlags, applyFlagToggle, canAddDayFlag, isUsuallyOn, WEEKDAY_LABELS, DAY_FLAG_NAME_MAX } from '../../utils/dayFlags';
import { learnedSprShare, autoSplitPackages, normalizeSprHandling, splitSourceFor, scannerTotalPatchForValue } from '../../utils/sprSplit';

/** @param {{ onOpenWaypoints?: () => void }} [props] */
export default function TodayScreen({ onOpenWaypoints } = {}) {
  const { todayInputs, updateTodayInputs, history, getCurrentRouteConfig, currentRouteId, addHistoryEntry, waypoints, routeStarted, setRouteStarted, routes, switchToRoute, preRouteLoadingMinutes, streetPreloadSeconds, setStreetPreloadSeconds } = useRouteStore();
  const today = getLocalDateString();
  // The learned SPR share for the Morning Inputs auto-split
  // (Dec 27, 2026, utils/sprSplit): this route's own share from
  // its saved days, or the flat 56 percent fallback until the
  // route has enough days of its own. Today's own row is left
  // out: its split is the thing being estimated, and a morning
  // reload can put the in-progress row in history.
  const sprShare = learnedSprShare((history || []).filter((day) => day?.date !== today));
  const waypointPausedSeconds = useBreakStore((state) => state.waypointPausedSeconds);
  // Load Truck on the Office page (build .88, checklist item
  // 88): the breakStore load timer, read here so the morning
  // flow has its door on this page. (The Timers tab's twin
  // card closed in build .92; this card is the only one.)
  const loadTruckActive = useBreakStore((state) => state.loadTruckActive);
  const loadTruckTime = useBreakStore((state) => state.loadTruckTime);
  const loadTruckPackageCount = useBreakStore((state) => state.loadTruckPackageCount);
  const loadDay = useBreakStore((state) => state.loadDay);
  const startLoadTruck = useBreakStore((state) => state.startLoadTruck);
  const endLoadTruck = useBreakStore((state) => state.endLoadTruck);
  const cancelLoadTruck = useBreakStore((state) => state.cancelLoadTruck);
  const getExpectedLoadTimeInfo = useBreakStore((state) => state.getExpectedLoadTimeInfo);
  const loadSmartLoadHistory = useBreakStore((state) => state.loadSmartLoadHistory);
  // Break/lunch state as recorded, for the 30-Second End-of-Day Review
  // inside the End Tour dialog (display only; nothing here feeds a save).
  const break1Taken = useBreakStore((state) => state.break1Taken);
  const break2Taken = useBreakStore((state) => state.break2Taken);
  const lunchTaken = useBreakStore((state) => state.lunchTaken);
  const break1StartTime = useBreakStore((state) => state.break1StartTime);
  const break1EndTime = useBreakStore((state) => state.break1EndTime);
  const break2StartTime = useBreakStore((state) => state.break2StartTime);
  const break2EndTime = useBreakStore((state) => state.break2EndTime);
  const lunchStartTime = useBreakStore((state) => state.lunchStartTime);
  const lunchEndTime = useBreakStore((state) => state.lunchEndTime);
  const breakEvents = useBreakStore((state) => state.breakEvents);
  // Footage field whose drum wheel is open ('flats', 'letters',
  // 'curtailedFlats', 'curtailedLetters'), or null.
  const [wheelField, setWheelField] = useState(null);
  // Flats footage field whose bucket counter is open ('flats' or
  // 'curtailedFlats'), or null. Bucket counting sits alongside the
  // drum wheel: the carrier counts buckets, the panel converts to
  // footage, and the commit rides the same handleInputChange a
  // typed value uses. Flats fields only: letters come in trays,
  // not buckets, so the letters fields keep Wheel and typing alone
  // (Dana's catch, Dec 23, 2026).
  const [bucketField, setBucketField] = useState(null);
  // Office-time basis (board decision, Dec 23, 2026): 'standard'
  // (18-and-8 formula) or 'ownAverage' (the carrier's own pace).
  // Lives on the setup profile next to the pay answers; the toggle
  // under Projected depart and the Settings card write the same
  // field. Local state drives the prediction effect so a tap
  // recomputes the morning numbers immediately.
  const authUser = useAuthStore((state) => state.user);
  const [officeBasis, setOfficeBasis] = useState('standard');
  useEffect(() => {
    setOfficeBasis(officeTimeBasisOf(loadSetupProfile(authUser)));
  }, [authUser]);
  const handleOfficeBasisChange = (next) => {
    setOfficeBasis(next);
    if (!authUser?.id) return;
    const base = loadSetupProfile(authUser) || blankSetupProfile();
    saveSetupProfile({ ...base, officeTimeBasis: next }, authUser.id).catch(() => {});
  };
  const [date, setDate] = useState(new Date());
  const [showCompletionDialog, setShowCompletionDialog] = useState(false);
  const [highlight744, setHighlight744] = useState(false);
  // Timer landing highlights (build .86, checklist item 83): the
  // amber ring on the card a Start Route / Start 744 / End Tour
  // tap lands the carrier on, same treatment as highlight744.
  const [highlightStreet, setHighlightStreet] = useState(false);
  const [officePackageCount, setOfficePackageCount] = useState('');
  // Build .93 (checklist item 94): until the carrier types
  // in the Office load card's count box, the box shows a
  // prefill (see officeCountShown below); this flag marks
  // that the shown number is now the carrier's own typing.
  const [officeCountEdited, setOfficeCountEdited] = useState(false);
  const [officeExpectedMins, setOfficeExpectedMins] = useState(null);
  const [officeExpectedPool, setOfficeExpectedPool] = useState(null);
  const [showLoadFork, setShowLoadFork] = useState(false);
  const [highlightPmOffice, setHighlightPmOffice] = useState(false);
  const [highlightEndTour, setHighlightEndTour] = useState(false);
  // Which timer the Work Off Route modal pauses when it starts
  // (build .86, checklist item 82): 'street' from the street-side
  // buttons (the original 721 pause), 'pmOffice' from the PM
  // office card's button (pause the running 744 instead).
  const [workOffRouteTarget, setWorkOffRouteTarget] = useState('street');
  // Finish fork (build .83 as a once-a-day card, checklist item 79;
  // revised to Dana's fork in build .84, checklist item 80): the
  // fork is a state, not a notification. On every landing this
  // screen reads today's stops and today's history row: the fork
  // stands whenever the final stop is completed, the day is not
  // yet saved, and no 744 is running (utils/finishCard holds the
  // rule). No per-day memory anywhere.
  const [finalStopDone, setFinalStopDone] = useState(false);
  const [daySaved, setDaySaved] = useState(false);
  // Finish fork, build .108 (checklist item 111): the fork's
  // fourth door undoes the final stop's tap, so this screen
  // holds the stop itself (utils/finishCard's finalStopOf, read
  // from the same landing rows as the boolean above), not just
  // whether it stands completed.
  const [finalStop, setFinalStop] = useState(null);
  // Finish fork, build .99 (checklist item 101): the fork's End
  // Tour button no longer saves on the first tap. It swaps the
  // fork to its "Are you sure?" face, and only the Yes there runs
  // the completion flow. Scoped to the fork's button alone; every
  // other End Tour entry point keeps saving on its own tap, as
  // before. Device-side state only, reset whenever a door is
  // chosen, so the confirm can never linger into a later showing.
  const [finishForkConfirmEndTour, setFinishForkConfirmEndTour] = useState(false);
  // Finish fork, build .108 (checklist item 111): the fourth
  // door's undo is async; this guards it the way the Street
  // screen's undoBusyId guards the toggle undo there, so a
  // double tap cannot run the undo twice.
  const [finishForkUndoBusy, setFinishForkUndoBusy] = useState(false);
  // Finish fork, build .110 (checklist item 127): the fifth
  // door, Cancel, dismisses the fork for the CURRENT completion
  // only. The dismissal is a device-local stamp keyed to the
  // final stop's delivery time (utils/finishCard), read on
  // every landing beside the fork's other facts; it holds
  // while that same completion stands and falls away on its
  // own when the stop is undone or completed again. The Street
  // screen clears the stamp outright when the carrier taps the
  // completed final stop, which is the tap that re-opens the
  // fork.
  const [forkDismissed, setForkDismissed] = useState(false);

  // Expected time sanity: if the predicted return time appears to be "yesterday" (common after midnight),
  // roll it forward by +24h in the UI. Banner offers a one-tap reset to the raw route prediction.
  const [expectedTimeSanityEnabled, setExpectedTimeSanityEnabled] = useState(true);
  const [showPmOfficePrompt, setShowPmOfficePrompt] = useState(false);
  const [pmOfficeManualMinutes, setPmOfficeManualMinutes] = useState('');
  const pmOfficeManualMinutesRef = useRef(null);
  // Weather prediction context, fetched once per route per day (TEST BUILD).
  const weatherCtxRef = useRef(null);
  // Loading history (for the history-based expected load) is loaded by
  // BreaksScreen on mount; if Today is the first screen of the day, the
  // prediction below requests it once per mount instead.
  const loadHistoryRequestedRef = useRef(false);
  // Stale-prediction race guard (Dec 26, 2026): loadPrediction is
  // async and re-runs on every input change, so a slow earlier run
  // can finish after a newer one. Only the newest run may land its
  // prediction or write the morning snapshot.
  const predictionRunGuardRef = useRef(null);
  if (!predictionRunGuardRef.current) {
    predictionRunGuardRef.current = createLatestRunGuard();
  }

  const [showAssistancePrompt, setShowAssistancePrompt] = useState(false);
  // Close yesterday (Dec 27, 2026): a past date whose street
  // session is still open (End Tour forgotten) gets a card at the
  // top of this screen. Detection is one lookup on load, here;
  // the card itself (shared/CloseYesterdayCard) does the rest.
  // Orphans surface one at a time, oldest first.
  //
  // Build .105 (checklist item 108): "Not now" snoozes the WHOLE
  // backlog for the rest of today, not just the shown day, so a
  // carrier with a deep backlog is not chained through all of
  // them at the time clock. The full found list is kept in
  // allOrphanDays (snoozed or not); while no card is showing and
  // the backlog is non-empty, a quiet line where the card sits
  // names the count and offers a way back in, so the carrier can
  // work through the days on their own time. orphanReopen is the
  // session-level override behind that line: it shows the oldest
  // orphan despite its snooze stamp, without clearing the
  // stamps, so a fresh app open the same day still starts
  // snoozed with just the line.
  const [orphanDays, setOrphanDays] = useState([]);
  const [allOrphanDays, setAllOrphanDays] = useState([]);
  const [orphanReopen, setOrphanReopen] = useState(false);
  const [orphanReload, setOrphanReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found = await findOrphanedStreetDays();
        if (cancelled) return;
        const todayKey = getLocalDateString();
        setAllOrphanDays(found || []);
        setOrphanDays((found || []).filter((o) => {
          let snoozedOn = null;
          try { snoozedOn = window.localStorage.getItem(orphanSnoozeKey(o.routeId, o.date)); } catch { /* no storage, show the card */ }
          return !isOrphanSnoozed(snoozedOn, todayKey);
        }));
      } catch (e) {
        // A failed lookup just means no card; the morning proceeds.
        console.warn('[TodayScreen] Orphaned day lookup failed:', e?.message || e);
      }
    })();
    return () => { cancelled = true; };
  }, [orphanReload]);
  const handleOrphanSnooze = (orphan) => {
    // Stamp every orphan in the full found list (build .105):
    // the whole backlog waits until tomorrow. The shown day is
    // the fallback if the full list is somehow not loaded yet.
    const backlog = allOrphanDays.length > 0 ? allOrphanDays : [orphan];
    try {
      for (const stamp of orphanSnoozeStamps(backlog, getLocalDateString())) {
        window.localStorage.setItem(stamp.key, stamp.value);
      }
    } catch { /* storage unavailable: the state updates below still hide them for this visit */ }
    setOrphanReopen(false);
    setOrphanDays([]);
  };
  // The orphan the card shows: the next unsnoozed one in the
  // normal morning flow, or, behind the entry line's override,
  // the oldest in the full list despite its snooze stamp.
  const shownOrphan = orphanDays[0] || (orphanReopen ? allOrphanDays[0] : null) || null;
  const handleOrphanClosed = () => {
    // Re-run detection: the next orphaned day, if any, surfaces,
    // and the closed one is gone from the lookup for good.
    setOrphanReload((n) => n + 1);
  };
  const [assistanceMinutesInput, setAssistanceMinutesInput] = useState('');
  const assistancePrefillRef = useRef({ auxiliaryAssistance: false, assistanceMinutes: 0 });
  const [showWorkOffRouteModal, setShowWorkOffRouteModal] = useState(false);
  const [pmOfficeSession, setPmOfficeSession] = useState(null);
  const [pmOfficeTime, setPmOfficeTime] = useState(0);
  // A PM office session left open from before today (build .98,
  // checklist item 97): held here, unadopted, until the carrier
  // answers the morning card (shared/StalePmOfficeCard).
  // loadActiveSession fills it; it never renders as today's
  // timer and never sets routeStarted.
  const [stalePmSession, setStalePmSession] = useState(null);
  // Back to Office split day (Dana, Dec 24, 2026): the mid-day 722
  // segment, the 722/744 choice prompt, and whether the running 744
  // came from Back to Office (only that 744 grows a Back Out button;
  // the flag survives a refresh in sessionStorage).
  const [amOfficeSession, setAmOfficeSession] = useState(null);
  const [amOfficeTime, setAmOfficeTime] = useState(0);
  const [showBackToOfficeChoice, setShowBackToOfficeChoice] = useState(false);
  // Start Route pop-up (Dana, Dec 27, 2026): the frozen pair of
  // times shown once, on the first Start Route of the day. Null
  // while no pop-up is up. See utils/startRouteSnapshot.
  const [startRoutePopup, setStartRoutePopup] = useState(null);
  const [backToOffice744, setBackToOffice744] = useState(() => {
    try { return sessionStorage.getItem('rw-back-to-office-744') === '1'; } catch { return false; }
  });
  const [streetTimeSession, setStreetTimeSession] = useState(null);
  const [streetTime, setStreetTime] = useState(0);
  const [completedStreetTimeMinutes, setCompletedStreetTimeMinutes] = useState(null);
  const [streetStartTime, setStreetStartTime] = useState(null);
  // The 3999 day (build .118, checklist item 132): the waypoints
  // prompt stands open between the checkbox tap and the answer
  // (the stamp is written only when the carrier answers), and
  // the return mistake door's record — the 721 a Start 744 just
  // ended and the 744 it started, on a no-waypoints day. The
  // record rides sessionStorage (the backToOffice744 pattern)
  // so the door survives a tab switch; it is keyed by route and
  // date and cleared the moment the return is voided, accepted
  // (744 stopped, Back Out, End Tour), or the day is cancelled.
  const [examPromptOpen, setExamPromptOpen] = useState(false);
  const [examReturn, setExamReturn] = useState(null);
  const examReturnKey = currentRouteId
    ? `rw-exam-return-${currentRouteId}-${getLocalDateString()}`
    : null;
  const rememberExamReturn = (record) => {
    setExamReturn(record);
    try {
      if (record && examReturnKey) sessionStorage.setItem(examReturnKey, JSON.stringify(record));
      else if (examReturnKey) sessionStorage.removeItem(examReturnKey);
    } catch { /* the state still carries it for this mount */ }
  };
  useEffect(() => {
    if (!examReturnKey) return;
    try {
      const raw = sessionStorage.getItem(examReturnKey);
      if (raw) setExamReturn(JSON.parse(raw));
    } catch { /* no record: no door */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examReturnKey]);
  const [weekTotal, setWeekTotal] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');
  const [showEodReport, setShowEodReport] = useState(false);
  const [eodReportData, setEodReportData] = useState(null);
  const [prediction, setPrediction] = useState(null);
  const [show3996Helper, setShow3996Helper] = useState(false);
  // The Line 23 field's question-mark help (build .117, item
  // 134): tapped open, it teaches what Line 23 is.
  const [showCountingHelp, setShowCountingHelp] = useState(false);
  // Private day note (Dana, Dec 18, 2026): button only on Today. No note
  // text or count ever renders here — notes live in History.
  const [showDayNote, setShowDayNote] = useState(false);

  // Day flags for the current route (Dana, Dec 22, 2026): the carrier's
  // own named day markers (Newspaper, ADVO), checked off under the
  // boxholder rows. Definitions load per route; today's checks live in
  // todayInputs.dayFlags and ride the volumes autosave like the
  // boxholder marks do.
  const [routeDayFlags, setRouteDayFlags] = useState([]);
  const [showAddFlag, setShowAddFlag] = useState(false);
  const [newFlagName, setNewFlagName] = useState('');
  const [newFlagWeekday, setNewFlagWeekday] = useState('');
  const [newFlagBoxholder, setNewFlagBoxholder] = useState('');
  const [flagBusy, setFlagBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!currentRouteId) {
      setRouteDayFlags([]);
      return;
    }
    (async () => {
      const flags = await listDayFlags(currentRouteId);
      if (!cancelled) setRouteDayFlags(flags);
    })();
    return () => { cancelled = true; };
  }, [currentRouteId]);
  
  // NEW: Forgot route feature
  const [showForgotRouteDialog, setShowForgotRouteDialog] = useState(false);
  const [showBannerNudge, setShowBannerNudge] = useState(false);
  const [bannerSnoozedUntil, setBannerSnoozedUntil] = useState(null);
  
  // NEW: Off-route tracking
  const [offRouteSession, setOffRouteSession] = useState(null);
  const [offRouteTime, setOffRouteTime] = useState(0);

  // Casing another route (build .111, checklist item 129): the
  // Office screen's "Double cased" timer. The session is the one
  // open DCAS block; casingRowsToday is the day's blocks (open
  // included), the source for the prediction pass-through, the
  // office carve at Start Route, and the End of Day lines.
  const [casingSession, setCasingSession] = useState(null);
  const [casingTime, setCasingTime] = useState(0);
  const [casingRowsToday, setCasingRowsToday] = useState([]);
  const [casingRouteInput, setCasingRouteInput] = useState('');
  const [casingPickedRouteId, setCasingPickedRouteId] = useState(null);
  const [casingOpen, setCasingOpen] = useState(false);

  // ✅ NEW: Track accumulated street time from completed segments
  const [accumulatedStreetSeconds, setAccumulatedStreetSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setDate(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // The Waypoints street bar's "Log parcels" button sends the carrier
  // here: it leaves a sessionStorage flag (same handoff pattern as
  // rw-open-waypoint-setup for Settings), and we scroll the existing
  // Parcels field in Morning Inputs into view and focus it. No new
  // parcel entry is created; this is that same field.
  useEffect(() => {
    let wanted = null;
    try {
      wanted = sessionStorage.getItem('rw-focus-parcels');
    } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem('rw-focus-parcels'); } catch {}
    const timer = setTimeout(() => {
      const el = document.getElementById('today-parcels-input');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
        try { el.select(); } catch {}
      }
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  // Completing the LAST waypoint over on Waypoints sends the carrier
  // here (board meeting Dec 23, 2026): the day is done on the street
  // and 744 is next, so scroll the Start 744 PM Office area into view
  // and flash a ring on it. Same sessionStorage handoff pattern as
  // rw-focus-parcels above. If the button is not on screen (route not
  // started, or 744 already running), nothing happens.
  useEffect(() => {
    let wanted = null;
    try {
      wanted = sessionStorage.getItem('rw-focus-744');
    } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem('rw-focus-744'); } catch {}
    const timer = setTimeout(() => {
      const el = document.getElementById('today-start-744');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlight744(true);
        setTimeout(() => setHighlight744(false), 2600);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  // Start Route landing (build .91, checklist item 92).
  // EVERY Start Route lands on the Street page: the tap means
  // "I am now on the street," so the carrier's eyes go to the
  // street tab, with the rw-focus-street-strip flag left for
  // the .88 slim strip's amber ring. Dana's ruling, Dec 29,
  // 2026 night call, reversing .86's Office-timer landing for
  // Start Route only (Start 744 and End Tour still land on
  // their Office timers below). Build .88 first shipped this
  // landing as the Stop Loading fork's scoped exception, armed
  // one start at a time; .91 makes the exception the rule and
  // deletes the arming, so the fork path and the regular path
  // land identically. landFromStartRoute is the single place
  // that decides, called from the pop-up's OK and from the
  // restart branch.
  const landFromStartRoute = () => {
    try { sessionStorage.setItem(FOCUS_STREET_STRIP_FLAG, '1'); } catch {}
    if (onOpenWaypoints) onOpenWaypoints();
  };

  // Timer landing (build .86, checklist item 83; Dana, Dec 29,
  // 2026: "when we hit Start Route or End Tour or Start 744, I
  // want it to go right to the timer on the office page"). This
  // screen IS the Office page, so a tap here lands by scrolling
  // the timer card into view and flashing the amber ring, the
  // rw-focus-744 treatment: focusTimerTarget does that for the
  // in-page taps (Start 744 and End Tour since build .91 took
  // Start Route to the Street page instead), and the three
  // effects below consume the matching sessionStorage flag
  // when a tap started on another screen and this page mounted
  // fresh, the same handoff pattern as rw-focus-744.
  const focusTimerTarget = (id, setHighlight) => {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlight(true);
        setTimeout(() => setHighlight(false), 2600);
      }
    }, 350);
  };
  const focusStreetTimer = () => focusTimerTarget('today-street-timer', setHighlightStreet);
  const focusPmOfficeTimer = () => focusTimerTarget('today-pm-office-timer', setHighlightPmOffice);
  const focusEndTourTarget = () => focusTimerTarget('today-end-tour', setHighlightEndTour);

  useEffect(() => {
    let wanted = null;
    try { wanted = sessionStorage.getItem('rw-focus-street'); } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem('rw-focus-street'); } catch {}
    focusStreetTimer();
  }, []);

  useEffect(() => {
    let wanted = null;
    try { wanted = sessionStorage.getItem('rw-focus-pm-office'); } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem('rw-focus-pm-office'); } catch {}
    focusPmOfficeTimer();
  }, []);

  useEffect(() => {
    let wanted = null;
    try { wanted = sessionStorage.getItem('rw-focus-end-tour'); } catch {}
    if (!wanted) return;
    try { sessionStorage.removeItem('rw-focus-end-tour'); } catch {}
    focusEndTourTarget();
  }, []);

  // Finish fork state (build .84, checklist item 80): read the
  // day's own facts on landing — today's stops (is the final stop
  // standing completed?) and today's history row (has the day been
  // saved? a saved day carries its actual clock-out; the volumes
  // autosave's row does not). The third leg, whether a 744 is
  // running, is this screen's pmOfficeSession, loaded on the same
  // landing. A failed lookup just means no fork; the day proceeds.
  // The rw-focus-744 landing above is untouched.
  useEffect(() => {
    let cancelled = false;
    if (!currentRouteId) {
      setFinalStopDone(false);
      setFinalStop(null);
      setDaySaved(false);
      return;
    }
    (async () => {
      try {
        const rows = await getWaypointsForRoute(currentRouteId, today);
        if (!cancelled) {
          setFinalStopDone(finalStopCompleted(rows));
          const stop = finalStopOf(rows);
          setFinalStop(stop);
          // The Cancel dismissal for this completion (build
          // .110, item 127): read beside the stop it belongs to,
          // so a stamp from an earlier completion never holds
          // this one down.
          let stored = null;
          try { stored = window.localStorage.getItem(forkDismissalKey(currentRouteId, today)); } catch { /* no storage, no dismissal */ }
          setForkDismissed(isForkDismissed(stored, stop));
        }
      } catch (e) {
        console.warn('[TodayScreen] Finish fork stop lookup failed:', e?.message || e);
      }
      try {
        const rh = await getTodayRouteHistory(currentRouteId, today);
        if (!cancelled) setDaySaved(!!rh?.actualClockOut);
      } catch (e) {
        console.warn('[TodayScreen] Finish fork save lookup failed:', e?.message || e);
      }
    })();
    return () => { cancelled = true; };
  }, [currentRouteId, today]);

  // The fork's three doors (build .99, checklist item 101; the
  // fork itself is build .84, item 80). Dana's design, Dec 30,
  // 2026: the last stop is not the end of the day, and the time
  // after it has to land in a named bucket, so the screen that
  // meets the carrier at the final-stop tap offers every honest
  // next step and nothing else:
  //   Sent back out: the plain street-side off-route flow,
  //     the identical two calls the Route In Progress card's
  //     button makes (target 'street', the shared modal). No
  //     second implementation; the modal's own stages (activity,
  //     expected time, its timer) are the follow-on options.
  //   Start 744: the plain Start 744 machinery, exactly like the
  //     Route In Progress card's button; the fork then steps
  //     aside on its own because a 744 is running.
  //   End Tour: a two-step door now. The first tap swaps the
  //     fork to its "Are you sure?" face; only Yes there opens
  //     the normal completion flow with PM office pre-answered
  //     as none recorded (build .84: 744 is optional, so this
  //     path never stops at the "PM Office (744) missing"
  //     modal). No on the confirm returns to the fork.
  // Nothing here, and nothing in the completion tap that raises
  // the fork, stops or pauses the 721: street time keeps
  // counting until a door is chosen. That is the design's teeth.
  const handleFinishForkSentBackOut = () => {
    setFinishForkConfirmEndTour(false);
    setWorkOffRouteTarget('street');
    setShowWorkOffRouteModal(true);
  };

  const handleFinishForkStart744 = () => {
    setFinishForkConfirmEndTour(false);
    handleStartPmOfficeNormal();
  };

  const handleFinishForkEndTour = () => {
    setFinishForkConfirmEndTour(true);
  };

  const handleFinishForkEndTourConfirmed = () => {
    setFinishForkConfirmEndTour(false);
    handleCompleteRouteClick({ pmOfficePreAnsweredNone: true });
  };

  // The fork's fourth door (build .108, checklist item 111):
  // "That tap was a mistake." The fork is a full-screen overlay
  // above the tab bar, so a carrier who tapped the final stop
  // by accident (Dana, live, Dec 30, 2026: his last two stops
  // sit side by side) had no way out but a door, and the door
  // he picked (Start 744) banked his street time mid-route.
  // This door runs the Street screen's own undo on the final
  // stop: the toggle's confirm wording verbatim, then
  // handleMarkPending's two calls in its order
  // (markWaypointPending, then updateWaypoint with the
  // "Estimated (Forgot: ...)" tag stripped from the notes).
  // It then lands the carrier back on the Street tab, the reverse
  // of the completion handoff's onOpenToday. No new undo
  // machinery. The fork needs no dismissal: its visibility is
  // the state rule, so once the stop stands pending the fork
  // is gone; the two state writes below just record that new
  // fact on this screen. A failed undo leaves the fork exactly
  // as it stands and says so, like the Street undo does.
  const handleFinishForkUndoTap = async () => {
    if (!finalStop?.id || finishForkUndoBusy) return;
    const when = finalStop.delivery_time ? format(new Date(finalStop.delivery_time), 'h:mm a') : null;
    const ok = confirm(
      `Undo #${finalStop.sequence_number} ${finalStop.address}?` +
      (when ? `\n\nIts ${when} time comes off and the stop goes back to not delivered.` : '')
    );
    if (!ok) return;
    try {
      setFinishForkUndoBusy(true);
      const updated = await markWaypointPending(finalStop.id);
      // A Forgot? completion left an "Estimated" tag in the notes; take
      // it back off, or the real tap later would still read Estimated.
      const notes = typeof finalStop?.notes === 'string'
        ? finalStop.notes.replace(/\s*•?\s*Estimated \(Forgot: [^)]+\)/g, '').trim() || null
        : finalStop?.notes ?? null;
      await updateWaypoint(finalStop.id, {
        status: updated.status,
        delivery_time: updated.delivery_time,
        notes,
      });
      setFinalStopDone(false);
      setFinalStop(null);
      if (onOpenWaypoints) onOpenWaypoints();
    } catch (error) {
      console.error('Failed to undo waypoint:', error);
      alert('Could not undo that stop. It is still marked done. Check your connection and tap it again.');
    } finally {
      setFinishForkUndoBusy(false);
    }
  };

  // The fork's fifth door (build .110, checklist item 127,
  // Dana's own design): Cancel. The tap was right but the
  // carrier is not ready to choose — an unscanned pickup, a
  // forgotten something — so this door commits NOTHING: the
  // final stop stays completed, no timer is touched, street
  // time keeps counting exactly as the fork's rule says it
  // does until a real door is chosen. It stamps the dismissal
  // for this completion (keyed to the stop's delivery time, so
  // it can never hold down a later completion) and lands the
  // carrier on the Street tab, where tapping the completed
  // final stop again clears the stamp and brings the fork
  // back. Distinct from the Mistake door above: Mistake undoes
  // the tap; Cancel just steps aside.
  const handleFinishForkCancel = () => {
    setFinishForkConfirmEndTour(false);
    try {
      const stamp = forkDismissalStamp(finalStop);
      if (stamp != null) {
        window.localStorage.setItem(forkDismissalKey(currentRouteId, today), stamp);
      }
    } catch { /* no storage: the state below still dismisses for this visit */ }
    setForkDismissed(true);
    if (onOpenWaypoints) onOpenWaypoints();
  };

  // Hydrate critical inputs from Supabase in case mobile storage gets wiped mid-day.
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      if (!currentRouteId) return;

      // Only hydrate if local volumes are empty.
      const hasLocalVolumes =
        (Number(todayInputs.dps || 0) || 0) > 0 ||
        (Number(todayInputs.flats || 0) || 0) > 0 ||
        (Number(todayInputs.letters || 0) || 0) > 0 ||
        (Number(todayInputs.parcels || 0) || 0) > 0 ||
        (Number(todayInputs.sprs || 0) || 0) > 0;

      if (hasLocalVolumes) return;

      try {
        const rh = await getTodayRouteHistory(currentRouteId, today);
        if (cancelled || !rh) return;

        const next = {};
        // Use != null checks so we don't accidentally skip legitimate 0 values.
        if (rh.dps != null) next.dps = rh.dps;
        if (rh.flats != null) next.flats = rh.flats;
        if (rh.letters != null) next.letters = rh.letters;
        if (rh.parcels != null) next.parcels = rh.parcels;
        if (rh.sprs != null) next.sprs = rh.sprs;
        if (rh.safetyTalk != null) next.safetyTalk = rh.safetyTalk;
        if (rh.hasBoxholder != null) next.hasBoxholder = rh.hasBoxholder;
        if (rh.boxholderCount != null) next.boxholderCount = rh.boxholderCount;
        if (Array.isArray(rh.dayFlags)) next.dayFlags = rh.dayFlags;
        if (rh.casedBoxholder != null) next.casedBoxholder = rh.casedBoxholder;
        if (rh.casedBoxholderType != null) next.casedBoxholderType = rh.casedBoxholderType;
        if (rh.casedBoxholderCount != null) next.casedBoxholderCount = rh.casedBoxholderCount;
        if (rh.curtailedLetters != null) next.curtailedLetters = rh.curtailedLetters;
        if (rh.curtailedFlats != null) next.curtailedFlats = rh.curtailedFlats;
        if (rh.dailyLog != null) next.dailyLog = rh.dailyLog;

        if (Object.keys(next).length) {
          updateTodayInputs(next);
        }
      } catch (e) {
        console.warn('[TodayScreen] Could not hydrate today volumes:', e?.message || e);
      }
    };

    hydrate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRouteId, today]);

  useEffect(() => {
    loadActiveSession();
    loadStreetTimeSession();
    loadAmOfficeSession();
    loadOffRouteSession();
    loadCasingSession();
    loadWeekTotal();

    // If the user navigates away (Waypts/History/etc) and comes back,
    // re-check active timers so off-route sessions don't "disappear".
    const onFocus = () => {
      loadStreetTimeSession();
      loadAmOfficeSession();
      loadOffRouteSession();
      loadCasingSession();
    };

    // Also flush any pending volume autosave when the app is backgrounded.
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        flushVolumesAutosave();
        return;
      }
      if (document.visibilityState === 'visible') {
        loadStreetTimeSession();
        loadAmOfficeSession();
        loadOffRouteSession();
        loadCasingSession();
      }
    };

    const onPageHide = () => {
      flushVolumesAutosave();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  useEffect(() => {
    if (!pmOfficeSession) return;

    const interval = setInterval(() => {
      const duration = pmOfficeService.calculateCurrentDuration(pmOfficeSession);
      setPmOfficeTime(duration);
    }, 1000);

    return () => clearInterval(interval);
  }, [pmOfficeSession]);

  useEffect(() => {
    if (!amOfficeSession) return;

    const interval = setInterval(() => {
      const duration = amOfficeService.calculateCurrentDuration(amOfficeSession);
      setAmOfficeTime(duration);
    }, 1000);

    return () => clearInterval(interval);
  }, [amOfficeSession]);

  // ✅ FIXED: Calculate total street time (accumulated + current segment)
  useEffect(() => {
    if (!streetTimeSession) {
      // No active session - just show accumulated time
      setStreetTime(accumulatedStreetSeconds);
      return;
    }

    const interval = setInterval(() => {
      // Total = accumulated from previous segments + current
      // segment, through the shared street-clock math the
      // Street page's strip reads too (build .88, item 87).
      setStreetTime(streetDisplaySeconds({ accumulatedSeconds: accumulatedStreetSeconds, session: streetTimeSession, nowMs: Date.now() }));
    }, 1000);

    return () => clearInterval(interval);
  }, [streetTimeSession, accumulatedStreetSeconds]);

  // NEW: Off-route timer effect
  useEffect(() => {
    if (!offRouteSession) return;

    const interval = setInterval(() => {
      const duration = offRouteService.calculateCurrentDuration(offRouteSession);
      setOffRouteTime(duration);
    }, 1000);

    return () => clearInterval(interval);
  }, [offRouteSession]);

  // Casing timer effect (build .111): same one-second tick; the
  // tick also drives the prediction's pass-through term, which
  // reads the running block's elapsed whole minutes.
  useEffect(() => {
    if (!casingSession) return;

    const interval = setInterval(() => {
      const duration = casingService.calculateCurrentDuration(casingSession);
      setCasingTime(duration);
    }, 1000);

    return () => clearInterval(interval);
  }, [casingSession]);

  // NEW: Banner nudge detection
  useEffect(() => {
    if (!prediction || !prediction.clockOutTime || !streetTimeSession || !routeStarted) {
      setShowBannerNudge(false);
      return;
    }

    // Don't show if already snoozed
    if (bannerSnoozedUntil && Date.now() < bannerSnoozedUntil) {
      return;
    }

    // Check if past predicted end time + 15 minutes
    const predictedEndTime = prediction.clockOutTime;
    const now = new Date();
    const minutesPastPredicted = Math.round((now - predictedEndTime) / 1000 / 60);

    if (minutesPastPredicted >= 15) {
      setShowBannerNudge(true);
    } else {
      setShowBannerNudge(false);
    }
  }, [prediction, streetTimeSession, routeStarted, bannerSnoozedUntil]);

  const loadActiveSession = async () => {
    try {
      const session = await pmOfficeService.getActiveSession();
      // A PM session left open from before today is NOT adopted
      // as today's timer (build .98, checklist item 97): before
      // this build every load adopted it silently and marked
      // the route started, so a forgotten 744 became the next
      // morning's live timer. A stale session now waits on the
      // morning card (StalePmOfficeCard) until the carrier
      // answers, unless he already chose Keep it running for
      // this session on this device, in which case it adopts
      // exactly as before. A same-day session loads exactly as
      // it always has. Nothing here closes anything: the card
      // asks, the carrier decides.
      if (session && isStalePmSession(session)) {
        let keep = false;
        try { keep = !!window.localStorage.getItem(stalePmKeepKey(session.id)); } catch { /* no storage: show the card */ }
        if (!keep) {
          setStalePmSession(session);
          return;
        }
      }
      setStalePmSession(null);
      setPmOfficeSession(session);
      if (session) {
        setNotes(session.notes || '');
        const duration = pmOfficeService.calculateCurrentDuration(session);
        setPmOfficeTime(duration);
        setRouteStarted(true);
      }
    } catch (error) {
      console.error('Error loading active session:', error);
    }
  };

  // Morning card answers (build .98, item 97). Thrown away:
  // the card already deleted the row on the server and showed
  // its own confirmation; the state simply steps aside.
  const handleStalePmThrownAway = () => {
    setStalePmSession(null);
  };

  // Keep it running: record the per-session dismiss on this
  // device (the card does not ask again for this session), then
  // adopt the session as today's timer exactly as a same-day
  // load does, route started and all. Its minutes then belong
  // to the day the carrier ends them on, as they always have.
  const handleStalePmKeepRunning = () => {
    if (!stalePmSession) return;
    try { window.localStorage.setItem(stalePmKeepKey(stalePmSession.id), getLocalDateString()); } catch { /* storage unavailable: the adoption below still stands for this visit */ }
    const session = stalePmSession;
    setStalePmSession(null);
    setPmOfficeSession(session);
    setNotes(session.notes || '');
    setPmOfficeTime(pmOfficeService.calculateCurrentDuration(session));
    setRouteStarted(true);
  };

  const loadAmOfficeSession = async () => {
    try {
      const session = await amOfficeService.getActiveSession();
      setAmOfficeSession(session);
      if (session) {
        const duration = amOfficeService.calculateCurrentDuration(session);
        setAmOfficeTime(duration);
        setRouteStarted(true);
      }
    } catch (error) {
      console.error('Error loading active AM Office session:', error);
    }
  };

  // ✅ COMPLETE loadStreetTimeSession function with debugging
  const loadStreetTimeSession = async () => {
    try {
      const session = await streetTimeService.getActiveSession();
      setStreetTimeSession(session);
      
      const totalMinutes = await offRouteService.getTotalStreetTimeToday(currentRouteId);
      const preload = Math.max(0, Number(useRouteStore.getState().streetPreloadSeconds || 0) || 0);
      // The accumulation math is shared with the Street page's
      // strip (utils/streetClock, build .88): banked segments
      // plus the preload, minus the open segment's elapsed for
      // the accumulated figure; with no open segment the
      // accumulated figure is the whole total.
      setAccumulatedStreetSeconds(streetAccumulatedSeconds({
        totalMinutes,
        preloadSeconds: preload,
        session,
        nowMs: Date.now(),
      }));
      
      if (session) {
        setRouteStarted(true);
      }
      // No active session: the accumulated figure set above is
      // the whole total. IMPORTANT: Do NOT auto-end the day
      // just because there is no currently-running timer.
      // Carriers may stop 721 to run 744, or stop timers
      // briefly, and still need the End Tour flow (EOD report
      // + assistance prompt).
    } catch (error) {
      console.error('Error loading street time session:', error);
    }
  };

  // NEW: Load off-route session
  const loadOffRouteSession = async () => {
    try {
      const session = await offRouteService.getActiveOffRouteSession();
      setOffRouteSession(session);
      if (session) {
        const duration = offRouteService.calculateCurrentDuration(session);
        setOffRouteTime(duration);
      }
    } catch (error) {
      console.error('Error loading off-route session:', error);

      // If we somehow have multiple active sessions, pick the newest so the UI still works.
      try {
        const list = await offRouteService.listActiveOffRouteSessions?.(10);
        const newest = Array.isArray(list) && list.length ? list[0] : null;
        if (newest) {
          setOffRouteSession(newest);
          setOffRouteTime(offRouteService.calculateCurrentDuration(newest));
        }
      } catch {}
    }
  };

  // Casing another route (build .111): load the open block and
  // the day's rows. The rows load is user-scoped (not route-
  // scoped) on purpose: a cold block started before the day's
  // route was chosen still belongs to the morning.
  const loadCasingSession = async () => {
    try {
      const [session, rows] = await Promise.all([
        casingService.getActiveCasingSession(),
        casingService.fetchTodayCasingRows(),
      ]);
      setCasingSession(session);
      setCasingRowsToday(rows || []);
      if (session) {
        setCasingTime(casingService.calculateCurrentDuration(session));
        setCasingOpen(true);
      }
    } catch (error) {
      console.error('Error loading casing session:', error);
    }
  };

  const loadWeekTotal = async () => {
    try {
      const total = await pmOfficeService.getWeekTotal();
      setWeekTotal(total);
    } catch (error) {
      console.error('Error loading week total:', error);
    }
  };

  // Casing-another-route derived values (build .111): today's
  // blocks for the Office card and the End of Day lines, and the
  // prediction pass-through term. The term counts help blocks
  // only (a folded block is his own office time, priced by the
  // office capture instead) and re-derives every minute a block
  // runs, so the leave and finish predictions advance as the
  // casing does, the .106 pass-through treatment.
  const casingTodayEntry = useMemo(
    () => casingByDate(casingRowsToday)[today] || null,
    [casingRowsToday, today]
  );
  const casingMinuteTick = Math.floor(casingTime / 60);
  const casingPredictionMinutes = useMemo(
    () => casingHelpMinutes(casingRowsToday),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [casingRowsToday, casingMinuteTick]
  );

  useEffect(() => {
    // Every run takes the next id, including the no-input run
    // below: starting a newer run supersedes any run still in
    // flight, whenever it happens to finish.
    const runId = predictionRunGuardRef.current.begin();
    async function loadPrediction() {
      const hasInput = todayInputs.dps || todayInputs.flats || todayInputs.letters ||
                       todayInputs.parcels || todayInputs.sprs;

      if (!hasInput) {
        setPrediction(null);
        return;
      }

      const routeConfig = getCurrentRouteConfig();

      const todayMail = {
        dps: todayInputs.dps || 0,
        flats: todayInputs.flats || 0,
        letters: todayInputs.letters || 0,
        parcels: todayInputs.parcels || 0,
        sprs: todayInputs.sprs || 0,
        curtailedLetters: todayInputs.curtailedLetters || 0,
        curtailedFlats: todayInputs.curtailedFlats || 0,
        safetyTalk: todayInputs.safetyTalk || 0,
        // Line 23 counting minutes (build .117, item 134): rides
        // the mail object so the morning capture's inputs record
        // the figure the frozen number contains.
        countingMinutes: countingMinutesOf(todayInputs.dailyLog),
        hasBoxholder: todayInputs.hasBoxholder || false,
        // How many of each kind today carries (Dec 27, 2026, item
        // 59), resolved to the effective counts so the model and
        // the office credit each price every one of them.
        boxholderCount: effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder),
        casedBoxholder: todayInputs.casedBoxholder || false,
        casedBoxholderType: todayInputs.casedBoxholderType || '',
        casedBoxholderCount: effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder),
        // Footage stand-in for the cased boxholder piece count on
        // routes with no total stops on file (Dana, Dec 26, 2026).
        // It rides daily_log, the day's existing JSON store, so the
        // volumes autosave carries it and hydration restores it.
        casedBoxholderFeet: todayInputs.dailyLog?.casedBoxholderFeet || 0,
        // Day flags: today's checks plus this route's definitions, so
        // the per-route model can fit and apply learned flag costs.
        dayFlags: todayInputs.dayFlags || [],
        flagDefs: activeDayFlags(routeDayFlags).map((f) => ({ id: f.id, name: f.name })),
        routeStops: routeConfig?.stops || 0,
      };

      const effectiveStartTime = todayInputs.startTimeOverride || routeConfig?.startTime || '07:30';
      const routeConfigForPrediction = {
        ...routeConfig,
        startTime: effectiveStartTime,
      };
      const routeHistory = history || [];

      // NEW: Gather break status to avoid predicting extra break time if all breaks are done
      const breakState = useBreakStore.getState();
      const breakStatus = {
        lunchActive: breakState.lunchActive || false,
        breakActive: breakState.breakActive || false,
        todaysBreaks: breakState.todaysBreaks || [],
        // Timestamped breaks/lunch, so live waypoint pace never counts
        // a break as slow pace.
        breakEvents: breakState.breakEvents || [],
        loadTruckTime: breakState.loadTruckTime || 0,  // FIXED: Pass actual measured load truck time (in seconds)
        // Actual 722 once captured at route start, so clock-out can
        // move by the office deviation (actual - formula) only.
        actualOfficeMinutes: todayInputs.actualOfficeTime || 0,
      };

      // Weather (TEST BUILD): a throttled background pass keeps this
      // route's history weather-tagged; the prediction context (stored
      // history weather + today's forecast for the route location) is
      // fetched once per route per day and reused across input changes.
      // Any failure degrades to no weather — the prediction still runs.
      let weatherCtx = null;
      if (currentRouteId) {
        const cached = weatherCtxRef.current;
        if (cached && cached.routeId === currentRouteId && cached.date === today) {
          weatherCtx = cached.ctx;
        } else {
          // If today's backfill is due, give it a few seconds before
          // reading weather — reading first meant the newly tagged days
          // only showed up tomorrow. On timeout it keeps running in the
          // background and the prediction goes ahead with what is stored.
          const backfill = maybeAutoBackfillWeather(currentRouteId);
          if (backfill) {
            await Promise.race([
              backfill,
              new Promise((resolve) => setTimeout(resolve, 10000)),
            ]);
          }
          weatherCtx = await getWeatherContextForPrediction(currentRouteId);
          weatherCtxRef.current = { routeId: currentRouteId, date: today, ctx: weatherCtx };
        }
      }

      // History-based expected load for today's package count (the
      // December load pool rule lives in smart-load-monitor, reached
      // through breakStore.getExpectedLoadTimeInfo). The prediction
      // uses it for the projected depart time until an actual load is
      // recorded. Only a value backed by real loading history is
      // passed (info.pool is set); the store's no-history fallback is
      // not used here — predictionService keeps its own formula for
      // that case. Fetched even when the actual load is recorded
      // (Dec 17, 2026): clock-out needs the estimate to move by the
      // deviation (actual - typical), and the pool residuals feed
      // the safe depart margin.
      const packageCount = (todayMail.parcels || 0) + (todayMail.sprs || 0);
      if (packageCount > 0) {
        try {
          if (!loadHistoryRequestedRef.current) {
            const userId = useAuthStore.getState().user?.id;
            if (userId) {
              loadHistoryRequestedRef.current = true;
              await breakState.loadSmartLoadHistory(userId);
            }
          }
          const loadInfo = await breakState.getExpectedLoadTimeInfo(packageCount);
          if (loadInfo && loadInfo.pool && loadInfo.seconds > 0) {
            breakStatus.estimatedLoadMinutes = Math.round(loadInfo.seconds / 60);
            breakStatus.estimatedLoadPool = loadInfo.pool;
            breakStatus.loadResiduals = loadInfo.residuals || [];
          }
        } catch (e) {
          console.warn('[TodayScreen] Expected-load estimate unavailable:', e);
        }
      }

      // Split day (Dana, Dec 24, 2026): once Back to Office has
      // split today, hand the prediction the day's real shape —
      // when the first street run ended (he came back in), the
      // morning office minutes already worked, and the mid-day
      // 722 minutes so far — so the projected leave, depart, and
      // clock-out move later by the street run instead of sitting
      // at the morning guess. Any failure degrades to the normal
      // morning projection; the prediction still runs.
      let splitDayInfo = null;
      if (currentRouteId && isSplitDay(todayInputs)) {
        try {
          const first721 = await streetTimeService.getFirstSessionToday(currentRouteId);
          const backToOfficeTime = first721?.end_time
            ? new Date(first721.end_time)
            : (todayInputs.dailyLog?.splitDayAt ? new Date(todayInputs.dailyLog.splitDayAt) : null);
          if (backToOfficeTime && Number.isFinite(backToOfficeTime.getTime())) {
            splitDayInfo = {
              backToOfficeTime,
              morningOfficeMinutes: todayInputs.actualOfficeTime || 0,
              middayOfficeMinutes: await amOfficeService.getTodayMiddayMinutes(currentRouteId),
            };
          }
        } catch (e) {
          console.warn('[TodayScreen] Split-day projection inputs unavailable:', e?.message || e);
        }
      }

      try {
        const pauseMinutes = Math.round((waypointPausedSeconds || 0) / 60);
        const pred = await calculateFullDayPrediction(todayMail, routeConfigForPrediction, routeHistory, waypoints, currentRouteId, pauseMinutes, breakStatus, weatherCtx, { officeTimeBasis: officeBasis, splitDay: splitDayInfo, casingMinutes: casingPredictionMinutes, countingMinutes: countingMinutesOf(todayInputs.dailyLog) });
        // A newer run started while this one was computing: its
        // result wins. Drop this stale one silently, before it can
        // set the prediction.
        if (!predictionRunGuardRef.current.isNewest(runId)) return;
        setPrediction(pred);

        // No morning capture is written here anymore (Dec 27,
        // 2026, build .62): the capture freezes at the Leave Post
        // Office tap on the Waypoints screen, with the inputs as
        // they stand at leaving, and falls back to the End Tour
        // save below for a day that never gets the tap
        // (utils/morningCapture.js). A prediction run, morning or
        // mid-day, never becomes the capture by itself.
      } catch (error) {
        // A superseded run that fails must not clear the newer
        // run's prediction either.
        if (!predictionRunGuardRef.current.isNewest(runId)) return;
        console.error('[TodayScreen] Error calculating prediction:', error);
        setPrediction(null);
      }
    }

    loadPrediction();
  }, [todayInputs, history, waypoints, currentRouteId, getCurrentRouteConfig, routeDayFlags, officeBasis, casingPredictionMinutes]);

  // Autosave critical volumes to Supabase so mobile state loss can't wipe them.
  const [volumesSaveError, setVolumesSaveError] = useState(null);
  const volumesSaveTimerRef = useRef(null);
  const volumesRetryTimerRef = useRef(null);
  const lastVolumesSavedRef = useRef(null);
  const pendingVolumesPayloadRef = useRef(null);

  const scheduleVolumesAutosave = (nextInputs) => {
    if (!currentRouteId) return;

    const payload = {
      routeId: currentRouteId,
      date: today,
      dps: nextInputs.dps || 0,
      flats: nextInputs.flats || 0,
      letters: nextInputs.letters || 0,
      parcels: nextInputs.parcels || 0,
      sprs: nextInputs.sprs || 0,
      // The scanner total and the split's source ride the autosave
      // too (Dec 27, 2026), so the day's row holds the last total
      // the carrier entered, not just the End Tour one.
      scannerTotal: nextInputs.scannerTotal || 0,
      packagesManuallyUpdated: !!nextInputs.packagesManuallyUpdated,
      safetyTalk: nextInputs.safetyTalk || 0,
      hasBoxholder: nextInputs.hasBoxholder || false,
      boxholderCount: nextInputs.boxholderCount ?? null,
      casedBoxholder: nextInputs.casedBoxholder || false,
      casedBoxholderType: nextInputs.casedBoxholderType || '',
      casedBoxholderCount: nextInputs.casedBoxholderCount ?? null,
      curtailedLetters: nextInputs.curtailedLetters || 0,
      curtailedFlats: nextInputs.curtailedFlats || 0,
      dailyLog: nextInputs.dailyLog || null,
      dayFlags: nextInputs.dayFlags || [],
    };

    pendingVolumesPayloadRef.current = payload;

    // Avoid spamming identical writes.
    const fingerprint = JSON.stringify(payload);
    if (fingerprint === lastVolumesSavedRef.current) return;

    if (volumesSaveTimerRef.current) clearTimeout(volumesSaveTimerRef.current);

    // Save quickly; mobile browsers can reload/evict background tabs unexpectedly.
    volumesSaveTimerRef.current = setTimeout(async () => {
      try {
        await upsertTodayVolumes(payload);
        lastVolumesSavedRef.current = fingerprint;
        setVolumesSaveError(null);
      } catch (e) {
        // Non-fatal: keep UI working even if offline.
        const msg = e?.message || String(e);
        console.warn('[TodayScreen] Volume autosave failed:', msg);
        setVolumesSaveError(msg);

        // If the user stops typing, still keep trying in the background.
        if (volumesRetryTimerRef.current) clearTimeout(volumesRetryTimerRef.current);
        volumesRetryTimerRef.current = setTimeout(async () => {
          try {
            const p = pendingVolumesPayloadRef.current;
            if (!p) return;
            await upsertTodayVolumes(p);
            lastVolumesSavedRef.current = JSON.stringify(p);
            setVolumesSaveError(null);
          } catch (e2) {
            console.warn('[TodayScreen] Volume autosave retry failed:', e2?.message || e2);
            setVolumesSaveError(e2?.message || String(e2));
          }
        }, 15000);
      }
    }, 250);
  };

  const flushVolumesAutosave = async () => {
    const payload = pendingVolumesPayloadRef.current;
    if (!payload) return;
    try {
      await upsertTodayVolumes(payload);
      lastVolumesSavedRef.current = JSON.stringify(payload);
      setVolumesSaveError(null);
    } catch (e) {
      console.warn('[TodayScreen] Volume flush failed:', e?.message || e);
      setVolumesSaveError(e?.message || String(e));
    }
  };

  // Cased boxholder footage (Dana, Dec 26, 2026): on a route with
  // no total stops on file, the carrier enters the boxholder's
  // footage and the credit is estimated from it. The value lives in
  // daily_log, so the volumes autosave below carries it to the
  // day's history row and the morning hydration brings it back,
  // same as the morning prediction snapshot and the split-day mark.
  const handleCasedBoxholderFeetChange = (raw) => {
    const feet = Math.max(0, Number(raw) || 0);
    const nextLog = { ...(todayInputs.dailyLog || {}), casedBoxholderFeet: feet };
    updateTodayInputs({ dailyLog: nextLog });
    scheduleVolumesAutosave({ ...todayInputs, dailyLog: nextLog });
  };

  // Unchecking Cased boxholder clears the day's footage with it, the
  // same way it clears the boxholder size: the day no longer carries
  // a count for a boxholder that was not cased.
  const clearCasedBoxholderFeet = (inputs) => {
    const log = inputs.dailyLog;
    if (!log || log.casedBoxholderFeet == null) return null;
    const nextLog = { ...log };
    delete nextLog.casedBoxholderFeet;
    return nextLog;
  };

  // Day flag check-off: same motion as the boxholder — update today's
  // inputs and let the volumes autosave carry the marks to the day's
  // history row. Checking a boxholder-kind flag also checks the day's
  // boxholder (Dec 27, 2026): the answer was given when the flag was
  // made, so the second check cannot be missed. It is a default, not
  // a lock; applyFlagToggle leaves the boxholder alone on uncheck,
  // and the boxholder row above stays the carrier's to change.
  const handleToggleDayFlag = (flag, checked) => {
    if (!flag?.id) return;
    const { dayFlags: nextFlags, hasBoxholder: nextBoxholder, boxholderCount: nextBoxholderCount } = applyFlagToggle(
      { dayFlags: todayInputs.dayFlags, hasBoxholder: todayInputs.hasBoxholder, boxholderCount: todayInputs.boxholderCount },
      flag,
      checked
    );
    const nextInputs = { ...todayInputs, dayFlags: nextFlags, hasBoxholder: nextBoxholder, boxholderCount: nextBoxholderCount };
    updateTodayInputs({ dayFlags: nextFlags, hasBoxholder: nextBoxholder, boxholderCount: nextBoxholderCount });
    scheduleVolumesAutosave(nextInputs);
  };

  // "+ Add your own": the carrier is standing at the case looking at
  // the extra load, so creation happens right here. A new flag is
  // created already checked for today — today is why they made it.
  const handleAddDayFlag = async () => {
    const name = newFlagName.trim();
    if (!name || !currentRouteId || flagBusy) return;
    setFlagBusy(true);
    try {
      const flag = await createDayFlag(currentRouteId, {
        name,
        usualWeekday: newFlagWeekday === '' ? null : parseInt(newFlagWeekday, 10),
        isBoxholder: newFlagBoxholder === '' ? null : newFlagBoxholder === 'yes',
      });
      if (flag) {
        setRouteDayFlags((prev) => [...prev, flag]);
        handleToggleDayFlag(flag, true);
        setNewFlagName('');
        setNewFlagWeekday('');
        setNewFlagBoxholder('');
        setShowAddFlag(false);
      }
    } finally {
      setFlagBusy(false);
    }
  };

  const handleInputChange = (field, value) => {
    const decimalFields = ['flats', 'letters', 'curtailedFlats', 'curtailedLetters'];
    const isDecimalField = decimalFields.includes(field);
    const numValue = isDecimalField ? (parseFloat(value) || 0) : (parseInt(value) || 0);

    const nextInputs = { ...todayInputs, [field]: numValue };
    updateTodayInputs({ [field]: numValue });

    // Autosave critical volume-ish fields (plus curtailed counts).
    if (['dps', 'flats', 'letters', 'parcels', 'sprs', 'safetyTalk', 'curtailedLetters', 'curtailedFlats'].includes(field)) {
      scheduleVolumesAutosave(nextInputs);
    }
  };

  // Counted by hand (build .115, checklist item 131): the day's
  // mail count mode, read off the day's log stamp. During an
  // inspection every piece is hand counted, so the letters and
  // flats fields take piece counts instead of feet; the stamp
  // holds the exact pieces and the feet fields keep holding the
  // footage those pieces convert to, so the prediction below
  // (and everything downstream) reads the day unchanged. The
  // mode is per day: it lives in the day's own log, nowhere else.
  const volumeCount = volumeCountOf(todayInputs.dailyLog);
  const handCounted = !!volumeCount;

  const handleVolumeCountMode = (mode) => {
    const patch = volumeCountPatch(todayInputs, mode);
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  const handlePiecesChange = (field, raw) => {
    const patch = volumeCountPiecesPatch(todayInputs, field, raw);
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  // The 1838-C mark and its Line 23 counting minutes (build
  // .117, checklist items 133 + 134): the mark is one checkbox
  // among the day's other marks, read off the day's log stamp.
  // Checking it reveals the counting field (in the Safety/
  // Training area below, in red); the minutes ride the same
  // stamp, carve out of the day's office time at every surface
  // that derives it, and pass through to the morning estimate
  // by their full amount. Unchecking removes the stamp whole,
  // so minutes entered under it stop having any effect.
  const countMark = countMarkOf(todayInputs.dailyLog);
  const countMarked = !!countMark;

  const handleCountMarkToggle = (checked) => {
    const patch = countMarkPatch(todayInputs, { marked: checked });
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  const handleCountingMinutesChange = (raw) => {
    const patch = countMarkPatch(todayInputs, { countingMinutes: parseInt(raw, 10) || 0 });
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  // The 3999 day (build .118, checklist item 132): one checkbox
  // among the day's marks, a stamp on the day's log. Checking it
  // asks the waypoints question first (Dana's ruling: "Do you
  // want to use your waypoints today? Yes or no"); the stamp is
  // written with the answer, so the day is never marked without
  // its choice. Unchecking removes the stamp whole. A no answer
  // runs the two-tap day (the Street screen's Leave / Return
  // buttons, the safeguard doors below, and the End of Day
  // breaks/lunch questions); a yes runs the day normally.
  const examination = examinationOf(todayInputs.dailyLog);
  const examMarked = !!examination;
  const examNoWaypoints = isExaminationNoWaypoints(todayInputs.dailyLog);

  const handleExaminationToggle = (checked) => {
    if (checked) {
      setExamPromptOpen(true);
      return;
    }
    setExamPromptOpen(false);
    const patch = examinationPatch(todayInputs, { marked: false });
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  const handleExaminationWaypointsAnswer = (useWaypoints) => {
    setExamPromptOpen(false);
    const patch = examinationPatch(todayInputs, { marked: true, waypoints: useWaypoints });
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
  };

  // The street-start void (build .118, item 132; no-waypoints
  // 3999 days only): the carrier tapped Out to Street too soon.
  // The 721 row is DELETED outright (streetTimeService
  // .deleteSession), never ended — an ended row's minutes bank
  // into the day through getTotalStreetTimeToday and would
  // quietly ride the real start later. The local clearing
  // mirrors Cancel Route's street half; the morning capture is
  // cleared with it, so the real Start Route recaptures the
  // office time as if the tap never happened.
  const handleVoidStreetStart = async () => {
    if (!streetTimeSession || streetTimeSession.end_time) return;
    if (!confirm(EXAMINATION_VOID_START_CONFIRM)) return;
    try {
      await streetTimeService.deleteSession(streetTimeSession.id);
    } catch (e) {
      console.error('Could not void the street start:', e);
      alert('That start is still on the server. Check your connection and try again; nothing was taken off.');
      return;
    }
    setStreetTimeSession(null);
    setRouteStarted(false);
    setStreetTime(0);
    setAccumulatedStreetSeconds(0);
    setStreetPreloadSeconds(0);
    setCompletedStreetTimeMinutes(null);
    setStreetStartTime(null);
    updateTodayInputs({
      streetTimerStartTime: null,
      leaveOfficeTime: '',
      actualOfficeTime: 0,
    });
  };

  // The return mistake door (build .118, item 132; no-waypoints
  // 3999 days only): the carrier tapped Back from Route too
  // soon, which ended the 721 and started the 744. Voiding the
  // tap deletes the just-started 744 and un-ends the SAME 721
  // row (streetTimeService.resumeSession), so the street clock
  // picks up from its original start with its elapsed intact —
  // not a restart from zero (Dana confirmed the behavior). The
  // day then runs NORMALLY (his ruling: voiding restores the
  // full street screen and every function), so the stamp's
  // waypoints answer flips to yes in the same breath; the mark
  // itself, and everything it does to learning and grading,
  // stays exactly as it was.
  const handleVoidStreetReturn = async () => {
    if (!examReturn || !pmOfficeSession || examReturn.pmSessionId !== pmOfficeSession.id) return;
    if (!confirm(EXAMINATION_RETURN_MISTAKE_CONFIRM)) return;
    try {
      await pmOfficeService.deleteSession(examReturn.pmSessionId);
      await streetTimeService.resumeSession(examReturn.streetSessionId);
    } catch (e) {
      console.error('Could not void the return tap:', e);
      alert('That tap is still on the server. Check your connection and try again; nothing was changed.');
      return;
    }
    rememberExamReturn(null);
    setPmOfficeSession(null);
    setPmOfficeTime(0);
    setBackToOffice744Flag(false);
    const patch = examinationPatch(todayInputs, { waypoints: true });
    updateTodayInputs(patch);
    scheduleVolumesAutosave({ ...todayInputs, ...patch });
    await loadStreetTimeSession();
    await loadActiveSession();
  };

  // Double cased (build .111, item 129): start a casing block.
  // The route is named by the picked route chip when one is
  // picked, else by the typed number; both ride the row's
  // metadata. Starting needs no day and no route started: the
  // row's home is the Office screen's current route, and the
  // Start Route attach settles which day it belongs to.
  const handleStartCasing = async () => {
    try {
      const picked = casingPickedRouteId ? (routes || {})[casingPickedRouteId] : null;
      const named = (casingRouteInput || '').trim() || (picked?.routeNumber || '');
      const session = await casingService.startCasingSession({
        routeId: currentRouteId || null,
        casingRoute: named || null,
        casingRouteId: casingPickedRouteId || null,
      });
      setCasingSession(session);
      setCasingTime(0);
      setCasingOpen(true);
      await loadCasingSession();
    } catch (error) {
      console.error('Error starting casing timer:', error);
      alert('Could not start the casing timer. Check your connection and try again.');
    }
  };

  // End casing: the block is recorded and the carrier is back
  // on his own route with no second tap. His morning office
  // time is a derivation, never a running timer, so nothing
  // needs resuming: the block stops growing, and the carve at
  // Start Route keeps it out of his office time.
  const handleEndCasing = async () => {
    try {
      await casingService.endCasingSession();
      setCasingSession(null);
      setCasingTime(0);
      setCasingRouteInput('');
      setCasingPickedRouteId(null);
      await loadCasingSession();
    } catch (error) {
      console.error('Error ending casing timer:', error);
      alert('Could not end the casing timer. It is still running; try again when you have signal.');
    }
  };

  const handleStartRoute = async () => {
    try {
      if (!currentRouteId) {
        alert('Please set up your route first.\n\nGo to Settings → Create Route to configure your route details.');
        return;
      }

      // Casing backstop (build .111, item 129 ruling 6): Start
      // Route closes a casing timer left running, at this
      // moment, stamped so the End of Day Report flags the
      // closure (the .110 backstop treatment). There is no
      // expected-time prompt on this timer by design. A fresh
      // read decides; the screen's state is the fallback.
      let casingOpenNow = casingSession;
      try {
        casingOpenNow = (await casingService.getActiveCasingSession()) || casingOpenNow;
      } catch { /* keep the screen's state */ }
      if (casingOpenNow) {
        try {
          await casingService.endCasingSession({ autoEnded: 'start_route' });
          setCasingSession(null);
          setCasingTime(0);
        } catch (e) {
          console.warn('Could not close the casing timer at Start Route:', e?.message || e);
        }
      }

      const preRouteLoadingMinutes = useRouteStore.getState().preRouteLoadingMinutes || 0;

      if (preRouteLoadingMinutes > 0) {
      }

      // Street minutes already banked today, from earlier segments
      // of a split day (Back to Office). Read BEFORE the new segment
      // starts: the on-screen total is accumulated + current segment,
      // so the accumulation must carry every finished segment or the
      // display (and the End Tour total built from it) counts only
      // this run until the next reload (Dec 24, 2026 fix; this is
      // the same total loadStreetTimeSession rebuilds on refresh).
      let priorStreetMinutes = 0;
      try {
        priorStreetMinutes = await offRouteService.getTotalStreetTimeToday(currentRouteId);
      } catch {}

      // Start 721 street time at the actual leave moment (button press)
      const session = await streetTimeService.startSession(currentRouteId, 0);
      setStreetTimeSession(session);

      // If user tracked load truck before leaving, include it in totals without backdating leave time.
      const preloadSeconds = Math.max(0, Math.round(preRouteLoadingMinutes * 60));
      // A split day's second start must not wipe the morning's
      // load-truck preload either; it rides the day total all day.
      const carriedPreloadSeconds = Math.max(preloadSeconds, Number(streetPreloadSeconds || 0) || 0);
      setStreetPreloadSeconds(carriedPreloadSeconds);
      const accumulatedSeconds = streetAccumulatedSeconds({ totalMinutes: priorStreetMinutes, preloadSeconds: carriedPreloadSeconds, session: null, nowMs: Date.now() });
      setAccumulatedStreetSeconds(accumulatedSeconds);
      setStreetTime(accumulatedSeconds);

      setCompletedStreetTimeMinutes(null);
      setStreetStartTime(null);
      setRouteStarted(true);
      setCompletedStreetTimeMinutes(null);
      setStreetStartTime(null);
      setRouteStarted(true);

      // Only the FIRST street start of the day ends the morning 722.
      // A split day's later starts must not recapture office time
      // from the route start time; that would bury the morning plus
      // the mid-day casing under one giant "office" number.
      if (todayInputs.streetTimerStartTime) {
        if (preRouteLoadingMinutes > 0) {
          useRouteStore.getState().setPreRouteLoadingMinutes(0);
        }
        // A restart lands on the Street page too (build
        // .91, checklist item 92: every Start Route lands
        // there); no pop-up on this path, so the landing
        // happens right here. (The fork's street arm never
        // reaches this branch: the load card is gated to
        // before the first start.)
        landFromStartRoute();
        return;
      }

      // Capture the actual "leave office" moment (721 start) as the end of 722 (AM office) for today.
      const leaveDate = new Date(session.start_time);
      const actualLeaveHHMM = leaveDate.toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
      });

      const routeConfig = getCurrentRouteConfig();
      const startTimeStr = todayInputs.startTimeOverride || routeConfig?.startTime || '07:30';

      const parseHHMMToMinutes = (timeStr) => {
        const match = String(timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
        if (!match) return 0;
        const h = parseInt(match[1], 10);
        const m = parseInt(match[2], 10);
        return (h * 60) + m;
      };

      const startMinutes = parseHHMMToMinutes(startTimeStr);
      const leaveMinutes = (leaveDate.getHours() * 60) + leaveDate.getMinutes();
      let officeMinutes = leaveMinutes - startMinutes;
      if (officeMinutes < 0) officeMinutes += 1440;

      // Load truck time should be treated as street time (721), not 722.
      // So subtract any pre-route loading minutes from the captured office time.
      let adjustedOfficeMinutes = Math.max(0, officeMinutes - preRouteLoadingMinutes);

      // Casing another route (build .111, item 129): settle the
      // morning's casing blocks onto the route just started and
      // carve them out of the captured office time. The attach
      // marks the Q3 fold (a block naming THIS route folds in as
      // his own office time); help blocks come out of the span,
      // so the captured actualOfficeTime, the office deviation
      // the prediction learns from, the Back to Office morning
      // segment, and the End Tour office_time all hold own-route
      // minutes only, from this moment on. Best effort: a failed
      // attach or read leaves the uncarved capture, and the End
      // Tour fallback carve still runs when this capture is not
      // the figure the save uses.
      try {
        const attached = await casingService.attachCasingRowsToRoute(
          currentRouteId, routeConfig?.routeNumber || null);
        const rowsForCarve = attached.length ? attached : await casingService.fetchTodayCasingRows();
        if (rowsForCarve.length) {
          setCasingRowsToday(rowsForCarve);
          const spanStart = new Date(leaveDate);
          spanStart.setHours(0, 0, 0, 0);
          adjustedOfficeMinutes = carveOfficeMinutes(
            adjustedOfficeMinutes, rowsForCarve,
            spanStart.getTime() + startMinutes * 60000, leaveDate.getTime());
        }
      } catch (e) {
        console.warn('Casing attach/carve at Start Route failed:', e?.message || e);
      }

      // Counting mail on an 1838-C day (build .117, item 134):
      // the day's typed Line 23 minutes sit inside this same
      // span and are not casing, so they come out of the
      // captured office time here too. The figure carved is
      // remembered (countingCarvedMinutes) so the End Tour save
      // can settle the day on the FINAL figure if the carrier
      // corrects the count later in the day.
      const countingCarvedAtCapture = countingMinutesOf(todayInputs.dailyLog);
      if (countingCarvedAtCapture > 0) {
        adjustedOfficeMinutes = carveCountingMinutes(adjustedOfficeMinutes, todayInputs.dailyLog);
      }

      updateTodayInputs({
        streetTimerStartTime: session.start_time,
        leaveOfficeTime: actualLeaveHHMM,
        actualOfficeTime: Math.round(adjustedOfficeMinutes),
        countingCarvedMinutes: countingCarvedAtCapture,
        // leave casingWithdrawalMinutes for user to enter (optional)
      });

      // Start Route pop-up: freeze the morning's projected leave
      // (the safe, load-included time the Leave Office card
      // prints) beside the actual leave just recorded, and show
      // the pair once. Only this first-start branch reaches
      // here: a split day's later starts returned at the guard
      // above, so restarts and Back to Office never re-pop it.
      setStartRoutePopup(buildStartRouteSnapshot(prediction, session.start_time));

      if (preRouteLoadingMinutes > 0) {
      }

      if (preRouteLoadingMinutes > 0) {
        useRouteStore.getState().setPreRouteLoadingMinutes(0);
      }
      // Keep streetPreloadSeconds for the rest of the day so it never disappears from the 721 timer.
      // It will be reset on route completion/cancel and at the next daily reset.

    } catch (error) {
      console.error('Error starting route:', error);
      alert(error.message || 'Failed to start street time tracking');
    }
  };

  // Start Route pop-up OK: close it and land on the Street
  // page (build .91, checklist item 92). Through build .85
  // this went straight to the Street screen (Dana's Dec 27,
  // 2026 ruling); build .86 replaced it with the Office
  // street timer; on the Dec 29, 2026 night call Dana
  // reversed .86 for Start Route: OK lands on the Street
  // page every time, like the fork path has since .88.
  const handleStartRoutePopupOk = () => {
    setStartRoutePopup(null);
    landFromStartRoute();
  };

  // Stop Loading fork (build .88, checklist item 86), Office
  // door: ending a load from the Office card below asks the
  // fork's question. The casing arm is the load end that
  // already happened and nothing more (morning office time is
  // derived; nothing needs to start for casing to count). The
  // street arm runs Start Route whole, snapshot pop-up
  // included (Dana's rulings, Dec 29, 2026); its landing is
  // the Street page, which since build .91 is where every
  // Start Route lands, so the arm needs no special marking.
  const handleOfficeEndLoadTruck = async () => {
    // Pass routeStore so loading time is saved for 721 street time.
    await endLoadTruck(authUser?.id, useRouteStore);
    setShowLoadFork(true);
  };

  // Build .110 (checklist item 122): the running load's void.
  // FINISH LOADING was the only exit, and finishing records the
  // load; this throws a mistaken start away instead, the same
  // discard lunch and breaks have.
  const handleOfficeVoidLoadTruck = async () => {
    if (!confirm("Void this load timer? It comes out of today's record completely.")) return;
    await cancelLoadTruck();
  };

  const handleLoadForkCasing = () => {
    setShowLoadFork(false);
  };

  const handleLoadForkStreet = () => {
    setShowLoadFork(false);
    handleStartRoute();
  };

  // The same fork's street arm, tapped on the Timers tab,
  // used to leave the rw-fork-start-route flag and switch to
  // this tab; run it here, once, while the flag is fresh. A
  // stale flag (an app closed mid-handoff) is dropped, never
  // acted on: a route must not start itself on a later open.
  // Build .92 closed the Timers door, so nothing sets the
  // flag anymore; the consumer stays, inert, on the same
  // footing as the setter-less rw-focus-street flag above.
  const forkStartConsumedRef = useRef(false);
  useEffect(() => {
    if (forkStartConsumedRef.current) return;
    let raw = null;
    try { raw = sessionStorage.getItem(FORK_START_ROUTE_FLAG); } catch {}
    if (!raw) return;
    try { sessionStorage.removeItem(FORK_START_ROUTE_FLAG); } catch {}
    forkStartConsumedRef.current = true;
    const tappedAt = Number(raw) || 0;
    if (!tappedAt || Date.now() - tappedAt > FORK_START_ROUTE_MAX_AGE_MS) return;
    if (routeStarted) return;
    handleStartRoute();
  }, []);

  // Office load card support: the expected-load line reads the
  // same smart-load history the Timers card reads, and the
  // running card shows the same December-aware estimate.
  useEffect(() => {
    if (authUser?.id) {
      loadSmartLoadHistory(authUser.id);
    }
  }, [authUser?.id, loadSmartLoadHistory]);

  useEffect(() => {
    if (loadTruckActive && loadTruckPackageCount > 0) {
      getExpectedLoadTimeInfo(loadTruckPackageCount).then((info) => {
        setOfficeExpectedMins(Math.floor(info.seconds / 60));
        setOfficeExpectedPool(info.pool);
      });
    }
  }, [loadTruckActive, loadTruckPackageCount, getExpectedLoadTimeInfo]);

  const formatLoadClock = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // The Office load card's count-box prefill (build .93,
  // checklist item 94, the other half of Dana's "either one
  // should update"): the latest load count entered today
  // wins when there is one (the .69 latest-total rule: a
  // second load starts from the day's standing total);
  // otherwise today's scanner total, when one is entered,
  // so a total typed into Morning Inputs is already sitting
  // in the box. The carrier can always type over it, and
  // starting the load uses the number the box shows.
  const officeCountPrefill = loadCountPrefill(loadDay, getLocalDateString(), todayInputs.scannerTotal);
  const officeCountShown = officeCountEdited
    ? officePackageCount
    : officeCountPrefill > 0
      ? String(officeCountPrefill)
      : '';

  const handleOfficeStartLoadTruck = async () => {
    const count = parseInt(officeCountShown, 10);
    if (await startLoadTruck(count)) {
      setOfficePackageCount('');
      setOfficeCountEdited(false);
      // Load count -> Morning Inputs SCANNER TOTAL (build
      // .93, checklist item 94). Dana phone-checked build
      // .90, which wrote the count into parcels, and
      // corrected what the count is: his total package
      // number, parcels and SPRs together, the number the
      // scanner gives him. So the start writes today's
      // scannerTotal through the Scanner Total field's own
      // patch (scannerTotalPatchForValue, utils/sprSplit),
      // exactly as if the carrier had typed the number into
      // the field: with no manual split the total auto-splits
      // at the learned share; with a manual split the
      // carrier's parcels are kept and SPRs take the
      // remainder of the new total. The load path names
      // neither parcels nor sprs itself, so it cannot land
      // the day anywhere a typed total would not. It rides
      // the field's own save path (updateTodayInputs plus
      // the volumes autosave), so the day's row, the
      // frozen-capture inputs, and every derived consumer
      // read the one number. A second load's count replaces
      // the total, never adds (the .69 rule). A refused
      // count (the store's boolean) syncs nothing, and
      // nothing syncs on load end or on a recovered load:
      // this handler is the only road in.
      const patch = scannerTotalPatchForValue(todayInputs, count, sprShare.share);
      updateTodayInputs(patch);
      scheduleVolumesAutosave({ ...todayInputs, ...patch });
    }
  };

  const handleCancelRoute = async () => {
    // Cancel Route takes the 744 with it (build .98, checklist
    // item 97): before this build the handler stopped the 721
    // and a mid-day 722 and cleared route state, but never
    // touched the PM office session, so a cancelled day's 744
    // kept running and was re-adopted on the next load. An open
    // PM session (the adopted one, or a stale one still waiting
    // on the morning card) is now DELETED, never ended: a
    // cancelled route's 744 has no day to belong to, and any
    // duration written on it would leak into the uncapped week
    // totals. The confirm names the 744 only when one is open.
    const pmOpen = pmOfficeSession || stalePmSession;
    // Build .110 (checklist item 120): an off-route session left
    // running is named in the confirm and ENDED as part of the
    // cancel, recording the help time for real (voiding a
    // mistaken session is item 119's door, used before
    // cancelling). Before this build the cancel never touched
    // it, so a live 732/736 kept accruing against a day that no
    // longer existed. A fresh read decides; the screen's state
    // is the fallback if the read fails.
    let offRouteOpen = offRouteSession;
    try {
      offRouteOpen = (await offRouteService.getActiveOffRouteSession()) || offRouteOpen;
    } catch { /* keep the screen's state */ }
    const offRouteName = offRouteOpen
      ? (offRouteOpen.code === '732' ? 'collections (732)' : 'relay assistance (736)')
      : null;
    // Build .111 (item 129): the same treatment for a casing
    // block left running. It cannot normally be open here (Start
    // Route closes it first), but a day cancelled out from under
    // it ends it and records the block, never strands it.
    let casingOpenNow = casingSession;
    try {
      casingOpenNow = (await casingService.getActiveCasingSession()) || casingOpenNow;
    } catch { /* keep the screen's state */ }
    const baseConfirm = pmOpen
      ? 'Cancel route start? This will stop the 721 and 744 timers. Your mail volume data will be kept.'
      : 'Cancel route start? This will stop the 721 timer. Your mail volume data will be kept.';
    if (!confirm(offRouteOpen
      ? `${baseConfirm}\n\nThe ${offRouteName} timer is still running. Cancelling ends it too, and its time is recorded.`
      : casingOpenNow
        ? `${baseConfirm}\n\nThe casing timer is still running. Cancelling ends it too, and its time is recorded.`
        : baseConfirm)) {
      return;
    }

    if (casingOpenNow) {
      try {
        await casingService.endCasingSession();
      } catch (e) {
        console.error('Could not end casing session on cancel:', e);
      }
      setCasingSession(null);
      setCasingTime(0);
      loadCasingSession();
    }

    // End the off-route session first, while its record of what
    // it paused is intact. Street is not resumed (the day is
    // being cancelled; a resumed segment would be a new timer
    // with no day to belong to). A 744 this session paused
    // resumes inside the end and is deleted with the rest below.
    let offRouteEndFailed = false;
    if (offRouteOpen) {
      try {
        await offRouteService.endOffRouteActivity({ resumeStreet: false });
      } catch (e) {
        console.error('Could not end off-route session on cancel:', e);
        offRouteEndFailed = true;
      }
      setOffRouteSession(null);
      setOffRouteTime(0);
    }

    try {
      // If 721 was started, stop it so the timer doesn't keep running.
      if (streetTimeSession && !streetTimeSession.end_time) {
        await streetTimeService.endSession(streetTimeSession.id);
      }
      // Same for a mid-day 722 segment left running.
      if (amOfficeSession && !amOfficeSession.end_time) {
        await amOfficeService.endSession(amOfficeSession.id);
        setAmOfficeSession(null);
        setAmOfficeTime(0);
      }
    } catch (e) {
      console.warn('Could not stop 721 timer on cancel:', e);
      // Continue clearing local UI state anyway.
    }

    // The 744 delete is verified on the server (deleteSession
    // reads the row back). If it does not go through, the local
    // state still clears (the cancel stands), the failure is
    // said out loud below, and the surviving row is its own
    // flag: the next load either re-adopts it (same-day) or
    // offers it on the morning card (stale), so the carrier is
    // asked about that timer again instead of it running
    // silently. A 744 paused by off-route work is deleted the
    // same way; the off-route session itself was ended above
    // (build .110, item 120), its help time recorded.
    let pmDeleteFailed = false;
    if (pmOpen) {
      try {
        await pmOfficeService.deleteSession(pmOpen.id);
      } catch (e) {
        console.error('Could not delete PM office session on cancel:', e);
        pmDeleteFailed = true;
      }
      setPmOfficeSession(null);
      setPmOfficeTime(0);
      setStalePmSession(null);
    }

    setBackToOffice744Flag(false);
    setRouteStarted(false);
    setStreetPreloadSeconds(0);
    setStreetTimeSession(null);
    setStreetTime(0);
    setAccumulatedStreetSeconds(0);
    setCompletedStreetTimeMinutes(null);
    setStreetStartTime(null);
    // A cancelled day leaves no return record behind (build .118).
    rememberExamReturn(null);

    // Clear today-only captured clock times so the next start is clean.
    updateTodayInputs({
      streetTimerStartTime: null,
      leaveOfficeTime: '',
      actualOfficeTime: 0,
    });

    if (pmDeleteFailed) {
      alert('The route is cancelled, but the PM office timer is still on the server. Open RouteWise again when you have signal and it will ask you about that timer.');
    }

    if (offRouteEndFailed) {
      alert('The route is cancelled, but the off-route timer could not be ended. It is still on the off-route card; end it there when you have signal.');
    }
  };

  const totalStreetMinutesFromEnded = (endedSession, accumulatedSeconds) => {
    const segSeconds = endedSession?.duration_seconds != null
      ? Number(endedSession.duration_seconds || 0)
      : (Number(endedSession?.duration_minutes || 0) * 60);
    const totalSeconds = Math.max(0, Math.floor(Number(accumulatedSeconds || 0) + segSeconds));
    return Math.round(totalSeconds / 60);
  };

  const handleStartPmOffice = async () => {
    try {
      let streetTimeEnded = false;
      let durationMinutes = 0;
      const endedStreetSession = streetTimeSession;

      if (streetTimeSession && !streetTimeSession.end_time) {
        const endedSession = await streetTimeService.endSession(streetTimeSession.id);
        durationMinutes = totalStreetMinutesFromEnded(endedSession, accumulatedStreetSeconds);
        setCompletedStreetTimeMinutes(durationMinutes);
        setStreetStartTime(streetTimeSession.start_time);
        setStreetTime(0);
        setStreetTimeSession(null);
        streetTimeEnded = true;
      }

      if (!streetTimeEnded) {
      }

      const session = await pmOfficeService.startSession(notes || null);
      setPmOfficeSession(session);
      // The return record (build .118, item 132): on a
      // no-waypoints 3999 day this tap IS the Back from Route
      // tap, so the pair (the 721 it just ended, the 744 it
      // just started) is remembered for the mistake door on
      // the PM card. Any other day, and any 744 that did not
      // end a street segment, leaves no record.
      if (streetTimeEnded && endedStreetSession && examNoWaypoints) {
        rememberExamReturn({
          streetSessionId: endedStreetSession.id,
          pmSessionId: session.id,
        });
      }
      // Land on the 744 timer just started (build .86, checklist
      // item 83): every Start 744 path runs through here — the PM
      // card's button, the finish fork's Start 744, and Back to
      // Office's 744 choice alike.
      focusPmOfficeTimer();
    } catch (error) {
      console.error('Error starting PM Office:', error);
      alert(error.message || 'Failed to start PM Office timer');
    }
  };

  // --- Back to Office split day (Dana, Dec 24, 2026) -----------------
  // The 744-from-Back-to-Office flag: only a 744 started through
  // this flow grows a Back Out button. It lives in sessionStorage so
  // a refresh mid-segment keeps the distinction; the plain end-of-day
  // Start 744 clears it.
  const setBackToOffice744Flag = (on) => {
    setBackToOffice744(on);
    try {
      if (on) sessionStorage.setItem('rw-back-to-office-744', '1');
      else sessionStorage.removeItem('rw-back-to-office-744');
    } catch {}
  };

  const handleStartPmOfficeNormal = async () => {
    setBackToOffice744Flag(false);
    await handleStartPmOffice();
  };

  /**
   * Back to Office: bank the running street segment, persist the
   * morning 722 as a real segment (before any mid-day 722 exists, so
   * the history synthesis cannot lose it), then ask the carrier what
   * the trip back in is for. The split-day stamp is NOT written
   * here (build .110, checklist item 117): it used to land at this
   * tap, before the choice, so backing out with "Never mind" still
   * cost the day its street learning. It now lands in the two
   * committing choices below (stampSplitDay), and Never Mind
   * leaves the day unsplit.
   */
  const handleBackToOffice = async () => {
    try {
      if (!streetTimeSession || streetTimeSession.end_time) return;

      const endedSession = await streetTimeService.endSession(streetTimeSession.id);
      const durationMinutes = totalStreetMinutesFromEnded(endedSession, accumulatedStreetSeconds);
      setCompletedStreetTimeMinutes(durationMinutes);
      setStreetStartTime(streetTimeSession.start_time);
      setStreetTime(0);
      setStreetTimeSession(null);

      try {
        const first721 = await streetTimeService.getFirstSessionToday(currentRouteId);
        if (first721?.start_time) {
          const routeConfig = getCurrentRouteConfig();
          const startTimeStr = todayInputs.startTimeOverride || routeConfig?.startTime || '07:30';
          let morningMinutes = Number(todayInputs.actualOfficeTime || 0) || 0;
          if (morningMinutes <= 0) {
            morningMinutes = deriveOfficeTimeMinutes(startTimeStr, first721.start_time);
          }
          if (morningMinutes > 0) {
            const startIso = new Date(`${today}T${startTimeStr}:00`).toISOString();
            await amOfficeService.ensureMorningSegment(currentRouteId, {
              startIso,
              endIso: first721.start_time,
              minutes: morningMinutes,
            });

            // If the morning capture was lost (phone storage wiped
            // mid-day, the case the hydrate effect defends against),
            // restore it from the same database facts. Without this,
            // the Back Out street start would look like a first start
            // and recapture office time all the way from route start
            // to the second departure.
            if (!todayInputs.streetTimerStartTime) {
              updateTodayInputs({
                streetTimerStartTime: first721.start_time,
                leaveOfficeTime: new Date(first721.start_time).toLocaleTimeString('en-US', {
                  hour12: false,
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                actualOfficeTime: morningMinutes,
              });
            }
          }
        }
      } catch (e) {
        console.warn('[TodayScreen] Could not persist morning 722 segment:', e?.message || e);
      }

      setShowBackToOfficeChoice(true);
    } catch (error) {
      console.error('Error going back to office:', error);
      alert(error.message || 'Failed to pause street time');
    }
  };

  // The split-day stamp (build .110, checklist item 117): the
  // same write-through the volumes autosave uses, so the marker
  // is durable in route_history even if the day never reaches
  // End Tour cleanly. Called only by the two committing Back to
  // Office choices; withSplitDay keeps the first stamp, so a
  // second trip in never moves it.
  const stampSplitDay = () => {
    const nextLog = withSplitDay(todayInputs.dailyLog, new Date().toISOString());
    updateTodayInputs({ dailyLog: nextLog });
    scheduleVolumesAutosave({ ...todayInputs, dailyLog: nextLog });
  };

  const handleBackToOffice722 = async () => {
    // The pick is the commitment (item 117): the stamp lands
    // here, not on the Back to Office tap that opened the
    // choice, and not in handleBackToOffice.
    stampSplitDay();
    try {
      const session = await amOfficeService.startSession(currentRouteId);
      setAmOfficeSession(session);
      setShowBackToOfficeChoice(false);
    } catch (error) {
      console.error('Error starting AM Office segment:', error);
      alert(error.message || 'Failed to start AM Office timer');
    }
  };

  const handleBackToOffice744 = async () => {
    stampSplitDay();
    setBackToOffice744Flag(true);
    setShowBackToOfficeChoice(false);
    await handleStartPmOffice();
  };

  /**
   * Back Out to Street: close whichever office segment the Back to
   * Office flow opened, then start the next 721 segment. A 722
   * segment ENDS (its minutes are banked as office time). A 744
   * PAUSES instead of ending: the same session resumes when the
   * carrier is back in for the night, and pmOfficeService
   * already keeps paused time out of its duration. Also serves as
   * the choice prompt's "never mind" path, where no office segment
   * is running yet and only the street start happens.
   *
   * Build .110 (checklist item 116): the 744 pause no longer
   * requires the Back-to-Office flag. A plainly started 744 (the
   * Route In Progress card's Start 744, the fork's Start 744)
   * clears the flag, and its card offered no way back to street
   * at all, so any street work after a mistaken Start 744 landed
   * in the 744 bucket. The PM card now shows this door for every
   * running 744, and this handler pauses whichever 744 is
   * running, flagged or not.
   */
  const handleBackOutToStreet = async () => {
    try {
      // Heading back out accepts the return that started this
      // 744 (build .118): the mistake door closes — its void
      // would un-end a segment this new street run builds on.
      rememberExamReturn(null);
      if (amOfficeSession) {
        await amOfficeService.endSession(amOfficeSession.id);
        setAmOfficeSession(null);
        setAmOfficeTime(0);
      }
      if (pmOfficeSession) {
        if (!pmOfficeSession.is_paused) {
          await pmOfficeService.pauseSession(pmOfficeSession.id);
        }
        setBackToOffice744Flag(false);
        await loadActiveSession();
      }
      setShowBackToOfficeChoice(false);
      await handleStartRoute();
    } catch (error) {
      console.error('Error going back out to street:', error);
      alert(error.message || 'Failed to restart street time');
    }
  };

  const handleEndOffRouteNow = async () => {
    try {
      await offRouteService.endOffRouteActivity(offRouteSession?.id || null);
      await loadOffRouteSession();
      await loadStreetTimeSession();
      // A 744 paused for this off-route work resumed inside the
      // end (build .86); reload it so the PM card shows it running.
      await loadActiveSession();

      // If a stray duplicate is still active, clean it up.
      try {
        const list = await offRouteService.listActiveOffRouteSessions?.(5);
        if (Array.isArray(list) && list.length) {
          await offRouteService.forceEndAllActiveOffRouteSessions?.();
          await loadOffRouteSession();
        }
      } catch {}
    } catch (error) {
      console.error('Error ending off-route activity:', error);
      alert(error.message || 'Failed to end activity');
      try {
        await loadOffRouteSession();
        await loadStreetTimeSession();
      } catch {}
    }
  };

  const handleStopPmOffice = async () => {
    if (!pmOfficeSession) return;

    try {
      await pmOfficeService.endSession(pmOfficeSession.id, notes);
      setPmOfficeSession(null);
      setPmOfficeTime(0);
      setNotes('');
      setShowNotes(false);
      setBackToOffice744Flag(false);
      // Stopping the 744 accepts the return (build .118): the
      // mistake door's window closes with it.
      rememberExamReturn(null);
    } catch (error) {
      console.error('Error ending PM Office:', error);
      alert(error.message || 'Failed to end PM Office timer');
    }
  };

  const handlePausePmOffice = async () => {
    if (!pmOfficeSession) return;

    try {
      await pmOfficeService.pauseSession(pmOfficeSession.id);
      loadActiveSession();
    } catch (error) {
      console.error('Error pausing PM Office:', error);
      alert(error.message || 'Failed to pause PM Office timer');
    }
  };

  const handleResumePmOffice = async () => {
    if (!pmOfficeSession) return;

    // While off-route work is running off this 744's pause
    // (build .86, checklist item 82), the off-route end is what
    // resumes the 744; a manual resume here would run both
    // timers at once and double-count the overlap.
    if (offRouteSession) {
      alert('Off-route work is still running. End it first — the PM office timer resumes when the off-route work ends.');
      return;
    }

    try {
      await pmOfficeService.resumeSession(pmOfficeSession.id);
      loadActiveSession();
    } catch (error) {
      console.error('Error resuming PM Office:', error);
      alert(error.message || 'Failed to resume PM Office timer');
    }
  };

  const handleSaveNotes = async () => {
    if (!pmOfficeSession) return;

    try {
      await pmOfficeService.updateNotes(pmOfficeSession.id, notes);
      setShowNotes(false);
      alert('Notes saved!');
    } catch (error) {
      console.error('Error saving notes:', error);
      alert('Failed to save notes');
    }
  };

  const formatPmOfficeTime = (seconds) => {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleCompleteRouteClick = async (opts = {}) => {
    // Finish fork path only (build .84, checklist item 80): the
    // fork's End Tour button passes pmOfficePreAnsweredNone, which
    // pre-answers the PM Office (744) missing check below as none
    // recorded — the modal's Skip semantics — because 744 is
    // optional and the fork already offered it. Every other caller
    // (the PM card's End Tour, the Route In Progress and AM Office
    // cards' End Tour, the banner) passes nothing or the click
    // event, and gets the modal exactly as before. The assistance
    // and Forgot Route detours below run on the fork path too.
    const pmOfficePreAnsweredNone = opts?.pmOfficePreAnsweredNone === true;
    try {
      // Auto-close an open package pickup (build .71): a forgotten
      // pickup timer ends at the End Tour moment, capped there, so
      // its interval never runs past the return and the day's
      // record carries the pickup like any ended one.
      if (useBreakStore.getState().pickupActive) {
        await useBreakStore.getState().endPickup(null, Date.now());
      }

      // ✅ NEW: Auto-end any active off-route timers first.
      // Build .110 (checklist item 114): the end is stamped
      // auto-ended (reason end_tour), so the End of Day Report
      // flags the session the carrier never ended by hand and
      // offers the fix there. No timer survives the day.
      const activeOffRoute = await offRouteService.getActiveOffRouteSession();
      if (activeOffRoute) {
        await offRouteService.endOffRouteActivity({ resumeStreet: false, autoEnded: 'end_tour' }); // completing: never invent a 721 tail
      
      // Reload sessions to update UI
      await loadStreetTimeSession();
      await loadOffRouteSession();
    }
      // Casing safety close (build .111, item 129): a casing
      // block can only still be open at End Tour if the Start
      // Route backstop never ran; close it stamped end_tour,
      // like the off-route end above, so no timer survives the
      // day and the End of Day Report flags the block.
      const activeCasing = await casingService.getActiveCasingSession();
      if (activeCasing) {
        await casingService.endCasingSession({ autoEnded: 'end_tour' });
        setCasingSession(null);
        setCasingTime(0);
        await loadCasingSession();
      }
      let actualStreetMinutes = 0;
      
      if (streetTimeSession && !streetTimeSession.end_time) {
        const endedSession = await streetTimeService.endSession(streetTimeSession.id);
        actualStreetMinutes = totalStreetMinutesFromEnded(endedSession, accumulatedStreetSeconds);
        setAccumulatedStreetSeconds(0);

        setCompletedStreetTimeMinutes(actualStreetMinutes);
        setStreetStartTime(streetTimeSession.start_time);

        setStreetTimeSession(null);
        setStreetTime(0);
        setAccumulatedStreetSeconds(0);
      } else if (completedStreetTimeMinutes > 0) {
        // 721 was stopped earlier this visit (e.g. starting 744).
        actualStreetMinutes = completedStreetTimeMinutes;
      } else {
        // 721 already ended and the in-memory total is gone: it lives
        // only in this screen's state, so switching tabs, reloading,
        // or the phone closing the app between stopping 721 (744 /
        // off-route) and End Tour used to open the dialog at 0:00
        // (Dana, Dec 19 2026). The ended segments are still in
        // operation_codes, so read the total back, plus the load-truck
        // preload exactly as loadStreetTimeSession counts it.
        // No 721 today at all still reads 0 and asks for manual entry.
        const dbMinutes = await offRouteService.getTotalStreetTimeToday(currentRouteId);
        if (dbMinutes > 0) {
          const preload = Math.max(0, Number(useRouteStore.getState().streetPreloadSeconds || 0) || 0);
          actualStreetMinutes = Math.round(dbMinutes + preload / 60);
          setCompletedStreetTimeMinutes(actualStreetMinutes);
        }
      }
      
      const predictedStreetMinutes = Math.round(prediction?.streetTime || 0);
      const runningLong = actualStreetMinutes > (predictedStreetMinutes + 15);

      // If the user never started 744 PM Office, prompt for manual minutes before completing.
      // We only prompt when something is "missing".
      const missingPmOffice = !pmOfficeSession && (pmOfficeTime || 0) <= 0;
      if (missingPmOffice) {
        if (pmOfficePreAnsweredNone) {
          // Fork path (build .84): PM office is pre-answered as
          // none recorded, the modal's Skip value, and the flow
          // continues to the checks below and the review.
          pmOfficeManualMinutesRef.current = 0;
        } else {
          setPmOfficeManualMinutes('');
          setShowPmOfficePrompt(true);
          return;
        }
      }

      // Assistance prompt (only when likely missing): if user did 736 today but hasn't flagged assistance yet.
      // This catches common "helper" days that would otherwise poison averages.
      try {
        const alreadyPrefilled = !!assistancePrefillRef.current?.auxiliaryAssistance;
        if (!alreadyPrefilled && currentRouteId) {
          const todayKey = getLocalDateString();
          const { data: rows, error } = await supabase
            .from('operation_codes')
            .select('id')
            .eq('route_id', currentRouteId)
            .eq('date', todayKey)
            .in('code', ['736'])
            .limit(1);
          if (!error && (rows || []).length > 0) {
            setAssistanceMinutesInput('');
            setShowAssistancePrompt(true);
            return;
          }
        }
      } catch {
        // ignore
      }
      
      if (runningLong && predictedStreetMinutes > 0) {
        setShowForgotRouteDialog(true);
      } else {
        setShowCompletionDialog(true);
      }
    } catch (error) {
      console.error('Error in handleCompleteRouteClick:', error);
      alert(`Error: ${error.message}`);
    }
  };

  const handleCompleteRoute = async (completionData) => {

    if (!currentRouteId) {
      console.error('No currentRouteId found in store');
      alert('Please set up your route first.\n\nGo to Settings → Create Route to configure your route details before completing a day.');
      setShowCompletionDialog(false);
      return;
    }

    // ⚠️ SAFETY CHECK: If volume autosave ever failed, don't let the user complete the route.
    // This prevents losing mail volume data forever.
    if (volumesSaveError) {
      const ok = confirm(
        `⚠️ Mail volume data failed to save to the server.\n\n` +
        `Error: ${String(volumesSaveError).slice(0, 150)}\n\n` +
        `Please fix this before completing your route:\n` +
        `1. Check that you're connected to the internet\n` +
        `2. Wait a few seconds for the error to clear\n` +
        `3. Re-enter your volumes if needed\n\n` +
        `Press OK to go back and fix, or Cancel to complete anyway (NOT RECOMMENDED).`
      );
      if (ok) {
        setShowCompletionDialog(false);
        return;
      }
      // If they insist on completing, log a warning for debugging
      console.warn('[TodayScreen] User forced completion despite volume autosave error:', volumesSaveError);
    }

    try {
      let pmOfficeTimeMinutes = 0;
      let streetTimeMinutes = 0;

      const manualPm = pmOfficeManualMinutesRef.current != null
        ? Math.max(0, Math.round(Number(pmOfficeManualMinutesRef.current) || 0))
        : 0;

      if (streetTimeSession && !streetTimeSession.end_time) {
        try {
          const endedSession = await streetTimeService.endSession(streetTimeSession.id);
          streetTimeMinutes = totalStreetMinutesFromEnded(endedSession, accumulatedStreetSeconds);

          setCompletedStreetTimeMinutes(streetTimeMinutes);
          setStreetStartTime(streetTimeSession.start_time);

          setStreetTimeSession(null);
          setStreetTime(0);
          setAccumulatedStreetSeconds(0);
        } catch (error) {
          console.error('Error stopping street time during route completion:', error);
          alert('Warning: Failed to automatically stop street time. Please verify your street time entry.');
        }
      }

      // End a mid-day 722 segment if one is still running (the
      // carrier End Toured from the office on a split day), then
      // read today's mid-day segments back for the office total.
      let amSegments = [];
      if (amOfficeSession && !amOfficeSession.end_time) {
        try {
          await amOfficeService.endSession(amOfficeSession.id);
          setAmOfficeSession(null);
          setAmOfficeTime(0);
        } catch (error) {
          console.error('Error stopping AM Office during route completion:', error);
        }
      }
      try {
        amSegments = await amOfficeService.getTodaySegments(currentRouteId);
      } catch (e) {
        console.warn('[TodayScreen] Could not read mid-day 722 segments at End Tour:', e?.message || e);
      }

      if (pmOfficeSession && !pmOfficeSession.ended_at) {
        try {
          const endedSession = await pmOfficeService.endSession(pmOfficeSession.id, notes);
          pmOfficeTimeMinutes = Math.round((endedSession.duration_seconds || 0) / 60);

          // Persist 744 immediately so a refresh can't lose it, and so Stats -> Day History can display 744.
          try {
            const todayKey = getLocalDateString();
            await syncPmOfficeToHistory({
              routeId: currentRouteId,
              date: todayKey,
              minutes: pmOfficeTimeMinutes,
              startedAt: endedSession.started_at || pmOfficeSession.started_at || null,
              endedAt: endedSession.ended_at || new Date().toISOString(),
            });
          } catch (e) {
            console.warn('[TodayScreen] Failed to sync 744 to history:', e?.message || e);
          }

          setPmOfficeSession(null);
          setPmOfficeTime(0);
          setNotes('');
          setShowNotes(false);
        } catch (error) {
          console.error('Error stopping PM Office during route completion:', error);
        }
      } else if (manualPm > 0) {
        pmOfficeTimeMinutes = manualPm;

        // Also persist manual 744 immediately.
        try {
          const todayKey = getLocalDateString();
          await syncPmOfficeToHistory({
            routeId: currentRouteId,
            date: todayKey,
            minutes: pmOfficeTimeMinutes,
            startedAt: null,
            endedAt: new Date().toISOString(),
          });
        } catch (e) {
          console.warn('[TodayScreen] Failed to sync manual 744 to history:', e?.message || e);
        }
      }

      const today = getLocalDateString();
      const currentRoute = getCurrentRouteConfig();

      let actualOfficeTime = 0;

      // Prefer captured actual 722 time from when user tapped Start Route (721).
      if (todayInputs.actualOfficeTime && todayInputs.actualOfficeTime > 0) {
        actualOfficeTime = todayInputs.actualOfficeTime;
      } else if (prediction && prediction.officeTime != null) {
        // Fallback to predicted office time if we don't have an actual.
        actualOfficeTime = prediction.officeTime;
      }

      const leaveTimeStr = todayInputs.leaveOfficeTime || currentRoute?.startTime || '07:30';
      const startTimeStr = todayInputs.startTimeOverride || currentRoute?.startTime || '07:30';
      
      const parseTimeToMinutes = (timeStr) => {
        const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
        if (!match) return 0;
        const hours = parseInt(match[1], 10);
        const mins = parseInt(match[2], 10);
        return (hours * 60) + mins;
      };
      
      const leaveMinutes = parseTimeToMinutes(leaveTimeStr);
      const startMinutes = parseTimeToMinutes(startTimeStr);
      
      let calculatedOfficeTime = leaveMinutes - startMinutes;
      if (calculatedOfficeTime < 0) {
        calculatedOfficeTime += 1440;
      }
      
      // If we didn't capture it at Start Route, calculate it from time-of-day.
      // Allow up to 8 hours just in case of oddball days (late trucks, etc.).
      if ((!todayInputs.actualOfficeTime || todayInputs.actualOfficeTime <= 0) && calculatedOfficeTime >= 0 && calculatedOfficeTime <= 480) {
        actualOfficeTime = calculatedOfficeTime;
      }
      
      const actualStreetTime = completionData.streetTime || streetTimeMinutes || 0;
      const tourLengthMinutes = (currentRoute?.tourLength || 8.5) * 60;

      const actualLeaveTime = streetTimeSession?.start_time
        ? new Date(streetTimeSession.start_time).toLocaleTimeString('en-US', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit'
          })
        : null;

      // If the app refreshed mid-day, we can lose computed 722 in state.
      // Recover it from start time + leave office time when possible.
      const recoveredOfficeMinutes = (() => {
        const leaveStr = String(todayInputs.leaveOfficeTime || '').trim();
        if (!/^\d{1,2}:\d{2}$/.test(leaveStr)) return null;

        const routeConfig = getCurrentRouteConfig();
        const startStr = String(todayInputs.startTimeOverride || routeConfig?.startTime || '07:30').trim();
        if (!/^\d{1,2}:\d{2}$/.test(startStr)) return null;

        const [sh, sm] = startStr.split(':').map(Number);
        const [lh, lm] = leaveStr.split(':').map(Number);
        if (![sh, sm, lh, lm].every((n) => Number.isFinite(n))) return null;

        let mins = (lh * 60 + lm) - (sh * 60 + sm);
        if (mins < 0) mins += 1440;

        // Subtract any load-truck minutes; those belong to 721.
        const preload = Number(useRouteStore.getState().preRouteLoadingMinutes || 0) || 0;
        mins = Math.max(0, mins - preload);

        return Math.round(mins);
      })();

      // The day's office minutes: the morning 722 plus any mid-day
      // 722 casing segments from a split day (zero on a normal day,
      // so this is the old value whenever Back to Office never ran).
      let officeMinutesFinal = totalOfficeMinutes(
        (Number(actualOfficeTime || 0) > 0) ? actualOfficeTime : (recoveredOfficeMinutes ?? 0),
        amSegments,
      );
      // Casing fallback carve (build .111, item 129): the Start
      // Route capture is carved as it lands, so this runs only
      // when the morning figure came from the recovery span
      // instead (a mid-day refresh lost the capture). The raw
      // span still holds the morning's casing minutes; take the
      // help part out here so route_history never stores casing
      // as this route's office time. Folded blocks stay in.
      if (!(Number(actualOfficeTime || 0) > 0) && recoveredOfficeMinutes != null) {
        try {
          const rows = casingRowsToday.length ? casingRowsToday : await casingService.fetchTodayCasingRows();
          const leaveStr = String(todayInputs.leaveOfficeTime || '').trim();
          if (rows.length && /^\d{1,2}:\d{2}$/.test(leaveStr)) {
            const routeConfig = getCurrentRouteConfig();
            const startStr = String(todayInputs.startTimeOverride || routeConfig?.startTime || '07:30').trim();
            const [sh, sm] = startStr.split(':').map(Number);
            const [lh, lm] = leaveStr.split(':').map(Number);
            const dayStart = new Date(`${today}T00:00:00`);
            officeMinutesFinal = totalOfficeMinutes(
              carveOfficeMinutes(recoveredOfficeMinutes, rows,
                dayStart.getTime() + ((sh * 60 + sm) * 60000),
                dayStart.getTime() + ((lh * 60 + lm) * 60000)),
              amSegments,
            );
          }
        } catch (e) {
          console.warn('[TodayScreen] Casing fallback carve skipped:', e?.message || e);
        }
        // Counting fallback carve (build .117, item 134): the
        // recovered span holds the day's Line 23 minutes too.
        // The final typed figure comes out of the morning
        // component only (officeMinutesFinal minus the mid-day
        // segments is exactly the morning as it stands, casing
        // carve already applied when it ran), so the counting
        // minutes come out once, never out of the mid-day part.
        const finalCounting = countingMinutesOf(todayInputs.dailyLog);
        if (finalCounting > 0) {
          const morningNow = Math.max(0, officeMinutesFinal - totalOfficeMinutes(0, amSegments));
          officeMinutesFinal = totalOfficeMinutes(
            Math.max(0, morningNow - finalCounting),
            amSegments,
          );
        }
      }
      // Counting settlement on the captured figure (build .117,
      // item 134): the Start Route capture carved the figure as
      // it stood then (countingCarvedMinutes). If the carrier
      // corrected the count afterward, the stored day settles on
      // the FINAL figure: un-carve the capture figure, carve the
      // final one. No correction, no change.
      if (Number(actualOfficeTime || 0) > 0) {
        const carvedAtCapture = Number(todayInputs.countingCarvedMinutes || 0) || 0;
        const finalCounting = countingMinutesOf(todayInputs.dailyLog);
        if (finalCounting !== carvedAtCapture) {
          officeMinutesFinal = totalOfficeMinutes(
            Math.max(0, (Number(actualOfficeTime) || 0) + carvedAtCapture - finalCounting),
            amSegments,
          );
        }
      }
      const actualTotalMinutes = officeMinutesFinal + actualStreetTime + pmOfficeTimeMinutes;

      // The clock-out this completed day records (prediction study
      // recommendation 7, Dec 27, 2026): the time entered in the
      // End Tour dialog, or, if that field came back empty or
      // unusable, the completion moment itself
      // (utils/completionClockOut.js). The dialog field used to be
      // the only source, and a cleared field saved NULL for a day
      // that was in fact completed, one of the leaks behind the
      // study's 49 percent missing clock-outs. A completed day now
      // always records one; a day that never reaches this save
      // still records none.
      const actualClockOut = resolveCompletionClockOut(completionData.actualClockOut, new Date());

      // The stored overtime answers to the clock (Dana, Dec 29,
      // 2026, build .95): the same anchor the Daily Timeline
      // total (.94) and the paid figures (.95) run on -- the
      // begin as the day was figured from (startTimeStr, the
      // same start the morning capture freezes), the clock-out
      // just resolved, lunch out by the one rule on the day's
      // own gross -- past a paid eight. The old write summed the
      // timer pieces past the tour length, so the stored figure
      // carried the same shortfall the timeline showed: Dana's
      // Dec 29, 2026 stored 2 against the 24 his time card paid.
      // A day whose clock cannot anchor (an end missing or
      // unusable) keeps the piece formula, so the write never
      // invents a figure. Rows already stored keep their values;
      // only new saves anchor. The lunch floor gross here is the
      // day's own-route pieces: today's helping rows are fetched
      // after this save for the review cards, and on any day
      // whose own pieces cross six hours the figure is the same.
      const actualOvertime = (() => {
        const gross = grossDayMinutes({
          '722': officeMinutesFinal,
          '721': actualStreetTime,
          '744': pmOfficeTimeMinutes,
        });
        const lunch = lunchDeduction({
          grossMinutes: gross,
          lunchMinutes: currentRoute?.lunchDuration ?? 30,
          noLunch: isNoLunch({ dailyLog: todayInputs.dailyLog }),
        });
        const anchored = clockAnchoredTotal({
          beginTime: startTimeStr,
          clockOutTime: actualClockOut,
          lunchMinutes: lunch,
        });
        return anchored != null
          ? Math.max(0, anchored - PAID_DAY_MINUTES)
          : Math.max(0, actualTotalMinutes - tourLengthMinutes);
      })();

      // Morning capture fallback (Dec 27, 2026, build .62): the
      // capture normally freezes at the Leave Post Office tap on
      // the Waypoints screen. A day that never got that tap (a
      // no-waypoint route, or a day where it simply never
      // happened) still ends with exactly one capture: freeze
      // here, at day close, from the prediction and the inputs as
      // they stand now, split mark included. Write-once still
      // holds: when the log already carries today's capture,
      // applyMorningCapture returns it untouched and this changes
      // nothing. A day with no usable prediction builds no
      // capture; there is no number to freeze and none is invented.
      // The 3999 End of Day answers (build .118, item 132): on
      // a no-waypoints examination day the completion dialog
      // asked how many breaks and whether lunch, out on the
      // route. The answers land on the day's stamp in THIS
      // save's log, so the saved day carries them and every
      // reader (the notes summary below, the report, the
      // declared-pause crediting) reads the same answers. The
      // state copy is stamped too, so the report built from
      // this screen's inputs agrees.
      const examAnswers = completionData.examinationPauses || null;
      const logWithExamAnswers = examAnswers
        ? examinationPatch(todayInputs, { pauses: examAnswers }).dailyLog
        : (todayInputs.dailyLog || null);
      if (examAnswers) {
        updateTodayInputs({ dailyLog: logWithExamAnswers });
      }

      const dailyLogForSave = (() => {
        const baseLog = logWithExamAnswers;
        try {
          const routeConfig = getCurrentRouteConfig();
          const capture = buildMorningCapture({
            prediction,
            mail: {
              dps: todayInputs.dps || 0,
              flats: todayInputs.flats || 0,
              letters: todayInputs.letters || 0,
              parcels: todayInputs.parcels || 0,
              sprs: todayInputs.sprs || 0,
              curtailedLetters: todayInputs.curtailedLetters || 0,
              curtailedFlats: todayInputs.curtailedFlats || 0,
              safetyTalk: todayInputs.safetyTalk || 0,
              countingMinutes: countingMinutesOf(todayInputs.dailyLog),
              hasBoxholder: todayInputs.hasBoxholder || false,
              boxholderCount: effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder),
              casedBoxholder: todayInputs.casedBoxholder || false,
              casedBoxholderType: todayInputs.casedBoxholderType || '',
              casedBoxholderCount: effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder),
              casedBoxholderFeet: todayInputs.dailyLog?.casedBoxholderFeet || 0,
              dayFlags: todayInputs.dayFlags || [],
              routeStops: routeConfig?.stops || 0,
            },
            startTime: todayInputs.startTimeOverride || routeConfig?.startTime || '07:30',
            date: today,
            splitSource: splitSourceFor({
              scannerTotal: todayInputs.scannerTotal || 0,
              parcels: todayInputs.parcels || 0,
              sprs: todayInputs.sprs || 0,
              packagesManuallyUpdated: !!todayInputs.packagesManuallyUpdated,
            }),
          });
          const nextLog = applyMorningCapture(baseLog, capture);
          if (nextLog && nextLog !== baseLog) {
            updateTodayInputs({ dailyLog: nextLog });
            return nextLog;
          }
        } catch (e) { console.warn('[TodayScreen] Morning capture fallback skipped:', e?.message || e); }
        return baseLog;
      })();

      // Build .74: the day's notes carry the breaks-and-timers
      // summary from Dana's .71 design ("all breaks and timers
      // carry into the day's notes"), generated here at save time
      // from the same state the review reads: recorded pauses and
      // their spans from the break store, usual anchors via the
      // .72/.73 resolution inside buildDayNotesSummary, comfort
      // stops, load sessions, pickups, and today's off-route rows.
      // The carrier's typed notes stay first and verbatim; the
      // marked summary block replaces itself on any re-save. A
      // failure here must never cost the day its save, so it falls
      // back to the typed notes alone.
      let notesForSave = completionData.notes || null;
      try {
        const bs = useBreakStore.getState();
        const offRouteRowsForNotes = await offRouteService.fetchOffRouteRows(currentRouteId, { dates: [today] });
        const casingRowsForNotes = await casingService.fetchTodayCasingRows();
        const summarySection = buildDayNotesSummary({
          breakEvents: bs.breakEvents || [],
          taken: { break1: bs.break1Taken, break2: bs.break2Taken, lunch: bs.lunchTaken },
          spans: {
            break1: { start: bs.break1StartTime, end: bs.break1EndTime },
            break2: { start: bs.break2StartTime, end: bs.break2EndTime },
            lunch: { start: bs.lunchStartTime, end: bs.lunchEndTime },
          },
          usualPauses: getCurrentRouteConfig()?.usualPauses ?? null,
          waypoints,
          // The 3999 answers (build .118, item 132): on a
          // no-waypoints day the notes' break/lunch lines come
          // from what the carrier declared, not anchors.
          declaredPauses: examAnswers,
          comfortStops: bs.comfortStops || [],
          loadSessions: bs.loadSessions || [],
          loadDay: bs.loadDay || null,
          offRouteRows: offRouteRowsForNotes || [],
          casingRows: casingRowsForNotes || [],
          dateStr: today,
        });
        notesForSave = mergeDayNotesSummary(completionData.notes || '', summarySection);
      } catch (e) {
        console.warn('[TodayScreen] Day notes summary skipped:', e?.message || e);
      }

      const historyData = {
        date: today,
        dayType: getDayType(today),
        dps: todayInputs.dps || 0,
        flats: todayInputs.flats || 0,
        letters: todayInputs.letters || 0,
        parcels: todayInputs.parcels || 0,
        sprs: todayInputs.sprs || 0,
        scannerTotal: todayInputs.scannerTotal || 0,
        // How the saved split was produced (Dec 27, 2026): rides to
        // saveRouteHistory, which stamps split_source from it.
        packagesManuallyUpdated: !!todayInputs.packagesManuallyUpdated,
        curtailed: 0,
        officeTime: officeMinutesFinal,
        streetTime: actualStreetTime,
        pmOfficeTime: pmOfficeTimeMinutes,
        totalMinutes: actualTotalMinutes,
        overtime: actualOvertime,
        predictedOfficeTime: 0,
        predictedStreetTime: 0,
        predictedReturnTime: null,
        actualLeaveTime: actualLeaveTime,
        // Provide a timestamp for waypoint elapsed-minute calculations in history.
        streetTimerStartTime: todayInputs.streetTimerStartTime || null,
        leaveOfficeTime: todayInputs.leaveOfficeTime || null,
        actualClockOut,
        auxiliaryAssistance: completionData.auxiliaryAssistance || false,
        assistanceMinutes: completionData.assistanceMinutes || 0,
        mailNotDelivered: completionData.mailNotDelivered || false,
        routeId: currentRouteId,
        notes: notesForSave,
        safetyTalk: todayInputs.safetyTalk || 0,
        hasBoxholder: todayInputs.hasBoxholder || false,
        // The boxholder kinds and counts ride the End Tour save
        // too (Dec 27, 2026, item 59). They were morning-autosave
        // only before this build, and the End Tour payload never
        // carried the cased fields at all, so every End Tour
        // rewrote the day's cased_boxholder back to false (the
        // live table holds 185 has_boxholder days and zero
        // cased_boxholder ones). Same values the autosave writes,
        // from the same inputs, so the two saves agree.
        boxholderCount: todayInputs.boxholderCount ?? null,
        casedBoxholder: todayInputs.casedBoxholder || false,
        casedBoxholderType: todayInputs.casedBoxholderType || '',
        casedBoxholderCount: todayInputs.casedBoxholderCount ?? null,
        dayFlags: todayInputs.dayFlags || [],
        casingWithdrawalMinutes: todayInputs.casingWithdrawalMinutes || null,
        dailyLog: dailyLogForSave,
      };
      
      try {
        if (prediction && typeof prediction === 'object') {
          // Store the FORMULA office time as predicted_office_time,
          // never the basis-applied number: history residuals and
          // the own-average pace factor are both computed against
          // the 18/8 formula, so storing an adjusted value would
          // make them chase their own tail (Dec 23, 2026).
          const predOfficeTime = prediction.officeTimeFormula ?? prediction.officeTime;
          const predStreetTime = prediction.streetTime;
          const predReturnTime = prediction.returnTimeEstimate?.predictedReturnTime;

          if (predOfficeTime != null && !isNaN(predOfficeTime)) {
            historyData.predictedOfficeTime = Math.round(predOfficeTime);
          }
          if (predStreetTime != null && !isNaN(predStreetTime)) {
            historyData.predictedStreetTime = Math.round(predStreetTime);
          }

          // Save predicted return-to-office. Stored as HH:MM.
          if (predReturnTime instanceof Date && !isNaN(predReturnTime.getTime())) {
            historyData.predictedReturnTime = predReturnTime.toLocaleTimeString('en-US', {
              hour12: false,
              hour: '2-digit',
              minute: '2-digit',
            });
          }

          // Save predicted CLOCK-OUT (end-of-tour). Stored as HH:MM.
          if (prediction.clockOutTime instanceof Date && !isNaN(prediction.clockOutTime.getTime())) {
            historyData.predictedClockOut = prediction.clockOutTime.toLocaleTimeString('en-US', {
              hour12: false,
              hour: '2-digit',
              minute: '2-digit',
            });
          }

          // Back-compat fallback: if we don't have a return-to-office estimate, at least store something.
          if (!historyData.predictedReturnTime && historyData.predictedClockOut) {
            historyData.predictedReturnTime = historyData.predictedClockOut;
          }
        }
      } catch (predError) {
        console.warn('Could not add prediction data to history:', predError);
      }

      // Data-quality sanity checks (prevents bad days from poisoning predictions)
      const warnings = [];
      const st = Number(historyData.streetTime || 0) || 0;
      const am = Number(historyData.officeTime || 0) || 0;
      const pm = Number(historyData.pmOfficeTime || 0) || 0;
      const total = am + st + pm;

      if (st > 0 && st < 120) warnings.push(`721 street time looks too low: ${st} min`);
      if (st > 720) warnings.push(`721 street time looks very high: ${st} min`);
      if (am > 240) warnings.push(`722 AM office time looks very high: ${am} min`);
      if (pm > 120) warnings.push(`744 PM office time looks very high: ${pm} min`);
      if (total > 14 * 60) warnings.push(`Total day time looks very high: ${total} min`);

      if (warnings.length) {
        const ok = confirm(
          `⚠️ This day has unusual times.\n\n${warnings.map((w) => `• ${w}`).join('\n')}\n\nSaving this can mess up predictions.\n\nPress OK to Save anyway, or Cancel to go back and fix.`
        );
        if (!ok) {
          return;
        }
      }

      const savedHistory = await saveRouteHistory(currentRouteId, historyData);

      addHistoryEntry(savedHistory);

      // Recorded 732/736 for today + scoreboard history (read-only).
      // Accuracy takes it out; street_time already excludes it.
      const offRouteRows = await offRouteService.fetchOffRouteRows(currentRouteId);
      const offRouteMap = offRouteByDate(offRouteRows);
      // Casing another route (build .111, item 129): the by-date
      // map the grade cards read, and today's blocks for the
      // Special Conditions lines. The lines name help blocks
      // only: a folded block (he carried the cased route) is his
      // own office time and already sits inside officeTime.
      const casingRowsAll = await casingService.fetchCasingRows(currentRouteId);
      const casingMap = casingByDate(casingRowsAll);
      const todayCasing = casingMap[historyData.date] || { minutes: 0, helpMinutes: 0, foldedMinutes: 0, blocks: [] };
      const todayCasingBlocks = (todayCasing.blocks || []).filter((b) => !b.folded);
      const todayOffRoute = offRouteMap[historyData.date] || { minutes: 0, intervals: [] };
      // Routes helped today, as typed at the relay starts (Dec 25,
      // 2026): the End of Day Review names them on its Helping other
      // routes line, next to the help this route received.
      const todayHelpingRoutes = helpingRoutesOf((offRouteRows || []).filter((r) => r?.date === historyData.date));

      // Off-route sessions the app ended on its own today (build
      // .110, checklist item 114): the 3x auto-end in the modal
      // and the End Tour backstop above both stamp their rows
      // (metadata.auto_ended). The End of Day Report flags them
      // by name and lets the carrier fix the recorded minutes
      // there, which is what the modal's auto-ended screen has
      // always promised.
      const autoEndedOffRoute = (offRouteRows || [])
        .filter((r) => r?.date === historyData.date && r?.metadata?.auto_ended)
        .map((r) => ({
          id: r.id,
          code: r.code,
          minutes: Math.round(Number(r.duration_minutes) || 0),
          startTime: r.start_time,
          endTime: r.end_time,
          reason: r.metadata?.auto_end_reason || null,
          helpingRoute: r.metadata?.helping_route || null,
          location: r.metadata?.location || null,
        }));

      // Today's timeline for the End of Day Review: every timer
      // block the day actually ran, in order. Read-only display; a
      // failed read just leaves the review without the card. Break
      // rows stay out: the review already covers breaks elsewhere.
      let dayTimeline = [];
      try {
        const rows = await getOperationCodeRowsForDate(currentRouteId, historyData.date);
        dayTimeline = buildTimeline((rows || []).filter((r) => !String(r?.code || '').startsWith('BRK_')));
      } catch (e) {
        console.warn('[TodayScreen] Could not load day timeline for EOD review:', e?.message || e);
      }

      // Segment sample review (Dana, Dec 26 2026): today's times
      // between stops that look wild against those stretches' own
      // history, plus any already tossed today, for the End of Day
      // Review's flag-and-toss card. Flagging only here; the card
      // writes the carrier's toss decisions. A failed read just
      // leaves the review without the card.
      let segmentReview = null;
      try {
        const review = await getSegmentReviewForDate(
          currentRouteId,
          historyData.date,
          getCurrentRouteConfig()?.streetResetDate ?? null
        );
        if (review && (review.flags.length > 0 || review.tossed.length > 0)) {
          segmentReview = { routeId: currentRouteId, date: historyData.date, ...review };
        }
      } catch (e) {
        console.warn('[TodayScreen] Could not load segment review for EOD review:', e?.message || e);
      }

      const reportData = {
        date: historyData.date,
        routeNumber: currentRoute?.routeNumber || 'Unknown',
        // The route's SPR handling answer, so the report's Percent
        // to Standard prices SPRs the way the morning estimate did.
        sprHandling: normalizeSprHandling(getCurrentRouteConfig()?.sprHandling),
        mailVolumes: {
          parcels: historyData.parcels || 0,
          flats: historyData.flats || 0,
          letters: historyData.letters || 0,
          sprs: historyData.sprs || 0,
          dps: historyData.dps || 0,
        },
        predictedOfficeTime: historyData.predictedOfficeTime || null,
        actualOfficeTime: historyData.officeTime || 0,
        officeTime722: historyData.officeTime || 0,
        officeTime744: historyData.pmOfficeTime || 0,
        predictedStreetTime: historyData.predictedStreetTime || null,
        actualStreetTime: historyData.streetTime || 0,
        evaluatedStreetTime: currentRoute?.manualStreetTime || null,
        predictedClockOut: prediction?.clockOutTime ? prediction.clockOutTime.toLocaleTimeString('en-US', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit'
        }) : null,
        actualClockOut: historyData.actualClockOut || null,
        officeTime: historyData.officeTime || 0,
        pmOfficeTime: historyData.pmOfficeTime || 0,
        overtime: historyData.overtime || 0,
        penaltyOvertime: 0,
        workOffRouteTime: todayOffRoute.minutes,
        helpingRoutes: todayHelpingRoutes,
        casingBlocks: todayCasingBlocks,
        // Counted by hand (build .115, item 131): today's volumes
        // were hand counted piece by piece (inspection week); the
        // report names it in Special Conditions, off the stamp in
        // the day's saved log.
        handCountedVolumes: isHandCounted(historyData.dailyLog),
        // The 1838-C mark and its Line 23 minutes (build .117,
        // items 133 + 134): the report labels the day in Special
        // Conditions, off the stamp in the day's saved log.
        countMarked: countMarkOf(historyData.dailyLog) !== null,
        countingMinutes: countingMinutesOf(historyData.dailyLog),
        // The 3999 mark (build .118, item 132): the report names
        // the examination day in Special Conditions, off the
        // stamp in the day's saved log.
        examinationDay: isExaminationDay(historyData.dailyLog),
        autoEndedOffRoute,
        auxiliaryAssistance: historyData.auxiliaryAssistance || false,
        assistanceMinutes: historyData.assistanceMinutes || 0,
        mailNotDelivered: historyData.mailNotDelivered || false,
        notes: historyData.notes || null,
        weekTotal: 0,
        timeline: dayTimeline,
        segmentReview,
        // Day details card (Dana, Dec 25 2026): the gross is the
        // whole worked day under the one shared definition
        // (utils/dayMarks.js grossDayMinutes): the day as saved
        // (722 + 721 + 744) plus today's recorded helping (732/736),
        // the same gross History computes for this day, so the lunch
        // call matches on every screen (Dana, Dec 26, 2026). Since
        // build .95 the gross handed down is the day's clock span
        // when the day recorded both ends of it (see the grossMinutes
        // computation below), so the card's lunch call and net read
        // the clock-true day; the piece gross above is its fallback.
        // The lunch is this route's, and the log carries any marks
        // already set today. The card does the lunch math and the
        // saving.
        dayDetails: {
          routeId: currentRouteId,
          routeLabel: currentRoute?.routeNumber || null,
          date: historyData.date,
          // The gross the card reads (build .95): the clock span
          // when the day recorded both ends of it (the same begin
          // and clock-out the overtime write above anchors on),
          // so the card's own lunch rule takes lunch out of the
          // span and the day details read the same clock-true net
          // as the Daily Timeline total (.94). The old piece sum
          // read short by the same minutes the timeline lost.
          // A day missing an end of the clock keeps the piece
          // gross, the day as saved plus today's helping, exactly
          // as before.
          grossMinutes: (() => {
            const pieces = grossDayMinutes({
              '722': historyData.officeTime || 0,
              '721': historyData.streetTime || 0,
              '744': historyData.pmOfficeTime || 0,
              '736': todayOffRoute.minutes || 0,
              'DCAS': todayCasing.helpMinutes || 0,
            });
            const span = clockAnchoredTotal({
              beginTime: startTimeStr,
              clockOutTime: historyData.actualClockOut,
              lunchMinutes: 0,
            });
            return span != null ? span : pieces;
          })(),
          lunchMinutes: currentRoute?.lunchDuration ?? 30,
          dailyLog: historyData.dailyLog || null,
        },
        // End of Day insight cards (Dec 17 2026), each removable
        // on its own. Morning pieces prefer the frozen snapshot;
        // the live prediction at completion is the fallback.
        insights: {
          routeId: currentRouteId,
          history: history || [],
          offRouteByDate: offRouteMap,
          offRouteMinutes: todayOffRoute.minutes,
          offRouteIntervals: todayOffRoute.intervals,
          casingByDate: casingMap,
          casingMinutes: todayCasing.helpMinutes,
          // Counting minutes for today's grade (build .117, item
          // 134): the final figure off the day's stamp, and the
          // figure the frozen morning number contains, off the
          // capture's inputs. The grade cards take each out of
          // its own side.
          countingMinutes: countingMinutesOf(historyData.dailyLog),
          frozenCountingMinutes: todayInputs.dailyLog?.morningPrediction?.inputs?.countingMinutes || 0,
          morningPrediction: todayInputs.dailyLog?.morningPrediction?.date === historyData.date
            ? todayInputs.dailyLog.morningPrediction : null,
          actualLoadMinutes: prediction?.loadTruckTimeSource === 'actual' ? prediction.loadTruckTime : null,
          estimatedLoadMinutes: todayInputs.dailyLog?.morningPrediction?.estimatedLoadMinutes || prediction?.estimatedLoadMinutes || null,
          predictedPmOfficeMinutes: todayInputs.dailyLog?.morningPrediction?.pmOfficeMinutes || prediction?.pmOfficeTime || null,
          breakEvents: useBreakStore.getState().breakEvents || [],
          todayMarks: (waypoints || [])
            .filter((w) => w.status === 'completed' && w.delivery_time)
            .map((w) => ({ name: w.address, sequence: Number(w.sequence_number), timeMs: new Date(w.delivery_time).getTime() })),
        },
      };

      setEodReportData(reportData);
      setShowEodReport(true);
      setShowCompletionDialog(false);
      setBackToOffice744Flag(false);
      setRouteStarted(false);
      // The day is saved (build .118): no return record survives it.
      rememberExamReturn(null);
      // Finish fork (build .84): the day is saved, so the fork
      // never appears again today.
      setDaySaved(true);
      setStreetPreloadSeconds(0);
      setCompletedStreetTimeMinutes(null);
      setStreetStartTime(null);
      
      updateTodayInputs({
        streetTimerStartTime: null,
        // Persist actual clock-out so Stats can show Prediction vs Actual after the day is ended.
        actualClockOut: historyData.actualClockOut || new Date().toLocaleTimeString('en-US', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit'
        })
      });

    } catch (error) {
      console.error('Error completing route:', error);
      alert(`Failed to save route data: ${error.message || 'Unknown error'}.`);
    }
  };

  const handleForgotRouteCorrect = async (correctionData) => {
    try {
      setCompletedStreetTimeMinutes(correctionData.correctedStreetMinutes);
      setShowForgotRouteDialog(false);
      setShowCompletionDialog(true);
    } catch (error) {
      console.error('Error correcting route:', error);
      alert(`Failed to apply correction: ${error.message}`);
    }
  };

  const handleForgotRouteUseActual = () => {
    setShowForgotRouteDialog(false);
    setShowCompletionDialog(true);
  };

  const handleForgotRouteCancel = () => {
    setShowForgotRouteDialog(false);
  };

  // --- 30-Second End-of-Day Review (display only) ---
  // Everything below is read from the same state the End Tour save
  // already uses; nothing is computed for the save and no total here
  // feeds handleCompleteRoute. The break/lunch lines come from
  // eodReviewPauseSlots (utils/endOfTour): recorded state first and
  // unchanged (timer or check-off; the recorded minutes win), and
  // since .73 a usual pause whose marked stop is already completed
  // also shows as taken, at its standard minutes (break 10, lunch
  // 30) — the same anchor credit .72 gave the End of Tour card's
  // times and status line, which this older screen never got. The
  // route's usual pauses and today's stops come from the same
  // sources the prediction-card path uses (route config + route
  // store). Display only: the break store's taken flags are read
  // here, never written.
  const reviewPauses = eodReviewPauseSlots({
    breakEvents,
    taken: { break1: break1Taken, break2: break2Taken, lunch: lunchTaken },
    spans: {
      break1: { start: break1StartTime, end: break1EndTime },
      break2: { start: break2StartTime, end: break2EndTime },
      lunch: { start: lunchStartTime, end: lunchEndTime },
    },
    usualPauses: getCurrentRouteConfig()?.usualPauses ?? null,
    waypoints,
    // Declared answers (build .118, item 132) when the day
    // already carries them (a re-saved day): they replace the
    // anchor reading here exactly as on the card.
    declaredPauses: declaredPausesOf(todayInputs.dailyLog),
  });
  const endOfDayReview = {
    parcels: todayInputs.parcels || 0,
    // The same total handed to the End Tour dialog as
    // calculatedStreetTime (recovered/ended 721 segments included).
    streetMinutes: completedStreetTimeMinutes,
    breaks: [
      { label: 'Break #1', ...reviewPauses.break1 },
      { label: 'Break #2', ...reviewPauses.break2 },
    ],
    lunch: reviewPauses.lunch,
  };

  const handleBannerSnooze = () => {
    setBannerSnoozedUntil(Date.now() + (30 * 60 * 1000));
    setShowBannerNudge(false);
  };

  const handleBannerEndNow = () => {
    setShowBannerNudge(false);
    handleCompleteRouteClick();
  };

  const handleBannerCorrect = () => {
    setShowBannerNudge(false);
    handleCompleteRouteClick();
  };

  const currentRoute = getCurrentRouteConfig();
  const routeOptions = Object.values(routes || {}).map(r => ({
    value: r.id,
    label: r.routeNumber
  }));

  // --- Prediction explainability (carrier-friendly) ---
  const dayType = getDayType(getLocalDateString());

  const cleanHistory = (history || []).filter((d) => {
    const aux = !!(d.auxiliaryAssistance ?? d.auxiliary_assistance);
    const mnd = !!(d.mailNotDelivered ?? d.mail_not_delivered);
    const ns = !!(d.isNsDay ?? d.is_ns_day);
    return !aux && !mnd && !ns;
  });

  const sameDayType = cleanHistory.filter((d) => {
    try {
      return getDayType(d.date) === dayType;
    } catch {
      return false;
    }
  });

  const baseline = (sameDayType.length ? sameDayType : cleanHistory).slice(0, 10);

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  const baselineAverages = {
    parcels: Math.round(avg(baseline.map((d) => Number(d.parcels || 0)))) || 0,
    sprs: Math.round(avg(baseline.map((d) => Number(d.sprs ?? d.spurs ?? 0)))) || 0,
    dps: Math.round(avg(baseline.map((d) => Number(d.dps || 0)))) || 0,
    flats: avg(baseline.map((d) => Number(d.flats || 0))) || 0,
    letters: avg(baseline.map((d) => Number(d.letters || 0))) || 0,
  };

  const drivers = [];
  if ((todayInputs.parcels || 0) && baselineAverages.parcels) {
    const delta = (todayInputs.parcels || 0) - baselineAverages.parcels;
    if (Math.abs(delta) >= 10) drivers.push(`Parcels ${delta > 0 ? '+' : ''}${delta} vs your avg (${baselineAverages.parcels}).`);
  }
  if ((todayInputs.dps || 0) && baselineAverages.dps) {
    const delta = (todayInputs.dps || 0) - baselineAverages.dps;
    if (Math.abs(delta) >= 200) drivers.push(`DPS ${delta > 0 ? '+' : ''}${delta} vs your avg (${baselineAverages.dps}).`);
  }
  if ((todayInputs.flats || 0) && baselineAverages.flats) {
    const delta = (todayInputs.flats || 0) - baselineAverages.flats;
    if (Math.abs(delta) >= 0.5) drivers.push(`Flats ${delta > 0 ? '+' : ''}${delta.toFixed(1)} ft vs your avg (${baselineAverages.flats.toFixed(1)}).`);
  }
  if ((todayInputs.letters || 0) && baselineAverages.letters) {
    const delta = (todayInputs.letters || 0) - baselineAverages.letters;
    if (Math.abs(delta) >= 0.5) drivers.push(`Letters ${delta > 0 ? '+' : ''}${delta.toFixed(1)} ft vs your avg (${baselineAverages.letters.toFixed(1)}).`);
  }

  const modelConfidence = prediction?.returnTimeEstimate?.confidence || prediction?.prediction?.confidence;

  // Confidence meter based on how much personal history we have (simple + transparent).
  const includedHistoryDays = (history || []).filter((d) => !d?.excludeFromAverages && !d?.exclude_from_averages).length;

  const confidenceMeter = useMemo(() => {
    // 0-21 days ramps up; after that we consider it "learned".
    const days = Math.max(0, Math.min(21, includedHistoryDays));
    const pct = Math.round((days / 21) * 100);
    let label = 'Low';
    if (days >= 14) label = 'High';
    else if (days >= 5) label = 'Medium';
    return { pct, label, days };
  }, [includedHistoryDays]);

  const shouldShowLearningBanner = includedHistoryDays < 14;

  const confidenceMinutes = confidenceToMinutes(
    modelConfidence,
    { waypointEnhanced: !!prediction?.waypointEnhanced }
  );

  const clockOutSanity = useMemo(() => {
    if (!prediction?.clockOutTime) return { time: null, didAdjust: false, rolledDays: 0 };
    const base = prediction.clockOutTime instanceof Date ? prediction.clockOutTime : new Date(prediction.clockOutTime);
    if (!(base instanceof Date) || isNaN(base.getTime())) return { time: null, didAdjust: false, rolledDays: 0 };

    if (!expectedTimeSanityEnabled) return { time: base, didAdjust: false, rolledDays: 0 };

    const res = applyExpectedTimeRolloverSanity(base, new Date(), { maxPastMinutes: 60, maxDays: 2 });
    return { time: res?.time || base, didAdjust: !!res?.didAdjust, rolledDays: res?.rolledDays || 0 };
  }, [prediction?.clockOutTime, expectedTimeSanityEnabled]);

  const rangeText = useMemo(() => {
    if (!clockOutSanity?.time) return null;
    const base = new Date(clockOutSanity.time);
    const early = new Date(base.getTime() - confidenceMinutes * 60000);
    const late = new Date(base.getTime() + confidenceMinutes * 60000);
    const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${fmt(early)}–${fmt(late)}`;
  }, [clockOutSanity?.time, confidenceMinutes]);

  // Safe morning number (TEST BUILD, Dec 16, 2026): the big projected
  // return above is the safe headline (point estimate + the model's
  // P80 residual — a time Dana beats on ~4 of 5 similar days). The
  // model's honest middle estimate stays visible here, smaller.
  const pointEstimateText = useMemo(() => {
    if (!prediction?.pointClockOutTime || prediction?.waypointEnhanced) return null;
    const safe = prediction?.prediction?.safeEstimate;
    if (!safe?.applied || !safe.biasMinutes) return null;
    const point = prediction.pointClockOutTime instanceof Date
      ? prediction.pointClockOutTime
      : new Date(prediction.pointClockOutTime);
    if (isNaN(point.getTime())) return null;
    if (clockOutSanity?.time && Math.abs(point.getTime() - clockOutSanity.time.getTime()) < 60000) return null;
    const fmt = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return safe.biasMinutes > 0
      ? `Model's middle estimate: ${fmt(point)} — the time above adds a ${safe.biasMinutes} min safety margin.`
      : `Model's middle estimate: ${fmt(point)} — this route usually finishes under its estimate, so the safe time above sits ${Math.abs(safe.biasMinutes)} min under it.`;
  }, [prediction, clockOutSanity?.time]);

  // Projected depart headline (Dana, Dec 17, 2026): the big morning
  // time is when he actually pulls out — office done plus load, safe
  // (late-biased) number first. Office-done and the middle estimate
  // stay visible underneath, clearly labeled, never the headline.
  const departDisplay = useMemo(() => {
    if (!prediction?.safeDepartTime && !prediction?.projectedDepartTime) return null;
    const fmt = (d) => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const safe = prediction.safeDepart || {};
    const loadMin = Math.round(prediction.loadTruckTime || 0);
    const loadText = prediction.loadTruckTimeSource === 'actual'
      ? `load ${loadMin} min (recorded)`
      : `load about ${loadMin} min (${prediction.estimatedLoadPool === 'December' ? 'your December loads' : prediction.estimatedLoadPool ? 'your load history' : 'rough estimate, no load history yet'})`;
    const dev = prediction.morningDeviations || {};
    const devParts = [];
    if (dev.loadDeviationMinutes) devParts.push(`load ran ${Math.abs(dev.loadDeviationMinutes)} min ${dev.loadDeviationMinutes > 0 ? 'over' : 'under'} typical`);
    if (dev.officeDeviationMinutes) devParts.push(`office ran ${Math.abs(dev.officeDeviationMinutes)} min ${dev.officeDeviationMinutes > 0 ? 'over' : 'under'} the estimate`);
    const ob = prediction.officeBasis || null;
    const officeMin = (m) => `about ${Math.round(m)} min`;
    // The carrier's pace as a whole percent of the standard (Dana,
    // Dec 23, 2026: the option is named for this number). Only shown
    // where the factor is actually applied or ready; never invented.
    const obPct = ob && Number.isFinite(ob.factor) && ob.factor > 0
      ? Math.round(ob.factor * 100)
      : null;
    return {
      headline: fmt(prediction.safeDepartTime || prediction.projectedDepartTime),
      split: prediction.leaveOfficeTime
        ? `Office done about ${fmt(prediction.leaveOfficeTime)} + ${loadText}.`
        : `${loadText}.`,
      basis: ob
        ? (ob.used === 'ownAverage'
          ? `Office basis: Your % to Standard${obPct != null ? ` (${obPct}%)` : ''} (${officeMin(prediction.officeTime || 0)} of office). Standard 18/8 would say ${officeMin(ob.standardMinutes)}.`
          : ob.learning
            ? `Office basis: Standard 18/8 (${officeMin(ob.standardMinutes)} of office). Your % to Standard is still learning (${ob.daysUsed} of ${ob.minDays} days logged), so the standard is running.`
            : ob.ownAverageMinutes != null
              ? `Office basis: Standard 18/8 (${officeMin(ob.standardMinutes)} of office). Your % to Standard${obPct != null ? ` (${obPct}%)` : ''} would say ${officeMin(ob.ownAverageMinutes)}.`
              : `Office basis: Standard 18/8 (${officeMin(ob.standardMinutes)} of office).`)
        : null,
      middle: safe.applied && safe.marginMinutes > 0 && prediction.pointDepartTime
        ? `Middle estimate ${fmt(prediction.pointDepartTime)} — the time above adds a ${safe.marginMinutes} min safety margin, so you beat it on about 4 of 5 mornings like this.`
        : null,
      deviation: !prediction.waypointEnhanced && devParts.length
        ? `Return time includes it: ${devParts.join('; ')}.`
        : null,
    };
  }, [prediction]);

  return (
    <div className="px-4 pt-6 pb-24 max-w-4xl mx-auto space-y-5">
      {volumesSaveError ? (
        <div className="p-4 rounded-xl border-2 border-red-500 bg-red-50 text-red-900 text-sm font-semibold">
          <div className="flex items-start gap-3">
            <div className="text-2xl">🚨</div>
            <div className="flex-1">
              <div className="font-bold">MAIL VOLUMES NOT SAVED</div>
              <div className="text-xs mt-2 font-normal">
                Your volumes failed to save to the cloud and may disappear if you refresh or navigate away.
              </div>
              <div className="text-xs mt-2 bg-red-100 p-2 rounded border border-red-300 font-mono break-words">
                {String(volumesSaveError).slice(0, 300)}
              </div>
              <div className="text-xs mt-3 font-normal">
                Fix: Check internet connection, wait 10 seconds, or refresh the page. If the problem persists, re-enter your volumes.
              </div>
              <button
                onClick={async () => {
                  const payload = pendingVolumesPayloadRef.current;
                  if (!payload) {
                    setVolumesSaveError('No volumes to save (data lost)');
                    return;
                  }
                  try {
                    await upsertTodayVolumes(payload);
                    setVolumesSaveError(null);
                  } catch (e) {
                    setVolumesSaveError(e?.message || String(e));
                    console.error('[TodayScreen] Manual retry failed:', e);
                  }
                }}
                className="mt-3 px-3 py-1 bg-red-600 text-white text-xs font-bold rounded hover:bg-red-700"
              >
                🔄 Retry Save Now
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">Office</h1>
            <p className="text-sm text-gray-500 mt-1">{format(date, 'EEEE, MMMM d, yyyy')}</p>
          </div>
          <div className="text-right">
            <p className="text-3xl font-bold tracking-tight text-gray-900 tabular-nums leading-none">{format(date, 'h:mm')}</p>
            <p className="text-xs font-medium uppercase tracking-widest text-gray-400 mt-1.5">{format(date, 'a')}</p>
          </div>
        </div>

        {routeOptions.length > 1 && (
          <div className="mt-4">
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Select Route
            </label>
            <select
              value={currentRouteId || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                if (!nextId || nextId === currentRouteId) return;
                // Build .110 (checklist item 123): no switching
                // routes with a day in progress. The day's timers
                // and records belong to the route the day started
                // on; operation-code rows are written with
                // whatever route is current when a timer ends, so
                // a mid-day switch quietly retagged the whole day.
                // End Tour or Cancel Route first, then switch.
                if (routeStarted) {
                  alert("You can't switch routes while a day is in progress. Today belongs to the route it started on. End Tour or Cancel Route first, then switch.");
                  return;
                }
                const nextLabel = routeOptions.find((o) => o.value === nextId)?.label || 'that route';
                if (window.confirm(`Are you sure you want to switch to ${nextLabel}?`)) {
                  switchToRoute(nextId);
                }
              }}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-white text-base focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              {routeOptions.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* December numbers + private note (Dana, Dec 18, 2026). The line
          reads the poolInfo the prediction actually used — same selector
          as the model, never a recount — and says STREET time, because
          office is a volume formula and load has its own December pool. */}
      <div className="flex items-center justify-between gap-3 -mt-2">
        <p className="text-xs text-gray-600">
          {decemberNumbersLine(prediction?.prediction?.poolInfo, today, prediction?.prediction?.method) || ''}
        </p>
        <button
          onClick={() => setShowDayNote(true)}
          className="flex-shrink-0 text-xs font-medium text-gray-600 border border-gray-300 rounded-full px-3 py-1.5 bg-white hover:bg-gray-50"
        >
          + Add Note
        </button>
      </div>
      <DayNoteModal
        isOpen={showDayNote}
        onClose={() => setShowDayNote(false)}
        date={today}
        routeId={currentRouteId}
        routeLabel={routes?.[currentRouteId]?.routeNumber || null}
      />

      {/* Close yesterday (Dec 27, 2026): sits above the morning
          prediction, because closing yesterday is the first job
          of the morning. One orphan at a time, oldest first. */}
      {shownOrphan ? (
        <CloseYesterdayCard
          key={`${shownOrphan.routeId}|${shownOrphan.date}`}
          orphan={shownOrphan}
          routeLabel={routes?.[shownOrphan.routeId]?.routeNumber || null}
          onClosed={handleOrphanClosed}
          onDeleted={handleOrphanClosed}
          onSnooze={handleOrphanSnooze}
        />
      ) : null}

      {/* The way back in (build .105, checklist item 108): the
          backlog is snoozed for today, so no card is up, but the
          days are still there. A quiet line in the card's spot
          names the count and reopens the flow for this visit, so
          a carrier can finish the days on their own time. The
          snooze stamps stay as they are; a fresh app open today
          still starts with just this line. */}
      {unfinishedLineVisible(allOrphanDays.length, !!shownOrphan) ? (
        <Card className="border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-gray-700">{unfinishedDaysLine(allOrphanDays.length)}</p>
            <Button variant="secondary" onClick={() => setOrphanReopen(true)}>
              Finish one now
            </Button>
          </div>
        </Card>
      ) : null}

      {/* A PM office timer left open overnight (build .98,
          checklist item 97): sits with the Close Yesterday card
          at the top of the morning. Until the carrier answers,
          the stale session is not today's timer (loadActiveSession
          holds it back) and the day below starts clean. */}
      {stalePmSession ? (
        <StalePmOfficeCard
          key={stalePmSession.id}
          session={stalePmSession}
          onThrownAway={handleStalePmThrownAway}
          onKeepRunning={handleStalePmKeepRunning}
        />
      ) : null}

      {prediction?.clockOutTime && !routeStarted && (
        <Card className="border-2 border-blue-600 shadow-md">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div>
              <h3 className="text-lg font-bold text-gray-900">Go-around Estimate</h3>
              <p className="text-xs text-gray-600">Real clock time (what you tell the supervisor)</p>
            </div>
          </div>

          {clockOutSanity?.didAdjust && (
            <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg">
              <p className="text-xs text-amber-900 font-medium">Return time looked like it was from yesterday.</p>
              <p className="text-[11px] text-amber-800 mt-1">
                RouteWise auto-rolled it forward by +24h so it makes sense after midnight.
              </p>
              <div className="mt-2">
                <Button
                  variant="secondary"
                  className="w-full bg-white border-amber-300 text-amber-900 hover:bg-amber-100"
                  onClick={() => setExpectedTimeSanityEnabled(false)}
                >
                  Reset to route default
                </Button>
              </div>
            </div>
          )}

          {/* Confidence meter + expectation setting */}
          <div className="bg-gray-50 rounded-lg p-4 mb-3 border border-gray-200">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Confidence</p>
                <p className="text-sm font-semibold text-gray-900">
                  {confidenceMeter.label}
                  <span className="text-xs font-normal text-gray-600"> · {confidenceMeter.days} day(s) learned</span>
                </p>
              </div>
              {modelConfidence && (
                <p className="text-xs text-gray-600">Model: {String(modelConfidence)}</p>
              )}
            </div>

            <div className="w-full h-2 bg-emerald-100 rounded-full overflow-hidden">
              <div
                className="h-2 bg-emerald-600"
                style={{ width: `${confidenceMeter.pct}%` }}
              />
            </div>

            {shouldShowLearningBanner && (
              <p className="text-xs text-gray-700 mt-2">
                Your predictions will improve over the next <strong>2–3 weeks</strong> as RouteWise learns your route.
              </p>
            )}
          </div>

          {departDisplay && (
            <div className="bg-gray-50 rounded-lg p-4 mb-3 border border-gray-200">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Projected depart — out the door, load included</p>
              <p className="text-4xl font-extrabold text-gray-900 tracking-tight tabular-nums mt-1">{departDisplay.headline}</p>
              <p className="text-xs text-gray-700 mt-1">{departDisplay.split}</p>
              {departDisplay.middle && (
                <p className="text-xs text-gray-500 mt-1">{departDisplay.middle}</p>
              )}
              {departDisplay.basis && (
                <p className="text-xs text-gray-700 mt-1">{departDisplay.basis}</p>
              )}
              <div className="flex gap-2 mt-2">
                {[
                  { value: 'standard', label: 'Standard 18/8' },
                  { value: 'ownAverage', label: 'Your % to Standard' },
                ].map((opt) => {
                  const on = officeBasis === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => handleOfficeBasisChange(opt.value)}
                      className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-blue-400'}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Projected return</p>
              <p className="text-4xl font-extrabold text-gray-900 tracking-tight tabular-nums mt-1">
                {clockOutSanity?.time ? clockOutSanity.time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '—'}
              </p>
              {rangeText && (
                <p className="text-xs text-gray-700 mt-1">Range: {rangeText} (±{confidenceMinutes}m)</p>
              )}
              {pointEstimateText && (
                <p className="text-xs text-gray-500 mt-1">{pointEstimateText}</p>
              )}
              {departDisplay?.deviation && (
                <p className="text-xs text-gray-700 mt-1">{departDisplay.deviation}</p>
              )}
              {prediction.waypointEnhanced && (prediction.waypointInfo?.lines || []).map((line, i) => (
                <p key={i} className="text-xs text-gray-700 mt-1">{line}</p>
              ))}
              <p className="text-xs text-gray-500 mt-1">Updates as you complete waypoints.</p>
            </div>

            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">What’s driving it</p>
              <ul className="text-xs text-gray-800 mt-2 space-y-1">
                {(drivers.length ? drivers : ['Using your recent history + today’s inputs.']).slice(0, 4).map((d, i) => (
                  <li key={i}>• {d}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-[11px] text-gray-500 mt-3">
            Built by carriers for carriers. Personal planning tool—follow local instructions.
          </p>
        </Card>
      )}

      <Card>
        <h3 className="text-lg font-bold text-gray-900 mb-4">Start Time (Today)</h3>
        <Input
          label="Optional override"
          type="time"
          value={todayInputs.startTimeOverride || ''}
          onChange={(e) => updateTodayInputs({ startTimeOverride: e.target.value })}
          helperText={`Route default: ${currentRoute?.startTime || '07:30'}`}
        />

        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => updateTodayInputs({ startTimeOverride: currentRoute?.startTime || '07:30' })}
          >
            Set to default
          </Button>
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => updateTodayInputs({ startTimeOverride: '' })}
            disabled={!todayInputs.startTimeOverride}
          >
            Clear
          </Button>
        </div>

        <p className="text-xs text-gray-500 mt-2">
          This only affects today’s predictions/clock-out estimate.
        </p>
      </Card>

      <Card>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-lg font-bold text-gray-900">Morning Inputs</h3>
          <Button
            onClick={() => setShow3996Helper(true)}
            className="px-3 py-2 text-sm bg-red-600 hover:bg-red-700"
          >
            3996 ideas
          </Button>
        </div>
        <p className="text-xs text-gray-600 mb-4">Enter what you know. Everything is optional, but more info = better predictions.</p>
        <p className="text-xs text-gray-500 mb-4">Need 3996 ideas? Tap the red button.</p>

        {/* Counted by hand (build .115, item 131): the per-day
            count mode. Footage is the everyday count; during an
            inspection the mail is counted piece by piece, and
            flipping this switch makes the letters and flats
            fields below take the exact pieces instead. */}
        <div className="mb-4">
          <p className="text-sm font-medium text-gray-700 mb-2">How was today's mail counted?</p>
          <div className="flex gap-2">
            <button
              type="button"
              aria-pressed={!handCounted}
              className={`${handCounted ? 'btn-secondary' : 'btn-primary'} flex-1`}
              onClick={() => handleVolumeCountMode('footage')}
            >
              Footage
            </button>
            <button
              type="button"
              aria-pressed={handCounted}
              className={`${handCounted ? 'btn-primary' : 'btn-secondary'} flex-1`}
              onClick={() => handleVolumeCountMode('pieces')}
            >
              Piece Count
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            {handCounted
              ? 'Enter the exact piece counts for letters and flats. The app turns them into footage for your predictions, and your End of Day Report notes the day was hand counted.'
              : 'The everyday count: letters and flats in feet. During an inspection, when every piece is counted by hand, flip to Piece Count.'}
          </p>
        </div>

        <div className="mb-4">
          <Input
            label='📱 Scanner Total ("How Am I Doing" → Pkgs Remaining)'
            type="number"
            value={todayInputs.scannerTotal || ''}
            onChange={(e) => {
              // The patch for setting the day's scanner total
              // lives in utils/sprSplit (scannerTotalPatchForValue)
              // and is shared verbatim with the Load Truck start
              // (build .93, checklist item 94): typing a total
              // here and starting a load with that count land
              // the day in exactly the same state. Its rules,
              // unchanged from when this handler computed them
              // inline: a cleared total zeroes the split; with
              // a manual split on the day, parcels are kept and
              // SPRs recompute as the remainder; otherwise the
              // total auto-splits at the route's learned share
              // and the split stays an estimate until the
              // carrier enters a parcel count.
              updateTodayInputs(
                scannerTotalPatchForValue(todayInputs, parseInt(e.target.value) || 0, sprShare.share)
              );
            }}
            placeholder="103"
            helperText="Enter total packages (parcels + SPRs)"
          />
          
          {todayInputs.scannerTotal > 0 && (
            <div className="mt-3 bg-blue-50 border border-blue-200 rounded-xl p-4">
              <p className="text-xs text-blue-800 font-medium mb-2">
                📊 {todayInputs.packagesManuallyUpdated ? 'Manual Split (SPRs = Total − Parcels)' : `Auto-Split (estimated): ${Math.round(sprShare.share * 100)}% SPRs / ${100 - Math.round(sprShare.share * 100)}% Parcels`}
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Total</p>
                  <p className="text-xl font-extrabold text-gray-900 tabular-nums mt-0.5">{todayInputs.scannerTotal}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{todayInputs.packagesManuallyUpdated ? 'SPRs' : 'Estimated SPRs'}</p>
                  <p className="text-xl font-extrabold text-green-600 tabular-nums mt-0.5">{todayInputs.sprs || 0}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{todayInputs.packagesManuallyUpdated ? 'Parcels' : 'Estimated parcels'}</p>
                  <p className="text-xl font-extrabold text-blue-600 tabular-nums mt-0.5">{todayInputs.parcels || 0}</p>
                </div>
              </div>
              <p className="text-xs text-gray-500 mt-2">
                💡 {todayInputs.packagesManuallyUpdated 
                  ? 'Manually adjusted - update as needed' 
                  : sprShare.learned
                    ? 'Split learned from this route\u2019s own days. Adjust counts below when loading truck for accuracy'
                    : 'Adjust counts below when loading truck for accuracy'}
              </p>
            </div>
          )}
        </div>
        
        <div className="grid grid-cols-2 gap-4">
          <Input
            label="DPS"
            type="number"
            value={todayInputs.dps || ''}
            onChange={(e) => handleInputChange('dps', e.target.value)}
            placeholder="0"
          />
          <div>
            <Input
              label={handCounted ? 'Flats (pieces)' : 'Flats (Ft)'}
              type="number"
              step={handCounted ? 1 : 0.1}
              value={handCounted ? (volumeCount.flats || '') : (todayInputs.flats || '')}
              onChange={(e) => (handCounted ? handlePiecesChange('flats', e.target.value) : handleInputChange('flats', e.target.value))}
              placeholder={handCounted ? '0' : '0.0'}
            />
            {!handCounted && (
              <div className="flex gap-2 -mt-2 mb-4">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Pick a flats footage value with the wheel"
                  onClick={() => setWheelField('flats')}
                >
                  Wheel
                </button>
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Count buckets for a flats footage value"
                  onClick={() => setBucketField('flats')}
                >
                  Buckets
                </button>
              </div>
            )}
          </div>
          <div>
            <Input
              label={handCounted ? 'Letters (pieces)' : 'Letters (Ft)'}
              type="number"
              step={handCounted ? 1 : 0.1}
              value={handCounted ? (volumeCount.letters || '') : (todayInputs.letters || '')}
              onChange={(e) => (handCounted ? handlePiecesChange('letters', e.target.value) : handleInputChange('letters', e.target.value))}
              placeholder={handCounted ? '0' : '0.0'}
            />
            {!handCounted && (
              <div className="flex gap-2 -mt-2 mb-4">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Pick a letters footage value with the wheel"
                  onClick={() => setWheelField('letters')}
                >
                  Wheel
                </button>
              </div>
            )}
          </div>
          <div>
            <Input
              label={handCounted ? 'Curtailed Flats (pieces)' : 'Curtailed Flats (Ft)'}
              type="number"
              step={handCounted ? 1 : 0.1}
              value={handCounted ? (volumeCount.curtailedFlats || '') : (todayInputs.curtailedFlats || '')}
              onChange={(e) => (handCounted ? handlePiecesChange('curtailedFlats', e.target.value) : handleInputChange('curtailedFlats', e.target.value))}
              placeholder={handCounted ? '0' : '0.0'}
            />
            {!handCounted && (
              <div className="flex gap-2 -mt-2 mb-4">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Pick a curtailed flats footage value with the wheel"
                  onClick={() => setWheelField('curtailedFlats')}
                >
                  Wheel
                </button>
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Count buckets for a curtailed flats footage value"
                  onClick={() => setBucketField('curtailedFlats')}
                >
                  Buckets
                </button>
              </div>
            )}
          </div>
          <div>
            <Input
              label={handCounted ? 'Curtailed Letters (pieces)' : 'Curtailed Letters (Ft)'}
              type="number"
              step={handCounted ? 1 : 0.1}
              value={handCounted ? (volumeCount.curtailedLetters || '') : (todayInputs.curtailedLetters || '')}
              onChange={(e) => (handCounted ? handlePiecesChange('curtailedLetters', e.target.value) : handleInputChange('curtailedLetters', e.target.value))}
              placeholder={handCounted ? '0' : '0.0'}
            />
            {!handCounted && (
              <div className="flex gap-2 -mt-2 mb-4">
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  aria-label="Pick a curtailed letters footage value with the wheel"
                  onClick={() => setWheelField('curtailedLetters')}
                >
                  Wheel
                </button>
              </div>
            )}
          </div>
          <Input
            id="today-parcels-input"
            label="Parcels"
            type="number"
            value={todayInputs.parcels || ''}
            onChange={(e) => {
              const numValue = parseInt(e.target.value) || 0;
              const scannerTotal = todayInputs.scannerTotal || 0;
              
              if (scannerTotal > 0) {
                const newSprs = Math.max(0, scannerTotal - numValue);
                const patch = {
                  parcels: numValue,
                  sprs: newSprs,
                  packagesManuallyUpdated: true
                };
                const nextInputs = { ...todayInputs, ...patch };
                updateTodayInputs(patch);
                scheduleVolumesAutosave(nextInputs);
              } else {
                handleInputChange('parcels', e.target.value);
              }
            }}
            placeholder="0"
          />
          <div className="flex flex-col">
            <label className="text-sm font-medium text-gray-700 mb-2">{todayInputs.packagesManuallyUpdated ? 'SPRs (auto)' : 'Estimated SPRs (auto)'}</label>
            <div className="px-3 py-2 border border-gray-200 rounded-lg bg-gray-50 text-gray-700 font-semibold tabular-nums">
              {todayInputs.scannerTotal > 0 ? (todayInputs.sprs || 0) : 0}
            </div>
            <p className="text-xs text-gray-500 mt-1">Calculated as Total Packages − Parcels</p>
          </div>
          <Input
            label="Safety/Training (min)"
            type="number"
            value={todayInputs.safetyTalk || ''}
            onChange={(e) => handleInputChange('safetyTalk', e.target.value)}
            placeholder="0"
          />
          {/* Counting mail, Line 23 (build .117, item 134):
              revealed ONLY while the day carries the 1838-C mark
              (Dana's gate ruling), here on the Safety/Training
              line, in red so the carrier sees it plainly (his
              styling ruling). Its own field, never part of the
              Safety/Training number: safety talk is credited
              office time, Line 23 time is deleted time, and the
              two never mix. The ? teaches what Line 23 is (his
              help-icon ruling: a bare label is not help). */}
          {countMarked && (
            <div className="mb-4">
              <div className="flex items-center gap-1.5 mb-2">
                <label htmlFor="counting-minutes-input" className="text-sm font-semibold text-red-700">
                  {COUNTING_FIELD_LABEL}
                </label>
                <button
                  type="button"
                  aria-label="What is Line 23?"
                  aria-expanded={showCountingHelp}
                  onClick={() => setShowCountingHelp((v) => !v)}
                  className="w-5 h-5 shrink-0 rounded-full border border-red-400 text-red-700 text-xs font-bold leading-none flex items-center justify-center"
                >
                  ?
                </button>
              </div>
              <input
                id="counting-minutes-input"
                type="number"
                value={countMark.countingMinutes || ''}
                onChange={(e) => handleCountingMinutesChange(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border-2 border-red-400 rounded-lg bg-red-50 text-red-900 font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-red-400"
              />
              {showCountingHelp && (
                <p className="text-xs text-red-700 mt-1 leading-relaxed">{COUNTING_HELP_TEXT}</p>
              )}
            </div>
          )}
        </div>
        <div className="mt-4 space-y-2">
          {/* The 1838-C mark (build .117, checklist item 133):
              management counted this morning's casing on a
              random 1838-C. The mark labels the day, takes it
              out of office learning and the Prediction Accuracy
              average (a watched morning is not a normal one),
              and reveals the Line 23 counting field up in the
              Safety/Training line (item 134). The day still gets
              its full morning estimate from its volumes, exactly
              like any other day. Moved above the
              Boxholder/ECRWSS box in build .119 (checklist
              item 133; Dana's placement word, Dec 31, 2026).
              In build .122 the 3999 mark moved up to sit
              directly under this one, so the two day marks
              are together at the top of the stack and the
              two boxholder boxes are side by side below
              (checklist item 142; Dana's placement word,
              Jan 1, 2027). */}
          <label className="flex items-center gap-3 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={countMarked}
              onChange={(e) => handleCountMarkToggle(e.target.checked)}
              className="w-5 h-5 shrink-0 text-blue-600"
            />
            <span className="text-sm text-gray-700">{COUNT_MARK_LABEL}</span>
          </label>
          {countMarked && (
            <p className="text-xs text-gray-500 pl-8">
              Management counted your casing this morning. The day is marked: it stays out of your office averages, and the counting minutes go in the red field by Safety/Training.
            </p>
          )}

          {/* The 3999 mark (build .118, checklist item 132):
              the route examination day. It shipped below the
              Boxholder/ECRWSS box, which split the two
              boxholder boxes; in build .122 the whole block
              moved up to sit directly under the 1838-C mark,
              so the two day marks are together at the top of
              the stack and Boxholder/ECRWSS and Cased
              boxholder are side by side again (checklist
              item 142; Dana's placement word, Jan 1, 2027).
              Checking asks
              the waypoints question before the stamp is written;
              the answer rides the stamp. A no-waypoints day runs
              the two-tap presentation on the Street screen, its
              street time stays out of street learning, the
              Accuracy card skips it, and Stats keeps a pull-out
              of it. The morning estimate runs off the volumes
              exactly like any other day (the guardrail). */}
          <label className="flex items-center gap-3 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={examMarked || examPromptOpen}
              onChange={(e) => handleExaminationToggle(e.target.checked)}
              className="w-5 h-5 shrink-0 text-blue-600"
            />
            <span className="text-sm text-gray-700">{EXAMINATION_DAY_LABEL}</span>
          </label>
          {examPromptOpen && (
            <div className="ml-8 p-3 border border-blue-200 rounded-lg bg-blue-50">
              <p className="text-sm font-semibold text-gray-900">{EXAMINATION_WAYPOINTS_PROMPT}</p>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <Button type="button" onClick={() => handleExaminationWaypointsAnswer(true)} className="w-full">
                  Yes
                </Button>
                <Button type="button" variant="secondary" onClick={() => handleExaminationWaypointsAnswer(false)} className="w-full">
                  No
                </Button>
              </div>
            </div>
          )}
          {examMarked && (
            <p className="text-xs text-gray-500 pl-8">
              {EXAMINATION_DAY_EXPLAINER}
            </p>
          )}
          {examNoWaypoints && (
            <p className="text-xs font-semibold text-blue-800 pl-8">
              {EXAMINATION_NO_WAYPOINTS_REMINDER}
            </p>
          )}
          {examMarked && !handCounted && (
            <div className="ml-8 flex items-center gap-2 py-1">
              <span className="text-xs text-gray-600">{EXAMINATION_HAND_COUNT_PROMPT}</span>
              <button
                type="button"
                onClick={() => handleVolumeCountMode('pieces')}
                className="text-xs font-semibold text-blue-700 underline"
              >
                Yes, piece count
              </button>
            </div>
          )}

          <label className="flex items-center gap-3 cursor-pointer py-1">
            <input
              type="checkbox"
              checked={todayInputs.hasBoxholder || false}
              onChange={(e) => {
                const checked = e.target.checked;
                // Checking the box asks how many (item 59): the
                // count starts at what the day already carries,
                // at least one. Unchecking zeroes it, so the saved
                // count and the box can never disagree.
                const patch = {
                  hasBoxholder: checked,
                  boxholderCount: checked
                    ? effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder)
                    : 0,
                };
                const nextInputs = { ...todayInputs, ...patch };
                updateTodayInputs(patch);
                scheduleVolumesAutosave(nextInputs);
              }}
              className="w-5 h-5 shrink-0 text-blue-600"
            />
            <span className="text-sm text-gray-700">Boxholder/ECRWSS</span>
          </label>
          {todayInputs.hasBoxholder && (
            <div className="pl-6 flex items-center gap-2 py-1">
              <label className="text-sm text-gray-700" htmlFor="boxholder-count">How many?</label>
              <select
                id="boxholder-count"
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                value={effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder)}
                onChange={(e) => {
                  const patch = { boxholderCount: Number(e.target.value) || 1 };
                  const nextInputs = { ...todayInputs, ...patch };
                  updateTodayInputs(patch);
                  scheduleVolumesAutosave(nextInputs);
                }}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </div>
          )}
          <p className="text-xs text-gray-500 pl-6">
            Average street time uses last X Boxholder days (with fallback to overall average if needed).
          </p>

          {/* Cased boxholder row: always shown (Dana, Dec 26, 2026;
              team review Top 5 item 4). Setup promises a cased
              boxholder gets office credit either way, but this row
              used to render only when the route had total stops on
              file, so a carrier on a route without them cased the
              boxholder, got no credit, and was never told why. With
              stops on file, the credit figures by the piece as
              always. Without them, checking the box explains the
              footage stand-in Dana specified and takes the feet
              right here. */}
          <div className="pl-6">
            <label className="flex items-center gap-3 cursor-pointer py-1">
              <input
                type="checkbox"
                checked={todayInputs.casedBoxholder || false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  const patch = {
                    casedBoxholder: checked,
                    // If you cased it, you definitely had one.
                    hasBoxholder: checked ? true : (todayInputs.hasBoxholder || false),
                    casedBoxholderType: checked ? (todayInputs.casedBoxholderType || 'flats') : '',
                    // Counts (item 59): casing one raises the
                    // street count floor to one without lowering
                    // a count already set, and the cased count
                    // starts at what the day already carries.
                    // Unchecking zeroes the cased count with the
                    // box, same as the size and the footage.
                    boxholderCount: checked
                      ? Math.max(effectiveBoxholderCount(todayInputs.boxholderCount, todayInputs.hasBoxholder), 1)
                      : (todayInputs.boxholderCount ?? null),
                    casedBoxholderCount: checked
                      ? effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder)
                      : 0,
                  };
                  if (!checked) {
                    const clearedLog = clearCasedBoxholderFeet(todayInputs);
                    if (clearedLog) patch.dailyLog = clearedLog;
                  }
                  const nextInputs = { ...todayInputs, ...patch };
                  updateTodayInputs(patch);
                  scheduleVolumesAutosave(nextInputs);
                }}
                className="w-5 h-5 shrink-0 text-blue-600"
              />
              <span className="text-sm text-gray-700">Cased boxholder?</span>
            </label>

            {todayInputs.hasBoxholder && !casedBoxholderUsesFootage(getCurrentRouteConfig()?.stops) && (
              <p className="text-xs text-blue-600 mt-1 leading-relaxed">
                💡 Route stop boxholder: {todayInputs.casedBoxholder 
                  ? `You will get full coverage casing credit. No need to count in with the flats or letters volume.`
                  : `App will average your last 10 door to door days.`}
              </p>
            )}

            {todayInputs.casedBoxholder ? (
              <div className="mt-2">
                <label className="block text-xs font-semibold text-gray-600 mb-1">How many cased?</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm mb-2"
                  value={effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder)}
                  onChange={(e) => {
                    const patch = { casedBoxholderCount: Number(e.target.value) || 1 };
                    const nextInputs = { ...todayInputs, ...patch };
                    updateTodayInputs(patch);
                    scheduleVolumesAutosave(nextInputs);
                  }}
                >
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                  <option value={3}>3</option>
                </select>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Boxholder size</label>
                <select
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  value={(todayInputs.casedBoxholderType || 'flats')}
                  onChange={(e) => {
                    const patch = { casedBoxholderType: e.target.value };
                    const nextInputs = { ...todayInputs, ...patch };
                    updateTodayInputs(patch);
                    scheduleVolumesAutosave(nextInputs);
                  }}
                >
                  <option value="letters">Letter size</option>
                  <option value="flats">Flat size</option>
                </select>
                {casedBoxholderUsesFootage(getCurrentRouteConfig()?.stops) ? (
                  <div className="mt-2">
                    <p className="text-xs text-blue-700 leading-relaxed">
                      No total stops on file for this route, so RouteWise cannot count this boxholder by the piece. Do a footage count of the boxholder and enter the feet below. You will get a rough casing credit from that footage today, figured as an estimate. Entering your total stops in setup gives a more accurate count, because the credit then figures by the piece.
                    </p>
                    <div className="mt-2">
                      <Input
                        label="Boxholder footage (feet)"
                        type="number"
                        value={todayInputs.dailyLog?.casedBoxholderFeet || ''}
                        onChange={(e) => handleCasedBoxholderFeetChange(e.target.value)}
                        placeholder="0"
                      />
                    </div>
                    {effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder) > 1 && (
                      <p className="text-[11px] text-gray-500 mt-1">
                        Enter the total feet for all of them together.
                      </p>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1">
                      Estimate only: the feet are turned into pieces at the same per-foot counts the app uses for flats and letters.
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500 mt-1">
                    Credits {effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder)} piece{effectiveBoxholderCount(todayInputs.casedBoxholderCount, todayInputs.casedBoxholder) > 1 ? 's' : ''} per stop into Letters or Flats casing totals.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          {/* Day flags (Dana, Dec 22, 2026): the carrier's own named
              day markers, in the same checkbox family as the boxholder
              rows above — same size, same autosave, one tap. A flag is
              a marker on the day, never added volume. */}
          {activeDayFlags(routeDayFlags).map((flag) => (
            <label key={flag.id} className="flex items-center gap-3 cursor-pointer py-1">
              <input
                type="checkbox"
                checked={(todayInputs.dayFlags || []).includes(flag.id)}
                onChange={(e) => handleToggleDayFlag(flag, e.target.checked)}
                className="w-5 h-5 shrink-0 text-blue-600"
              />
              <span className="text-sm text-gray-700">{flag.name}</span>
              {flag.isBoxholder === true && (
                <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
                  boxholder
                </span>
              )}
              {isUsuallyOn(flag, today) && (
                <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">
                  usually today
                </span>
              )}
            </label>
          ))}

          {canAddDayFlag(routeDayFlags) ? (
            showAddFlag ? (
              <div className="pl-6 space-y-2 pt-1">
                <input
                  type="text"
                  value={newFlagName}
                  onChange={(e) => setNewFlagName(e.target.value)}
                  placeholder="Name it — Newspaper, ADVO…"
                  maxLength={DAY_FLAG_NAME_MAX}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  autoFocus
                />
                <div className="flex items-center gap-2">
                  <label className="text-xs text-gray-600" htmlFor="new-flag-weekday">Usually on</label>
                  <select
                    id="new-flag-weekday"
                    value={newFlagWeekday}
                    onChange={(e) => setNewFlagWeekday(e.target.value)}
                    className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="">No set day</option>
                    {WEEKDAY_LABELS.map((label, i) => (
                      <option key={label} value={i}>{label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-gray-600" htmlFor="new-flag-boxholder-today">Is this a boxholder?</label>
                  <select
                    id="new-flag-boxholder-today"
                    value={newFlagBoxholder}
                    onChange={(e) => setNewFlagBoxholder(e.target.value)}
                    className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="">Not answered</option>
                    <option value="yes">Yes, a boxholder</option>
                    <option value="no">No</option>
                  </select>
                </div>
                <p className="text-xs text-gray-500">
                  The usual day is just a reminder tag — the app never checks the box for you.
                  A boxholder flag is different: checking it checks the day's boxholder too.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={handleAddDayFlag} disabled={!newFlagName.trim() || flagBusy}>
                    {flagBusy ? 'Adding…' : 'Add and check today'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => { setShowAddFlag(false); setNewFlagName(''); setNewFlagWeekday(''); setNewFlagBoxholder(''); }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowAddFlag(true)}
                className="text-sm text-blue-600 font-medium hover:text-blue-700 py-1"
              >
                + Add your own
              </button>
            )
          ) : (
            <p className="text-xs text-gray-500">
              Up to 4 flags on a route. Manage them in Settings → My Routes → Day flags.
            </p>
          )}
        </div>
      </Card>

      {prediction && (
        <>
          <OfficeTimeBreakdown prediction={prediction} />
          <HowAmIDoingSection prediction={prediction} startTime={todayInputs.startTimeOverride || currentRoute?.startTime || '07:30'} />
          <PredictionExplanation prediction={prediction} todayInputs={todayInputs} />
        </>
      )}

      {showBannerNudge && prediction && prediction.clockOutTime && (
        <Card>
          <div className="flex items-center gap-3 mb-3">
            <span className="text-3xl">⚠️</span>
            <div className="flex-1">
              <h3 className="font-bold text-yellow-900">Past Predicted End Time</h3>
              <p className="text-sm text-yellow-800">
                You're {Math.round((Date.now() - (clockOutSanity?.time || prediction.clockOutTime)) / 1000 / 60)} minutes past predicted clock out. 
                Did you forget to end your route?
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Button onClick={handleBannerSnooze} variant="secondary" size="sm">
              Snooze 30m
            </Button>
            <Button onClick={handleBannerEndNow} size="sm">
              End Now
            </Button>
            <Button onClick={handleBannerCorrect} size="sm">
              Correct Time
            </Button>
          </div>
        </Card>
      )}

      {streetTimeSession && !streetTimeSession.end_time && (
        <div id="today-street-timer" className={highlightStreet ? 'rounded-lg ring-4 ring-amber-400 transition-shadow' : 'rounded-lg'}>
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 bg-blue-600 rounded-full flex items-center justify-center animate-pulse">
              <Navigation className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-gray-900">
                721 STREET TIME ACTIVE
              </h3>
              <p className="text-xs text-gray-600">
                Started at {new Date(streetTimeSession.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="bg-gray-50 rounded-lg p-6 mb-4 border border-gray-200">
            <div className="text-center">
              <div className="text-5xl font-bold text-blue-600 mb-2 font-mono tabular-nums tracking-tight">
                {streetTimeService.formatDuration(streetTime)}
              </div>
              <p className="text-sm text-gray-600">
                {Math.floor(streetTime / 60)} minutes on street
              </p>
            </div>
          </div>

          <p className="text-xs text-blue-700 text-center">
            Timer will stop automatically when you start 744 PM Office or complete your route
          </p>

          <Button
            onClick={handleBackToOffice}
            variant="secondary"
            className="w-full mt-4 py-4 text-base"
          >
            Back to Office (pause street time)
          </Button>
          <p className="text-xs text-gray-500 text-center mt-2">
            Going back in mid-route, then out again? Pause here and the app keeps both street runs.
          </p>

          {/* The street-start void (build .118, item 132):
              no-waypoints 3999 days only. A too-soon Out to
              Street tap comes off completely (the row is
              deleted, not ended), so none of its minutes bank
              into the real start later. */}
          {examNoWaypoints && (
            <>
              <button
                onClick={handleVoidStreetStart}
                className="w-full py-2 mt-2 text-gray-600 hover:text-gray-800 text-sm font-medium"
              >
                {EXAMINATION_VOID_START_LABEL}
              </button>
              <p className="text-xs text-gray-500 text-center">
                Tapped Out to Street too soon? Voiding takes the start off completely, as if it never happened.
              </p>
            </>
          )}
        </Card>
        </div>
      )}

      {offRouteSession && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 bg-orange-600 rounded-full flex items-center justify-center animate-pulse">
              {offRouteSession.code === '732' ? '📬' : '📦'}
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-gray-900">
                {offRouteSession.code === '732' ? 'COLLECTIONS (732)' : 'RELAY ASSISTANCE (736)'}
              </h3>
              <p className="text-xs text-gray-600">
                Started at {new Date(offRouteSession.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="bg-gray-50 rounded-lg p-6 mb-4 border border-gray-200">
            <div className="text-center">
              <div className="text-5xl font-bold text-orange-600 mb-2 font-mono tabular-nums tracking-tight">
                {offRouteService.formatDuration(offRouteTime)}
              </div>
              <p className="text-sm text-gray-600">
                {Math.floor(offRouteTime / 60)} minutes off-route
              </p>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4">
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2 text-blue-700">
                <span>⏸️</span>
                {offRouteSession.metadata?.paused_pm_office ? (
                  <span>PM office timer (744) PAUSED at {formatPmOfficeTime(pmOfficeTime)}</span>
                ) : (
                  <span>Route timer (721) PAUSED at {streetTimeService.formatDuration(streetTime)}</span>
                )}
              </div>
              <div className="flex items-center gap-2 text-orange-700">
                <span>⏱️</span>
                <span>Off-route timer ({offRouteSession.code}) ACTIVE</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-orange-700 text-center">
            {offRouteSession.metadata?.paused_pm_office
              ? <>PM office timer will resume from {formatPmOfficeTime(pmOfficeTime)} when off-route work ends</>
              : <>Route timer will resume from {streetTimeService.formatDuration(streetTime)} when off-route work ends</>}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Button
              onClick={() => {
                setWorkOffRouteTarget(offRouteSession.metadata?.paused_pm_office ? 'pmOffice' : 'street');
                setShowWorkOffRouteModal(true);
              }}
              variant="secondary"
              className="w-full"
            >
              View / End
            </Button>
            <Button
              onClick={handleEndOffRouteNow}
              className="w-full bg-green-600 hover:bg-green-700"
            >
              End Now
            </Button>
          </div>
        </Card>
      )}

      {pmOfficeSession && (
        <div id="today-pm-office-timer" className={highlightPmOffice ? 'rounded-lg ring-4 ring-amber-400 transition-shadow' : 'rounded-lg'}>
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <div className={`w-12 h-12 bg-green-600 rounded-full flex items-center justify-center ${!pmOfficeSession.is_paused && 'animate-pulse'}`}>
              <Clock className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-gray-900">
                744 PM OFFICE {pmOfficeSession.is_paused ? 'PAUSED' : 'ACTIVE'}
              </h3>
              <p className="text-xs text-gray-600">
                Started at {new Date(pmOfficeSession.started_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="bg-gray-50 rounded-lg p-6 mb-4 border border-gray-200">
            <div className="text-center">
              <div className="text-5xl font-bold text-green-600 mb-2 font-mono tabular-nums tracking-tight">
                {formatPmOfficeTime(pmOfficeTime)}
              </div>
              <p className="text-sm text-gray-600">
                {Math.floor(pmOfficeTime / 60)} minutes elapsed
              </p>
              {weekTotal > 0 && (
                <p className="text-xs text-gray-500 mt-2">
                  Week total: {Math.floor(weekTotal / 3600)}h {Math.floor((weekTotal % 3600) / 60)}m
                </p>
              )}
            </div>
          </div>

          {showNotes ? (
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Task Notes
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
                rows="3"
                placeholder="What tasks did you perform?"
              />
              <div className="flex gap-2 mt-2">
                <Button onClick={handleSaveNotes} className="flex-1" size="sm">
                  Save Notes
                </Button>
                <Button onClick={() => setShowNotes(false)} variant="secondary" className="flex-1" size="sm">
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 mb-4">
              {pmOfficeSession.is_paused ? (
                <Button onClick={handleResumePmOffice} variant="secondary" className="flex items-center justify-center gap-2">
                  <Play className="w-4 h-4" />
                  Resume
                </Button>
              ) : (
                <Button onClick={handlePausePmOffice} variant="secondary" className="flex items-center justify-center gap-2">
                  <Pause className="w-4 h-4" />
                  Pause
                </Button>
              )}
              <Button onClick={() => setShowNotes(true)} variant="secondary" className="flex items-center justify-center gap-2">
                <FileText className="w-4 h-4" />
                Notes
              </Button>
            </div>
          )}

          <Button onClick={handleStopPmOffice} className="w-full">
            Stop PM Office Timer
          </Button>

          {/* The return mistake door (build .118, item 132):
              no-waypoints 3999 days only, and only while the
              744 this return started is the one running. A
              too-soon Back from Route tap is voided: the 744
              is deleted and the same street clock resumes
              where it was, and the day runs normally from
              there (Dana's rulings). */}
          {examNoWaypoints && examReturn && examReturn.pmSessionId === pmOfficeSession.id && (
            <>
              <button
                onClick={handleVoidStreetReturn}
                className="w-full py-2 mt-2 text-gray-600 hover:text-gray-800 text-sm font-medium"
              >
                {EXAMINATION_RETURN_MISTAKE_LABEL}
              </button>
              <p className="text-xs text-gray-500 text-center">
                Tapped Back from Route too soon? This puts your street clock back where it was, as if the tap never happened.
              </p>
            </>
          )}

          {/* Work Off Route from the 744 (build .86, checklist
              item 82): sent back out after coming in, the carrier
              times the helping work without stopping 744 cold —
              the modal pauses the 744 and the off-route end
              resumes it. Only while the 744 is running and no
              off-route work is already going. */}
          {!pmOfficeSession.is_paused && !offRouteSession && (
            <Button
              onClick={() => {
                setWorkOffRouteTarget('pmOffice');
                setShowWorkOffRouteModal(true);
              }}
              variant="secondary"
              className="w-full mt-2"
            >
              🔧 Work Off Route
            </Button>
          )}

          {/* Back Out to Street for EVERY running 744 (build
              .110, checklist item 116): this used to render only
              for a 744 started through Back to Office, so a
              plainly started 744 trapped the carrier in the
              office bucket with no road back to street. */}
          {!pmOfficeSession.is_paused && (
            <Button
              onClick={handleBackOutToStreet}
              variant="secondary"
              className="w-full mt-2 py-4 text-base"
            >
              Back Out to Street (pause 744)
            </Button>
          )}

          <Button
            onClick={handleCompleteRouteClick}
            variant="secondary"
            className="w-full mt-2"
          >
            End Tour (stop 744)
          </Button>
        </Card>
        </div>
      )}

      {amOfficeSession && (
        <Card>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 bg-indigo-600 rounded-full flex items-center justify-center animate-pulse">
              <Clock className="w-6 h-6 text-white" />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-gray-900">
                722 AM OFFICE ACTIVE
              </h3>
              <p className="text-xs text-gray-600">
                Started at {new Date(amOfficeSession.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="bg-gray-50 rounded-lg p-6 mb-4 border border-gray-200">
            <div className="text-center">
              <div className="text-5xl font-bold text-indigo-600 mb-2 font-mono tabular-nums tracking-tight">
                {streetTimeService.formatDuration(amOfficeTime)}
              </div>
              <p className="text-sm text-gray-600">
                {Math.floor(amOfficeTime / 60)} minutes back in the office
              </p>
            </div>
          </div>

          <p className="text-xs text-indigo-700 text-center mb-4">
            You are casing in the office. Your street time is paused and banked, both runs count.
          </p>

          <Button onClick={handleBackOutToStreet} className="w-full py-4 text-base">
            Back Out to Street
          </Button>

          <Button
            onClick={handleCompleteRouteClick}
            variant="secondary"
            className="w-full mt-2"
          >
            End Tour
          </Button>
        </Card>
      )}

      {/* Load Truck on the Office page (build .88, checklist
          item 88): the morning flow's load card, and since
          build .92 the only one (the Timers tab's twin card
          closed with the tab's slimming). Same breakStore
          timer, same package-count entry, same FINISH
          LOADING, gated to before Start Route. Starting it
          starts the load and only the load: the 721 clock
          starts at Start Route, never here. */}
      {!routeStarted && (
        <Card className="mb-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="text-3xl">🚚</div>
            <div className="flex-1">
              <h3 className="font-bold text-gray-900">Load Truck Timer</h3>
              <p className="text-sm text-gray-600">Track pre-route loading time</p>
              <p className="text-xs text-gray-500">Time will be included in 721 street time</p>
            </div>
          </div>
          {loadTruckActive ? (
            <div className="space-y-3">
              <div className="text-center py-2">
                <div className="text-4xl font-bold text-green-600 font-mono tabular-nums">
                  {formatLoadClock(loadTruckTime)}
                </div>
                <p className="text-sm text-gray-600 mt-1">
                  Loading {loadTruckPackageCount} packages
                </p>
                {officeExpectedMins !== null && (
                  <p className="text-xs text-gray-500">
                    {officeExpectedPool === 'December'
                      ? `Load est. (December, ${loadTruckPackageCount} pkgs): ~${officeExpectedMins} minutes`
                      : `Expected: ~${officeExpectedMins} minutes`}
                  </p>
                )}
              </div>
              <Button onClick={handleOfficeEndLoadTruck} className="w-full bg-green-600 hover:bg-green-700">
                ✅ FINISH LOADING
              </Button>
              <button
                onClick={handleOfficeVoidLoadTruck}
                className="w-full py-2 text-gray-600 hover:text-gray-800 text-sm font-medium"
              >
                Started by mistake? Void it
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <Input
                label="Package Count"
                type="number"
                min="1"
                placeholder="Enter total packages"
                value={officeCountShown}
                onChange={(e) => {
                  setOfficeCountEdited(true);
                  setOfficePackageCount(e.target.value);
                }}
              />
              {hasLoadSessionToday(loadDay, getLocalDateString()) && (
                <p className="text-xs text-gray-500">
                  Second load today: enter the new TOTAL package count. Load time from both loads counts.
                </p>
              )}
              <Button
                onClick={handleOfficeStartLoadTruck}
                className="w-full bg-green-600 hover:bg-green-700"
                disabled={!officeCountShown || parseInt(officeCountShown, 10) <= 0}
              >
                Start Loading Timer
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* Double cased (build .111, checklist item 129): the
          office-side timer for work on a route that is not his
          own. The checkbox is the door, in Dana's words; checking
          it pops the timer out. It can start cold, before his own
          day is started. Starting it pauses his own morning the
          only way the morning can pause (his office time is a
          derivation, not a running timer): the block is recorded
          and carved out of the derivation, and End casing returns
          him to his own route with no second tap. */}
      {!routeStarted && (
        <Card className="mb-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 w-5 h-5"
              checked={casingOpen || !!casingSession}
              onChange={(e) => setCasingOpen(e.target.checked)}
            />
            <span>
              <span className="block font-bold text-gray-900">Double cased</span>
              <span className="block text-sm text-gray-600">
                Casing or working another route this morning? Time it here. It stays off your route's office time, and your leave and finish times move later by the same minutes.
              </span>
            </span>
          </label>

          {(casingOpen || casingSession) && (
            <div className="mt-4">
              {casingSession ? (
                <div className="space-y-3">
                  <div className="text-center py-2">
                    <div className="text-4xl font-bold text-indigo-600 font-mono tabular-nums">
                      {casingService.formatDuration(casingTime)}
                    </div>
                    <p className="text-sm text-gray-600 mt-1">
                      Casing {casingRouteDisplay(casingRouteOf(casingSession))} — your own morning is paused
                    </p>
                  </div>
                  <Button onClick={handleEndCasing} className="w-full bg-green-600 hover:bg-green-700">
                    End casing
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {routeOptions.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {routeOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setCasingPickedRouteId(opt.value);
                            setCasingRouteInput('');
                          }}
                          className={`px-3 py-2 rounded-lg border text-sm font-medium ${casingPickedRouteId === opt.value ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <Input
                    label="Or type the route number"
                    type="text"
                    placeholder="e.g. 24"
                    value={casingRouteInput}
                    onChange={(e) => {
                      setCasingRouteInput(e.target.value);
                      setCasingPickedRouteId(null);
                    }}
                  />
                  <Button onClick={handleStartCasing} className="w-full">
                    Start casing timer
                  </Button>
                </div>
              )}
            </div>
          )}

          {casingTodayEntry?.blocks?.some((b) => !b.open) && (
            <div className="mt-4 space-y-1">
              {casingTodayEntry.blocks.filter((b) => !b.open).map((b) => (
                <p key={b.id || `${b.route}-${b.startTime}`} className="text-sm text-gray-700">
                  Cased {b.route}: {b.minutes} min{b.folded ? ' (your route today, counts in your office time)' : ''}
                </p>
              ))}
              {!casingSession && casingOpen && (
                <p className="text-xs text-gray-500">Casing another route too? Start the timer again; each block is recorded on its own.</p>
              )}
            </div>
          )}
        </Card>
      )}

      <Card>
        <h3 className="text-lg font-bold text-gray-900 mb-4">
          {routeStarted ? 'Route In Progress' : 'Route Start'}
        </h3>
        <div className="mb-4">
          {routeStarted ? (
            <>
              <p className="text-sm text-gray-600">Route in progress...</p>
              <p className="text-xs text-gray-500 mt-1">
                End your tour when finished to save data
              </p>
            </>
          ) : (
            <>
              <p className="text-sm text-gray-600">Ready to begin your route?</p>
              <p className="text-xs text-gray-500 mt-1">
                Estimated leave time will be calculated based on mail volume
              </p>
            </>
          )}
        </div>
        {routeStarted ? (
          <div className="space-y-3">
            {/* After Start Route (721), show predicted vs actual leave time + actual 722 minutes */}
            {streetTimeSession?.start_time && (
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-4">
                <p className="text-sm font-semibold text-gray-700 mb-2">Leave Office</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-500">Projected leave</p>
                    <p className="text-lg font-bold text-blue-700">
                      {prediction?.projectedDepartTime
                        ? new Date(prediction.projectedDepartTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
                        : '—'}
                    </p>
                    {prediction?.leaveOfficeTime && (
                      <p className="text-xs text-gray-500 mt-1">
                        Office done about {new Date(prediction.leaveOfficeTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                        {prediction?.loadTruckTime ? ` + load ${Math.round(prediction.loadTruckTime)} min${prediction.loadTruckTimeSource === 'actual' ? ' (recorded)' : ' (est.)'}` : ''}
                      </p>
                    )}
                    {prediction?.officeBasis && (
                      <p className="text-xs text-gray-500 mt-1">
                        Office basis: {prediction.officeBasis.used === 'ownAverage' ? 'Your % to Standard' : 'Standard 18/8'}
                        {prediction.officeBasis.used === 'ownAverage' && Number.isFinite(prediction.officeBasis.factor) && prediction.officeBasis.factor > 0 ? ` (${Math.round(prediction.officeBasis.factor * 100)}%)` : ''}
                        {prediction.officeBasis.learning ? ' (your % to Standard is still learning)' : ''}
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Actual leave</p>
                    <p className="text-lg font-bold text-gray-900">
                      {todayInputs.leaveOfficeTime
                        ? new Date(`1970-01-01T${todayInputs.leaveOfficeTime}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
                        : new Date(streetTimeSession.start_time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs text-gray-500">Actual 722 (AM Office)</p>
                    <p className="text-base font-bold text-gray-900">
                      {todayInputs.actualOfficeTime ? `${todayInputs.actualOfficeTime} min` : '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Variance (vs projected leave)</p>
                    <p className="text-base font-bold text-gray-900">
                      {prediction?.projectedDepartTime
                        ? `${Math.round((new Date(streetTimeSession.start_time) - new Date(prediction.projectedDepartTime)) / 60000)} min`
                        : '—'}
                    </p>
                  </div>
                </div>

                {/* % to Standard now uses total 722 time (no extra input needed). */}
              </div>
            )}

            {!pmOfficeSession && (
              <div id="today-start-744" className={highlight744 ? 'rounded-lg ring-4 ring-amber-400 transition-shadow' : 'rounded-lg'}>
                <Button
                  onClick={handleStartPmOfficeNormal}
                  variant="secondary"
                  className="w-full flex items-center justify-center gap-2"
                >
                  <Clock className="w-5 h-5" />
                  Start 744 PM Office
                </Button>
              </div>
            )}
            {/* While the 744 runs, this card keeps only Cancel
                Route (build .89, checklist item 89): the PM office
                card above already owns Work Off Route and End Tour
                (stop 744) in every 744 state, running, paused, and
                back-to-office, so the street copies here just
                duplicated them. Dana, looking at the two cards
                stacked: "isn't that a little redundant to have two
                work off routes there and two end tours?" Cancel
                Route stays: it is the bad-day bail-out, and the PM
                card has no copy of it. Keyed on the same
                pmOfficeSession condition the PM card renders on;
                no 744, and this card is exactly as it was. */}
            {!pmOfficeSession && (
              <Button
                onClick={() => {
                  setWorkOffRouteTarget('street');
                  setShowWorkOffRouteModal(true);
                }}
                variant="secondary"
                className="w-full"
              >
                🔧 Work Off Route
              </Button>
            )}
            <div className={pmOfficeSession ? '' : 'grid grid-cols-2 gap-3'}>
              <Button onClick={handleCancelRoute} variant="secondary" className="w-full">
                Cancel Route
              </Button>
              {!pmOfficeSession && (
                <div id="today-end-tour" className={highlightEndTour ? 'rounded-lg ring-4 ring-amber-400 transition-shadow' : 'rounded-lg'}>
                  <Button onClick={handleCompleteRouteClick} className="w-full">
                    End Tour
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <Button onClick={handleStartRoute} className="w-full">
            Start Route (721 Time)
          </Button>
        )}
      </Card>

      {finishForkVisible({
        finalStopDone,
        daySaved,
        pmOfficeRunning: !!pmOfficeSession,
        flowOpen: showCompletionDialog || showForgotRouteDialog || showAssistancePrompt || showPmOfficePrompt || showEodReport || showWorkOffRouteModal || !!offRouteSession,
      }) && !forkDismissed && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
            {finishForkConfirmEndTour ? (
              <div className="p-6">
                <h2 className="text-xl font-bold text-gray-900 mb-4">Are you sure?</h2>
                <p className="text-sm text-gray-700 mb-6">
                  End Tour is the tap that saves today into your history and your pay, and gets your morning number graded.
                </p>
                <div className="space-y-3">
                  <Button onClick={handleFinishForkEndTourConfirmed} className="w-full py-4 text-lg">
                    Yes, end tour
                  </Button>
                  <Button onClick={() => setFinishForkConfirmEndTour(false)} variant="secondary" className="w-full py-4 text-lg">
                    No, go back
                  </Button>
                </div>
              </div>
            ) : (
              <div className="p-6">
                <h2 className="text-xl font-bold text-gray-900 mb-4">That's the last stop. You're not done yet.</h2>
                <p className="text-sm text-gray-700 mb-6">
                  Your street time is still counting, and it keeps counting until you pick one. <strong>Sent back out</strong> covers being sent to help on another route or run collections. Start your PM office time (744) if you have any. Or end the tour now: <strong>End Tour</strong> is the tap that saves today into your history and your pay, and gets your morning number graded. 744 is optional.
                </p>
                <div className="space-y-3">
                  <Button onClick={handleFinishForkSentBackOut} variant="secondary" className="w-full py-4 text-lg">
                    Sent back out
                  </Button>
                  <Button onClick={handleFinishForkStart744} className="w-full py-4 text-lg">
                    Start 744
                  </Button>
                  <Button onClick={handleFinishForkEndTour} variant="secondary" className="w-full py-4 text-lg">
                    End Tour
                  </Button>
                  <Button onClick={handleFinishForkUndoTap} variant="secondary" className="w-full py-4 text-lg" disabled={finishForkUndoBusy}>
                    That tap was a mistake
                  </Button>
                  <Button onClick={handleFinishForkCancel} variant="secondary" className="w-full py-4 text-lg">
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {startRoutePopup && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
            <div className="p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-4">Route started</h2>

              <div className="grid grid-cols-2 gap-3 mb-6">
                {startRoutePopup.projectedLeave && (
                  <div>
                    <p className="text-xs text-gray-500">Projected leave</p>
                    <p className="text-lg font-bold text-blue-700">
                      {new Date(startRoutePopup.projectedLeave).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-gray-500">Actual leave</p>
                  <p className="text-lg font-bold text-gray-900">
                    {new Date(startRoutePopup.actualLeave).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                  </p>
                </div>
              </div>

              <Button onClick={handleStartRoutePopupOk} className="w-full py-4 text-lg">
                OK
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Stop Loading fork, Office door (build .88, item 86). */}
      <LoadForkModal
        open={showLoadFork}
        onBackToCasing={handleLoadForkCasing}
        onOutToStreet={handleLoadForkStreet}
      />

      {showBackToOfficeChoice && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
            <div className="p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Back to Office</h2>
              <p className="text-sm text-gray-600 mb-4">
                Your street time is paused and banked. What are you going back in for?
              </p>

              <div className="space-y-3">
                <Button onClick={handleBackToOffice722} className="w-full py-4 text-lg">
                  Casing mail (722)
                </Button>
                <Button onClick={handleBackToOffice744} variant="secondary" className="w-full py-4 text-lg">
                  PM office work (744)
                </Button>
              </div>

              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 mt-4">
                Picking office work makes today a split day. The app will not learn street times from today. Your totals and pay still count, and office casing still counts. Never mind takes you back out with no split.
              </p>

              <Button
                onClick={handleBackOutToStreet}
                variant="secondary"
                className="w-full mt-4"
              >
                Never mind, back out to street
              </Button>
            </div>
          </div>
        </div>
      )}

      {showPmOfficePrompt && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
            <div className="p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-2">PM Office (744) missing</h2>
              <p className="text-sm text-gray-600 mb-4">
                You didn’t start a 744 timer. If you had PM office time, enter the minutes so your total tour time is accurate.
              </p>

              <Input
                label="PM Office minutes (744)"
                type="number"
                value={pmOfficeManualMinutes}
                onChange={(e) => setPmOfficeManualMinutes(e.target.value)}
                placeholder="0"
                min="0"
                helperText="Leave blank or 0 if you had no PM office time"
              />

              <div className="flex gap-3 pt-4">
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    setShowPmOfficePrompt(false);
                    pmOfficeManualMinutesRef.current = 0;
                    setShowCompletionDialog(true);
                  }}
                >
                  Skip
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    const mins = Math.max(0, Math.round(Number(pmOfficeManualMinutes) || 0));
                    pmOfficeManualMinutesRef.current = mins;
                    setShowPmOfficePrompt(false);
                    setShowCompletionDialog(true);
                  }}
                >
                  Continue
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAssistancePrompt && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
            <div className="p-6">
              <h2 className="text-xl font-bold text-gray-900 mb-2">Assistance detected</h2>
              <p className="text-sm text-gray-600 mb-4">
                You recorded work off route today. That time is already kept out of this route's street time and out of the app's accuracy. Only enter minutes here if somebody ALSO delivered part of your route for you.
              </p>

              <Input
                label="Minutes of your street work someone else delivered"
                type="number"
                value={assistanceMinutesInput}
                onChange={(e) => setAssistanceMinutesInput(e.target.value)}
                placeholder="0"
                min="0"
                helperText="All helpers combined, street work only. Leave 0 if you got no help."
              />

              <div className="flex gap-3 pt-4">
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    assistancePrefillRef.current = { auxiliaryAssistance: false, assistanceMinutes: 0 };
                    setShowAssistancePrompt(false);
                    setShowCompletionDialog(true);
                  }}
                >
                  No help
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    const mins = Math.max(0, Math.round(Number(assistanceMinutesInput) || 0));
                    assistancePrefillRef.current = { auxiliaryAssistance: mins > 0, assistanceMinutes: mins };
                    setShowAssistancePrompt(false);
                    setShowCompletionDialog(true);
                  }}
                >
                  Save
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {wheelField && (
        <VolumeWheel
          label={
            {
              flats: 'Flats (Ft)',
              letters: 'Letters (Ft)',
              curtailedFlats: 'Curtailed Flats (Ft)',
              curtailedLetters: 'Curtailed Letters (Ft)',
            }[wheelField]
          }
          currentValue={Number(todayInputs[wheelField] || 0)}
          averageValue={
            wheelField === 'flats'
              ? baselineAverages.flats
              : wheelField === 'letters'
                ? baselineAverages.letters
                : 0
          }
          onCommit={(v) => handleInputChange(wheelField, String(v))}
          onClose={() => setWheelField(null)}
        />
      )}

      {bucketField && (
        <BucketCounter
          label={
            {
              flats: 'Flats (Ft)',
              curtailedFlats: 'Curtailed Flats (Ft)',
            }[bucketField]
          }
          currentValue={Number(todayInputs[bucketField] || 0)}
          onCommit={(v) => handleInputChange(bucketField, String(v))}
          onClose={() => setBucketField(null)}
        />
      )}

      {showCompletionDialog && (
        <RouteCompletionDialog
          prediction={prediction || { officeTime: 0, streetTime: 0, clockOutTime: null, returnTime: null }}
          todayInputs={todayInputs}
          calculatedStreetTime={completedStreetTimeMinutes}
          initialAuxiliaryAssistance={!!assistancePrefillRef.current?.auxiliaryAssistance}
          initialAssistanceMinutes={Number(assistancePrefillRef.current?.assistanceMinutes || 0) || 0}
          review={endOfDayReview}
          examinationQuestions={examNoWaypoints ? {
            // Seeded with whatever the recorded state already
            // says (a break timed on the Breaks tab still
            // counts); the carrier corrects it on the spot.
            breaksTaken: (break1Taken ? 1 : 0) + (break2Taken ? 1 : 0),
            lunchTaken: !!lunchTaken,
          } : null}
          onComplete={handleCompleteRoute}
          onCancel={() => setShowCompletionDialog(false)}
        />
      )}

      {showForgotRouteDialog && (
        <ForgotRouteDialog
          routeStartTime={todayInputs.startTimeOverride || getCurrentRouteConfig()?.startTime || '08:00'}
          predictedStreetMinutes={Math.round(prediction?.streetTime || 0)}
          actualStreetMinutes={completedStreetTimeMinutes || 0}
          onCorrect={handleForgotRouteCorrect}
          onUseActual={handleForgotRouteUseActual}
          onCancel={handleForgotRouteCancel}
        />
      )}

      {show3996Helper && (
        <Reason3996Modal
          todayInputs={todayInputs}
          prediction={prediction}
          history={history}
          baseParcels={getCurrentRouteConfig()?.baseParcels ?? null}
          dayFlagDefs={activeDayFlags(routeDayFlags).map((f) => ({ id: f.id, name: f.name }))}
          weatherToday={weatherCtxRef.current?.ctx?.todayWeather || null}
          weatherYesterday={weatherCtxRef.current?.ctx?.yesterdayWeather || null}
          assistanceToday={assistancePrefillRef.current}
          onClose={() => setShow3996Helper(false)}
        />
      )}

      {showWorkOffRouteModal && (
        <WorkOffRouteModal
          pauseTarget={workOffRouteTarget}
          onClose={() => {
            setShowWorkOffRouteModal(false);
            setTimeout(() => {
              loadStreetTimeSession();
              loadOffRouteSession();
              loadActiveSession();
            }, 100);
          }}
          onSessionChange={() => {

            setTimeout(async () => {

              try {
                await loadStreetTimeSession();

                await loadOffRouteSession();

                // A 744 paused/resumed by the off-route work
                // (build .86) shows its new state here too.
                await loadActiveSession();
              } catch (error) {
                console.error('❌ Error reloading sessions:', error);
              }
            }, 1000);
          }}
        />
      )}

      {showEodReport && eodReportData && (
        <EndOfDayReport
          reportData={eodReportData}
          onClose={() => setShowEodReport(false)}
        />
      )}
    </div>
  );
}
