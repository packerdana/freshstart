import { Coffee, Clock, Coffee as BreakIcon, Truck } from 'lucide-react';
import { useState, useEffect } from 'react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import LoadForkModal from '../shared/LoadForkModal';
import { FORK_START_ROUTE_FLAG } from '../../utils/loadFork';
import Input from '../shared/Input';
import useBreakStore from '../../stores/breakStore';
import useRouteStore from '../../stores/routeStore';
import useAuthStore from '../../stores/authStore';
import { getLocalDateString } from '../../utils/time';
import { hasLoadSessionToday } from '../../utils/loadDay';
import { parcelsPatchForLoadCount } from '../../utils/sprSplit';
import { getTodayRouteHistory } from '../../services/routeHistoryService';
import { upsertTodayVolumes, todayVolumesPayload } from '../../services/todayVolumesService';
import { matchEventForTodaysBreaksEntry } from '../../utils/timerVoid';

/** @param {{ onOpenToday?: () => void }} [props] */
export default function BreaksScreen({ onOpenToday } = {}) {
  const alarmActive = useBreakStore((state) => state.alarmActive);
  const alarmKind = useBreakStore((state) => state.alarmKind);
  const acknowledgeAlarm = useBreakStore((state) => state.acknowledgeAlarm);

  const lunchActive = useBreakStore((state) => state.lunchActive);
  const lunchTime = useBreakStore((state) => state.lunchTime);
  const breakActive = useBreakStore((state) => state.breakActive);
  const breakTime = useBreakStore((state) => state.breakTime);
  const breakType = useBreakStore((state) => state.breakType);
  const todaysBreaks = useBreakStore((state) => state.todaysBreaks);
  const todaysBreaksDate = useBreakStore((state) => state.todaysBreaksDate);

  const loadTruckActive = useBreakStore((state) => state.loadTruckActive);
  const loadTruckTime = useBreakStore((state) => state.loadTruckTime);
  const loadTruckPackageCount = useBreakStore((state) => state.loadTruckPackageCount);
  const loadTruckWarning = useBreakStore((state) => state.loadTruckWarning);
  const loadDay = useBreakStore((state) => state.loadDay);

  const startLunch = useBreakStore((state) => state.startLunch);
  const endLunch = useBreakStore((state) => state.endLunch);
  const startBreak = useBreakStore((state) => state.startBreak);
  const endBreak = useBreakStore((state) => state.endBreak);
  const clearTodaysBreaks = useBreakStore((state) => state.clearTodaysBreaks);
  const cancelBreak = useBreakStore((state) => state.cancelBreak);
  const startLoadTruck = useBreakStore((state) => state.startLoadTruck);
  const endLoadTruck = useBreakStore((state) => state.endLoadTruck);

  // Package pickup timer (build .71): the same startPickup /
  // endPickup the Street bar toggle calls, on a card here so the
  // pickup can be run from either screen. While one runs, the
  // card shows its elapsed minutes and the stop it captured.
  const pickupActive = useBreakStore((state) => state.pickupActive);
  const pickupStartTime = useBreakStore((state) => state.pickupStartTime);
  const pickupStopName = useBreakStore((state) => state.pickupStopName);
  const startPickup = useBreakStore((state) => state.startPickup);
  const endPickup = useBreakStore((state) => state.endPickup);

  // Timer void (build .82, checklist item 78): a timer started by
  // mistake can be voided, running or ended, and comes out of the
  // day completely. Running timers are discarded before anything
  // is recorded; ended ones unwind through voidTimerEvent (or
  // voidComfortStop from the comfort list). When the server row
  // delete cannot land (no signal), the local unwind still stands
  // and the screen says so plainly instead of pretending.
  const breakEvents = useBreakStore((state) => state.breakEvents);
  const pendingTimerVoidDeletes = useBreakStore((state) => state.pendingTimerVoidDeletes);
  const voidPickup = useBreakStore((state) => state.voidPickup);
  const cancelLunch = useBreakStore((state) => state.cancelLunch);
  const voidComfortStop = useBreakStore((state) => state.voidComfortStop);
  const voidTimerEvent = useBreakStore((state) => state.voidTimerEvent);
  const [voidNotice, setVoidNotice] = useState(null);

  const handleVoidResult = (result) => {
    if (result && result.ok && result.rowRemoved === false) {
      setVoidNotice('Removed here. It will finish removing from the record when you have signal.');
    } else if (result && result.ok) {
      setVoidNotice(null);
    }
  };

  const handleVoidPickup = async () => {
    if (!confirm('Void this pickup? It was started by mistake, so nothing will be recorded.')) return;
    handleVoidResult(await voidPickup());
  };

  const handleVoidRunningLunch = async () => {
    if (!confirm('Void this lunch timer? It was started by mistake, so nothing will be recorded.')) return;
    handleVoidResult(await cancelLunch());
  };

  const handleVoidComfortStop = async (idx) => {
    if (!confirm("Void this comfort stop? It comes out of today's record completely.")) return;
    handleVoidResult(await voidComfortStop(idx));
  };

  const handleVoidEntry = async (entry, event) => {
    const what = String(entry?.type || 'timer').toLowerCase();
    if (!confirm(`Void this ${what}? It comes out of today's record completely.`)) return;
    handleVoidResult(await voidTimerEvent(event));
  };
  const [pickupNow, setPickupNow] = useState(Date.now());
  useEffect(() => {
    if (!pickupActive) return undefined;
    setPickupNow(Date.now());
    const t = setInterval(() => setPickupNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, [pickupActive, pickupStartTime]);
  const pickupElapsedMinutes = pickupActive && pickupStartTime
    ? Math.max(0, Math.floor((pickupNow - pickupStartTime) / 60000))
    : 0;

  const handleEndPickup = async () => {
    // A forgotten pickup timer gets the same correction the
    // count-up break timers get: confirm the actual minutes.
    // Cancelling the prompt leaves the timer running.
    const input = prompt(
      `How many minutes was the package pickup?\n\n(Default: ${pickupElapsedMinutes} min)`,
      String(pickupElapsedMinutes)
    );
    if (input === null) return;
    await endPickup(Math.max(0, Math.round(Number(input) || 0)));
  };
  const getExpectedLoadTimeInfo = useBreakStore((state) => state.getExpectedLoadTimeInfo);
  const loadSmartLoadHistory = useBreakStore((state) => state.loadSmartLoadHistory);

  // ADDED: Get initialization function and status
  const initialized = useBreakStore((state) => state.initialized);
  const initializeFromDatabase = useBreakStore((state) => state.initializeFromDatabase);

  // USPS Break Allocations
  const lunchTaken = useBreakStore((state) => state.lunchTaken);
  const break1Taken = useBreakStore((state) => state.break1Taken);
  const break2Taken = useBreakStore((state) => state.break2Taken);
  const comfortStops = useBreakStore((state) => state.comfortStops);
  const takeLunch = useBreakStore((state) => state.takeLunch);
  const takeBreak1 = useBreakStore((state) => state.takeBreak1);
  const takeBreak2 = useBreakStore((state) => state.takeBreak2);
  const undoLunch = useBreakStore((state) => state.undoLunch);
  const undoBreak1 = useBreakStore((state) => state.undoBreak1);
  const undoBreak2 = useBreakStore((state) => state.undoBreak2);
  const logComfortStop = useBreakStore((state) => state.logComfortStop);
  const endComfortStop = useBreakStore((state) => state.endComfortStop);

  const routeStarted = useRouteStore((state) => state.routeStarted);
  const user = useAuthStore((state) => state.user);

  const [packageCount, setPackageCount] = useState('');
  const [expectedMins, setExpectedMins] = useState(null);
  const [expectedPool, setExpectedPool] = useState(null);
  const [showLoadFork, setShowLoadFork] = useState(false);

  // ADDED: Initialize break timers from database on mount (restores timers after minimize)
  useEffect(() => {
    if (!initialized) {
      initializeFromDatabase();
    }
  }, [initialized, initializeFromDatabase]);

  // Keep "Today's Breaks" list scoped to today even if the tab stays open across midnight.
  useEffect(() => {
    const today = getLocalDateString();
    if (todaysBreaks?.length && todaysBreaksDate && todaysBreaksDate !== today) {
      clearTodaysBreaks();
    }
  }, [todaysBreaksDate, clearTodaysBreaks]);

  useEffect(() => {
    if (user?.id) {
      loadSmartLoadHistory(user.id);
    }
  }, [user?.id, loadSmartLoadHistory]);

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const breakTypes = [
    { id: 'bathroom', label: 'Bathroom', icon: '🚻', countDown: false },
    { id: 'vehicle', label: 'Vehicle', icon: '🔧', countDown: false },
    { id: 'phone', label: 'Phone', icon: '📞', countDown: false },
    { id: 'customer', label: 'Customer', icon: '🚶', countDown: false },
    { id: 'break', label: 'Break', icon: '☕', countDown: true, duration: 10 * 60 },
    { id: 'other', label: 'Other', icon: '⏸️', countDown: false },
  ];

  // Load count -> Morning Inputs parcels (build .90, checklist
  // item 90, Dana, Dec 29, 2026): the count typed at the truck
  // IS the Parcels number under Morning Inputs, so a load start
  // writes it there too, one entry instead of two. The Office
  // door does the same through TodayScreen's volumes autosave,
  // but that screen is unmounted while this tab is up, so this
  // write-through follows the Waypoints sideways toggle's
  // shape: update the store at once, then upsert the day's full
  // volumes row. When the store holds no volumes yet, the
  // effective inputs merge over the saved row first, so the
  // write can never zero out a field it did not mean to touch
  // (a frozen morning capture rides dailyLog through untouched;
  // the patch itself never names it). The patch is the Parcels
  // field's own patch (utils/sprSplit), so both doors land the
  // day in the state the field would have, and a second load
  // replaces the count with the new total (the .69 rule).
  const syncLoadCountToParcels = async (count) => {
    const routeState = useRouteStore.getState();
    const routeId = routeState.currentRouteId;
    if (!routeId) return;
    const todayKey = getLocalDateString();
    try {
      const inputs = routeState.todayInputs || {};
      const localHasVolumes = ['dps', 'flats', 'letters', 'parcels', 'sprs']
        .some((k) => Number(inputs[k] || 0) > 0);
      let effective = inputs;
      if (!localHasVolumes) {
        const rh = await getTodayRouteHistory(routeId, todayKey).catch(() => null);
        if (rh) {
          effective = {
            ...inputs,
            dps: rh.dps ?? inputs.dps,
            flats: rh.flats ?? inputs.flats,
            letters: rh.letters ?? inputs.letters,
            parcels: rh.parcels ?? inputs.parcels,
            sprs: rh.sprs ?? inputs.sprs,
            scannerTotal: rh.scannerTotal ?? inputs.scannerTotal,
            packagesManuallyUpdated: rh.splitSource === 'entered',
            safetyTalk: rh.safetyTalk ?? inputs.safetyTalk,
            hasBoxholder: rh.hasBoxholder ?? inputs.hasBoxholder,
            boxholderCount: rh.boxholderCount ?? inputs.boxholderCount,
            casedBoxholder: rh.casedBoxholder ?? inputs.casedBoxholder,
            casedBoxholderType: rh.casedBoxholderType ?? inputs.casedBoxholderType,
            casedBoxholderCount: rh.casedBoxholderCount ?? inputs.casedBoxholderCount,
            curtailedLetters: rh.curtailedLetters ?? inputs.curtailedLetters,
            curtailedFlats: rh.curtailedFlats ?? inputs.curtailedFlats,
            dailyLog: rh.dailyLog ?? inputs.dailyLog,
            dayFlags: Array.isArray(rh.dayFlags) && rh.dayFlags.length ? rh.dayFlags : inputs.dayFlags,
          };
        }
      }
      const nextInputs = { ...effective, ...parcelsPatchForLoadCount(effective, count) };
      routeState.updateTodayInputs(nextInputs);
      await upsertTodayVolumes(todayVolumesPayload(routeId, todayKey, nextInputs));
    } catch (e) {
      // Non-fatal: the store already carries the count, and
      // the next volumes autosave from the Office tab writes
      // the full row with it.
      console.warn('[Breaks] Load-count parcels sync failed:', e?.message || e);
    }
  };

  const handleStartLoadTruck = async () => {
    const count = parseInt(packageCount, 10);
    if (await startLoadTruck(count)) {
      setPackageCount('');
      await syncLoadCountToParcels(count);
    }
  };

  const handleEndLoadTruck = async () => {
    // ADDED: Pass routeStore so loading time can be saved for 721 street time
    await endLoadTruck(user?.id, useRouteStore);
    // Stop Loading fork (build .88, checklist item 86): a load
    // ended by the carrier's own tap, FINISH LOADING or the
    // Back confirm above, asks what comes next. Paths that
    // restore a load state never call this handler, so a
    // recovered load never springs the question.
    setShowLoadFork(true);
  };

  // Fork, casing arm: the load end that already happened is
  // the whole of it. Morning office time is derived, never
  // sessioned, so nothing starts and nothing navigates.
  const handleLoadForkCasing = () => {
    setShowLoadFork(false);
  };

  // Fork, street arm: hand the start to the Office page,
  // which owns the Start Route machinery (session, snapshot
  // pop-up). The flag carries the tap time; the Office page
  // honors it only while fresh and lands the carrier on the
  // Street page (Dana's rulings, Dec 29, 2026).
  const handleLoadForkStreet = () => {
    setShowLoadFork(false);
    try { sessionStorage.setItem(FORK_START_ROUTE_FLAG, String(Date.now())); } catch {}
    if (onOpenToday) onOpenToday();
  };

  useEffect(() => {
    if (loadTruckActive && loadTruckPackageCount > 0) {
      getExpectedLoadTimeInfo(loadTruckPackageCount).then(info => {
        setExpectedMins(Math.floor(info.seconds / 60));
        setExpectedPool(info.pool);
      });
    }
  }, [loadTruckActive, loadTruckPackageCount, getExpectedLoadTimeInfo]);

  if (loadTruckActive) {

    return (
      <div className="p-4 max-w-2xl mx-auto pb-20">
        <button
          onClick={() => {
            if (confirm('Are you sure you want to cancel loading?')) {
              handleEndLoadTruck();
            }
          }}
          className="text-blue-600 font-medium mb-6"
        >
          ← Back
        </button>

        <Card className="mb-6 border-2 border-blue-600 shadow-md">
          <div className="text-center py-8">
            <div className="text-6xl mb-4">🚚</div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">LOADING TRUCK</h2>
            <div className="text-5xl font-bold text-green-600 mb-4">
              {formatTime(loadTruckTime)}
            </div>
            <p className="text-sm text-gray-600 mb-1">
              Loading {loadTruckPackageCount} packages
            </p>
            {expectedMins !== null && (
              <p className="text-xs text-gray-500">
                {expectedPool === 'December'
                  ? `Load est. (December, ${loadTruckPackageCount} pkgs): ~${expectedMins} minutes`
                  : `Expected: ~${expectedMins} minutes`}
              </p>
            )}
          </div>
        </Card>

        {loadTruckWarning && (
          <Card className="mb-4">
            <div className="flex items-center gap-3">
              <span className="text-3xl">⚠️</span>
              <div>
                <p className="font-semibold text-yellow-900">Extended Loading Time</p>
                <p className="text-sm text-yellow-800">
                  Loading is taking 50% longer than expected
                </p>
              </div>
            </div>
          </Card>
        )}

        <Card className="mb-4">
          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <span>⏱️</span>
              <span>Loading time will be included in street time (Code 721)</span>
            </div>
            <div className="flex items-center gap-2">
              <span>📝</span>
              <span>Load time folds into your 721 total; the street clock starts when you tap "Start Route" and head out</span>
            </div>
          </div>
        </Card>

        <Button onClick={handleEndLoadTruck} className="w-full bg-green-600 hover:bg-green-700">
          ✅ FINISH LOADING
        </Button>
      </div>
    );
  }

  if (breakActive && breakType) {
    return (
      <div className="p-4 max-w-2xl mx-auto pb-20">
        <button
          onClick={() => {
            if (confirm('Are you sure you want to cancel this break?')) {
              cancelBreak();
            }
          }}
          className="text-blue-600 font-medium mb-6"
        >
          ← Back
        </button>

        <Card className="mb-6 border-2 border-blue-600 shadow-md">
          <div className="text-center py-8">
            <div className="text-6xl mb-4">{breakType.icon}</div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">
              {breakType.countDown ? breakType.label.toUpperCase() : `${breakType.label.toUpperCase()} TIMER`}
            </h2>
            <div className="text-5xl font-bold text-orange-600 mb-4">
              {formatTime(breakTime)}
            </div>
            <p className="text-sm text-gray-600 mb-1">
              {breakType.countDown ? 'Auto-stops at 00:00' : 'Timer counting up'}
            </p>
            <p className="text-sm font-semibold text-gray-700">Type: {breakType.label}</p>
          </div>
        </Card>

        <Card className="mb-4">
          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <span>⏸️</span>
              <span>Waypoint timers paused</span>
            </div>
            <div className="flex items-center gap-2">
              <span>⏱️</span>
              <span>Route clock still running</span>
            </div>
          </div>
        </Card>

        <Button
          onClick={async () => {
            // If someone forgets to stop the timer (very common for bathroom),
            // let them correct the actual minutes when ending.
            let overrideMinutes = null;

            try {
              // breakTime is seconds (countdown remaining or count-up elapsed).
              const computedMins = breakType.countDown
                ? Math.round(((breakType.duration || 0) - (breakTime || 0)) / 60)
                : Math.round((breakTime || 0) / 60);

              // For countdown timers ending early, ask if they want to adjust the time.
              // For count-up timers (bathroom/vehicle/phone), always ask for manual time.
              if (breakType.countDown && breakTime > 0) {
                // Countdown timer: only prompt if ending early (breakTime > 0 means time remains)
                const input = prompt(
                  `You're ending this ${breakType.label} early with ${Math.round(breakTime / 60)}:${String(Math.round(breakTime % 60)).padStart(2, '0')} left.\n\nHow many minutes should we count?\n\n(Default: ${computedMins} min)`,
                  String(Math.max(0, computedMins))
                );
                if (input === null) {
                  // User cancelled; don't end the timer.
                  return;
                }
                overrideMinutes = Math.max(0, Math.round(Number(input) || 0));
              } else if (!breakType.countDown) {
                // Count-up timers: always ask for manual time
                const input = prompt(
                  `How many minutes was your ${breakType.label} break?\n\n(We'll use this to keep your stats accurate.)\n\n(Default: ${computedMins} min)`,
                  String(Math.max(0, computedMins))
                );
                if (input === null) {
                  // User cancelled; don't end the timer.
                  return;
                }
                overrideMinutes = Math.max(0, Math.round(Number(input) || 0));
              }
            } catch {
              // ignore; we'll end normally
            }

            await endBreak(overrideMinutes);
          }}
          className="w-full"
        >
          ✅ {breakType.countDown ? 'END BREAK EARLY' : 'END TIMER'}
        </Button>
      </div>
    );
  }

  if (lunchActive) {
    return (
      <div className="p-4 max-w-2xl mx-auto pb-20">
        <button
          onClick={() => {
            if (confirm('Are you sure you want to end lunch early?')) {
              endLunch();
            }
          }}
          className="text-blue-600 font-medium mb-6"
        >
          ← Back
        </button>

        <Card className="mb-6 border-2 border-blue-600 shadow-md">
          <div className="text-center py-8">
            <div className="text-6xl mb-4">🍔</div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">LUNCH BREAK</h2>
            <div className="text-5xl font-bold text-blue-600 mb-4">
              {formatTime(lunchTime)}
            </div>
            <p className="text-sm text-gray-600">Auto-stops at 00:00</p>
          </div>
        </Card>

        <Card className="mb-4">
          <div className="space-y-2 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <span>⏸️</span>
              <span>Waypoint timers paused</span>
            </div>
            <div className="flex items-center gap-2">
              <span>▶️</span>
              <span>Route timer continues running</span>
            </div>
          </div>
        </Card>

        <Button onClick={endLunch} variant="secondary" className="w-full">
          End Lunch Early
        </Button>

        <button
          onClick={handleVoidRunningLunch}
          className="w-full text-center text-sm text-gray-500 underline mt-3"
        >
          Started by mistake? Void it
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Breaks & Timers</h2>
        <p className="text-sm text-gray-500">Optional timers to help track your breaks</p>

        {alarmActive && (
          <Card className="mt-4 border-2 border-red-300 bg-red-50">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold text-red-900">⏰ Timer finished</p>
                <p className="text-sm text-red-800">
                  Your {alarmKind === 'lunch' ? 'lunch' : 'break'} timer ended. Tap stop to silence the alert.
                </p>
              </div>
              <Button onClick={acknowledgeAlarm} className="bg-red-600 hover:bg-red-700">
                Stop Alert
              </Button>
            </div>
          </Card>
        )}
      </div>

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
          <div className="space-y-3">
            <Input
              label="Package Count"
              type="number"
              min="1"
              placeholder="Enter total packages"
              value={packageCount}
              onChange={(e) => setPackageCount(e.target.value)}
            />
            {hasLoadSessionToday(loadDay, getLocalDateString()) && (
              <p className="text-xs text-gray-500">
                Second load today: enter the new TOTAL package count. Load time from both loads counts.
              </p>
            )}
            <Button
              onClick={handleStartLoadTruck}
              className="w-full bg-green-600 hover:bg-green-700"
              disabled={!packageCount || parseInt(packageCount, 10) <= 0}
            >
              Start Loading Timer
            </Button>
          </div>
        </Card>
      )}

      {/* Package Pickup Timer (build .71): a big pickup's own
          timer. Its minutes stay in street time (721); they come
          out of the segment the pickup fell inside, and the ended
          pickup shows in Today's Breaks below and in the day's
          record with the stop's name. */}
      <Card className="mb-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="text-3xl">📦</div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">Package Pickup Timer</h3>
            <p className="text-sm text-gray-600">Time a big pickup on its own</p>
            <p className="text-xs text-gray-500">Waypoint timer pauses for the pickup; street time keeps counting</p>
          </div>
        </div>
        {pickupActive ? (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-gray-700">
              Pickup running: {pickupElapsedMinutes}m{pickupStopName ? ` at ${pickupStopName}` : ''}
            </p>
            <Button onClick={handleEndPickup} className="w-full bg-orange-600 hover:bg-orange-700">
              📦 End Pickup
            </Button>
            <button
              onClick={handleVoidPickup}
              className="w-full text-center text-sm text-gray-500 underline"
            >
              Started by mistake? Void it
            </button>
          </div>
        ) : (
          <Button onClick={() => startPickup()} className="w-full bg-orange-600 hover:bg-orange-700">
            📦 Start Pickup Timer
          </Button>
        )}
      </Card>

      {/* USPS Break Allocations (30-min lunch + two 10-min breaks) */}
      <Card className="mb-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="text-3xl">📋</div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">USPS Break Allocation</h3>
            <p className="text-xs text-gray-600">30-min lunch + two 10-min breaks</p>
          </div>
        </div>

        {/* Allocation Status */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
            <div className="text-xl mb-1">{lunchTaken ? '✅' : '☐'}</div>
            <p className="text-xs font-semibold text-gray-700">Lunch</p>
            <p className="text-xs text-gray-500">30 min</p>
          </div>
          <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
            <div className="text-xl mb-1">{break1Taken ? '✅' : '☐'}</div>
            <p className="text-xs font-semibold text-gray-700">Break #1</p>
            <p className="text-xs text-gray-500">10 min</p>
          </div>
          <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
            <div className="text-xl mb-1">{break2Taken ? '✅' : '☐'}</div>
            <p className="text-xs font-semibold text-gray-700">Break #2</p>
            <p className="text-xs text-gray-500">10 min</p>
          </div>
        </div>

        {/* Take Break Buttons */}
        <div className="grid grid-cols-2 gap-2 mb-4">
          <Button
            onClick={lunchTaken ? undoLunch : takeLunch}
            className={lunchTaken ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}
          >
            {lunchTaken ? '↩️ Undo Lunch' : '🍽️ Take Lunch'}
          </Button>
          <Button
            onClick={break1Taken ? undoBreak1 : takeBreak1}
            className={break1Taken ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'}
          >
            {break1Taken ? '↩️ Undo #1' : '☕ Take Break #1'}
          </Button>
          <Button
            onClick={break2Taken ? undoBreak2 : takeBreak2}
            className={break2Taken ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'}
            variant="secondary"
          >
            {break2Taken ? '↩️ Undo #2' : '☕ Take Break #2'}
          </Button>
          <Button
            onClick={() => logComfortStop('bathroom')}
            className="bg-green-600 hover:bg-green-700"
            variant="secondary"
          >
            🚽 Comfort Stop
          </Button>
        </div>

        {/* Comfort Stops Log */}
        {comfortStops && comfortStops.length > 0 && (
          <div className="border-t border-gray-200 pt-3">
            <p className="text-xs font-semibold text-gray-700 mb-2">Comfort Stops Logged:</p>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {comfortStops.map((stop, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs bg-gray-50 p-2 rounded-lg border border-gray-200">
                  <div>
                    <span className="font-semibold text-gray-700">{stop.label}</span>
                    {stop.secondsElapsed && (
                      <span className="text-gray-600"> - {Math.round(stop.secondsElapsed / 60)}m</span>
                    )}
                    {!stop.secondsElapsed && (
                      <span className="text-gray-500"> - Duration TBD</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    {!stop.endTime && (
                      <button
                        onClick={() => endComfortStop(idx)}
                        className="text-blue-600 font-medium hover:text-blue-700"
                      >
                        End
                      </button>
                    )}
                    <button
                      onClick={() => handleVoidComfortStop(idx)}
                      className="text-red-600 font-medium hover:text-red-700"
                    >
                      Void
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card className="mb-4">
        <div className="flex items-center gap-3 mb-3">
          <div className="text-3xl">🍔</div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">LUNCH BREAK (LEGACY)</h3>
            <p className="text-sm text-gray-600">30 minute countdown</p>
            <p className="text-xs text-gray-500">Auto-stops, pauses route</p>
          </div>
        </div>
        <Button onClick={startLunch} className="w-full">
          Start Lunch (Old Timer)
        </Button>
      </Card>

      <Card className="mb-6">
        <div className="flex items-center gap-3 mb-3">
          <div className="text-3xl">⏸️</div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">BREAK TIMERS</h3>
            <p className="text-sm text-gray-600">Break: 10 min countdown | Others: count up</p>
            <p className="text-xs text-gray-500">Pauses waypoints, route keeps running</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {breakTypes.map((type) => (
            <button
              key={type.id}
              onClick={async () => {
                if (type.id === 'other') {
                  const label = prompt('Describe this break (required):\n\nExample: Train delay');
                  if (!label || !String(label).trim()) return;
                  await startBreak({ ...type, customLabel: String(label).trim() });
                  return;
                }
                await startBreak(type);
              }}
              className="flex flex-col items-center justify-center p-3 bg-gray-50 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200"
            >
              <span className="text-2xl mb-1">{type.icon}</span>
              <span className="text-xs font-medium text-gray-700">{type.label}</span>
            </button>
          ))}
        </div>
      </Card>

      {voidNotice && (
        <Card className="mb-4 border-2 border-yellow-300 bg-yellow-50">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-yellow-900">{voidNotice}</p>
            <button
              onClick={() => setVoidNotice(null)}
              className="text-yellow-900 font-semibold"
            >
              OK
            </button>
          </div>
        </Card>
      )}

      {todaysBreaks.length > 0 && (
        <Card>
          <h3 className="font-bold text-gray-900 mb-3">Today's Breaks:</h3>
          <div className="space-y-2">
            {todaysBreaks.map((breakItem, index) => {
              // Build .82: a row with a break event behind it can be
              // voided. Load Truck has no event, so it gets no Void
              // button (a wrong load count fixes itself on the next
              // load entry instead).
              const voidEvent = matchEventForTodaysBreaksEntry(todaysBreaks, breakEvents, index);
              return (
                <div key={index} className="flex items-center gap-3 text-sm">
                  <span className="text-xl">{breakItem.icon}</span>
                  <span className="font-medium text-gray-700">{breakItem.type}:</span>
                  <span className="text-gray-600">{breakItem.time}</span>
                  <span className="text-gray-600">({breakItem.duration})</span>
                  <span className="ml-auto flex items-center gap-3">
                    {breakItem.packages && (
                      <span className="text-xs text-gray-500">
                        📦 {breakItem.packages} pkgs
                      </span>
                    )}
                    {voidEvent && (
                      <button
                        onClick={() => handleVoidEntry(breakItem, voidEvent)}
                        className="text-red-600 font-medium hover:text-red-700"
                      >
                        Void
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {pendingTimerVoidDeletes.length > 0 && (
            <p className="text-xs text-yellow-700 mt-3">
              A voided timer is still finishing removing from the record. It retries on its own when you have signal.
            </p>
          )}
        </Card>
      )}

      {/* Stop Loading fork, Timers door (build .88, item 86). */}
      <LoadForkModal
        open={showLoadFork}
        onBackToCasing={handleLoadForkCasing}
        onOutToStreet={handleLoadForkStreet}
      />
    </div>
  );
}
