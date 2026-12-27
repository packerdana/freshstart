/**
 * Route deletion: the pure rules behind the one shared delete
 * flow (checklist item 51, team proposal Dec 27, 2026).
 *
 * Until now the Routes screen's delete died silently (a confirm
 * arm that expired after 3 seconds, then a native window.prompt
 * whose cancel was swallowed) and Settings ran a second,
 * different delete. Both screens now open the same in-app
 * dialog, which asks these helpers what may be deleted, what it
 * costs, and what the carrier must type to prove the choice.
 *
 * What deleting a route removes, enumerated rather than
 * assumed. The routes row's own cascades (ON DELETE CASCADE in
 * the migrations) take ROUTE_DELETE_CASCADE_TABLES with it. One
 * table no cascade reaches, operation_codes, is deleted by hand
 * and verified (ROUTE_DELETE_EXPLICIT_TABLES). One table
 * survives by design (ROUTE_DELETE_SURVIVING_TABLES):
 * carrier_day_notes is ON DELETE SET NULL with the route label
 * kept as text, because a carrier's notes must never die with a
 * route record. The service verifies every line of this after
 * the delete; scripts/test-route-delete.mjs pins the lists
 * against the migrations themselves.
 */

export const ROUTE_DELETE_CASCADE_TABLES = [
  'route_history',
  'waypoints',
  'waypoint_templates',
  'route_day_flags',
  'route_day_weather',
];

export const ROUTE_DELETE_EXPLICIT_TABLES = ['operation_codes'];

export const ROUTE_DELETE_SURVIVING_TABLES = ['carrier_day_notes'];

export const ROUTE_DELETE_CURRENT_TEXT =
  'You are on this route right now. Switch to another route first, then delete this one.';

export const ROUTE_DELETE_UNFINISHED_TEXT =
  'This route has a day that is still open. Finish that day first, or close it from the Close yesterday card on the Office screen, and then delete the route.';

export const ROUTE_DELETE_ONLY_ROUTE_TEXT =
  'This is your only route. After it is deleted, your account will have no routes until you create a new one.';

/**
 * The one guard decision both entry points share. The route the
 * carrier is standing on is refused first (the day check would
 * usually catch it too, but "switch first" is the clearer
 * instruction); a route with a day still open is refused next,
 * because a route delete must never strand a live day. Returns
 * 'current', 'unfinished', or null when the delete may proceed.
 */
export function routeDeleteBlocker({ isCurrentRoute, hasUnfinishedDay } = {}) {
  if (isCurrentRoute) return 'current';
  if (hasUnfinishedDay) return 'unfinished';
  return null;
}

export function routeDeleteBlockerText(blocker) {
  if (blocker === 'current') return ROUTE_DELETE_CURRENT_TEXT;
  if (blocker === 'unfinished') return ROUTE_DELETE_UNFINISHED_TEXT;
  return '';
}

/**
 * What the confirmation says before anything is removed: the
 * whole cost, in carrier words, including the one thing that
 * survives and the fact that there is no undo.
 */
export function routeDeleteConfirmText({ routeNumber, historyDays } = {}) {
  const rn = String(routeNumber || '').trim();
  const days = Number(historyDays) || 0;
  const holds =
    days > 0
      ? ` It holds ${days} ${days === 1 ? 'day' : 'days'} of history.`
      : '';
  return (
    `Deleting Route ${rn} removes the route and everything saved with it: ` +
    'all of its history, its waypoints, its templates, and its day flags.' +
    holds +
    ' Your day notes stay saved; they are kept apart from the route. ' +
    'There is no undo. Once it is gone, it is gone.'
  );
}

/**
 * The type-the-number check, kept from the old flow's good
 * instinct and moved in-app: the typed value must name the
 * route (trimmed, case-insensitive; route numbers are codes,
 * and a carrier typing c49 means C49). An empty route number
 * never matches anything.
 */
export function routeNumberMatches(typed, routeNumber) {
  const expected = String(routeNumber || '').trim().toLowerCase();
  if (!expected) return false;
  return String(typed || '').trim().toLowerCase() === expected;
}

/**
 * The device-side keys that belong to one route and die with
 * it: the day-type backfill stamp (rw_daytype_backfill_v2:,
 * utils/dayTypeBackfill.js), the day-flag device mirror
 * (rw-day-flags:, services/dayFlagsService.js), the weather
 * location (rw_route_weather_location_v1:,
 * services/weatherService.js), and the Close yesterday snooze
 * keys (rw_close_yesterday_snooze:<routeId>:<date>,
 * utils/recoveredDay.js). Key formats are pinned against their
 * owning files in scripts/test-route-delete.mjs.
 */
export function clearRouteLocalKeys(routeId, storage) {
  if (!routeId) return [];
  let store = storage;
  if (!store) {
    try { store = globalThis.localStorage; } catch { store = null; }
  }
  if (!store) return [];
  const exact = [
    `rw_daytype_backfill_v2:${routeId}`,
    `rw-day-flags:${routeId}`,
    `rw_route_weather_location_v1:${routeId}`,
  ];
  const snoozePrefix = `rw_close_yesterday_snooze:${routeId}:`;
  const removed = [];
  try {
    for (const key of exact) {
      if (store.getItem(key) != null) {
        store.removeItem(key);
        removed.push(key);
      }
    }
    const keys = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k) keys.push(k);
    }
    for (const k of keys) {
      if (k.startsWith(snoozePrefix)) {
        store.removeItem(k);
        removed.push(k);
      }
    }
  } catch { /* storage unavailable: nothing to clean */ }
  return removed;
}
