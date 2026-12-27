import { supabase } from '../lib/supabase';
import { normalizeStreetResetDate } from '../utils/routeChange';

/**
 * "My route changed": the one write behind the flow
 * (checklist item 52, team proposal Dec 27, 2026).
 *
 * It writes exactly two things on the route record: the
 * street_reset_date stamp (the first day on the changed
 * route; the column was added by the Dec 27, 2026 migration)
 * and the route's total stops, which the flow re-asks because
 * boxholder credit prices off it and the old count describes
 * the old territory. A carrier who has not counted yet clears
 * the count (stops null), so the cased boxholder falls back
 * to the footage path instead of pricing off stops the route
 * no longer has.
 *
 * Nothing else moves: no history row is touched, no day is
 * excluded, no waypoint is deleted. Old days are archived in
 * place and the street consumers simply stop reading the
 * ones before the stamp (utils/routeChange.js). The write is
 * verified by reading the row back: the stamp on the returned
 * row must be the stamp that was asked for.
 */
export async function applyRouteChange(routeId, { streetResetDate, stops } = {}) {
  const stamp = normalizeStreetResetDate(streetResetDate);
  if (!stamp) throw new Error('Pick the first day on the changed route.');

  let parsedStops = null;
  if (stops != null) {
    parsedStops = Math.round(Number(stops));
    if (!Number.isFinite(parsedStops) || parsedStops < 0) {
      throw new Error('The stop count has to be a whole number, or left to the not-counted answer.');
    }
  }

  const { data: { session } } = await supabase.auth.getSession();
  const user = session?.user || null;
  if (!user) throw new Error('You are signed out. Sign in again and try once more.');

  const { data, error } = await supabase
    .from('routes')
    .update({
      street_reset_date: stamp,
      stops: parsedStops,
      updated_at: new Date().toISOString(),
    })
    .eq('id', routeId)
    .eq('user_id', user.id)
    .select('id, route_number, stops, street_reset_date')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('That route could not be found.');
  if (data.street_reset_date !== stamp) {
    throw new Error('The change date did not save. Try again.');
  }

  return {
    routeId: data.id,
    routeNumber: data.route_number || '',
    stops: data.stops ?? null,
    streetResetDate: data.street_reset_date,
  };
}
