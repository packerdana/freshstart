/**
 * Fuel stops on the street bar (Dana, Dec 24, 2026).
 *
 * The street bar's fourth slot used to be Stop done, but marking a
 * stop from its list card or the Next Stop card's I'm here button is
 * the exact same completion path, so the slot was redundant. Dana
 * replaced it with a Fuel toggle. Fueling is a real street event
 * that used to vanish into street time: an eight-minute wait at the
 * pump taught the app that the stop it fell inside takes eight
 * minutes longer than it does.
 *
 * A fuel stop is a comfort stop, same machinery as Bathroom
 * (breakStore logComfortStop / endComfortStop): the type string is
 * free-form, so 'fuel' needs no schema change anywhere. Comfort
 * stops are stored in the break state (zustand persist plus the
 * break-state save), never in a typed column. Ending one appends a
 * kind 'comfort' break event and adds its seconds to the waypoint
 * pause accumulator, which is what keeps the time out of the
 * segment it fell inside (live pace offset and the end-of-day
 * segment checks both net break events out) while the street timer
 * itself never pauses, so the minutes stay in the day's total
 * street time.
 *
 * The operation_codes row a comfort stop writes on end carries a
 * BRK_ code, so a fuel stop lands as BRK_FUEL and is treated like
 * every other break row downstream: Street Time History groups it
 * with the breaks, and the End of Day "Today's timeline" leaves
 * BRK_ rows out (breaks are covered elsewhere in the review),
 * exactly like BRK_BATHROOM.
 *
 * Deliberate v1 choice: no forgotten-fuel nudge banner. Bathroom
 * asks "Did you forget to end bathroom break?" after 15 minutes;
 * fuel does not, until Dana asks for one.
 */

export const FUEL_STOP_TYPE = 'fuel';

/** operation_codes code per comfort-stop type. Unknown types fall
 *  back to BRK_OTHER, the same fallback endComfortStop always had. */
export function comfortStopCode(type) {
  switch (String(type || '')) {
    case 'bathroom': return 'BRK_BATHROOM';
    case 'phone': return 'BRK_PHONE';
    case 'fuel': return 'BRK_FUEL';
    default: return 'BRK_OTHER';
  }
}

/** Icon for the day's breaks list, per comfort-stop type. */
export function comfortStopIcon(type) {
  switch (String(type || '')) {
    case 'bathroom': return '🚽';
    case 'fuel': return '⛽';
    case 'phone': return '📞';
    default: return '⏸️';
  }
}

/**
 * The break event endComfortStop appends when any comfort stop
 * ends. This shape is the learning contract: consumers
 * (pausedSecondsBefore on Waypoints, breakOverlapMinutes in the
 * end-of-day insights) net out any event with startTime, endTime
 * and seconds, whatever its kind, so a fuel event excludes its
 * minutes from the segment it fell inside exactly like a bathroom
 * event does.
 */
export function comfortBreakEvent(stop, endTime) {
  const seconds = Math.max(0, Math.round((endTime - stop.startTime) / 1000));
  return {
    kind: 'comfort',
    label: `${stop.label} (${Math.round(seconds / 60)}m)`,
    startTime: stop.startTime,
    endTime,
    seconds,
  };
}

/** The still-open comfort stop of one type, with its list index. */
export function openComfortStop(stops, type) {
  const list = Array.isArray(stops) ? stops : [];
  const index = list.findIndex((s) => s && !s.endTime && s.type === type);
  return index >= 0 ? { stop: list[index], index } : { stop: null, index: -1 };
}
