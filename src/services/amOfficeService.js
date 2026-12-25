import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { sumSegmentMinutes } from '../utils/splitDay';

/**
 * Mid-day AM office (722) segments for the Back to Office split-day
 * flow (Dana, Dec 24, 2026). A carrier who comes back in to case
 * runs a real 722 timer here, on operation_codes, the same table
 * streetTimeService writes 721 rows to. No new table, no migration.
 *
 * The morning 722 is different: it stays DERIVED (route start to the
 * first 721 start) exactly as before. The one exception is
 * ensureMorningSegment below, which persists that derivation as a
 * real 722 row the first time Back to Office is used. Reason: the
 * history screens synthesize the morning 722 ONLY when no 722 row
 * exists for the day (streetTimeHistoryService), so the moment a
 * mid-day 722 segment is recorded, the derived morning would vanish
 * from Day History. Persisting the morning as its own segment keeps
 * every 722 total a plain sum of rows: morning plus mid-day, in Day
 * History and in the route_history office_time End Tour writes.
 */
export const amOfficeService = {
  _sessionPattern(user) {
    return `rw_%_${user.email?.split('@')[0] || user.id}`;
  },

  async startSession(routeId) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');

    const user = session.user;

    const activeSession = await this.getActiveSession();
    if (activeSession) {
      throw new Error('An AM Office session is already active');
    }

    const sessionId = `rw_${Date.now()}_${user.email?.split('@')[0] || user.id}`;
    const today = getLocalDateString();

    const { data, error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: sessionId,
        date: today,
        code: '722',
        code_name: 'AM Office',
        start_time: new Date().toISOString(),
        route_id: routeId,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async endSession(sessionId = null) {
    const { data: { session: authSession } } = await supabase.auth.getSession();
    if (!authSession?.user) throw new Error('Not authenticated');

    const session = sessionId
      ? await this.getSessionById(sessionId)
      : await this.getActiveSession();

    if (!session) throw new Error('No active AM Office session found');
    // Already ended: never overwrite it to now (same rule as 721).
    if (session.end_time) return session;

    const endedAt = new Date();
    const startedAt = new Date(session.start_time);
    // Prevent noisy 0-minute sessions (accidental double-taps).
    const rawMinutes = (endedAt - startedAt) / 1000 / 60;
    const durationMinutes = Math.max(1, Math.round(rawMinutes));

    const { data, error } = await supabase
      .from('operation_codes')
      .update({
        end_time: endedAt.toISOString(),
        duration_minutes: durationMinutes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.id)
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  async getActiveSession() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const user = session.user;
    const today = getLocalDateString();

    const { data, error } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '722')
      .eq('date', today)
      .like('session_id', this._sessionPattern(user))
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  async getSessionById(sessionId) {
    const { data, error } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * All of today's TIMED 722 segments for this route (the mid-day
   * Back to Office ones). The persisted morning segment is not in
   * this list: its session_id does not carry the carrier's session
   * pattern, and its minutes already live in the morning value
   * captured at Start Route.
   */
  async getTodaySegments(routeId = null) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return [];

    const user = session.user;
    const today = getLocalDateString();

    let query = supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '722')
      .eq('date', today)
      .like('session_id', this._sessionPattern(user));
    if (routeId) query = query.or(`route_id.eq.${routeId},route_id.is.null`);

    const { data, error } = await query.order('start_time', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  /**
   * Today's mid-day 722 minutes: every 722 segment EXCEPT the
   * persisted morning segment (that one is already counted in the
   * morning value captured at Start Route; counting it here too
   * would double it). A running segment counts its elapsed time.
   */
  async getTodayMiddayMinutes(routeId = null) {
    const rows = await this.getTodaySegments(routeId);
    const midday = rows.filter((r) => !String(r.session_id || '').startsWith('rw_722_morning_'));
    return sumSegmentMinutes(midday);
  },

  /**
   * Persist the morning derivation (route start to first 721 start)
   * as a real 722 segment, once. Deterministic session_id, so a
   * second Back to Office on the same day finds the row and does
   * nothing. Returns the row (existing or newly inserted), or null
   * when the inputs cannot make a sane segment.
   */
  async ensureMorningSegment(routeId, { startIso, endIso, minutes } = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');
    if (!routeId || !startIso || !endIso) return null;

    const safeMinutes = Math.round(Number(minutes) || 0);
    if (safeMinutes <= 0) return null;

    const today = getLocalDateString();
    const sessionId = `rw_722_morning_${routeId}_${today}`;

    const { data: existing, error: lookupError } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('session_id', sessionId)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) return existing;

    const { data, error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: sessionId,
        date: today,
        code: '722',
        code_name: 'AM Office',
        start_time: startIso,
        end_time: endIso,
        duration_minutes: safeMinutes,
        route_id: routeId,
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  calculateCurrentDuration(session) {
    if (!session) return 0;

    const now = new Date();
    const startedAt = new Date(session.start_time);
    const elapsed = Math.floor((now - startedAt) / 1000);

    return Math.max(0, elapsed);
  },
};
