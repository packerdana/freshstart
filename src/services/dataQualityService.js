import { supabase } from '../lib/supabase';
import { withShortDayReason, markExcludesFromAverages, SHORT_DAY_MARKS } from '../utils/dayMarks';
import { getDayType } from '../utils/holidays';

/**
 * Mark a day as excluded/included for averages.
 * Uses route_history as the durable storage.
 *
 * If the route_history row doesn't exist for that date, we create a minimal row.
 *
 * @param {string} routeId - Route UUID
 * @param {string} date - Date in YYYY-MM-DD format
 * @param {boolean} exclude - Whether to exclude (true) or include (false)
 * @param {string} [reason] - Reason for exclusion (e.g., "maintenance", "sick", etc.)
 */
export async function setExcludeFromAverages({ routeId, date, exclude, reason = null }) {
  if (!supabase) throw new Error('Supabase not configured');
  if (!routeId) throw new Error('Missing routeId');
  if (!date) throw new Error('Missing date');

  // If excluding, ensure a reason is provided
  const finalReason = exclude ? reason : null;

  // Try update first.
  const { data: updated, error: updErr } = await supabase
    .from('route_history')
    .update({
      exclude_from_averages: !!exclude,
      exclusion_reason: finalReason,
      updated_at: new Date().toISOString(),
    })
    .eq('route_id', routeId)
    .eq('date', date)
    .select('id, route_id, date, exclude_from_averages, exclusion_reason')
    .maybeSingle();

  if (!updErr && updated) return updated;

  // If row doesn't exist, create minimal record.
  // (Route history schema has defaults for most columns.)
  const { data: inserted, error: insErr } = await supabase
    .from('route_history')
    .insert({
      route_id: routeId,
      date,
      // Day type is a pure function of the date; stamp it computed so
      // a row created here is not left at the database default.
      day_type: getDayType(date),
      exclude_from_averages: !!exclude,
      exclusion_reason: finalReason,
    })
    .select('id, route_id, date, exclude_from_averages, exclusion_reason')
    .maybeSingle();

  if (insErr) {
    // If schema not migrated yet, give a clearer message.
    const msg = String(insErr.message || insErr);
    if (msg.includes('exclude_from_averages')) {
      throw new Error('App update needed: database missing exclude_from_averages column');
    }
    if (msg.includes('exclusion_reason')) {
      throw new Error('App update needed: database missing exclusion_reason column. Please redeploy.');
    }
    throw insErr;
  }

  return inserted;
}

/**
 * Merge a patch into a day's daily_log JSON (route_history.daily_log),
 * the carrier's per-day record: the No lunch taken mark and the
 * short-day reason ride there (utils/dayMarks.js), the same as the
 * sideways and split markers. Creates a minimal row when the day has
 * none yet, mirroring setExcludeFromAverages.
 */
export async function patchDayDailyLog({ routeId, date, patch }) {
  if (!supabase) throw new Error('Supabase not configured');
  if (!routeId) throw new Error('Missing routeId');
  if (!date) throw new Error('Missing date');

  const { data: existing, error: selErr } = await supabase
    .from('route_history')
    .select('id, daily_log')
    .eq('route_id', routeId)
    .eq('date', date)
    .maybeSingle();
  if (selErr) {
    const msg = String(selErr.message || selErr);
    if (msg.includes('daily_log')) {
      throw new Error('App update needed: database missing daily_log column');
    }
    throw selErr;
  }

  const nextLog = { ...(existing?.daily_log || {}), ...(patch || {}) };

  if (existing) {
    const { data: updated, error: updErr } = await supabase
      .from('route_history')
      .update({ daily_log: nextLog, updated_at: new Date().toISOString() })
      .eq('route_id', routeId)
      .eq('date', date)
      .select('id, route_id, date, daily_log')
      .maybeSingle();
    if (updErr) throw updErr;
    return updated;
  }

  const { data: inserted, error: insErr } = await supabase
    .from('route_history')
    .insert({ route_id: routeId, date, daily_log: nextLog })
    .select('id, route_id, date, daily_log')
    .maybeSingle();
  if (insErr) throw insErr;
  return inserted;
}

/**
 * Set (or clear, with mark = null) a day's short-day mark and keep the
 * averages exclusion in step with it (Dana, Dec 25, 2026):
 *  - annual leave, sick leave, LWOP: the day is excluded from
 *    averages, exclusion_reason set to the same word.
 *  - left early, or clearing the mark: the day goes back into averages
 *    ONLY when its current exclusion is one of those leave marks, so a
 *    mark change never stomps an unrelated exclusion (maintenance,
 *    unusual conditions) the carrier set on purpose.
 * Returns { dailyLog, excludeFromAverages, exclusionReason } as saved.
 */
export async function applyShortDayMark({ routeId, date, mark }) {
  if (!supabase) throw new Error('Supabase not configured');
  if (!routeId) throw new Error('Missing routeId');
  if (!date) throw new Error('Missing date');

  const { data: existing, error: selErr } = await supabase
    .from('route_history')
    .select('id, daily_log, exclude_from_averages, exclusion_reason')
    .eq('route_id', routeId)
    .eq('date', date)
    .maybeSingle();
  if (selErr) throw selErr;

  const nextLog = withShortDayReason(existing?.daily_log || null, mark);
  const saved = await patchDayDailyLog({ routeId, date, patch: nextLog });

  const leaveIds = SHORT_DAY_MARKS.filter((m) => m.excludes).map((m) => m.id);
  let excluded = !!existing?.exclude_from_averages;
  let reason = existing?.exclusion_reason || null;
  if (markExcludesFromAverages(mark)) {
    await setExcludeFromAverages({ routeId, date, exclude: true, reason: mark });
    excluded = true;
    reason = mark;
  } else if (leaveIds.includes(reason)) {
    await setExcludeFromAverages({ routeId, date, exclude: false, reason: null });
    excluded = false;
    reason = null;
  }

  return { dailyLog: saved?.daily_log || nextLog, excludeFromAverages: excluded, exclusionReason: reason };
}
