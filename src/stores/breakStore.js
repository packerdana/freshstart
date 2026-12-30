import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { smartLoadMonitor } from '../services/smart-load-monitor';
import { saveBreakState, loadBreakState, clearBreakState } from '../services/breakService';
import useRouteStore from './routeStore';
import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { comfortStopCode, comfortStopIcon, comfortStopLabel, comfortBreakEvent } from '../utils/fuelStop';
import { mergeLoadSession } from '../utils/loadDay';
import {
  PICKUP_CODE,
  pickupNeighbors,
  resolvePickupEnd,
  pickupBreakEvent,
  pickupTodaysBreaksEntry,
  pickupOpCodeName,
  pickupMetadata,
} from '../utils/pickupTimer';
import { timerRowKeyForEvent, unwindTimerEvent } from '../utils/timerVoid';
import { deleteTimerOpCodeRow } from '../services/timerVoidService';

// ADDED: Auto-save interval (save state every 30 seconds while timer is active)
let autoSaveInterval = null;

// Alarm interval: repeat sound/vibrate until user acknowledges.
let alarmInterval = null;

const tryVibrate = () => {
  try {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate([250, 120, 250]);
    }
  } catch {
    // ignore
  }
};

const tryBeep = async () => {
  try {
    // WebAudio beep (works after any user interaction; otherwise may be blocked).
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.value = 880;

    gain.gain.value = 0.001;
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.stop(ctx.currentTime + 0.4);

    // Let it close cleanly.
    setTimeout(() => {
      try { ctx.close(); } catch { /* ignore */ }
    }, 600);
  } catch {
    // ignore
  }
};

const startAlarm = (setState, kind) => {
  // kind: 'lunch' | 'break'
  stopAlarm(setState);
  setState({ alarmActive: true, alarmKind: kind, alarmStartedAt: Date.now() });

  const fire = () => {
    try {
      tryVibrate();
      tryBeep();
    } catch (e) {
      console.warn('[breakStore] Alarm fire failed (non-fatal):', e?.message || e);
    }
  };

  // Fire immediately and then repeat.
  fire();
  alarmInterval = setInterval(fire, 15000);
};

const stopAlarm = (setState) => {
  if (alarmInterval) {
    clearInterval(alarmInterval);
    alarmInterval = null;
  }
  // Only clear if setState passed (store context)
  if (setState) {
    setState({ alarmActive: false, alarmKind: null, alarmStartedAt: null });
  }
};

// === One break, one record (Dana, Dec 22, 2026) ===
// Break #1, Break #2 and Lunch each have TWO ways to record them: the
// countdown timer (startBreak/startLunch) and the manual check-off
// (takeBreak1/takeBreak2/takeLunch). Using both used to double-count:
// a timed 10-minute break recorded as 20 minutes, with the waypoint
// pause and break event added twice. The helpers below let the timer
// path and the check-off path see each other, so whichever runs first
// creates the single event and the other one only syncs the taken flag.
const BREAK_SLOTS = {
  break1: {
    takenKey: 'break1Taken', startKey: 'break1StartTime', endKey: 'break1EndTime',
    label: '10-Min Break #1', icon: '☕', code: 'BRK_BREAK_1', seconds: 10 * 60,
  },
  break2: {
    takenKey: 'break2Taken', startKey: 'break2StartTime', endKey: 'break2EndTime',
    label: '10-Min Break #2', icon: '☕', code: 'BRK_BREAK_2', seconds: 10 * 60,
  },
};

// A slot's event is either the manual check-off event (kind = slot name)
// or a timer event (kind 'break') tagged with allocation = slot name.
// Timer events keep kind 'break' so paidCrossings/endOfTour, which look
// for kind 'break'/'lunch', keep working unchanged.
const slotEventMatches = (ev, slot) =>
  ev?.kind === slot || (ev?.kind === 'break' && ev?.allocation === slot);

const findSlotEvents = (events, slot) => (events || []).filter((ev) => slotEventMatches(ev, slot));

const hasLunchEvent = (state) => (state.breakEvents || []).some((ev) => ev?.kind === 'lunch');

// First break slot not already recorded by either path, or null when
// both breaks are already on the books.
const nextBreakSlot = (state) => {
  if (!state.break1Taken && findSlotEvents(state.breakEvents, 'break1').length === 0) return 'break1';
  if (!state.break2Taken && findSlotEvents(state.breakEvents, 'break2').length === 0) return 'break2';
  return null;
};

// Best-effort operation_code write shared by the timer and check-off
// paths, so a break/lunch shows in the Daily Timeline exactly once
// whichever way it was recorded.
//
// Build .74: the returned error is CHECKED and logged at error
// level. These writes failed silently for months because the old
// code awaited the insert without ever looking at its error (and
// PostgREST errors do not throw, so the catch never fired either):
// the operation_codes_code_check constraint only allowed the five
// numeric USPS codes and rejected every BRK_ row. A future failure
// must be discoverable, so it logs loud here and at every direct
// insert site in this file.
const writeBreakOpCode = async ({ sessionPrefix, code, codeName, startTime, endTime, durationMinutes }) => {
  try {
    const routeId = useRouteStore.getState().currentRouteId;
    if (!routeId) return;
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: `${sessionPrefix}_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`,
        date: getLocalDateString(),
        code,
        code_name: codeName,
        start_time: new Date(startTime).toISOString(),
        end_time: new Date(endTime).toISOString(),
        duration_minutes: Math.max(0, Math.round(durationMinutes)),
        route_id: routeId,
        metadata: null,
      });
    if (error) {
      console.error(`[breakStore] operation_code write failed (${code}):`, error.message || error);
    }
  } catch (e) {
    console.error('[breakStore] Failed to write operation_code:', e?.message || e);
  }
};

// === Timer void (build .82, checklist item 78) ===
// Voiding a timer started by mistake hard-deletes its
// operation_codes row (utils/timerVoid has the full reasoning: no
// tombstone, because no reader selects metadata). The delete is
// verified by services/timerVoidService. If it fails (offline),
// the local unwind still stands, the key is queued in
// pendingTimerVoidDeletes, the screen says so plainly, and the
// delete retries on the next void/undo and on app init, so a
// half-voided timer never silently keeps teaching learning.
const pendingVoidKeyId = (key) => `${key.code}|${key.startTime}`;

const attemptTimerRowDelete = async (key) => {
  const routeId = useRouteStore.getState().currentRouteId;
  if (!routeId || !key) return false;
  const res = await deleteTimerOpCodeRow({
    routeId,
    code: key.code,
    date: key.date,
    startTime: key.startTime,
  });
  return !!res.ok;
};

// Delete one timer's row now, or queue the key for a retry.
// Returns true when the row is gone (or there was no row to
// delete: a null key means the timer never wrote one).
const deleteTimerRowOrQueue = async (get, set, key) => {
  if (!key) return true;
  const pending = get().pendingTimerVoidDeletes || [];
  if (await attemptTimerRowDelete(key)) {
    if (pending.some((k) => pendingVoidKeyId(k) === pendingVoidKeyId(key))) {
      set({ pendingTimerVoidDeletes: pending.filter((k) => pendingVoidKeyId(k) !== pendingVoidKeyId(key)) });
    }
    return true;
  }
  if (!pending.some((k) => pendingVoidKeyId(k) === pendingVoidKeyId(key))) {
    set({ pendingTimerVoidDeletes: [...pending, key] });
  }
  return false;
};

// The ended-timer unwind, shared by every void action: compute
// the unwound state with the pure planner (utils/timerVoid),
// apply it, save it, then delete the server row (or queue the
// delete). Every consumer of a timer (learning carve-out, live
// pace, shown times, review, End of Tour, day notes) re-reads
// breakEvents / the rows fresh, so this is the whole unwind;
// there is no cleanup pass behind it.
const unwindEventAndDeleteRow = async (get, set, event) => {
  const state = get();
  const key = timerRowKeyForEvent(event, state.comfortStops);
  const unwound = unwindTimerEvent(state, event);
  if (!unwound.removed) return { ok: false, rowRemoved: false };
  set({
    breakEvents: unwound.breakEvents,
    todaysBreaks: unwound.todaysBreaks,
    comfortStops: unwound.comfortStops,
    waypointPausedSeconds: unwound.waypointPausedSeconds,
    waypointPauseDate: getLocalDateString(),
    todaysBreaksDate: getLocalDateString(),
    ...unwound.slotClears,
  });
  await saveBreakState(get());
  const rowRemoved = await deleteTimerRowOrQueue(get, set, key);
  return { ok: true, rowRemoved };
};

const startAutoSave = (getState) => {
  // DEFENSIVE: Clear any existing interval (prevents duplicate intervals from race conditions)
  if (autoSaveInterval) {
    clearInterval(autoSaveInterval);
    autoSaveInterval = null;
  }
  
  autoSaveInterval = setInterval(() => {
    try {
      const state = getState();
      if (state.lunchActive || state.breakActive || state.loadTruckActive || state.pickupActive) {
        saveBreakState(state);
      }
    } catch (e) {
      console.warn('[breakStore] Auto-save failed (non-fatal):', e?.message || e);
    }
  }, 30000); // Save every 30 seconds
  
};

const stopAutoSave = () => {
  if (autoSaveInterval) {
    clearInterval(autoSaveInterval);
    autoSaveInterval = null;
  }
};

const useBreakStore = create(
  persist(
    (set, get) => ({
  // USPS Standard Allocations: 30-min lunch, two 10-min breaks, unlimited comfort stops
  lunchTaken: false,
  lunchStartTime: null,
  lunchEndTime: null,

  break1Taken: false,
  break1StartTime: null,
  break1EndTime: null,

  break2Taken: false,
  break2StartTime: null,
  break2EndTime: null,

  // Comfort stops (bathroom, phone, other) - don't count against allocation
  comfortStops: [], // { type, startTime, endTime, label, secondsElapsed }

  // Legacy timers (kept for compatibility with existing break UI)
  lunchActive: false,
  lunchTime: 30 * 60,

  breakActive: false,
  breakTime: 0,
  breakType: null,
  breakStartTime: null,
  // Which allocation slot (break1/break2) a running 'Break' countdown
  // timer belongs to, chosen when the timer starts. Null for count-up
  // timers (bathroom/vehicle/etc.) and when both breaks are taken.
  breakTimerSlot: null,

  loadTruckActive: false,
  loadTruckTime: 0,
  loadTruckStartTime: null,
  loadTruckPackageCount: 0,
  loadTruckWarning: false,

  // The day's merged Load Truck totals (build .69): null until the
  // first load session ends today. Shape from utils/loadDay:
  // { date, packageCount (latest entered total), totalSeconds,
  // totalMinutes, sessions }. A second load the same day enters the
  // new TOTAL count and its minutes add to the day's.
  loadDay: null,

  // Per-session Load Truck spans (build .74): the merged loadDay
  // totals above never kept WHEN each load started and ended, so
  // the End Tour notes summary could not give a load the same
  // start-to-end line every other timer gets. One entry per ended
  // session: { date, startTime, endTime, packageCount (the total
  // entered at that session) }. Recorded from .74 on; days loaded
  // before it have no spans and the summary falls back to the
  // merged totals for those.
  loadSessions: [],

  // Package pickup timer (build .71, Dana, Dec 28, 2026): one open
  // pickup at a time. pickupStopName/pickupStopSequence are the
  // next pending stop captured automatically at start, and
  // pickupPrevStopName/pickupPrevStopSequence the last completed
  // stop behind it (build .75), so the day's record names the
  // stretch the pickup fell on with zero typing. Pickup seconds
  // NEVER enter waypointPausedSeconds below: the pickup minutes
  // are work inside a segment, already inside the actuals once the
  // stop completes, and the pause accumulator is lunch + breaks
  // only (see utils/pickupTimer.js).
  pickupActive: false,
  pickupStartTime: null,
  pickupStopName: null,
  pickupStopSequence: null,
  pickupPrevStopName: null,
  pickupPrevStopSequence: null,

  todaysBreaks: [],
  todaysBreaksDate: getLocalDateString(),

  // Timer voids whose server row delete has not landed yet
  // (build .82): keys { code, date, startTime } queued by a void
  // or an undo when the delete failed, retried on the next
  // void/undo and on app init. Persisted so a queued delete
  // survives the app closing; NOT reset at midnight, because the
  // row it targets keeps teaching learning until it is gone.
  pendingTimerVoidDeletes: [],

  // Detailed break events for adjusting waypoint "expected" times.
  // Each event: { kind, label, startTime, endTime, seconds }
  breakEvents: [],

  // Minutes/seconds of breaks that should PAUSE waypoint predictions (lunch + breaks only; NOT load truck)
  waypointPausedSeconds: 0,
  waypointPauseDate: getLocalDateString(),

  // Nudge banner snoozes (so we don't spam)
  breakNudgeSnoozedUntil: null,
  loadTruckNudgeSnoozedUntil: null,

  // Audible/vibrate alarm when timers finish (repeat until acknowledged)
  alarmActive: false,
  alarmKind: null, // 'lunch' | 'break'
  alarmStartedAt: null,

  // ADDED: Track the date for daily resets (prevents memory leak from unbounded array growth)
  lastBreakResetDate: getLocalDateString(),

  // ADDED: Initialize from database
  initialized: false,
  initializing: false,
  
  // ADDED: Check if day has changed and reset daily break data (prevents memory leaks)
  checkAndResetDailyBreakData: () => {
    const today = getLocalDateString(new Date());
    const lastReset = get().lastBreakResetDate;

    if (lastReset !== today) {
      
      // Reset all arrays that accumulate throughout the day
      set({
        breakEvents: [],          // Was growing unbounded
        comfortStops: [],         // Was growing unbounded
        todaysBreaks: [],         // Clear daily history
        todaysBreaksDate: today,
        waypointPausedSeconds: 0, // Reset daily pause accumulator
        waypointPauseDate: today,
        breakNudgeSnoozedUntil: null,
        loadTruckNudgeSnoozedUntil: null,
        pickupActive: false,      // An open pickup never crosses midnight
        pickupStartTime: null,
        pickupStopName: null,
        pickupStopSequence: null,
        pickupPrevStopName: null,
        pickupPrevStopSequence: null,
        lastBreakResetDate: today,
      });
    }
  },
  
  initializeFromDatabase: async () => {
    // Avoid parallel init calls
    if (get().initializing) return;
    set({ initializing: true });

    const savedState = await loadBreakState();

    // If auth isn't ready yet (common right after refresh), don't mark initialized.
    // App.tsx will call this again once the user session is available.
    if (savedState && savedState.__noUser) {
      set({ initializing: false });
      return;
    }

    if (savedState) {
      
      // Restore detailed break events (used to adjust expected waypoint times)
      if (Array.isArray(savedState.breakEvents)) {
        set({ breakEvents: savedState.breakEvents });
      }

      // Restore accumulated pause for waypoint predictions
      if (typeof savedState.waypointPausedSeconds === 'number') {
        set({ waypointPausedSeconds: savedState.waypointPausedSeconds });
      }

      // Restore lunch timer
      if (savedState.lunchActive && savedState.lunchStartTime) {
        const elapsed = Math.floor((Date.now() - savedState.lunchStartTime) / 1000);
        const remaining = Math.max(0, 30 * 60 - elapsed);
        
        if (remaining > 0) {
          set({
            lunchActive: true,
            lunchTime: remaining,
            lunchStartTime: savedState.lunchStartTime,
          });
          startAutoSave(get);
        }
      }
      
      // Restore break timer
      if (savedState.breakActive && savedState.breakStartTime && savedState.breakType) {
        const elapsed = Math.floor((Date.now() - savedState.breakStartTime) / 1000);
        
        if (savedState.breakType.countDown) {
          const remaining = Math.max(0, savedState.breakType.duration - elapsed);
          if (remaining > 0) {
            set({
              breakActive: true,
              breakType: savedState.breakType,
              breakTime: remaining,
              breakStartTime: savedState.breakStartTime,
            });
            startAutoSave(get);
          }
        } else {
          set({
            breakActive: true,
            breakType: savedState.breakType,
            breakTime: elapsed,
            breakStartTime: savedState.breakStartTime,
          });
          startAutoSave(get);
        }
      }
      
      // Restore load truck timer
      if (savedState.loadTruckActive && savedState.loadTruckStartTime) {
        const elapsed = Math.floor((Date.now() - savedState.loadTruckStartTime) / 1000);
        
        set({
          loadTruckActive: true,
          loadTruckTime: elapsed,
          loadTruckStartTime: savedState.loadTruckStartTime,
          loadTruckPackageCount: savedState.loadTruckPackageCount || 0,
        });
        startAutoSave(get);
      }

      // Restore an open package pickup (build .71; neighbors .75)
      if (savedState.pickupActive && savedState.pickupStartTime) {
        set({
          pickupActive: true,
          pickupStartTime: savedState.pickupStartTime,
          pickupStopName: savedState.pickupStopName || null,
          pickupStopSequence: savedState.pickupStopSequence ?? null,
          pickupPrevStopName: savedState.pickupPrevStopName || null,
          pickupPrevStopSequence: savedState.pickupPrevStopSequence ?? null,
        });
        startAutoSave(get);
      }
    }

    set({ initialized: true, initializing: false });

    // Build .82: finish any timer-void row deletes that failed
    // earlier (offline at void time). Best-effort; failures stay
    // queued for the next attempt.
    try { await get().retryPendingTimerVoidDeletes(); } catch { /* stays queued */ }
  },

  startLunch: async () => {
    // If an alarm is ringing from a previous timer, stop it.
    stopAlarm(set);

    const state = {
      lunchActive: true,
      lunchTime: 30 * 60,
      lunchStartTime: Date.now(),
    };
    
    set(state);
    await saveBreakState({ ...get(), ...state }); // ADDED: Save to database
    startAutoSave(get); // ADDED: Start auto-save
  },

  endLunch: async () => {
    stopAlarm(set);
    const { lunchTime, lunchStartTime, todaysBreaks, waypointPausedSeconds, breakEvents } = get();
    const duration = Math.round((30 * 60 - lunchTime) / 60);

    // Add actual lunch seconds to the waypoint pause accumulator
    const lunchSeconds = Math.max(0, (30 * 60 - lunchTime));

    const endTime = Date.now();
    const startTime = lunchStartTime || (endTime - lunchSeconds * 1000);

    // One lunch, one record: if the manual check-off already recorded
    // lunch, the timer ending only syncs the taken flag. No second
    // event, no second waypoint pause, no second timeline entry.
    if (get().lunchTaken || hasLunchEvent(get())) {
      set({
        lunchActive: false,
        lunchTime: 30 * 60,
        lunchTaken: true,
        lunchStartTime: get().lunchStartTime || startTime,
        lunchEndTime: get().lunchEndTime || endTime,
      });
      await saveBreakState(get());
      stopAutoSave();
      return;
    }

    set({
      lunchActive: false,
      lunchTaken: true,
      lunchEndTime: endTime,
      lunchTime: 30 * 60,
      waypointPausedSeconds: (waypointPausedSeconds || 0) + lunchSeconds,
      waypointPauseDate: getLocalDateString(),
      breakEvents: [
        ...(breakEvents || []),
        {
          kind: 'lunch',
          label: 'Lunch',
          startTime,
          endTime,
          seconds: lunchSeconds,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: 'Lunch',
          icon: '🍔',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: `${duration}m`,
          startTime,
          endTime,
        },
      ],
    });

    // Best-effort: persist lunch as an operation_code so it can show in Daily Timeline.
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `lunch_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code: 'BRK_LUNCH',
            code_name: 'Lunch',
            start_time: new Date(startTime).toISOString(),
            end_time: new Date(endTime).toISOString(),
            duration_minutes: Math.max(0, Math.round(duration)),
            route_id: routeId,
            metadata: null,
          });
        if (opErr) console.error('[breakStore] operation_code write failed (BRK_LUNCH):', opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write lunch operation_code:', e?.message || e);
    }

    // Persist updated pause accumulator even when no timer is active
    await saveBreakState(get());
    stopAutoSave(); // ADDED: Stop auto-save
  },

  completeLunch: async () => {
    const { lunchStartTime, todaysBreaks, waypointPausedSeconds, breakEvents } = get();

    const endTime = Date.now();
    const startTime = lunchStartTime || (endTime - 30 * 60 * 1000);

    // One lunch, one record: check-off already recorded it, so the
    // finished timer only syncs the taken flag (see endLunch).
    if (get().lunchTaken || hasLunchEvent(get())) {
      set({
        lunchActive: false,
        lunchTime: 30 * 60,
        lunchTaken: true,
        lunchStartTime: get().lunchStartTime || startTime,
        lunchEndTime: get().lunchEndTime || endTime,
      });
      await saveBreakState(get());
      stopAutoSave();
      startAlarm(set, 'lunch');
      return;
    }

    set({
      lunchActive: false,
      lunchTaken: true,
      lunchStartTime: startTime,
      lunchEndTime: endTime,
      lunchTime: 30 * 60,
      waypointPausedSeconds: (waypointPausedSeconds || 0) + (30 * 60),
      waypointPauseDate: getLocalDateString(),
      breakEvents: [
        ...(breakEvents || []),
        { kind: 'lunch', label: 'Lunch', startTime, endTime, seconds: 30 * 60 },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: 'Lunch',
          icon: '🍔',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: '30m',
          startTime,
          endTime,
        },
      ],
    });

    // Persist lunch as an operation_code too (endLunch already did;
    // a timer that runs to zero should land in the timeline the same way).
    await writeBreakOpCode({
      sessionPrefix: 'lunch',
      code: 'BRK_LUNCH',
      codeName: 'Lunch',
      startTime,
      endTime,
      durationMinutes: 30,
    });

    // Persist updated pause accumulator even when no timer is active
    await saveBreakState(get());
    stopAutoSave(); // ADDED: Stop auto-save

    // Audible/vibrate alarm (repeat until acknowledged)
    startAlarm(set, 'lunch');
  },

  tickLunch: () => {
    const { lunchActive, lunchStartTime } = get();
    if (!lunchActive || !lunchStartTime) return;

    const elapsed = Math.floor((Date.now() - lunchStartTime) / 1000);
    const remaining = Math.max(0, 30 * 60 - elapsed);

    if (remaining <= 0) {
      get().completeLunch();
      return;
    }

    set({ lunchTime: remaining });
  },

  // Discard a RUNNING lunch started by mistake (build .82). A
  // running timer has written nothing durable (the operation_codes
  // row is written when a timer ENDS), so voiding it is pure local
  // state clearing: no event, no row, no pause. Before .82 a
  // running lunch had no cancel at all; the only ways out recorded
  // it (End Lunch Early, or the check-off). Unlike cancelBreak
  // this saves the cleared state instead of nulling the server
  // breakTimers blob, so the day's other timers survive it.
  cancelLunch: async () => {
    if (!get().lunchActive) return { ok: false };
    stopAlarm(set);
    set({
      lunchActive: false,
      lunchTime: 30 * 60,
      lunchStartTime: null,
    });
    await saveBreakState(get());
    stopAutoSave();
    return { ok: true, rowRemoved: true };
  },

  startBreak: async (type) => {
    // If an alarm is ringing from a previous timer, stop it.
    stopAlarm(set);

    const state = {
      breakActive: true,
      breakType: type,
      breakTime: type.countDown ? type.duration : 0,
      breakStartTime: Date.now(),
      // The 10-min 'Break' countdown belongs to the next unrecorded
      // allocation slot, so finishing it marks THAT break taken, once.
      breakTimerSlot: type?.id === 'break' ? nextBreakSlot(get()) : null,
    };
    
    set(state);
    await saveBreakState({ ...get(), ...state }); // ADDED: Save to database
    startAutoSave(get); // ADDED: Start auto-save
  },

  endBreak: async (overrideMinutes = null) => {
    stopAlarm(set);
    const { breakTime, breakType, breakStartTime, todaysBreaks, waypointPausedSeconds, breakEvents } = get();
    let duration;

    if (breakType.countDown) {
      duration = Math.round((breakType.duration - breakTime) / 60);
    } else {
      duration = Math.round(breakTime / 60);
    }

    // Add actual break seconds to the waypoint pause accumulator
    // If the user forgot to stop the timer, allow an override duration.
    const override = overrideMinutes != null ? Math.max(0, Math.round(Number(overrideMinutes) || 0)) : null;
    const breakSeconds = Math.max(0, (override != null ? override : duration) * 60);

    const endTime = Date.now();
    const startTime = breakStartTime || (endTime - breakSeconds * 1000);
    const durationMinutes = override != null ? override : duration;

    // One break, one record (Dana, Dec 22, 2026): a 'Break' countdown
    // timer belongs to an allocation slot (breakTimerSlot, chosen at
    // start). Finishing it marks that slot taken with a SINGLE event
    // and a SINGLE waypoint pause, at the timer's actual minutes.
    const slot = breakType?.id === 'break'
      ? (get().breakTimerSlot || nextBreakSlot(get()))
      : null;
    const slotDef = slot ? BREAK_SLOTS[slot] : null;

    if (slotDef && (get()[slotDef.takenKey] || findSlotEvents(breakEvents, slot).length > 0)) {
      // Already recorded by the manual check-off: sync the flag only.
      set({
        breakActive: false,
        breakType: null,
        breakTime: 0,
        breakStartTime: null,
        breakTimerSlot: null,
        [slotDef.takenKey]: true,
      });
      await saveBreakState(get());
      stopAutoSave();
      return;
    }

    if (slotDef) {
      set({
        breakActive: false,
        breakType: null,
        breakTime: 0,
        breakStartTime: null,
        breakTimerSlot: null,
        [slotDef.takenKey]: true,
        [slotDef.startKey]: startTime,
        [slotDef.endKey]: endTime,
        waypointPausedSeconds: (waypointPausedSeconds || 0) + breakSeconds,
        waypointPauseDate: getLocalDateString(),
        breakEvents: [
          ...(breakEvents || []),
          {
            kind: 'break',
            allocation: slot,
            label: slotDef.label,
            startTime,
            endTime,
            seconds: breakSeconds,
          },
        ],
        todaysBreaksDate: getLocalDateString(),
        todaysBreaks: [
          ...todaysBreaks,
          {
            type: slotDef.label,
            icon: slotDef.icon,
            time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
            duration: `${durationMinutes}m`,
            startTime,
            endTime,
          },
        ],
      });

      await writeBreakOpCode({
        sessionPrefix: slot,
        code: slotDef.code,
        codeName: slotDef.label,
        startTime,
        endTime,
        durationMinutes,
      });

      await saveBreakState(get());
      stopAutoSave();
      return;
    }

    set({
      breakActive: false,
      breakType: null,
      breakTime: 0,
      breakStartTime: null,
      breakTimerSlot: null,
      waypointPausedSeconds: (waypointPausedSeconds || 0) + breakSeconds,
      waypointPauseDate: getLocalDateString(),
      breakEvents: [
        ...(breakEvents || []),
        {
          kind: 'break',
          label: breakType.label,
          startTime,
          endTime,
          seconds: breakSeconds,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: breakType.label,
          icon: breakType.icon,
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: `${(override != null ? override : duration)}m`,
          startTime,
          endTime,
        },
      ],
    });

    // Best-effort: persist break as an operation_code so it can show in Daily Timeline.
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `brk_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const codeMap = {
          bathroom: 'BRK_BATH',
          vehicle: 'BRK_VEH',
          phone: 'BRK_PHONE',
          customer: 'BRK_CUST',
          break: 'BRK_BREAK',
          other: 'BRK_OTHER',
        };

        const kindId = breakType?.id;
        const code = codeMap[kindId] || 'BRK_OTHER';

        const label = (breakType?.customLabel || breakType?.label || 'Other').trim();
        const metadata = kindId === 'other' ? { label } : null;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code,
            code_name: kindId === 'other' ? `Other (${label})` : (breakType?.label || 'Break'),
            start_time: new Date(startTime).toISOString(),
            end_time: new Date(endTime).toISOString(),
            duration_minutes: Math.max(0, Math.round((override != null ? override : duration))),
            route_id: routeId,
            metadata,
          });
        if (opErr) console.error(`[breakStore] operation_code write failed (${code}):`, opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write break operation_code:', e?.message || e);
    }

    // Persist updated pause accumulator even when no timer is active
    await saveBreakState(get());
    stopAutoSave(); // ADDED: Stop auto-save
  },

  completeBreak: async (overrideMinutes = null) => {
    const { breakType, breakStartTime, todaysBreaks, waypointPausedSeconds, breakEvents } = get();
    const duration = Math.round(breakType.duration / 60);

    const override = overrideMinutes != null ? Math.max(0, Math.round(Number(overrideMinutes) || 0)) : null;
    const breakSeconds = Math.max(0, (override != null ? override : duration) * 60);
    const endTime = Date.now();
    const startTime = breakStartTime || (endTime - breakSeconds * 1000);
    const durationMinutes = override != null ? override : duration;

    // One break, one record: same slot dedupe as endBreak. A countdown
    // that runs to zero marks its allocation slot taken, once; if the
    // check-off already recorded that slot, it adds nothing.
    const slot = breakType?.id === 'break'
      ? (get().breakTimerSlot || nextBreakSlot(get()))
      : null;
    const slotDef = slot ? BREAK_SLOTS[slot] : null;

    if (slotDef && (get()[slotDef.takenKey] || findSlotEvents(breakEvents, slot).length > 0)) {
      set({
        breakActive: false,
        breakType: null,
        breakTime: 0,
        breakStartTime: null,
        breakTimerSlot: null,
        [slotDef.takenKey]: true,
      });
      await saveBreakState(get());
      stopAutoSave();
      startAlarm(set, 'break');
      return;
    }

    if (slotDef) {
      set({
        breakActive: false,
        breakType: null,
        breakTime: 0,
        breakStartTime: null,
        breakTimerSlot: null,
        [slotDef.takenKey]: true,
        [slotDef.startKey]: startTime,
        [slotDef.endKey]: endTime,
        waypointPausedSeconds: (waypointPausedSeconds || 0) + breakSeconds,
        waypointPauseDate: getLocalDateString(),
        breakEvents: [
          ...(breakEvents || []),
          { kind: 'break', allocation: slot, label: slotDef.label, startTime, endTime, seconds: breakSeconds },
        ],
        todaysBreaksDate: getLocalDateString(),
        todaysBreaks: [
          ...todaysBreaks,
          {
            type: slotDef.label,
            icon: slotDef.icon,
            time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
            duration: `${durationMinutes}m`,
            startTime,
            endTime,
          },
        ],
      });

      await writeBreakOpCode({
        sessionPrefix: slot,
        code: slotDef.code,
        codeName: slotDef.label,
        startTime,
        endTime,
        durationMinutes,
      });

      await saveBreakState(get());
      stopAutoSave();
      startAlarm(set, 'break');
      return;
    }

    set({
      breakActive: false,
      breakType: null,
      breakTime: 0,
      breakStartTime: null,
      breakTimerSlot: null,
      waypointPausedSeconds: (waypointPausedSeconds || 0) + breakSeconds,
      waypointPauseDate: getLocalDateString(),
      breakEvents: [
        ...(breakEvents || []),
        { kind: 'break', label: breakType.label, startTime, endTime, seconds: breakSeconds },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: breakType.label,
          icon: breakType.icon,
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: `${(override != null ? override : duration)}m`,
          startTime,
          endTime,
        },
      ],
    });

    // Persist updated pause accumulator even when no timer is active
    await saveBreakState(get());
    stopAutoSave(); // ADDED: Stop auto-save

    // Audible/vibrate alarm (repeat until acknowledged)
    startAlarm(set, 'break');
  },

  tickBreak: () => {
    const { breakActive, breakType, breakStartTime } = get();
    if (!breakActive || !breakType || !breakStartTime) return;

    const elapsed = Math.floor((Date.now() - breakStartTime) / 1000);

    if (breakType.countDown) {
      const remaining = Math.max(0, breakType.duration - elapsed);

      if (remaining <= 0) {
        get().completeBreak();
        return;
      }

      set({ breakTime: remaining });
    } else {
      set({ breakTime: elapsed });
    }
  },

  cancelBreak: async () => {
    stopAlarm(set);
    set({
      breakActive: false,
      breakType: null,
      breakTime: 0,
      breakStartTime: null,
      breakTimerSlot: null,
    });
    
    await clearBreakState(); // ADDED: Clear from database
    stopAutoSave(); // ADDED: Stop auto-save
  },

  clearTodaysBreaks: () => {
    set({ todaysBreaks: [], todaysBreaksDate: getLocalDateString() });
  },

  snoozeBreakNudge: (minutes = 10) => {
    const ms = Math.max(1, Math.round(Number(minutes) || 10)) * 60 * 1000;
    set({ breakNudgeSnoozedUntil: Date.now() + ms });
  },

  snoozeLoadTruckNudge: (minutes = 10) => {
    const ms = Math.max(1, Math.round(Number(minutes) || 10)) * 60 * 1000;
    set({ loadTruckNudgeSnoozedUntil: Date.now() + ms });
  },

  clearNudges: () => set({ breakNudgeSnoozedUntil: null, loadTruckNudgeSnoozedUntil: null }),

  acknowledgeAlarm: () => {
    stopAlarm(set);
  },

  startLoadTruck: async (packageCount) => {
    // If an alarm is ringing from a previous timer, stop it.
    stopAlarm(set);

    if (!packageCount || packageCount <= 0) {
      alert('Please enter a valid package count');
      return false;
    }

    const state = {
      loadTruckActive: true,
      loadTruckTime: 0,
      loadTruckStartTime: Date.now(),
      loadTruckPackageCount: packageCount,
      loadTruckWarning: false,
    };

    set(state);
    await saveBreakState({ ...get(), ...state }); // ADDED: Save to database
    startAutoSave(get); // ADDED: Start auto-save

    return true;
  },

  endLoadTruck: async (userId = null, routeStore = null) => {
    stopAlarm(set);
    const { loadTruckTime, loadTruckPackageCount, todaysBreaks, loadDay, loadTruckStartTime, loadSessions } = get();
    const duration = Math.round(loadTruckTime / 60);

    // Two-hamper rule (build .69, Dana, Dec 28, 2026): a second load
    // the same day enters the new TOTAL package count, and the load
    // minutes from every session add up. The merged day totals live
    // in loadDay (utils/loadDay) and drive both saves below.
    const mergedLoadDay = mergeLoadSession(loadDay, {
      dateStr: getLocalDateString(),
      packageCount: loadTruckPackageCount,
      seconds: loadTruckTime,
    });

    if (userId) {
      // One honest learning row per day: on a repeat load, drop
      // today's earlier loading_history rows first, then save the
      // merged row (latest total count, combined time). Saving each
      // session on its own paired the full day's count with only the
      // last session's minutes and taught the load fit wrong numbers.
      if (mergedLoadDay.sessions > 1) {
        await smartLoadMonitor.deleteTodaysLoadingEntries(userId);
      }
      await smartLoadMonitor.saveLoadingEntry(
        userId,
        mergedLoadDay.packageCount,
        mergedLoadDay.totalSeconds * 1000,
      );
    }

    // ADDED: Save loading time to routeStore so it can be included in 721 street time.
    // Build .69: sessions accumulate. Each session's minutes are
    // ADDED to the running pre-route total; before this, a second
    // End Load overwrote the first session's minutes and they fell
    // out of 721 into 722 office time.
    if (routeStore && duration > 0) {
      const routeState = routeStore.getState();
      routeState.setPreRouteLoadingMinutes((routeState.preRouteLoadingMinutes || 0) + duration);
    }

    set({
      loadTruckActive: false,
      loadTruckStartTime: null,
      loadTruckTime: 0,
      loadTruckPackageCount: 0,
      loadTruckWarning: false,
      loadDay: mergedLoadDay,
      // Build .74: keep this session's own span beside the merged
      // totals, so the day's notes can say when each load started
      // and ended. Same-day spans only; a stale list from a missed
      // reset starts fresh, mirroring mergeLoadSession's own rule.
      loadSessions: [
        ...((loadSessions || []).filter((s) => s?.date === getLocalDateString())),
        {
          date: getLocalDateString(),
          startTime: loadTruckStartTime || (Date.now() - loadTruckTime * 1000),
          endTime: Date.now(),
          packageCount: loadTruckPackageCount,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: 'Load Truck',
          icon: '🚚',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: `${duration}m`,
          packages: loadTruckPackageCount,
        },
      ],
    });
    
    await clearBreakState(); // ADDED: Clear from database
    stopAutoSave(); // ADDED: Stop auto-save
  },

  // Discard a RUNNING load started by mistake (build .110,
  // checklist item 122). Before this build FINISH LOADING was
  // the only exit from a running load, and finishing writes the
  // load minutes into 721 and a loading_history learning row.
  // A running load has written neither (endLoadTruck is the
  // only writer), so voiding is pure local state clearing, the
  // cancelLunch shape: no load minutes, no learning row, no
  // Today's Breaks entry. Like cancelLunch it saves the cleared
  // state instead of nulling the server blob, so the day's
  // other timers survive it. The scanner total the start wrote
  // into Morning Inputs stays: it is a typed number in a field
  // the carrier can edit, not part of the load's record.
  cancelLoadTruck: async () => {
    if (!get().loadTruckActive) return { ok: false };
    stopAlarm(set);
    set({
      loadTruckActive: false,
      loadTruckTime: 0,
      loadTruckStartTime: null,
      loadTruckPackageCount: 0,
      loadTruckWarning: false,
    });
    await saveBreakState(get());
    return { ok: true };
  },

  // === PACKAGE PICKUP TIMER (build .71, Dana, Dec 28, 2026) ===
  // A big pickup gets its own timer so its minutes stop teaching
  // the segment it fell inside, and the day's record can answer a
  // supervisor's "what were you doing there that long" with the
  // actual pickup time. Full design in utils/pickupTimer.js.

  startPickup: async () => {
    stopAlarm(set);
    if (get().pickupActive) return false;

    // The stretch names itself: both neighbors, captured now
    // (build .75). The next pending stop ahead of the pickup and
    // the last completed stop behind it; the record names the
    // stretch between them, never one stop's address.
    let neighbors = { prev: null, next: null };
    try {
      neighbors = pickupNeighbors(useRouteStore.getState().waypoints || []);
    } catch { /* no route loaded: the pickup still times, unnamed */ }

    const state = {
      pickupActive: true,
      pickupStartTime: Date.now(),
      pickupStopName: neighbors.next?.name || null,
      pickupStopSequence: neighbors.next?.sequence ?? null,
      pickupPrevStopName: neighbors.prev?.name || null,
      pickupPrevStopSequence: neighbors.prev?.sequence ?? null,
    };
    set(state);
    await saveBreakState({ ...get(), ...state });
    startAutoSave(get);
    return true;
  },

  endPickup: async (overrideMinutes = null, capEndTimeMs = null) => {
    const { pickupActive, pickupStartTime, pickupStopName, pickupStopSequence, pickupPrevStopName, pickupPrevStopSequence, todaysBreaks, breakEvents } = get();
    if (!pickupActive || !pickupStartTime) return;

    const pickup = {
      stopName: pickupStopName,
      stopSequence: pickupStopSequence,
      prevStopName: pickupPrevStopName,
      prevStopSequence: pickupPrevStopSequence,
    };
    const resolved = resolvePickupEnd({
      startTime: pickupStartTime,
      now: Date.now(),
      overrideMinutes,
      capEndTime: capEndTimeMs,
    });

    set({
      pickupActive: false,
      pickupStartTime: null,
      pickupStopName: null,
      pickupStopSequence: null,
      pickupPrevStopName: null,
      pickupPrevStopSequence: null,
      // The pickup event drops its segment from the live pace
      // evidence (computeLivePace break overlap). waypointPausedSeconds
      // is deliberately NOT touched: pickup minutes are street work,
      // already inside the actuals, and the pause accumulator and
      // the chain's pauseMs are recorded breaks and lunch only.
      breakEvents: [
        ...(breakEvents || []),
        pickupBreakEvent(pickup, resolved),
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        pickupTodaysBreaksEntry(resolved),
      ],
    });

    // The durable record: a PKUP operation_codes row. Its overlap
    // is subtracted from the segment's learned duration at history
    // derivation (carveOutByDate), while the minutes themselves
    // stay in the day's 721 street time, pay, and accuracy.
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const sessionId = `pickup_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;
        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: getLocalDateString(),
            code: PICKUP_CODE,
            code_name: pickupOpCodeName(),
            start_time: new Date(resolved.startTime).toISOString(),
            end_time: new Date(resolved.endTime).toISOString(),
            duration_minutes: resolved.minutes,
            route_id: routeId,
            metadata: pickupMetadata(pickup),
          });
        if (opErr) console.error(`[breakStore] operation_code write failed (${PICKUP_CODE}):`, opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write pickup operation_code:', e?.message || e);
    }

    await saveBreakState(get());
  },

  tickLoadTruck: async () => {
    const { loadTruckActive, loadTruckStartTime, loadTruckPackageCount } = get();
    if (!loadTruckActive || !loadTruckStartTime) return;

    const elapsed = Math.floor((Date.now() - loadTruckStartTime) / 1000);
    const expectedTime = await get().getExpectedLoadTime(loadTruckPackageCount);
    const warningThreshold = expectedTime * 1.5;

    const shouldShowWarning = elapsed >= warningThreshold;

    set({
      loadTruckTime: elapsed,
      loadTruckWarning: shouldShowWarning
    });
  },

  getExpectedLoadTime: async (packageCount) => {
    const info = await get().getExpectedLoadTimeInfo(packageCount);
    return info.seconds;
  },

  // Expected load time in seconds, plus where the estimate came from,
  // so the Load Truck screen can label a December-pool estimate
  // (Dana, Dec 14, 2026: December loads are their own pool, and the
  // estimate is calculated from today's package count).
  getExpectedLoadTimeInfo: async (packageCount) => {
    const estimate = smartLoadMonitor.estimateLoadTime(packageCount);

    if (estimate) {
      return {
        seconds: Math.round(estimate.minutes * 60),
        pool: estimate.pool,
        decemberCount: estimate.decemberCount,
        usedFit: estimate.usedFit,
        poolSize: estimate.poolSize,
        // Pool residuals (actual - fitted load minutes) for the safe
        // depart margin; see utils/departPrediction.
        residuals: estimate.residuals || [],
      };
    }

    const baseTime = 300;
    const timePerPackage = 6;
    return {
      seconds: baseTime + (packageCount * timePerPackage),
      pool: null,
      decemberCount: 0,
      usedFit: false,
    };
  },

  loadSmartLoadHistory: async (userId) => {
    if (userId) {
      await smartLoadMonitor.loadHistoryFromDatabase(userId);
    }
  },

  // === USPS BREAK ALLOCATION TRACKING ===
  // Standard: 30-min lunch, 10-min break #1, 10-min break #2, unlimited comfort stops

  takeLunch: async () => {
    stopAlarm(set);
    // One lunch, one record: if a finished lunch timer already
    // recorded lunch, this check-off only syncs the taken flag.
    if (!get().lunchTaken && hasLunchEvent(get())) {
      const ev = (get().breakEvents || []).find((e) => e?.kind === 'lunch');
      set({
        lunchTaken: true,
        lunchStartTime: ev?.startTime || Date.now(),
        lunchEndTime: ev?.endTime || Date.now(),
      });
      await saveBreakState(get());
      return;
    }
    if (get().lunchTaken) return;
    const now = Date.now();
    const { breakEvents, waypointPausedSeconds, todaysBreaks } = get();

    set({
      lunchTaken: true,
      lunchStartTime: now,
      lunchEndTime: now + (30 * 60 * 1000),
    });

    // Persist to database
    await saveBreakState(get());
    
    // Record in operation_codes for timeline
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `lunch_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code: 'BRK_LUNCH',
            code_name: 'Lunch',
            start_time: new Date(now).toISOString(),
            end_time: new Date(now + (30 * 60 * 1000)).toISOString(),
            duration_minutes: 30,
            route_id: routeId,
            metadata: null,
          });
        if (opErr) console.error('[breakStore] operation_code write failed (BRK_LUNCH):', opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write lunch operation_code:', e?.message || e);
    }

    // Update break events for waypoint adjustments
    set({
      waypointPausedSeconds: waypointPausedSeconds + (30 * 60),
      breakEvents: [
        ...(breakEvents || []),
        {
          kind: 'lunch',
          label: 'Lunch (30 min)',
          startTime: now,
          endTime: now + (30 * 60 * 1000),
          seconds: 30 * 60,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: 'Lunch',
          icon: '🍽️',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: '30m',
          startTime: now,
          endTime: now + (30 * 60 * 1000),
        },
      ],
    });
  },

  takeBreak1: async () => {
    stopAlarm(set);
    // One break, one record: a finished timer may already have
    // recorded Break #1; then this check-off only syncs the flag.
    if (!get().break1Taken && findSlotEvents(get().breakEvents, 'break1').length > 0) {
      const ev = findSlotEvents(get().breakEvents, 'break1')[0];
      set({
        break1Taken: true,
        break1StartTime: ev?.startTime || Date.now(),
        break1EndTime: ev?.endTime || Date.now(),
      });
      await saveBreakState(get());
      return;
    }
    if (get().break1Taken) return;
    const now = Date.now();
    const { breakEvents, waypointPausedSeconds, todaysBreaks } = get();

    set({
      break1Taken: true,
      break1StartTime: now,
      break1EndTime: now + (10 * 60 * 1000),
    });

    await saveBreakState(get());
    
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `break1_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code: 'BRK_BREAK_1',
            code_name: '10-Min Break #1',
            start_time: new Date(now).toISOString(),
            end_time: new Date(now + (10 * 60 * 1000)).toISOString(),
            duration_minutes: 10,
            route_id: routeId,
            metadata: null,
          });
        if (opErr) console.error('[breakStore] operation_code write failed (BRK_BREAK_1):', opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write break1 operation_code:', e?.message || e);
    }

    set({
      waypointPausedSeconds: waypointPausedSeconds + (10 * 60),
      breakEvents: [
        ...(breakEvents || []),
        {
          kind: 'break1',
          label: '10-Min Break #1',
          startTime: now,
          endTime: now + (10 * 60 * 1000),
          seconds: 10 * 60,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: '10-Min Break #1',
          icon: '☕',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: '10m',
          startTime: now,
          endTime: now + (10 * 60 * 1000),
        },
      ],
    });
  },

  takeBreak2: async () => {
    stopAlarm(set);
    // One break, one record: same timer-first guard as takeBreak1.
    if (!get().break2Taken && findSlotEvents(get().breakEvents, 'break2').length > 0) {
      const ev = findSlotEvents(get().breakEvents, 'break2')[0];
      set({
        break2Taken: true,
        break2StartTime: ev?.startTime || Date.now(),
        break2EndTime: ev?.endTime || Date.now(),
      });
      await saveBreakState(get());
      return;
    }
    if (get().break2Taken) return;
    const now = Date.now();
    const { breakEvents, waypointPausedSeconds, todaysBreaks } = get();

    set({
      break2Taken: true,
      break2StartTime: now,
      break2EndTime: now + (10 * 60 * 1000),
    });

    await saveBreakState(get());
    
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `break2_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code: 'BRK_BREAK_2',
            code_name: '10-Min Break #2',
            start_time: new Date(now).toISOString(),
            end_time: new Date(now + (10 * 60 * 1000)).toISOString(),
            duration_minutes: 10,
            route_id: routeId,
            metadata: null,
          });
        if (opErr) console.error('[breakStore] operation_code write failed (BRK_BREAK_2):', opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write break2 operation_code:', e?.message || e);
    }

    set({
      waypointPausedSeconds: waypointPausedSeconds + (10 * 60),
      breakEvents: [
        ...(breakEvents || []),
        {
          kind: 'break2',
          label: '10-Min Break #2',
          startTime: now,
          endTime: now + (10 * 60 * 1000),
          seconds: 10 * 60,
        },
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: '10-Min Break #2',
          icon: '☕',
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: '10m',
          startTime: now,
          endTime: now + (10 * 60 * 1000),
        },
      ],
    });
  },

  // === UNDO FUNCTIONS FOR ACCIDENTAL ALLOCATION CLICKS ===
  
  undoLunch: async () => {
    const { waypointPausedSeconds, breakEvents, todaysBreaks, lunchStartTime } = get();

    // Remove lunch from the waypoint pause accumulator. With the
    // one-record rule there is exactly one lunch event (check-off or
    // timer); sum whatever lunch events exist so the pause removed
    // always matches the events removed, even for older doubled data.
    const lunchEvents = (breakEvents || []).filter(e => e.kind === 'lunch');
    const lunchSeconds = lunchEvents.length > 0
      ? lunchEvents.reduce((sum, e) => sum + (e.seconds || 0), 0)
      : (30 * 60);

    // Build .82: the undo used to unwind the local state only and
    // leave the BRK_LUNCH row in the server timeline forever. The
    // row keys are captured before the state clears; the deletes
    // run after the save, and a failed delete queues for a retry.
    const rowKeys = lunchEvents
      .map((ev) => timerRowKeyForEvent(ev, get().comfortStops))
      .filter(Boolean);
    if (rowKeys.length === 0 && lunchStartTime) {
      const fallback = timerRowKeyForEvent({ kind: 'lunch', startTime: lunchStartTime });
      if (fallback) rowKeys.push(fallback);
    }

    set({
      lunchTaken: false,
      lunchStartTime: null,
      lunchEndTime: null,
      waypointPausedSeconds: Math.max(0, waypointPausedSeconds - lunchSeconds),
      breakEvents: (breakEvents || []).filter(e => e.kind !== 'lunch'),
      todaysBreaks: (todaysBreaks || []).filter(b => b.type !== 'Lunch'),
    });

    await saveBreakState(get());

    let rowRemoved = true;
    for (const key of rowKeys) {
      if (!(await deleteTimerRowOrQueue(get, set, key))) rowRemoved = false;
    }
    return { ok: true, rowRemoved };
  },

  undoBreak1: async () => {
    const { waypointPausedSeconds, breakEvents, todaysBreaks, break1StartTime } = get();

    // Break #1's event may come from the check-off (kind 'break1') or
    // from a finished timer (kind 'break', allocation 'break1'); the
    // old undo only looked for 'break1' and left timer events behind.
    const matched = findSlotEvents(breakEvents, 'break1');
    const breakSeconds = matched.length > 0
      ? matched.reduce((sum, e) => sum + (e.seconds || 0), 0)
      : (10 * 60);

    // Build .82: delete the row(s) too, like undoLunch above.
    const rowKeys = matched
      .map((ev) => timerRowKeyForEvent(ev, get().comfortStops))
      .filter(Boolean);
    if (rowKeys.length === 0 && break1StartTime) {
      const fallback = timerRowKeyForEvent({ kind: 'break1', startTime: break1StartTime });
      if (fallback) rowKeys.push(fallback);
    }

    set({
      break1Taken: false,
      break1StartTime: null,
      break1EndTime: null,
      waypointPausedSeconds: Math.max(0, waypointPausedSeconds - breakSeconds),
      breakEvents: (breakEvents || []).filter(e => !slotEventMatches(e, 'break1')),
      todaysBreaks: (todaysBreaks || []).filter(b => b.type !== '10-Min Break #1'),
    });

    await saveBreakState(get());

    let rowRemoved = true;
    for (const key of rowKeys) {
      if (!(await deleteTimerRowOrQueue(get, set, key))) rowRemoved = false;
    }
    return { ok: true, rowRemoved };
  },

  undoBreak2: async () => {
    const { waypointPausedSeconds, breakEvents, todaysBreaks, break2StartTime } = get();

    // Same timer-event coverage as undoBreak1, for Break #2.
    const matched = findSlotEvents(breakEvents, 'break2');
    const breakSeconds = matched.length > 0
      ? matched.reduce((sum, e) => sum + (e.seconds || 0), 0)
      : (10 * 60);

    // Build .82: delete the row(s) too, like undoLunch above.
    const rowKeys = matched
      .map((ev) => timerRowKeyForEvent(ev, get().comfortStops))
      .filter(Boolean);
    if (rowKeys.length === 0 && break2StartTime) {
      const fallback = timerRowKeyForEvent({ kind: 'break2', startTime: break2StartTime });
      if (fallback) rowKeys.push(fallback);
    }

    set({
      break2Taken: false,
      break2StartTime: null,
      break2EndTime: null,
      waypointPausedSeconds: Math.max(0, waypointPausedSeconds - breakSeconds),
      breakEvents: (breakEvents || []).filter(e => !slotEventMatches(e, 'break2')),
      todaysBreaks: (todaysBreaks || []).filter(b => b.type !== '10-Min Break #2'),
    });

    await saveBreakState(get());

    let rowRemoved = true;
    for (const key of rowKeys) {
      if (!(await deleteTimerRowOrQueue(get, set, key))) rowRemoved = false;
    }
    return { ok: true, rowRemoved };
  },

  // === TIMER VOID ACTIONS (build .82, checklist item 78) ===
  // One confirm on the Timers screen, then the timer comes out of
  // the day completely: event, pause seconds, Today's Breaks
  // entry, taken flag, and the operation_codes row. Window: same
  // day, up to End of Tour (this store resets at midnight, and
  // after End of Tour the saved day notes are a text block a row
  // delete cannot rewrite; a post-day void is a separate build).

  // Retry queued row deletes from voids/undos that failed while
  // offline. Runs on app init and is safe to call any time.
  retryPendingTimerVoidDeletes: async () => {
    const pending = get().pendingTimerVoidDeletes || [];
    if (pending.length === 0) return;
    const stillPending = [];
    for (const key of pending) {
      if (!(await attemptTimerRowDelete(key))) stillPending.push(key);
    }
    set({ pendingTimerVoidDeletes: stillPending });
  },

  // Pickup void, both halves of Dana's Dec 29 case. With an event
  // (from the Today's Breaks Void button): unwind that ended
  // pickup; its minutes never entered the pause accumulator, so
  // the unwind is event + entry + PKUP row (the row is what the
  // segment-learning carve-out reads). With no event: the pickup
  // is RUNNING, nothing durable has been written yet, and voiding
  // is a pure discard. Before .82 a running pickup had no cancel
  // at all: End Pickup wrote the record, and End of Tour
  // auto-closed it and wrote the record anyway.
  voidPickup: async (event = null) => {
    if (event) {
      if (event.kind !== 'pickup') return { ok: false, rowRemoved: false };
      return unwindEventAndDeleteRow(get, set, event);
    }
    if (!get().pickupActive) return { ok: false, rowRemoved: false };
    set({
      pickupActive: false,
      pickupStartTime: null,
      pickupStopName: null,
      pickupStopSequence: null,
      pickupPrevStopName: null,
      pickupPrevStopSequence: null,
    });
    await saveBreakState(get());
    return { ok: true, rowRemoved: true };
  },

  // Comfort stop void, by comfortStops index (the Comfort Stops
  // list's own rows). An OPEN stop has written nothing durable:
  // drop the log entry and it never happened. An ENDED stop goes
  // through the full unwind via its break event; if the event is
  // already gone (older data), the log entry still comes out (day
  // notes read ended stops from this list) and the row is deleted
  // by its key.
  voidComfortStop: async (index) => {
    const { comfortStops } = get();
    const stop = (comfortStops || [])[index];
    if (!stop) return { ok: false, rowRemoved: false };

    if (!stop.endTime) {
      set({ comfortStops: (comfortStops || []).filter((_, i) => i !== index) });
      await saveBreakState(get());
      return { ok: true, rowRemoved: true };
    }

    const event = (get().breakEvents || []).find(
      (e) => e && e.kind === 'comfort' && e.startTime === stop.startTime,
    );
    if (event) return unwindEventAndDeleteRow(get, set, event);

    const key = timerRowKeyForEvent({ kind: 'comfort', startTime: stop.startTime }, comfortStops);
    set({ comfortStops: (comfortStops || []).filter((_, i) => i !== index) });
    await saveBreakState(get());
    const rowRemoved = await deleteTimerRowOrQueue(get, set, key);
    return { ok: true, rowRemoved };
  },

  // The Today's Breaks Void button's action: void one ended timer
  // by its break event (breaks, lunch, comfort stops, pickups).
  // Load Truck never reaches here: it has no break event, so its
  // row offers no Void button, by design.
  voidTimerEvent: async (event) => {
    if (!event) return { ok: false, rowRemoved: false };
    if (event.kind === 'pickup') return get().voidPickup(event);
    return unwindEventAndDeleteRow(get, set, event);
  },

  logComfortStop: async (stopType = 'bathroom') => {
    const now = Date.now();
    const { comfortStops } = get();

    // Comfort stops don't have a pre-set duration; mark as TBD.
    // The label comes from comfortStopLabel: the capitalized type
    // word it always was for bathroom/fuel/phone, and the button's
    // own wording for the phrase-named stops (build .102: train
    // reads "Stop for train", roadblocked reads "Road blocked").
    const newStop = {
      type: stopType, // 'bathroom', 'phone', 'fuel', 'train', 'roadblocked', 'other'
      startTime: now,
      endTime: null,
      label: comfortStopLabel(stopType),
      secondsElapsed: null,
    };

    set({
      comfortStops: [...(comfortStops || []), newStop],
    });

    await saveBreakState(get());
  },

  endComfortStop: async (index) => {
    const now = Date.now();
    const { comfortStops, breakEvents, waypointPausedSeconds, todaysBreaks } = get();

    if (index < 0 || index >= comfortStops.length) return;

    const stop = comfortStops[index];
    const endTime = now;
    const secondsElapsed = Math.round((endTime - stop.startTime) / 1000);

    // Update the comfort stop with end time
    const updated = [...comfortStops];
    updated[index] = {
      ...stop,
      endTime,
      secondsElapsed,
    };

    // Add to breakEvents for waypoint adjustments
    set({
      comfortStops: updated,
      waypointPausedSeconds: waypointPausedSeconds + secondsElapsed,
      breakEvents: [
        ...(breakEvents || []),
        comfortBreakEvent(stop, endTime),
      ],
      todaysBreaksDate: getLocalDateString(),
      todaysBreaks: [
        ...todaysBreaks,
        {
          type: stop.label,
          icon: comfortStopIcon(stop.type),
          time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
          duration: `${Math.round(secondsElapsed / 60)}m`,
          startTime: stop.startTime,
          endTime,
        },
      ],
    });

    // Persist to database
    await saveBreakState(get());

    // Record in operation_codes
    try {
      const routeId = useRouteStore.getState().currentRouteId;
      if (routeId) {
        const { data: { user } } = await supabase.auth.getUser();
        const today = getLocalDateString();
        const sessionId = `comfort_${Date.now()}_${user?.email?.split('@')[0] || user?.id || 'user'}`;

        const { error: opErr } = await supabase
          .from('operation_codes')
          .insert({
            session_id: sessionId,
            date: today,
            code: comfortStopCode(stop.type),
            code_name: `${stop.label} (${Math.round(secondsElapsed / 60)}m)`,
            start_time: new Date(stop.startTime).toISOString(),
            end_time: new Date(endTime).toISOString(),
            duration_minutes: Math.round(secondsElapsed / 60),
            route_id: routeId,
            metadata: { type: stop.type },
          });
        if (opErr) console.error(`[breakStore] operation_code write failed (${comfortStopCode(stop.type)}):`, opErr.message || opErr);
      }
    } catch (e) {
      console.error('[breakStore] Failed to write comfort stop operation_code:', e?.message || e);
    }
  },

  // Reset the store to initial defaults (used on account switch/logout)
  resetStore: async () => {
    // Stop any repeating alarms/auto-saves
    try { stopAlarm(set); } catch {}
    try { stopAutoSave(); } catch {}

    set({
      // USPS allocations
      lunchTaken: false,
      lunchStartTime: null,
      lunchEndTime: null,

      break1Taken: false,
      break1StartTime: null,
      break1EndTime: null,

      break2Taken: false,
      break2StartTime: null,
      break2EndTime: null,

      comfortStops: [],

      // Legacy timers
      lunchActive: false,
      lunchTime: 30 * 60,

      breakActive: false,
      breakTime: 0,
      breakType: null,
      breakStartTime: null,
      breakTimerSlot: null,

      loadTruckActive: false,
      loadTruckTime: 0,
      loadTruckStartTime: null,
      loadTruckPackageCount: 0,
      loadTruckWarning: false,
      loadDay: null,
      loadSessions: [],

      pickupActive: false,
      pickupStartTime: null,
      pickupStopName: null,
      pickupStopSequence: null,
      pickupPrevStopName: null,
      pickupPrevStopSequence: null,

      todaysBreaks: [],
      todaysBreaksDate: getLocalDateString(),
      pendingTimerVoidDeletes: [],
      breakEvents: [],
      waypointPausedSeconds: 0,
      waypointPauseDate: getLocalDateString(),
      breakNudgeSnoozedUntil: null,
      loadTruckNudgeSnoozedUntil: null,
      alarmActive: false,
      alarmKind: null,
      alarmStartedAt: null,

      initialized: false,
      initializing: false,
    });

    // Best-effort: clear persisted DB state too (so other accounts don't inherit timers)
    try {
      await clearBreakState();
    } catch {}
  },

}),
{
  name: 'routewise-break-timers',
  version: 1,
  partialize: (state) => ({
    // USPS break allocations
    lunchTaken: state.lunchTaken,
    lunchStartTime: state.lunchStartTime,
    lunchEndTime: state.lunchEndTime,
    break1Taken: state.break1Taken,
    break1StartTime: state.break1StartTime,
    break1EndTime: state.break1EndTime,
    break2Taken: state.break2Taken,
    break2StartTime: state.break2StartTime,
    break2EndTime: state.break2EndTime,
    comfortStops: state.comfortStops,

    // Legacy timers (kept for compatibility)
    lunchActive: state.lunchActive,
    lunchTime: state.lunchTime,

    breakActive: state.breakActive,
    breakTime: state.breakTime,
    breakType: state.breakType,
    breakStartTime: state.breakStartTime,
    breakTimerSlot: state.breakTimerSlot,

    loadTruckActive: state.loadTruckActive,
    loadTruckTime: state.loadTruckTime,
    loadTruckStartTime: state.loadTruckStartTime,
    loadTruckPackageCount: state.loadTruckPackageCount,
    loadDay: state.loadDay,
    loadSessions: state.loadSessions,

    pickupActive: state.pickupActive,
    pickupStartTime: state.pickupStartTime,
    pickupStopName: state.pickupStopName,
    pickupStopSequence: state.pickupStopSequence,
    pickupPrevStopName: state.pickupPrevStopName,
    pickupPrevStopSequence: state.pickupPrevStopSequence,

    waypointPausedSeconds: state.waypointPausedSeconds,
    waypointPauseDate: state.waypointPauseDate,
    breakEvents: state.breakEvents,
    todaysBreaks: state.todaysBreaks,
    todaysBreaksDate: state.todaysBreaksDate,
    pendingTimerVoidDeletes: state.pendingTimerVoidDeletes,
    breakNudgeSnoozedUntil: state.breakNudgeSnoozedUntil,
    loadTruckNudgeSnoozedUntil: state.loadTruckNudgeSnoozedUntil,
    alarmActive: state.alarmActive,
    alarmKind: state.alarmKind,
    alarmStartedAt: state.alarmStartedAt,
  }),
  onRehydrateStorage: () => (state) => {
    try {
      if (!state) return;
      // Recompute timers based on stored start times so they're correct after refresh.
      const now = Date.now();

      if (state.lunchActive && state.lunchStartTime) {
        const elapsed = Math.floor((now - state.lunchStartTime) / 1000);
        state.lunchTime = Math.max(0, 30 * 60 - elapsed);
      }

      if (state.breakActive && state.breakStartTime && state.breakType) {
        const elapsed = Math.floor((now - state.breakStartTime) / 1000);
        if (state.breakType.countDown) {
          state.breakTime = Math.max(0, (state.breakType.duration || 0) - elapsed);
        } else {
          state.breakTime = Math.max(0, elapsed);
        }
      }

      if (state.loadTruckActive && state.loadTruckStartTime) {
        const elapsed = Math.floor((now - state.loadTruckStartTime) / 1000);
        state.loadTruckTime = Math.max(0, elapsed);
      }

      // IMPORTANT:
      // Do NOT mark the store as initialized here.
      // If mobile storage is evicted, we'd rehydrate an "empty" state and then skip the
      // server restore (initializeFromDatabase) in App.tsx, making timers appear to vanish.
      // App.tsx / BreaksScreen will call initializeFromDatabase once auth is ready.

      // Ensure todaysBreaks always exists (older persisted versions didn't include it).
      const today = getLocalDateString();
      if (!Array.isArray(state.todaysBreaks)) state.todaysBreaks = [];

      // Helper: check if a timestamp is from today
      const isFromToday = (timestamp) => {
        if (!timestamp) return false;
        const breakDate = new Date(timestamp);
        const y = breakDate.getFullYear();
        const m = String(breakDate.getMonth() + 1).padStart(2, '0');
        const d = String(breakDate.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}` === today;
      };

      // Keep "Today's Breaks" truly "today".
      // If the stored date doesn't match local today, clear the list AND reset allocation flags.
      // Also check individual break timestamps — if they're from a different day, reset those flags.
      if (state.todaysBreaksDate !== today) {
        state.todaysBreaks = [];
        state.comfortStops = [];
      }
      state.todaysBreaksDate = today;

      // FIXED: Reset USPS break allocation flags if the break start time is not from today
      if (state.lunchStartTime && !isFromToday(state.lunchStartTime)) {
        state.lunchTaken = false;
        state.lunchStartTime = null;
        state.lunchEndTime = null;
      }

      if (state.break1StartTime && !isFromToday(state.break1StartTime)) {
        state.break1Taken = false;
        state.break1StartTime = null;
        state.break1EndTime = null;
      }

      if (state.break2StartTime && !isFromToday(state.break2StartTime)) {
        state.break2Taken = false;
        state.break2StartTime = null;
        state.break2EndTime = null;
      }

      // Comfort stops also should be cleared if from a previous day
      if (Array.isArray(state.comfortStops) && state.comfortStops.length > 0) {
        state.comfortStops = state.comfortStops.filter(stop => isFromToday(stop.startTime));
      }

      // An open pickup from a previous day is not today's pickup.
      if (state.pickupStartTime && !isFromToday(state.pickupStartTime)) {
        state.pickupActive = false;
        state.pickupStartTime = null;
        state.pickupStopName = null;
        state.pickupStopSequence = null;
        state.pickupPrevStopName = null;
        state.pickupPrevStopSequence = null;
      }
      if (state.pickupActive == null) state.pickupActive = false;
      if (state.pickupStopName === undefined) state.pickupStopName = null;
      if (state.pickupStopSequence === undefined) state.pickupStopSequence = null;
      if (state.pickupPrevStopName === undefined) state.pickupPrevStopName = null;
      if (state.pickupPrevStopSequence === undefined) state.pickupPrevStopSequence = null;

      // Also keep pause accumulators scoped to the current day.
      // Otherwise old breaks can make waypoint ETAs wildly late.
      if (state.waypointPauseDate !== today) {
        state.waypointPausedSeconds = 0;
        state.breakEvents = [];
      }
      state.waypointPauseDate = today;

      if (state.breakNudgeSnoozedUntil == null) state.breakNudgeSnoozedUntil = null;
      if (state.loadTruckNudgeSnoozedUntil == null) state.loadTruckNudgeSnoozedUntil = null;
      if (state.alarmActive == null) state.alarmActive = false;
      if (state.alarmKind == null) state.alarmKind = null;
      if (state.alarmStartedAt == null) state.alarmStartedAt = null;

      // Note: we also don't auto-start the save interval here because we don't have access
      // to the live store getter in this hook.
    } catch (e) {
      console.warn('Failed to rehydrate break timers:', e?.message || e);
    }
  },
}
)
);

export default useBreakStore;
