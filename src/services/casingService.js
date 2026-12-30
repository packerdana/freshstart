import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { CASING_CODE, CASING_CODE_NAME, casingRowMatchesRoute } from '../utils/casing';

/**
 * Casing service (build .111, checklist item 129): the
 * office-side "Double cased" timer's rows. Modeled on
 * offRouteService / amOfficeService: one open DCAS row in
 * operation_codes per carrier, session-pattern scoped, all
 * feature detail in the metadata JSON (no migration).
 *
 * Deliberately simpler than the street-side off-route service:
 * no expected-time prompt, no 2x/3x machinery, no pause/resume
 * of another timer. The carrier's own AM office time is a
 * derivation (route start to first 721), not a running timer,
 * so "starting this timer pauses his morning" and "End casing
 * returns him to his own route" are both automatic: the block
 * is recorded, and the derivation carves it out (utils/casing).
 *
 * A block can start cold, before any route is started: the row
 * then carries the Office screen's current route as its home,
 * and the Start Route attach (attachCasingRowsToRoute) moves
 * the day's rows onto the route actually started and marks the
 * Q3 fold. A block's minutes NEVER land on the cased route
 * unless that route becomes the carrier's own day.
 */
class CasingService {
  async getSessionPattern() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 'rw_%';
    const emailName = user.email ? user.email.split('@')[0] : user.id;
    return `rw_%_${emailName}`;
  }

  /** The open casing block, if one is running. Today's only:
   *  a block belongs to the morning it started in. */
  async getActiveCasingSession() {
    try {
      const pattern = await this.getSessionPattern();
      const today = getLocalDateString();
      const { data, error } = await supabase
        .from('operation_codes')
        .select('*')
        .like('session_id', pattern)
        .eq('code', CASING_CODE)
        .eq('date', today)
        .is('end_time', null)
        .order('start_time', { ascending: false })
        .limit(1);

      if (error) throw error;
      return data?.[0] || null;
    } catch (error) {
      console.error('Error getting active casing session:', error);
      return null;
    }
  }

  /**
   * Start a casing block. routeId is the Office screen's current
   * route (the block's home until the day starts); casingRoute /
   * casingRouteId name the route being cased, picked from the
   * carrier's routes or typed. Refuses to stack: an already-open
   * block is returned as-is.
   */
  async startCasingSession({ routeId = null, casingRoute = null, casingRouteId = null } = {}) {
    try {
      const existing = await this.getActiveCasingSession();
      if (existing) return existing;

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('User not authenticated');

      const emailName = user.email ? user.email.split('@')[0] : user.id;
      const now = new Date();
      const metadata = {
        casing_route: casingRoute ? String(casingRoute).trim() || null : null,
        casing_route_id: casingRouteId || null,
      };

      const { data, error } = await supabase
        .from('operation_codes')
        .insert({
          route_id: routeId || null,
          code: CASING_CODE,
          code_name: CASING_CODE_NAME,
          session_id: `rw_casing_${emailName}`,
          start_time: now.toISOString(),
          date: getLocalDateString(),
          metadata,
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error starting casing session:', error);
      throw error;
    }
  }

  /**
   * End the open block. A plain end is the carrier's End casing
   * tap (he returns to his own route automatically; there is no
   * second timer to resume). opts.autoEnded stamps the closure
   * the way .110 stamps its backstops: Start Route closing a
   * forgotten timer passes { autoEnded: 'start_route' }, and
   * the End of Day Report flags the block from the stamp.
   */
  async endCasingSession(opts = {}) {
    try {
      const active = await this.getActiveCasingSession();
      if (!active) return null;

      const endTime = new Date();
      const startTime = new Date(active.start_time);
      const durationMinutes = Math.max(1, Math.round((endTime - startTime) / 60000));
      const durationSeconds = Math.max(0, Math.round((endTime - startTime) / 1000));
      const autoReason = typeof opts.autoEnded === 'string' && opts.autoEnded ? opts.autoEnded : null;
      const metadata = {
        ...(active.metadata || {}),
        ...(autoReason ? { auto_ended: true, auto_end_reason: autoReason } : {}),
      };

      const { data, error } = await supabase
        .from('operation_codes')
        .update({
          end_time: endTime.toISOString(),
          duration_minutes: durationMinutes,
          duration_seconds: durationSeconds,
          metadata,
        })
        .eq('id', active.id)
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error ending casing session:', error);
      throw error;
    }
  }

  /** Today's casing rows for this carrier, any home route, in
   *  start order. The Office screen and the prediction read the
   *  day from here, so a cold block started before the day's
   *  route was chosen still counts. */
  async fetchTodayCasingRows() {
    try {
      const pattern = await this.getSessionPattern();
      const { data, error } = await supabase
        .from('operation_codes')
        .select('*')
        .like('session_id', pattern)
        .eq('code', CASING_CODE)
        .eq('date', getLocalDateString())
        .order('start_time', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (error) {
      console.error('Error fetching today casing rows:', error);
      return [];
    }
  }

  /** Casing rows recorded against one route (the day route they
   *  were attached to), newest first, for the grading and pay
   *  maps. Mirrors offRouteService.fetchOffRouteRows. */
  async fetchCasingRows(routeId, { dates = null, daysBack = 180 } = {}) {
    if (!routeId) return [];
    try {
      const pattern = await this.getSessionPattern();
      let query = supabase
        .from('operation_codes')
        .select('id, date, code, start_time, end_time, duration_minutes, metadata, route_id')
        .like('session_id', pattern)
        .eq('code', CASING_CODE)
        .eq('route_id', routeId);

      if (Array.isArray(dates) && dates.length) {
        query = query.in('date', dates);
      } else {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - daysBack);
        query = query.gte('date', cutoff.toISOString().slice(0, 10));
      }

      const { data, error } = await query.order('date', { ascending: false });
      if (error) throw error;
      return data || [];
    } catch (error) {
      console.error('Error fetching casing rows:', error);
      return [];
    }
  }

  /**
   * The Start Route attach (item 129 rulings 6 and 10): when
   * the carrier starts his day, the day's casing rows move onto
   * the started route, and any block naming that route folds
   * into its office time (metadata.folded_into_office). Rows
   * naming another route stay help: their route_id is the
   * helper's day route, never the helped route, so nothing
   * writes into the other route's history. Returns the day's
   * rows as updated (best effort: a failed attach leaves the
   * rows on their start-of-morning home, still the carrier's
   * own record).
   */
  async attachCasingRowsToRoute(routeId, routeNumber = null) {
    if (!routeId) return [];
    try {
      const rows = await this.fetchTodayCasingRows();
      const updated = [];
      for (const row of rows) {
        const folded = casingRowMatchesRoute(row, { routeId, routeNumber });
        const metadata = { ...(row.metadata || {}), folded_into_office: folded };
        if (row.route_id === routeId && metadataOfFold(row) === folded) {
          updated.push({ ...row, metadata });
          continue;
        }
        const { data, error } = await supabase
          .from('operation_codes')
          .update({ route_id: routeId, metadata })
          .eq('id', row.id)
          .select()
          .single();
        if (error) throw error;
        updated.push(data);
      }
      return updated;
    } catch (error) {
      console.error('Error attaching casing rows to route:', error);
      return [];
    }
  }

  calculateCurrentDuration(session) {
    if (!session) return 0;
    if (session.end_time) return session.duration_seconds || 0;
    const start = new Date(session.start_time);
    return Math.max(0, Math.floor((Date.now() - start) / 1000));
  }

  formatDuration(totalSeconds) {
    const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(s / 3600);
    const minutes = Math.floor((s % 3600) / 60);
    const seconds = s % 60;
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
}

function metadataOfFold(row) {
  const m = row?.metadata;
  if (!m || typeof m !== 'object') return undefined;
  return m.folded_into_office === true ? true : m.folded_into_office === false ? false : undefined;
}

export const casingService = new CasingService();
