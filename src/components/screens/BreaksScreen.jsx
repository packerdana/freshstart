import { useState, useEffect } from 'react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import useBreakStore from '../../stores/breakStore';
import { getLocalDateString } from '../../utils/time';
import { matchEventForTodaysBreaksEntry } from '../../utils/timerVoid';
import {
  TRAIN_STOP_TYPE,
  ROAD_STOP_TYPE,
  comfortStopIcon,
  comfortStopLabel,
  openComfortStop,
} from '../../utils/fuelStop';

// The Breaks tab (build .92, checklist item 93; Dana's sketch
// on the Dec 29, 2026 night call, team review
// team-review-start-popup-and-timers-screen-2026-12-29.md
// Item 2). This tab used to be "Breaks & Timers," a third
// copy of controls that live where the work happens: loading
// moved to the Office card (.88), pickups, lunch, the break
// countdown, and the comfort toggles live on the Street page,
// and the running-timer display lives on the Street page's
// running-timer card. What remains here is what lives
// nowhere else: the day's break record (Today's Breaks with
// the .82 Voids, the void notice, the timer-finished alarm),
// the USPS Break Allocation marks (Take/Undo are marks, not
// timers, and this card is their only home), and the BREAK
// TIMERS card, the only door to the Vehicle, Phone,
// Customer, and Other count-up timers (Dana approved
// keeping that one card). A load or timer started elsewhere
// keeps running in breakStore while this tab is open; it is
// finished where it was started.
//
// Build .102 (checklist item 105, Dana, Dec 30, 2026): the
// BREAK TIMERS card loses its two duplicate doors. The
// Bathroom timer tile is gone: the Comfort Stop button on
// the allocation card above (and the street bar toggle) is
// the one bathroom door, on the comfort machinery both
// always shared. The generic Break countdown tile is gone:
// Take Break #1 and Take Break #2 above are the only doors
// on this tab into the two contract breaks (the street
// bar's Break button is a separate call site running the
// same countdown machinery, so the finished-timer alarm is
// untouched). The freed slots went to two comfort toggles
// on the fuel machinery (utils/fuelStop): Stop for train
// and Road blocked, the waits that are not the carrier's
// pace and used to hide inside the Other tile's free text
// (its example prompt named the train wait; it names a
// funeral procession now). They start and end right on
// this card, land in the comfort log above with its End
// and Void, appear in Today's Breaks when they end, and
// write BRK_TRAIN / BRK_ROAD operation_codes rows (the
// allow-list was widened by migration 20261230000000).
//
// Build .109 (checklist item 112, Dana, Dec 30, 2026): the
// timer tiles looked dead. They started a real breakStore
// timer, but nothing on this screen said so: the tile never
// changed and the only running-timer card lived on the
// Street page, so Dana tapped Vehicle on route, saw nothing
// happen, and reported the button broken (a 4-minute
// BRK_VEH row from that afternoon proved the timer had
// run). The timer tiles now behave like the comfort tiles:
// the tile whose break is running turns green, reads
// "End <label> (<elapsed>m)", and tapping it ends the break
// through the same endBreak the Street card's End button
// calls. The elapsed tick that already ran for an open
// comfort stop also runs while a timer break is active.

export default function BreaksScreen() {
  const alarmActive = useBreakStore((state) => state.alarmActive);
  const alarmKind = useBreakStore((state) => state.alarmKind);
  const acknowledgeAlarm = useBreakStore((state) => state.acknowledgeAlarm);

  const todaysBreaks = useBreakStore((state) => state.todaysBreaks);
  const todaysBreaksDate = useBreakStore((state) => state.todaysBreaksDate);
  const clearTodaysBreaks = useBreakStore((state) => state.clearTodaysBreaks);

  const startBreak = useBreakStore((state) => state.startBreak);

  // The running timer break, read so its tile can show it
  // (build .109, item 112; see the tiles comment below).
  const breakActive = useBreakStore((state) => state.breakActive);
  const breakType = useBreakStore((state) => state.breakType);
  const breakStartTime = useBreakStore((state) => state.breakStartTime);
  const endBreak = useBreakStore((state) => state.endBreak);

  // Timer void (build .82, checklist item 78): a timer started
  // by mistake can be voided and comes out of the day
  // completely. Ended ones unwind through voidTimerEvent (or
  // voidComfortStop from the comfort list). When the server
  // row delete cannot land (no signal), the local unwind
  // still stands and the screen says so plainly instead of
  // pretending.
  const breakEvents = useBreakStore((state) => state.breakEvents);
  const pendingTimerVoidDeletes = useBreakStore((state) => state.pendingTimerVoidDeletes);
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

  const handleVoidComfortStop = async (idx) => {
    if (!confirm("Void this comfort stop? It comes out of today's record completely.")) return;
    handleVoidResult(await voidComfortStop(idx));
  };

  const handleVoidEntry = async (entry, event) => {
    const what = String(entry?.type || 'timer').toLowerCase();
    if (!confirm(`Void this ${what}? It comes out of today's record completely.`)) return;
    handleVoidResult(await voidTimerEvent(event));
  };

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

  // The card's tiles in Dana's order (build .102, item 105):
  // the three count-up timers that live only here, the two
  // comfort toggles in the slots Bathroom and Break used to
  // hold, then Other. The count-up tiles start a breakStore
  // timer; since build .109 (item 112) the running one shows
  // itself and ends right here too, through the same endBreak
  // the Street page's running-timer card calls. The comfort
  // tiles toggle a comfort stop on the fuel machinery,
  // started and ended right here.
  const tiles = [
    { kind: 'timer', id: 'vehicle', label: 'Vehicle', icon: '🔧' },
    { kind: 'timer', id: 'phone', label: 'Phone', icon: '📞' },
    { kind: 'timer', id: 'customer', label: 'Customer', icon: '🚶' },
    { kind: 'comfort', type: TRAIN_STOP_TYPE },
    { kind: 'comfort', type: ROAD_STOP_TYPE },
    { kind: 'timer', id: 'other', label: 'Other', icon: '⏸️' },
  ];

  // Elapsed minutes on an open tile, ticked the way the
  // street bar ticks its toggles (every 20 seconds, and only
  // while one of them is open). Build .109: a running timer
  // break keeps the tick going too, so its tile counts up
  // here the same way the comfort tiles do.
  const [tileNow, setTileNow] = useState(Date.now());
  const trainOpenStart = openComfortStop(comfortStops, TRAIN_STOP_TYPE).stop?.startTime ?? null;
  const roadOpenStart = openComfortStop(comfortStops, ROAD_STOP_TYPE).stop?.startTime ?? null;
  const timerBreakStart = breakActive ? breakStartTime : null;
  useEffect(() => {
    if (trainOpenStart == null && roadOpenStart == null && timerBreakStart == null) return;
    const t = setInterval(() => setTileNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, [trainOpenStart, roadOpenStart, timerBreakStart]);

  return (
    <div className="p-4 max-w-2xl mx-auto pb-20">
      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Breaks</h2>
        <p className="text-sm text-gray-500">Today's breaks and your break marks</p>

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

      <Card className="mb-6">
        <div className="flex items-center gap-3 mb-3">
          <div className="text-3xl">⏸️</div>
          <div className="flex-1">
            <h3 className="font-bold text-gray-900">BREAK TIMERS</h3>
            <p className="text-sm text-gray-600">Count-up timers. Every tile taps on and off right here.</p>
            <p className="text-xs text-gray-500">Pauses waypoints, route keeps running</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {tiles.map((tile) => {
            if (tile.kind === 'comfort') {
              const { stop, index } = openComfortStop(comfortStops, tile.type);
              const label = comfortStopLabel(tile.type);
              const minutes = stop ? Math.max(0, Math.floor((tileNow - stop.startTime) / 60000)) : 0;
              return (
                <button
                  key={tile.type}
                  onClick={() => { if (stop) { endComfortStop(index); } else { logComfortStop(tile.type); } }}
                  className={stop
                    ? 'flex flex-col items-center justify-center p-3 bg-green-600 hover:bg-green-700 rounded-lg transition-colors border border-green-700'
                    : 'flex flex-col items-center justify-center p-3 bg-gray-50 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200'}
                >
                  <span className="text-2xl mb-1">{comfortStopIcon(tile.type)}</span>
                  <span className={`text-xs font-medium ${stop ? 'text-white' : 'text-gray-700'}`}>
                    {stop ? `End ${label} (${minutes}m)` : label}
                  </span>
                </button>
              );
            }
            const type = { id: tile.id, label: tile.label, icon: tile.icon, countDown: false };
            // Build .109 (item 112): the tile whose break is
            // running shows it and ends it right here, the way
            // the comfort tiles do. The running label is the
            // break's own (Other carries the words the carrier
            // typed at the prompt).
            const running = breakActive && breakType?.id === tile.id;
            const runLabel = running ? (breakType.customLabel || tile.label) : tile.label;
            const minutes = running && breakStartTime
              ? Math.max(0, Math.floor((tileNow - breakStartTime) / 60000))
              : 0;
            return (
              <button
                key={tile.id}
                onClick={async () => {
                  if (running) {
                    await endBreak();
                    return;
                  }
                  if (tile.id === 'other') {
                    const label = prompt('Describe this break (required):\n\nExample: Funeral procession');
                    if (!label || !String(label).trim()) return;
                    await startBreak({ ...type, customLabel: String(label).trim() });
                    return;
                  }
                  await startBreak(type);
                }}
                className={running
                  ? 'flex flex-col items-center justify-center p-3 bg-green-600 hover:bg-green-700 rounded-lg transition-colors border border-green-700'
                  : 'flex flex-col items-center justify-center p-3 bg-gray-50 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200'}
              >
                <span className="text-2xl mb-1">{tile.icon}</span>
                <span className={`text-xs font-medium ${running ? 'text-white' : 'text-gray-700'}`}>
                  {running ? `End ${runLabel} (${minutes}m)` : tile.label}
                </span>
              </button>
            );
          })}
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
    </div>
  );
}
