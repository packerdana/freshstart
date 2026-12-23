import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';

const withTimeout = (p, ms, label = 'Operation') =>
  Promise.race([
    p,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ]);

export async function runDiagnostics() {
  const results = {
    timestamp: new Date().toISOString(),
    tests: [],
    overallStatus: 'unknown',
    criticalIssues: [],
    warnings: [],
    recommendations: []
  };

  try {
    results.tests.push(await withTimeout(testSupabaseConnection(), 12000, 'Supabase connection test'));
  } catch (error) {
    results.tests.push({
      name: 'Supabase Connection',
      status: 'fail',
      error: error.message
    });
  }

  try {
    results.tests.push(await withTimeout(testAuthentication(), 12000, 'Authentication test'));
  } catch (error) {
    results.tests.push({
      name: 'Authentication',
      status: 'fail',
      error: error.message
    });
  }

  try {
    results.tests.push(await withTimeout(testUserRoutes(), 12000, 'User routes test'));
  } catch (error) {
    results.tests.push({
      name: 'User Routes',
      status: 'fail',
      error: error.message
    });
  }

  try {
    results.tests.push(await withTimeout(testWaypointsAccess(), 15000, 'Waypoints access test'));
  } catch (error) {
    results.tests.push({
      name: 'Waypoints Access',
      status: 'fail',
      error: error.message
    });
  }

  try {
    results.tests.push(await withTimeout(testRLSPolicies(), 15000, 'RLS policies test'));
  } catch (error) {
    results.tests.push({
      name: 'RLS Policies',
      status: 'fail',
      error: error.message
    });
  }

  const failedTests = results.tests.filter(t => t.status === 'fail');
  const passedTests = results.tests.filter(t => t.status === 'pass');
  const warningTests = results.tests.filter(t => t.status === 'warning');

  results.overallStatus = failedTests.length === 0 ?
    (warningTests.length > 0 ? 'warning' : 'pass') :
    'fail';

  results.criticalIssues = failedTests.map(t => ({
    test: t.name,
    issue: t.error || t.details,
    recommendation: t.recommendation
  }));

  results.warnings = warningTests.map(t => ({
    test: t.name,
    warning: t.details,
    recommendation: t.recommendation
  }));

  if (results.criticalIssues.length > 0) {
    results.criticalIssues.forEach((issue, index) => {
      if (issue.recommendation) {
      }
    });
  }

  return results;
}

async function testSupabaseConnection() {

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      name: 'Supabase Connection',
      status: 'fail',
      error: 'Missing environment variables',
      details: `VITE_SUPABASE_URL: ${supabaseUrl ? 'SET' : 'MISSING'}, VITE_SUPABASE_ANON_KEY: ${supabaseAnonKey ? 'SET' : 'MISSING'}`,
      recommendation: 'Check .env file and ensure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set'
    };
  }

  try {
    const { data, error } = await withTimeout(
      supabase.from('routes').select('count').limit(1),
      8000,
      'routes probe'
    );

    if (error) {
      return {
        name: 'Supabase Connection',
        status: 'fail',
        error: error.message,
        details: `Error code: ${error.code}`,
        recommendation: 'Verify Supabase URL and API key are correct'
      };
    }

    return {
      name: 'Supabase Connection',
      status: 'pass',
      details: `Connected to: ${supabaseUrl}`
    };
  } catch (error) {
    return {
      name: 'Supabase Connection',
      status: 'fail',
      error: error.message,
      recommendation: 'Check network connection and Supabase service status'
    };
  }
}

async function testAuthentication() {

  try {
    // getSession can hang on some browsers; use getUser (local) + session best-effort.
    const userRes = await withTimeout(supabase.auth.getUser(), 8000, 'auth.getUser');
    const authUser = userRes?.data?.user || null;

    const { data: { session }, error } = await withTimeout(
      supabase.auth.getSession(),
      8000,
      'auth.getSession'
    );

    if (error) {
      return {
        name: 'Authentication',
        status: 'fail',
        error: error.message,
        recommendation: 'Try logging out and logging back in'
      };
    }

    if (!session) {
      return {
        name: 'Authentication',
        status: 'fail',
        error: 'No active session',
        details: 'User is not authenticated',
        recommendation: 'Log in to access your routes and waypoints'
      };
    }

    const user = session.user;

    return {
      name: 'Authentication',
      status: 'pass',
      details: `Logged in as: ${user.email}`,
      userId: user.id
    };
  } catch (error) {
    return {
      name: 'Authentication',
      status: 'fail',
      error: error.message,
      recommendation: 'Clear browser cache and try logging in again'
    };
  }
}

async function testUserRoutes() {

  try {
    const { data: routes, error } = await supabase
      .from('routes')
      .select('id, route_number, created_at');

    if (error) {
      return {
        name: 'User Routes',
        status: 'fail',
        error: error.message,
        details: `Database error: ${error.code}`,
        recommendation: 'Check RLS policies on routes table'
      };
    }

    if (!routes || routes.length === 0) {
      return {
        name: 'User Routes',
        status: 'warning',
        details: 'No routes found for this user',
        recommendation: 'Create a route in Settings to start tracking waypoints'
      };
    }

    return {
      name: 'User Routes',
      status: 'pass',
      details: `Found ${routes.length} route(s)`,
      routes: routes
    };
  } catch (error) {
    return {
      name: 'User Routes',
      status: 'fail',
      error: error.message,
      recommendation: 'Check database permissions and RLS policies'
    };
  }
}

async function testWaypointsAccess() {

  try {
    const today = getLocalDateString();

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      return {
        name: 'Waypoints Access',
        status: 'fail',
        error: 'Not authenticated',
        recommendation: 'Log in first'
      };
    }

    const { data: routes, error: routesError } = await supabase
      .from('routes')
      .select('id, route_number');

    if (routesError) {
      return {
        name: 'Waypoints Access',
        status: 'fail',
        error: routesError.message,
        recommendation: 'Cannot access routes to check waypoints'
      };
    }

    if (!routes || routes.length === 0) {
      return {
        name: 'Waypoints Access',
        status: 'warning',
        details: 'No routes available to query waypoints',
        recommendation: 'Create a route first'
      };
    }

    const routeId = routes[0].id;

    const { data: waypoints, error: waypointsError } = await supabase
      .from('waypoints')
      .select('id, address, status, date')
      .eq('route_id', routeId)
      .eq('date', today);

    if (waypointsError) {
      return {
        name: 'Waypoints Access',
        status: 'fail',
        error: waypointsError.message,
        details: `Error accessing waypoints: ${waypointsError.code}`,
        recommendation: 'Check RLS policies on waypoints table'
      };
    }

    if (!waypoints || waypoints.length === 0) {

      const { data: allWaypoints } = await supabase
        .from('waypoints')
        .select('date, route_id')
        .eq('route_id', routeId)
        .order('date', { ascending: false })
        .limit(1);

      if (allWaypoints && allWaypoints.length > 0) {
        return {
          name: 'Waypoints Access',
          status: 'warning',
          details: `No waypoints for today, but found waypoints for ${allWaypoints[0].date}`,
          recommendation: 'Copy waypoints from previous day or create new ones'
        };
      }

      return {
        name: 'Waypoints Access',
        status: 'warning',
        details: 'No waypoints found for any date',
        recommendation: 'Add waypoints on the Waypoints screen'
      };
    }

    return {
      name: 'Waypoints Access',
      status: 'pass',
      details: `Found ${waypoints.length} waypoint(s) for ${today}`,
      waypoints: waypoints
    };
  } catch (error) {
    return {
      name: 'Waypoints Access',
      status: 'fail',
      error: error.message,
      recommendation: 'Check database connection and permissions'
    };
  }
}

async function testRLSPolicies() {

  try {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return {
        name: 'RLS Policies',
        status: 'fail',
        error: 'Cannot test RLS without authentication',
        recommendation: 'Log in first'
      };
    }

    const tests = [];

    try {
      const { data, error } = await supabase
        .from('routes')
        .select('id')
        .limit(1);
      tests.push({ table: 'routes', operation: 'SELECT', success: !error });
    } catch (e) {
      tests.push({ table: 'routes', operation: 'SELECT', success: false, error: e.message });
    }

    try {
      const { data, error } = await supabase
        .from('waypoints')
        .select('id')
        .limit(1);
      tests.push({ table: 'waypoints', operation: 'SELECT', success: !error });
    } catch (e) {
      tests.push({ table: 'waypoints', operation: 'SELECT', success: false, error: e.message });
    }

    try {
      const { data, error } = await supabase
        .from('route_history')
        .select('id')
        .limit(1);
      tests.push({ table: 'route_history', operation: 'SELECT', success: !error });
    } catch (e) {
      tests.push({ table: 'route_history', operation: 'SELECT', success: false, error: e.message });
    }

    const failedPolicies = tests.filter(t => !t.success);

    if (failedPolicies.length > 0) {
      return {
        name: 'RLS Policies',
        status: 'warning',
        details: `${failedPolicies.length} table(s) have RLS issues`,
        failedPolicies: failedPolicies,
        recommendation: 'Some tables may not be accessible. Contact support if issues persist.'
      };
    }

    return {
      name: 'RLS Policies',
      status: 'pass',
      details: 'All RLS policies passed'
    };
  } catch (error) {
    return {
      name: 'RLS Policies',
      status: 'fail',
      error: error.message,
      recommendation: 'Database configuration may need review'
    };
  }
}

export async function testWaypointQuery(routeId, date) {

  try {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return { success: false, error: 'Not authenticated' };
    }

    const { data: route, error: routeError } = await supabase
      .from('routes')
      .select('id, route_number, user_id')
      .eq('id', routeId)
      .maybeSingle();

    if (routeError) {
      return { success: false, error: routeError.message };
    }

    if (!route) {
      return { success: false, error: 'Route not found or access denied' };
    }

    const { data: waypoints, error: waypointsError } = await supabase
      .from('waypoints')
      .select('*')
      .eq('route_id', routeId)
      .eq('date', date)
      .order('sequence_number', { ascending: true });

    if (waypointsError) {
      return { success: false, error: waypointsError.message, route: route };
    }

    return {
      success: true,
      route: route,
      waypoints: waypoints || [],
      count: waypoints?.length || 0
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}
