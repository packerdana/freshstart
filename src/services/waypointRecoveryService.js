import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { getWaypointsForRoute, bulkCreateWaypoints, deleteAllWaypoints } from './waypointsService';

export const recoverWaypointsFromDate = async (routeId, sourceDate, targetDate = null) => {
  try {
    const today = targetDate || getLocalDateString();

    const historicalWaypoints = await getWaypointsForRoute(routeId, sourceDate);

    if (historicalWaypoints.length === 0) {
      throw new Error(`No waypoints found for ${sourceDate}`);
    }

    await deleteAllWaypoints(routeId, today);

    const recoveredWaypoints = historicalWaypoints.map(waypoint => ({
      route_id: routeId,
      date: today,
      sequence_number: waypoint.sequence_number,
      address: waypoint.address,
      notes: waypoint.notes,
      status: 'pending',
      delivery_time: null
    }));

    const created = await bulkCreateWaypoints(recoveredWaypoints);

    return {
      success: true,
      count: created.length,
      waypoints: created
    };
  } catch (error) {
    console.error('Error recovering waypoints:', error);
    throw error;
  }
};

export const copyWaypointsToToday = async (routeId, sourceDate) => {
  return recoverWaypointsFromDate(routeId, sourceDate);
};

export const verifyHistoricalDataExists = async (routeId, date) => {
  try {
    const waypoints = await getWaypointsForRoute(routeId, date);

    const { data: historyData, error: historyError } = await supabase
      .from('route_history')
      .select('id, waypoint_timings')
      .eq('route_id', routeId)
      .eq('date', date)
      .maybeSingle();

    if (historyError && historyError.code !== 'PGRST116') {
      throw historyError;
    }

    return {
      hasWaypoints: waypoints.length > 0,
      waypointCount: waypoints.length,
      hasHistory: !!historyData,
      hasTimingData: !!(historyData?.waypoint_timings)
    };
  } catch (error) {
    console.error('Error verifying historical data:', error);
    throw error;
  }
};
