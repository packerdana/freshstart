import { supabase } from '../lib/supabase';
import { getLocalDateString, withLocalDateIfMissing } from '../utils/time';
import { fetchRestJSON, getAccessTokenFromStorage, restWrite, withTimeout } from './supabaseRestFallback';

// Stop names are saved trimmed (build .70, Dec 28, 2026): a stray
// trailing space in a saved name once hid a stop's whole timed
// history from the segment matcher. Matching is trimmed too, so old
// rows still bridge; this just stops new rows reintroducing it.
const trimAddress = (row) =>
  row && typeof row.address === 'string' ? { ...row, address: row.address.trim() } : row;

export const getWaypointsForRoute = async (routeId, date = null) => {
  const targetDate = date || getLocalDateString();
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { data, error } = await withTimeout(
      supabase
        .from('waypoints')
        .select('*')
        .eq('route_id', routeId)
        .eq('date', targetDate)
        .order('sequence_number', { ascending: true }),
      8000,
      'waypoints query'
    );

    if (error) throw error;
    return data || [];
  } catch (error) {
    console.warn('[getWaypointsForRoute] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      path: '/rest/v1/waypoints',
      token,
      timeoutMs: 12000,
      label: 'REST waypoints fetch',
      query: {
        select: '*',
        route_id: `eq.${routeId}`,
        date: `eq.${targetDate}`,
        order: 'sequence_number.asc',
      },
    });

    return Array.isArray(rows) ? rows : [];
  }
};

export const createWaypoint = async (waypointDataRaw) => {
  // Stamp the local date when the caller sent none (build .87,
  // checklist item 84): left to the table's CURRENT_DATE default,
  // an evening add lands on tomorrow's date and vanishes from
  // today's list. Stamped once, here, so the supabase-js insert
  // and the REST fallback carry the same row. An explicit date
  // (the setup modal, template loading) is respected unchanged.
  const waypointData = withLocalDateIfMissing(trimAddress(waypointDataRaw));
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { data, error } = await withTimeout(
      supabase.from('waypoints').insert([waypointData]).select().single(),
      10000,
      'createWaypoint'
    );

    if (error) throw error;
    return data;
  } catch (error) {
    console.warn('[createWaypoint] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'POST',
      body: [waypointData],
      timeoutMs: 12000,
      label: 'REST createWaypoint',
    });

    if (Array.isArray(rows)) return rows[0] || null;
    return rows;
  }
};

export const updateWaypoint = async (waypointId, updates) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const payload = { ...trimAddress(updates), updated_at: new Date().toISOString() };

  try {
    const { data, error } = await withTimeout(
      supabase.from('waypoints').update(payload).eq('id', waypointId).select().single(),
      10000,
      'updateWaypoint'
    );

    if (error) throw error;
    return data;
  } catch (error) {
    console.warn('[updateWaypoint] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'PATCH',
      body: payload,
      query: { id: `eq.${waypointId}` },
      timeoutMs: 12000,
      label: 'REST updateWaypoint',
    });

    if (Array.isArray(rows)) return rows[0] || null;
    return rows;
  }
};

export const deleteWaypoint = async (waypointId) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { error } = await withTimeout(
      supabase.from('waypoints').delete().eq('id', waypointId),
      10000,
      'deleteWaypoint'
    );

    if (error) throw error;
    return true;
  } catch (error) {
    console.warn('[deleteWaypoint] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'DELETE',
      query: { id: `eq.${waypointId}` },
      timeoutMs: 12000,
      label: 'REST deleteWaypoint',
      prefer: null,
    });

    return true;
  }
};

export const deleteAllWaypoints = async (routeId, date = null) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const targetDate = date || getLocalDateString();

    const { error } = await withTimeout(
      supabase.from('waypoints').delete().eq('route_id', routeId).eq('date', targetDate),
      10000,
      'deleteAllWaypoints'
    );

    if (error) throw error;
    return true;
  } catch (error) {
    console.warn('[deleteAllWaypoints] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const targetDate = date || getLocalDateString();
    const token = getAccessTokenFromStorage();

    await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'DELETE',
      query: {
        route_id: `eq.${routeId}`,
        date: `eq.${targetDate}`,
      },
      timeoutMs: 12000,
      label: 'REST deleteAllWaypoints',
      prefer: null,
    });

    return true;
  }
};

export const removeDuplicateWaypoints = async (routeId, date = null) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const targetDate = date || getLocalDateString();

    const { data: waypoints, error: fetchError } = await withTimeout(
      supabase
        .from('waypoints')
        .select('*')
        .eq('route_id', routeId)
        .eq('date', targetDate)
        .order('sequence_number', { ascending: true })
        .order('created_at', { ascending: true }),
      8000,
      'removeDuplicateWaypoints fetch'
    );

    if (fetchError) throw fetchError;

    const seen = new Set();
    const duplicates = [];

    (waypoints || []).forEach((wp) => {
      if (seen.has(wp.sequence_number)) {
        duplicates.push(wp.id);
      } else {
        seen.add(wp.sequence_number);
      }
    });

    if (duplicates.length > 0) {
      const { error: deleteError } = await withTimeout(
        supabase.from('waypoints').delete().in('id', duplicates),
        10000,
        'removeDuplicateWaypoints delete'
      );

      if (deleteError) throw deleteError;
    }

    return { removed: duplicates.length, remaining: (waypoints?.length || 0) - duplicates.length };
  } catch (error) {
    console.warn('[removeDuplicateWaypoints] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    // Minimal REST fallback: just load for the date; if it succeeds, do nothing destructive.
    // This function is a cleanup tool; if supabase-js is hanging, we prefer to be conservative.
    const targetDate = date || getLocalDateString();
    const token = getAccessTokenFromStorage();

    const rows = await fetchRestJSON({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      timeoutMs: 12000,
      label: 'REST removeDuplicateWaypoints fetch',
      query: {
        select: 'id,sequence_number',
        route_id: `eq.${routeId}`,
        date: `eq.${targetDate}`,
        order: 'sequence_number.asc,created_at.asc',
      },
    });

    const list = Array.isArray(rows) ? rows : [];
    // We could delete via REST too, but that's riskier; keep this conservative.
    return { removed: 0, remaining: list.length };
  }
};

export const bulkCreateWaypoints = async (waypointsRaw) => {
  // Same date rule as createWaypoint, per row (build .87): the
  // recovery path passes an explicit date on every row and keeps
  // it; a dateless row is for today and gets the local date
  // instead of the database's UTC one.
  const waypoints = (waypointsRaw || []).map(trimAddress).map((row) => withLocalDateIfMissing(row));
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  try {
    const { data, error } = await withTimeout(
      supabase.from('waypoints').insert(waypoints).select(),
      10000,
      'bulkCreateWaypoints'
    );

    if (error) throw error;
    return data;
  } catch (error) {
    console.warn('[bulkCreateWaypoints] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'POST',
      body: waypoints,
      timeoutMs: 12000,
      label: 'REST bulkCreateWaypoints',
    });

    return Array.isArray(rows) ? rows : [];
  }
};

export const markWaypointCompleted = async (waypointId, deliveryTime = new Date().toISOString()) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const payload = {
    status: 'completed',
    delivery_time: deliveryTime,
    updated_at: new Date().toISOString(),
  };

  try {
    const { data, error } = await withTimeout(
      supabase.from('waypoints').update(payload).eq('id', waypointId).select().single(),
      10000,
      'markWaypointCompleted'
    );

    if (error) throw error;
    return data;
  } catch (error) {
    console.warn('[markWaypointCompleted] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'PATCH',
      body: payload,
      query: { id: `eq.${waypointId}` },
      timeoutMs: 12000,
      label: 'REST markWaypointCompleted',
    });

    if (Array.isArray(rows)) return rows[0] || null;
    return rows;
  }
};

export const markWaypointPending = async (waypointId) => {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const payload = {
    status: 'pending',
    delivery_time: null,
    updated_at: new Date().toISOString(),
  };

  try {
    const { data, error } = await withTimeout(
      supabase.from('waypoints').update(payload).eq('id', waypointId).select().single(),
      10000,
      'markWaypointPending'
    );

    if (error) throw error;
    return data;
  } catch (error) {
    console.warn('[markWaypointPending] Falling back to REST:', error?.message || error);
    if (!supabaseUrl || !supabaseAnonKey) throw error;

    const token = getAccessTokenFromStorage();
    const rows = await restWrite({
      supabaseUrl,
      anonKey: supabaseAnonKey,
      token,
      path: '/rest/v1/waypoints',
      method: 'PATCH',
      body: payload,
      query: { id: `eq.${waypointId}` },
      timeoutMs: 12000,
      label: 'REST markWaypointPending',
    });

    if (Array.isArray(rows)) return rows[0] || null;
    return rows;
  }
};

export const exportWaypointsToJSON = async (routeId, date = null) => {
  try {
    const waypoints = await getWaypointsForRoute(routeId, date);

    const exportData = {
      routeId,
      date: date || getLocalDateString(),
      totalWaypoints: waypoints.length,
      completedWaypoints: waypoints.filter(w => w.status === 'completed').length,
      waypoints: waypoints.map(w => ({
        sequence: w.sequence_number,
        address: w.address,
        status: w.status,
        deliveryTime: w.delivery_time,
        notes: w.notes
      }))
    };

    const jsonString = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `waypoints-${exportData.date}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return exportData;
  } catch (error) {
    console.error('Error exporting waypoints:', error);
    throw error;
  }
};
