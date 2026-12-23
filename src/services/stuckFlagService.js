import { supabase } from '../lib/supabase';
import useRouteStore from '../stores/routeStore';
import { getLocalDateString } from '../utils/time';
import {
  STUCK_CODE,
  STUCK_CODE_NAME,
  makeStuckFlagId,
  mergeStuckFlags,
  readLocalStuckFlags,
  stuckFlagFromOpCode,
  writeLocalStuckFlag,
} from '../utils/stuckFlags';

/**
 * Stuck-flag service — the save path for the "I'm stuck, keep going"
 * escape hatch.
 *
 * Same path breaks use to reach History (breakStore.writeBreakOpCode):
 * a best-effort operation_codes row for today on the current route.
 * Code STUCK, 0 minutes, start = end = the moment he tapped, with the
 * screen/step detail in metadata. StreetTimeHistoryService sums code
 * durations into the day total, and 0 adds nothing; the row is a marker,
 * never time. A device-local mirror is written FIRST, so the flag is on
 * the phone even when the server write fails (no signal in the van), and
 * listStuckFlags merges both without duplicating.
 *
 * Nothing here touches timers, break events, waypoints, lunch, or the
 * morning prediction model. Recording a flag can only add a row.
 */
export async function recordStuckFlag({ screen, screenLabel, step = null, waypointId = null } = {}) {
  const routeId = useRouteStore.getState().currentRouteId || null;
  const now = new Date();
  const flag = {
    id: makeStuckFlagId(now.getTime()),
    date: getLocalDateString(),
    at: now.toISOString(),
    screen: screen || 'unknown',
    screenLabel: screenLabel || screen || 'Unknown screen',
    step: step || null,
    waypointId: waypointId || null,
    synced: false,
  };

  // Mirror first: the flag must survive even if the insert below fails.
  writeLocalStuckFlag(routeId, flag);

  if (routeId) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('operation_codes')
        .insert({
          session_id: `stuck_${flag.id}`,
          date: flag.date,
          code: STUCK_CODE,
          code_name: STUCK_CODE_NAME,
          start_time: flag.at,
          end_time: flag.at,
          duration_minutes: 0,
          route_id: routeId,
          metadata: {
            kind: 'stuck_flag',
            id: flag.id,
            screen: flag.screen,
            screen_label: flag.screenLabel,
            step: flag.step,
            waypoint_id: flag.waypointId,
          },
        });
      if (error) throw error;
      flag.synced = true;
      writeLocalStuckFlag(routeId, flag);
    } catch (e) {
      console.warn('[stuckFlag] Server write failed (kept on this device only):', e?.message || e);
    }
  }
  return flag;
}

/** All stuck flags for a route, server rows merged with the device mirror. */
export async function listStuckFlags(routeId) {
  const local = readLocalStuckFlags(routeId);
  if (!routeId) return mergeStuckFlags([], local);
  try {
    const { data, error } = await supabase
      .from('operation_codes')
      .select('date, start_time, code_name, metadata, session_id')
      .eq('route_id', routeId)
      .eq('code', STUCK_CODE)
      .order('start_time', { ascending: true });
    if (error) throw error;
    const server = (data || []).map(stuckFlagFromOpCode).filter(Boolean);
    return mergeStuckFlags(server, local);
  } catch (e) {
    console.warn('[stuckFlag] Server read failed (device mirror only):', e?.message || e);
    return mergeStuckFlags([], local);
  }
}
