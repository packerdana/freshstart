import { supabase } from '../lib/supabase';
import { normalizeUsualPauses } from '../utils/usualPauses';

// Helper to get authenticated session with retry logic
async function getAuthenticatedSession(retries = 3, delay = 500) {
  for (let i = 0; i < retries; i++) {
    const { data: { session }, error } = await supabase.auth.getSession();
    
    if (error) {
      console.error('Error getting session:', error);
      throw new Error('Failed to verify authentication. Please try logging in again.');
    }
    
    if (session?.user) {
      return session;
    }
    
    // Wait before retry (except on last attempt)
    if (i < retries - 1) {
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  
  // All retries failed
  throw new Error('Authentication session expired. Please log out and log back in.');
}

export async function createRoute(routeData) {
  try {
    const session = await getAuthenticatedSession();
    const user = session.user;
    
    
    const insert = {
      user_id: user.id,
      route_number: routeData.routeNumber,
      route_type: routeData.routeType || 'mixed',
      stops: routeData.stops ?? null,
      base_parcels: routeData.baseParcels ?? null,
      start_time: routeData.startTime || '07:30',
      tour_length: parseFloat(routeData.tourLength) || 8.5,
      lunch_duration: parseInt(routeData.lunchDuration) || 30,
      comfort_stop_duration: parseInt(routeData.comfortStopDuration) || 10,
      is_active: true,
    };

    // Optional evaluated times (decimal hours, the shape
    // RouteEvaluationModal writes). Only the first-login setup passes
    // these; existing callers are unaffected.
    if (routeData.evaluatedOfficeTime != null) insert.evaluated_office_time = routeData.evaluatedOfficeTime;
    if (routeData.evaluatedStreetTime != null) insert.evaluated_street_time = routeData.evaluatedStreetTime;

    const { data, error } = await supabase
      .from('routes')
      .insert(insert)
      .select()
      .maybeSingle();
    
    if (error) {
      console.error('Error creating route:', error);
      
      // Provide helpful error messages
      if (error.code === '42501') {
        throw new Error('Permission denied. Please check your account permissions.');
      } else if (error.code === '23505') {
        throw new Error('A route with this number already exists for your account.');
      } else {
        throw new Error(`Failed to create route: ${error.message}`);
      }
    }
    
    return data;
  } catch (error) {
    console.error('createRoute error:', error);
    throw error;
  }
}

export async function updateRoute(routeId, updates) {
  try {
    const session = await getAuthenticatedSession();
    const user = session.user;
    
    const { data, error } = await supabase
      .from('routes')
      .update({
        route_number: updates.routeNumber,
        route_type: updates.routeType || 'mixed',
        stops: updates.stops ?? null,
        base_parcels: updates.baseParcels ?? null,
        start_time: updates.startTime,
        tour_length: parseFloat(updates.tourLength),
        lunch_duration: parseInt(updates.lunchDuration),
        comfort_stop_duration: parseInt(updates.comfortStopDuration),
        updated_at: new Date().toISOString(),
      })
      .eq('id', routeId)
      .eq('user_id', user.id)
      .select()
      .maybeSingle();
    
    if (error) {
      console.error('Error updating route:', error);
      throw new Error(`Failed to update route: ${error.message}`);
    }
    
    return data;
  } catch (error) {
    console.error('updateRoute error:', error);
    throw error;
  }
}

/**
 * Save the route's usual breaks and lunch anchors (Dec 27, 2026,
 * utils/usualPauses.js): { break1, lunch, break2 } of sequence
 * numbers or null, stored on routes.usual_pauses (jsonb, migration
 * 20261227020000). A value can also be BEFORE_FIRST_STOP (-1), the
 * position before the first stop. A focused write, so marking a
 * pause never has to round-trip the whole route form. Until the migration is applied
 * this write errors and the caller says so plainly; reads of a row
 * without the column simply come back with no anchors.
 */
export async function updateRouteUsualPauses(routeId, anchors) {
  try {
    const session = await getAuthenticatedSession();
    const user = session.user;

    const { data, error } = await supabase
      .from('routes')
      .update({
        usual_pauses: normalizeUsualPauses(anchors),
        updated_at: new Date().toISOString(),
      })
      .eq('id', routeId)
      .eq('user_id', user.id)
      .select()
      .maybeSingle();

    if (error) {
      console.error('Error updating usual pauses:', error);
      throw new Error(`Failed to update usual pauses: ${error.message}`);
    }

    return data;
  } catch (error) {
    console.error('updateRouteUsualPauses error:', error);
    throw error;
  }
}

// Route deletion deliberately does NOT live here anymore: the
// one shared implementation is services/routeDeleteService.js
// (checklist item 51), used by both the Routes screen and
// Settings through the store and the shared dialog.

export async function setActiveRoute(routeId) {
  try {
    const session = await getAuthenticatedSession();
    const user = session.user;
    
    // First, deactivate all routes for this user
    await supabase
      .from('routes')
      .update({ is_active: false })
      .eq('user_id', user.id);
    
    // Then activate the selected route
    const { data, error } = await supabase
      .from('routes')
      .update({ is_active: true })
      .eq('id', routeId)
      .eq('user_id', user.id)
      .select()
      .maybeSingle();
    
    if (error) {
      console.error('Error setting active route:', error);
      throw new Error(`Failed to set active route: ${error.message}`);
    }
    
    return data;
  } catch (error) {
    console.error('setActiveRoute error:', error);
    throw error;
  }
}
