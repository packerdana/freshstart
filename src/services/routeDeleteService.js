import { supabase } from '../lib/supabase';
import {
  ROUTE_DELETE_CASCADE_TABLES,
  ROUTE_DELETE_CURRENT_TEXT,
  ROUTE_DELETE_UNFINISHED_TEXT,
  routeDeleteBlocker,
} from '../utils/routeDelete';

/**
 * Route deletion: the ONE implementation both entry points use
 * (checklist item 51, team proposal Dec 27, 2026). It replaces
 * the two bare row deletes that used to live in
 * routeManagementService and routeHistoryService, each with its
 * own rules, and it does not lean on the database cascades
 * blind: what a route delete removes is enumerated in
 * utils/routeDelete.js, the one table no cascade reaches
 * (operation_codes) is deleted by hand and count-verified, and
 * every cascaded table is read back empty afterward.
 *
 * Guardrails, enforced here as well as in the dialog, so no
 * caller can skip them: the route the carrier is currently on
 * is refused (switch first), and a route with a day still open
 * (an open 721 timer row on any date, today's live session or
 * a forgotten orphan) is refused until that day is finished,
 * closed, recovered, salvaged, or deleted through the
 * day-level paths. A route delete must never strand a live
 * day. Deleting the carrier's only route is allowed; the
 * dialog says what that means before it happens.
 *
 * Order is deliberate: the timer rows go first, while the
 * route still exists, so if the routes-row delete then fails
 * the carrier can simply tap delete again and the second run
 * finds no timer rows and proceeds. The routes row goes next
 * and its cascades take the enumerated tables with it. If the
 * deleted route was the server's active route, a surviving
 * route becomes active in the same operation (the carrier's
 * current route when it survives, else the oldest remaining),
 * so the next login never opens onto a route that is gone.
 * Carrier day notes are never touched: their table is ON
 * DELETE SET NULL by design and keeps the route label as text.
 */

async function requireUser() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user || null;
}

async function loadRoute(userId, routeId) {
  const { data, error } = await supabase
    .from('routes')
    .select('id, route_number, is_active, created_at')
    .eq('id', routeId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function hasUnfinishedDay(routeId) {
  const { data, error } = await supabase
    .from('operation_codes')
    .select('id')
    .eq('route_id', routeId)
    .eq('code', '721')
    .is('end_time', null)
    .limit(1);
  if (error) throw error;
  return (data || []).length > 0;
}

/**
 * What the delete dialog needs before it can honestly ask:
 * the route, how many days of history it holds, whether it is
 * the carrier's only route, whether it is the server's active
 * route, and whether a day is still open on it.
 */
export async function getRouteDeletePreview(routeId) {
  const user = await requireUser();
  if (!user) throw new Error('You are signed out. Sign in again and try once more.');
  const route = await loadRoute(user.id, routeId);
  if (!route) throw new Error('That route could not be found.');

  const { data: allRoutes, error: routesError } = await supabase
    .from('routes')
    .select('id')
    .eq('user_id', user.id);
  if (routesError) throw routesError;

  const { count, error: countError } = await supabase
    .from('route_history')
    .select('id', { count: 'exact', head: true })
    .eq('route_id', routeId);
  if (countError) throw countError;

  return {
    routeId,
    routeNumber: route.route_number || '',
    isActive: !!route.is_active,
    isOnlyRoute: (allRoutes || []).length <= 1,
    historyDays: count || 0,
    hasUnfinishedDay: await hasUnfinishedDay(routeId),
  };
}

export async function deleteRouteEverywhere(routeId, { currentRouteId } = {}) {
  const user = await requireUser();
  if (!user) throw new Error('You are signed out. Sign in again and try once more.');

  const route = await loadRoute(user.id, routeId);
  if (!route) throw new Error('That route could not be found.');

  const blocker = routeDeleteBlocker({
    isCurrentRoute: !!currentRouteId && routeId === currentRouteId,
    hasUnfinishedDay: await hasUnfinishedDay(routeId),
  });
  if (blocker === 'current') throw new Error(ROUTE_DELETE_CURRENT_TEXT);
  if (blocker === 'unfinished') throw new Error(ROUTE_DELETE_UNFINISHED_TEXT);

  // The timer rows no cascade reaches: read them, delete them,
  // and account for every one, the way the orphan-day delete
  // accounts for its day's rows.
  const { data: timerRows, error: timerReadError } = await supabase
    .from('operation_codes')
    .select('id')
    .eq('route_id', routeId);
  if (timerReadError) throw timerReadError;
  const { data: removedTimers, error: timerDeleteError } = await supabase
    .from('operation_codes')
    .delete()
    .eq('route_id', routeId)
    .select('id');
  if (timerDeleteError) throw timerDeleteError;
  if ((removedTimers || []).length !== (timerRows || []).length) {
    throw new Error("The route's timer records could not be fully removed. Nothing else was deleted. Try again.");
  }

  // The route itself. Its cascades take the enumerated tables.
  const { error: routeError } = await supabase
    .from('routes')
    .delete()
    .eq('id', routeId)
    .eq('user_id', user.id);
  if (routeError) throw routeError;

  // Verified, not assumed: every cascaded table reads back
  // empty for this route. Day notes are not in this list; they
  // survive by design and this service never writes to them.
  const unverified = [];
  for (const table of ROUTE_DELETE_CASCADE_TABLES) {
    const { count, error } = await supabase
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('route_id', routeId);
    if (error || (count || 0) !== 0) unverified.push(table);
  }
  if (unverified.length) {
    throw new Error(
      `Route ${route.route_number} was deleted, but some of its records could not be confirmed removed: ${unverified.join(', ')}.`
    );
  }

  // The server's active flag moves in the same operation when
  // the deleted route held it, so no login opens onto a route
  // that no longer exists.
  let newActiveRouteId = null;
  if (route.is_active) {
    const { data: survivors, error: survivorsError } = await supabase
      .from('routes')
      .select('id, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true });
    if (survivorsError) throw survivorsError;
    const list = survivors || [];
    if (list.length) {
      const pick =
        list.find((r) => r.id === currentRouteId) || list[0];
      await supabase
        .from('routes')
        .update({ is_active: false })
        .eq('user_id', user.id);
      const { error: activeError } = await supabase
        .from('routes')
        .update({ is_active: true })
        .eq('id', pick.id)
        .eq('user_id', user.id);
      if (activeError) throw activeError;
      newActiveRouteId = pick.id;
    }
  }

  return { routeNumber: route.route_number || '', newActiveRouteId };
}
