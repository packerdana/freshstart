import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';

export const streetTimeService = {
  async startSession(routeId, preRouteLoadingMinutes = 0) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');
    
    const user = session.user;
    
    const activeSession = await this.getActiveSession();
    if (activeSession) {
      throw new Error('A street time session is already active');
    }
    
    const sessionId = `rw_${Date.now()}_${user.email?.split('@')[0] || user.id}`;
    const today = getLocalDateString();
    
    // Start time is the actual moment the carrier goes "out to the street" (721 starts).
    // We do NOT backdate the 721 start time for load-truck/pre-route work; that caused the
    // "Actual Leave" time to appear earlier than the button press.
    const startTime = new Date();

    const { data, error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: sessionId,
        date: today,
        code: '721',
        code_name: 'Street Time',
        start_time: startTime.toISOString(),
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
    
    if (!session) throw new Error('No active street time session found');
    // Already ended (e.g. paused for off-route work, local state stale):
    // NEVER overwrite it to now. That one write would pull the whole
    // helping-another-route segment into 721 (Dana, Dec 18 2026).
    if (session.end_time) return session;
    
    const endedAt = new Date();
    const startedAt = new Date(session.start_time);
    // Prevent noisy 0-minute sessions (often caused by accidental double-taps or quick start/stop).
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

  /**
   * Hard-delete a street session by id (build .118, checklist
   * item 132). The street-start void on a no-waypoints 3999 day:
   * the carrier tapped Out to Street too soon, and the start has
   * to come off COMPLETELY — Cancel Route's end-and-leave would
   * bank the segment's minutes into the day through
   * getTotalStreetTimeToday, so a mistaken start would quietly
   * donate its minutes to the real start later. Delete, never
   * close (the pmOfficeService.deleteSession precedent, item
   * 97): a gone row is gone for every reader.
   *
   * Verified, fail loud (the .74 lesson): after the delete the
   * row is read back, and a row still standing is an error the
   * caller shows the carrier. A row already gone (deleted on a
   * second device) reads back absent and is a success.
   */
  async deleteSession(sessionId) {
    const { error } = await supabase
      .from('operation_codes')
      .delete()
      .eq('id', sessionId);

    if (error) throw error;

    const stillThere = await this.getSessionById(sessionId);
    if (stillThere) {
      throw new Error('The street session is still on the server');
    }
  },

  /**
   * Un-end a street session (build .118, checklist item 132):
   * the return mistake door on a no-waypoints 3999 day. The
   * carrier tapped Back from Route too soon, which ended the
   * 721 and started a 744; voiding the tap clears the end off
   * the SAME row, so the same street clock resumes from its
   * original start_time with its elapsed intact — explicitly
   * NOT a fresh session and NOT a restart from zero (Dana
   * confirmed the behavior: "as if the tap never happened").
   * The caller deletes the just-started 744 first.
   *
   * Verified, fail loud: the row is read back and must stand
   * open (no end_time) or the caller hears about it.
   */
  async resumeSession(sessionId) {
    const { data, error } = await supabase
      .from('operation_codes')
      .update({
        end_time: null,
        duration_minutes: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', sessionId)
      .select()
      .single();

    if (error) throw error;
    if (data?.end_time) {
      throw new Error('The street session is still ended on the server');
    }
    return data;
  },
  
  async getActiveSession() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;
    
    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;
    
    const { data, error } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '721')
      .eq('date', today)
      .like('session_id', sessionPattern)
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
  
  async getTodaySession() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;

    const { data, error } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '721')
      .eq('date', today)
      .like('session_id', sessionPattern)
      .order('start_time', { ascending: false })
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  /**
   * The FIRST 721 session started today on this route (earliest
   * start_time), or null. The Back to Office flow needs it: the
   * morning 722 runs from route start to this moment, no matter how
   * many street segments the day ends up with.
   */
  async getFirstSessionToday(routeId = null) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;

    let query = supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '721')
      .eq('date', today)
      .like('session_id', sessionPattern);
    if (routeId) query = query.or(`route_id.eq.${routeId},route_id.is.null`);

    const { data, error } = await query
      .order('start_time', { ascending: true })
      .limit(1)
      .maybeSingle();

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
  
  formatDuration(seconds) {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
      return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
};
