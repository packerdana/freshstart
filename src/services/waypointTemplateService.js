import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { hasAnyCompletionSave } from '../utils/recoveredDay';
import {
  ANCHOR_WAYPOINTS,
  findTemplateMatch,
  hasExactTemplate,
  templateFieldsFromWaypoint,
} from '../utils/waypointTemplateSync';

export const getTemplatesForRoute = async (routeId) => {
  try {
    const { data, error } = await supabase
      .from('waypoint_templates')
      .select('*')
      .eq('route_id', routeId)
      .order('sequence_number', { ascending: true });

    if (error) throw error;
    return data || [];
  } catch (error) {
    console.error('Error fetching waypoint templates:', error);
    throw error;
  }
};

// Saved stop names are stored trimmed (build .70, Dec 28, 2026),
// same rule as the daily rows in waypointsService: no new row
// reintroduces a stray trailing space.
const trimTemplateName = (row) =>
  row && typeof row.name === 'string' ? { ...row, name: row.name.trim() } : row;

export const createTemplate = async (templateData) => {
  try {
    const { data, error } = await supabase
      .from('waypoint_templates')
      .insert([trimTemplateName(templateData)])
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error creating waypoint template:', error);
    throw error;
  }
};

export const updateTemplate = async (templateId, updates) => {
  try {
    const { data, error } = await supabase
      .from('waypoint_templates')
      .update({ ...trimTemplateName(updates), updated_at: new Date().toISOString() })
      .eq('id', templateId)
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error updating waypoint template:', error);
    throw error;
  }
};

export const deleteTemplate = async (templateId) => {
  try {
    const { error } = await supabase
      .from('waypoint_templates')
      .delete()
      .eq('id', templateId);

    if (error) throw error;
    return true;
  } catch (error) {
    console.error('Error deleting waypoint template:', error);
    throw error;
  }
};

export const deleteAllTemplates = async (routeId) => {
  try {
    const { error } = await supabase
      .from('waypoint_templates')
      .delete()
      .eq('route_id', routeId);

    if (error) throw error;
    return true;
  } catch (error) {
    console.error('Error deleting all waypoint templates:', error);
    throw error;
  }
};

export const bulkCreateTemplates = async (templates) => {
  try {
    const { data, error } = await supabase
      .from('waypoint_templates')
      .insert((templates || []).map(trimTemplateName))
      .select();

    if (error) throw error;
    return data;
  } catch (error) {
    console.error('Error bulk creating waypoint templates:', error);
    throw error;
  }
};

export const saveCurrentWaypointsAsTemplate = async (routeId, waypoints) => {
  try {
    await deleteAllTemplates(routeId);

    const templates = waypoints.map(wp => ({
      route_id: routeId,
      name: typeof wp.address === 'string' ? wp.address.trim() : wp.address,
      sequence_number: wp.sequence_number,
      notes: wp.notes
    }));

    return await bulkCreateTemplates(templates);
  } catch (error) {
    console.error('Error saving waypoints as template:', error);
    throw error;
  }
};

export const instantiateTemplates = async (routeId, date = null) => {
  try {
    const templates = await getTemplatesForRoute(routeId);

    if (templates.length === 0) {
      return [];
    }

    const targetDate = date || getLocalDateString();

    const { data: existing } = await supabase
      .from('waypoints')
      .select('id')
      .eq('route_id', routeId)
      .eq('date', targetDate);

    if (existing && existing.length > 0) {
      return [];
    }

    const waypoints = templates.map(template => ({
      route_id: routeId,
      date: targetDate,
      address: typeof template.name === 'string' ? template.name.trim() : template.name,
      sequence_number: template.sequence_number,
      notes: template.notes,
      status: 'pending',
      delivery_time: null
    }));

    const { data, error } = await supabase
      .from('waypoints')
      .insert(waypoints)
      .select();

    if (error) throw error;
    return data || [];
  } catch (error) {
    console.error('Error instantiating templates:', error);
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Saved waypoint set, behind the scenes (Dec 18, 2026, Dana).
// No Load/Save Template buttons any more: the route's saved stops load by
// themselves each day, and adding / editing / deleting a stop TODAY keeps
// the saved set in step. Status, delivery times, skipped/assistance and
// historical-date edits are never synced (callers only invoke these from
// today's Add/Edit/Delete).
// ---------------------------------------------------------------------------

/** Today add -> save the stop for next time. Exact duplicate is a no-op. */
export const syncTemplateAfterDailyAdd = async (routeId, waypoint) => {
  if (!routeId || !waypoint) return null;
  const templates = await getTemplatesForRoute(routeId);
  if (hasExactTemplate(templates, waypoint)) return null;
  return createTemplate({ route_id: routeId, ...templateFieldsFromWaypoint(waypoint) });
};

/**
 * Today edit (name / sequence / notes) -> update the matching saved stop.
 * A legacy stop that was never in the saved set is added to it, so it is
 * there next time. An ambiguous match is left alone rather than guessed.
 */
export const syncTemplateAfterDailyEdit = async (routeId, before, after) => {
  if (!routeId || !before || !after) return null;
  const templates = await getTemplatesForRoute(routeId);
  const match = findTemplateMatch(templates, before);
  const fields = templateFieldsFromWaypoint(after);
  if (match) return updateTemplate(match.id, fields);
  const atSeq = templates.filter((t) => Number(t.sequence_number) === Number(before.sequence_number));
  if (atSeq.length > 1) return null; // ambiguous: do not guess
  if (hasExactTemplate(templates, after)) return null;
  return createTemplate({ route_id: routeId, ...fields });
};

/** Today delete -> remove the matching saved stop (one row, never a sweep). */
export const syncTemplateAfterDailyDelete = async (routeId, before) => {
  if (!routeId || !before) return null;
  const templates = await getTemplatesForRoute(routeId);
  const match = findTemplateMatch(templates, before);
  if (!match) return null;
  await deleteTemplate(match.id);
  return match;
};

const ensureInFlight = new Map();

/**
 * Make sure today has this route's stops.
 *
 * 1. Today already has rows -> return them, touch nothing.
 * 2. Route has a saved set -> load it for today.
 * 3. Brand-new route ONLY (no saved set, no waypoint rows on any date,
 *    and no completion-saved day in its history) -> create the 4
 *    anchors as the saved set, then load them for today. A history
 *    row with no completion save is only the volumes autosave
 *    (build .87, checklist item 85): selecting a new route writes
 *    one for today before this check runs, so it never counts as
 *    history here.
 * 4. Anything else (a saved day or old waypoints, but no saved set) ->
 *    leave it alone. An established route never gets anchors
 *    invented for it just because today is empty.
 *
 * Concurrent/double-effect calls for a route share one in-flight run, and
 * instantiateTemplates re-checks today before inserting.
 */
export const ensureRouteWaypointsForToday = (routeId) => {
  if (!routeId) return Promise.resolve({ waypoints: [], templates: [], createdAnchors: false });
  if (ensureInFlight.has(routeId)) return ensureInFlight.get(routeId);

  const run = (async () => {
    const today = getLocalDateString();
    const { data: todayRows, error: todayError } = await supabase
      .from('waypoints')
      .select('*')
      .eq('route_id', routeId)
      .eq('date', today)
      .order('sequence_number', { ascending: true });
    if (todayError) throw todayError;

    const templates = await getTemplatesForRoute(routeId);
    if (todayRows && todayRows.length > 0) {
      return { waypoints: todayRows, templates, createdAnchors: false };
    }
    if (templates.length > 0) {
      const waypoints = await instantiateTemplates(routeId, today);
      return { waypoints, templates, createdAnchors: false };
    }

    const [{ data: anyWaypoint, error: wpError }, { data: historyRows, error: histError }] =
      await Promise.all([
        supabase.from('waypoints').select('id').eq('route_id', routeId).limit(1),
        supabase
          .from('route_history')
          .select('id, actual_clock_out, daily_log')
          .eq('route_id', routeId),
      ]);
    if (wpError) throw wpError;
    if (histError) throw histError;
    // The whole history is read, not one row: the route is
    // established only when some row carries a completion save
    // (the .85 test in utils/recoveredDay). Autosave-only rows
    // leave it brand-new, so the anchors below still seed.
    if ((anyWaypoint && anyWaypoint.length > 0) || hasAnyCompletionSave(historyRows)) {
      return { waypoints: [], templates: [], createdAnchors: false };
    }

    const created = await bulkCreateTemplates(
      ANCHOR_WAYPOINTS.map((a) => ({ route_id: routeId, name: a.name, sequence_number: a.sequence_number, notes: null }))
    );
    const waypoints = await instantiateTemplates(routeId, today);
    return { waypoints, templates: created || [], createdAnchors: true };
  })();

  ensureInFlight.set(routeId, run);
  run.finally(() => ensureInFlight.delete(routeId)).catch(() => {});
  return run;
};
