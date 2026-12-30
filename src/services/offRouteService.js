import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { OFF_ROUTE_CODES } from '../utils/offRoute';
import { pmOfficeService } from './pmOfficeService';

export const offRouteService = {
  /**
   * Start an off-route activity (732 Collections or 736 Relay Assistance)
   * This will:
   * 1. Pause the active 721 street timer (end current segment)
   * 2. Start the off-route timer (732 or 736)
   * 
   * @param {string} activityType - 'collections' (732) or 'relay' (736)
   * @param {number} expectedDurationMinutes - Expected duration in minutes
   * @param {string} routeId - Route ID for reference
   * @param {Object} metadata - Additional info (location for collections, helping_route for relay)
   * @param {Object} opts - { pausePmOffice }: pause the running 744
   *   PM office session instead of the 721 (build .86, checklist
   *   item 82). The street session is already over in that flow —
   *   the carrier came in, started 744, and got sent back out — so
   *   the 744 is the timer that waits, and paused_pm_office on the
   *   row is what resumes it when the off-route work ends.
   * @returns {Object} { pausedStreetSession, pausedPmOfficeSession, offRouteSession }
   */
  async startOffRouteActivity(activityType, expectedDurationMinutes, routeId, metadata = {}, opts = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');

    const user = session.user;
    const today = getLocalDateString();
    const sessionId = `rw_${Date.now()}_${user.email?.split('@')[0] || user.id}`;

    // Step 1: Pause whichever timer this trip out interrupts —
    // the 721 mid-route (the original path, unchanged), or the
    // running 744 when the carrier was sent back out from PM
    // office time.
    let pausedStreetSession = null;
    let pausedPmOfficeSession = null;
    if (opts.pausePmOffice) {
      pausedPmOfficeSession = await this._pausePmOfficeTimer();
      if (!pausedPmOfficeSession) {
        console.warn('No running PM office timer to pause - starting off-route anyway');
      }
    } else {
      pausedStreetSession = await this._pauseStreetTimer();

      if (!pausedStreetSession) {
        console.warn('No active street timer to pause - starting off-route anyway');
      } else {
      }
    }

    // Step 2: Start off-route timer (732 or 736)
    const code = activityType === 'collections' ? '732' : '736';
    const codeName = activityType === 'collections' ? 'Collections' : 'Relay Assistance';

    const { data: offRouteSession, error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: sessionId,
        date: today,
        code: code,
        code_name: codeName,
        start_time: new Date().toISOString(),
        route_id: routeId,
        expected_duration_minutes: expectedDurationMinutes,
        // paused_street: only resume 721 at the end if we paused one.
        // Going back out AFTER the route must not invent a new 721
        // segment that then counts as street time (Dana, Dec 18 2026).
        // paused_pm_office: same rule for the 744 — only resume it
        // at the end if this start paused it (build .86).
        metadata: {
          ...metadata, // location / helping_route
          paused_street: !!pausedStreetSession,
          ...(opts.pausePmOffice ? { paused_pm_office: !!pausedPmOfficeSession } : {}),
        },
      })
      .select()
      .single();

    if (error) throw error;


    return {
      pausedStreetSession,
      pausedPmOfficeSession,
      offRouteSession
    };
  },
  
  /**
   * End the active off-route activity and resume the 721 street timer
   * 
   * @returns {Object} { endedOffRouteSession, resumedStreetSession }
   */
  async endOffRouteActivity(opts = {}) {
    // Old callers pass a session id / null here; only an object counts.
    const options = (opts && typeof opts === 'object') ? opts : {};
    const resumeStreet = options.resumeStreet !== false;
    // Build .110 (checklist items 115 and 114): the end can carry
    // an explicit recorded duration (the modal's "forgot to end"
    // correction records the EXPECTED minutes it shows the
    // carrier, the way endBreak accepts overrideMinutes), and an
    // auto-end flag (the 3x auto-end and the End Tour backstop
    // stamp the row so the End of Day Report can flag it).
    const overrideDurationMinutes = options.overrideDurationMinutes != null
      ? Math.max(0, Math.round(Number(options.overrideDurationMinutes) || 0))
      : null;
    const autoEnded = options.autoEnded || null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');

    // Step 1: End active off-route timer (732 or 736)
    const endedOffRouteSession = await this._endActiveOffRouteTimer({
      overrideDurationMinutes,
      autoEnded,
    });
    
    if (!endedOffRouteSession) {
      throw new Error('No active off-route timer found');
    }
    
    
    // Step 2: Resume 721 ONLY if starting this segment paused one
    // (and the caller wants it; route completion does not). Legacy
    // rows have no flag: a 721 that ended right when this started
    // was the paused one.
    let shouldResume = resumeStreet && !!endedOffRouteSession.metadata?.paused_street;
    if (resumeStreet && endedOffRouteSession.metadata?.paused_street === undefined) {
      const startedMs = new Date(endedOffRouteSession.start_time).getTime();
      const { data: streetRows } = await supabase
        .from('operation_codes').select('end_time')
        .eq('code', '721').eq('date', endedOffRouteSession.date)
        .eq('route_id', endedOffRouteSession.route_id)
        .not('end_time', 'is', null);
      shouldResume = (streetRows || []).some((r) => Math.abs(new Date(r.end_time).getTime() - startedMs) <= 120000);
    }
    const resumedStreetSession = shouldResume
      ? await this._resumeStreetTimer(endedOffRouteSession.route_id) : null;

    // Step 3: Resume the 744 if starting this segment paused one
    // (build .86). Metadata-driven, so every end path resumes it —
    // the modal's End, the off-route card's End Now, and End Tour's
    // auto-end (which then ends the resumed session itself, its
    // banked minutes computed net of this pause either way).
    let resumedPmOfficeSession = null;
    if (endedOffRouteSession.metadata?.paused_pm_office) {
      resumedPmOfficeSession = await this._resumePmOfficeTimer();
    }

    return {
      endedOffRouteSession,
      resumedStreetSession,
      resumedPmOfficeSession
    };
  },

  /**
   * Void the active off-route activity (build .110, checklist
   * item 119): a start tapped by mistake is taken back on the
   * spot. The open 732/736 row is DELETED, never ended, so
   * nothing about it records; whichever timer the start paused
   * (721 or 744) resumes exactly as an end would resume it.
   * Mirrors breakStore.cancelLunch, which discards a running
   * lunch the same way. Returns null when nothing is running.
   */
  async voidOffRouteActivity() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');

    const active = await this.getActiveOffRouteSession();
    if (!active) return null;

    const { error } = await supabase
      .from('operation_codes')
      .delete()
      .eq('id', active.id);

    if (error) throw error;

    let resumedStreetSession = null;
    if (active.metadata?.paused_street) {
      resumedStreetSession = await this._resumeStreetTimer(active.route_id);
    }

    let resumedPmOfficeSession = null;
    if (active.metadata?.paused_pm_office) {
      resumedPmOfficeSession = await this._resumePmOfficeTimer();
    }

    return {
      voidedOffRouteSession: active,
      resumedStreetSession,
      resumedPmOfficeSession
    };
  },

  /**
   * Rewrite a recorded off-route session's duration (build .110,
   * checklist item 114): the End of Day Report's fix for a
   * session the app auto-ended. The end time moves with the
   * duration (end = start + minutes), so the row's span and its
   * duration_minutes agree, the same shape the item 115 override
   * writes at end time.
   */
  async updateOffRouteDuration(sessionId, minutes) {
    const safeMinutes = Math.max(0, Math.round(Number(minutes) || 0));

    const { data: row, error: readError } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (readError) throw readError;
    if (!row) throw new Error('That off-route record is no longer there.');

    const endedAt = new Date(new Date(row.start_time).getTime() + safeMinutes * 60000);

    const { data, error } = await supabase
      .from('operation_codes')
      .update({
        end_time: endedAt.toISOString(),
        duration_minutes: safeMinutes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', sessionId)
      .select()
      .single();

    if (error) throw error;
    return data;
  },
  
  /**
   * Get the currently active off-route session (732 or 736)
   */
  async getActiveOffRouteSession() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;
    
    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;
    
    const { data, error } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('date', today)
      .like('session_id', sessionPattern)
      .in('code', ['732', '736'])
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .maybeSingle();
    
    if (error) throw error;
    return data;
  },
  
  /**
   * Calculate current duration of active off-route session
   */
  calculateCurrentDuration(session) {
    if (!session) return 0;
    
    const now = new Date();
    const startedAt = new Date(session.start_time);
    const elapsed = Math.floor((now - startedAt) / 1000);
    
    return Math.max(0, elapsed);
  },
  
  /**
   * PRIVATE: Pause active 721 street timer by ending current segment
   */
  async _pauseStreetTimer() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;
    
    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;
    
    // Find active 721 session
    const { data: activeStreetSession } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('code', '721')
      .eq('date', today)
      .like('session_id', sessionPattern)
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .maybeSingle();
    
    if (!activeStreetSession) return null;
    
    // End this segment
    const endedAt = new Date();
    const startedAt = new Date(activeStreetSession.start_time);
    const durationMinutes = Math.round((endedAt - startedAt) / 1000 / 60);
    
    const { data: pausedSession, error } = await supabase
      .from('operation_codes')
      .update({
        end_time: endedAt.toISOString(),
        duration_minutes: durationMinutes,
        code_name: `${activeStreetSession.code_name} (paused for off-route work)`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', activeStreetSession.id)
      .select()
      .single();
    
    if (error) throw error;
    return pausedSession;
  },
  
  /**
   * PRIVATE: Pause the running 744 PM office session (build .86).
   * pmOfficeService.pauseSession banks the pause on the session
   * itself (paused_at / total_paused_seconds), so its duration
   * never counts the off-route minutes.
   */
  async _pausePmOfficeTimer() {
    const active = await pmOfficeService.getActiveSession();
    if (!active || active.is_paused) return null;
    return pmOfficeService.pauseSession(active.id);
  },

  /**
   * PRIVATE: Resume a 744 PM office session this service paused
   * (build .86). No-op when it is already running (the carrier
   * resumed it by hand) or gone.
   */
  async _resumePmOfficeTimer() {
    const active = await pmOfficeService.getActiveSession();
    if (!active || !active.is_paused) return null;
    return pmOfficeService.resumeSession(active.id);
  },

  /**
   * PRIVATE: Resume 721 street timer by starting new segment
   */
  async _resumeStreetTimer(routeId) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('Not authenticated');
    
    const user = session.user;
    const today = getLocalDateString();
    const sessionId = `rw_${Date.now()}_${user.email?.split('@')[0] || user.id}`;
    
    const { data: newStreetSession, error } = await supabase
      .from('operation_codes')
      .insert({
        session_id: sessionId,
        date: today,
        code: '721',
        code_name: 'Street Time (resumed after off-route work)',
        start_time: new Date().toISOString(),
        route_id: routeId,
      })
      .select()
      .single();
    
    if (error) throw error;
    return newStreetSession;
  },
  
  /**
   * PRIVATE: End active off-route timer (732 or 736)
   *
   * opts.overrideDurationMinutes (build .110, item 115): record
   * exactly this many minutes, with the end time at start +
   * minutes, instead of the actual elapsed span. opts.autoEnded
   * (build .110, item 114): stamp the row's metadata
   * (auto_ended + auto_end_reason) so the End of Day Report can
   * flag a session the app ended on its own.
   */
  async _endActiveOffRouteTimer(opts = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;

    // Find active off-route session
    const { data: activeOffRouteSession } = await supabase
      .from('operation_codes')
      .select('*')
      .eq('date', today)
      .like('session_id', sessionPattern)
      .in('code', ['732', '736'])
      .is('end_time', null)
      .order('start_time', { ascending: false })
      .maybeSingle();

    if (!activeOffRouteSession) return null;

    // End this session
    const startedAt = new Date(activeOffRouteSession.start_time);
    let endedAt;
    let durationMinutes;
    if (opts.overrideDurationMinutes != null) {
      durationMinutes = opts.overrideDurationMinutes;
      endedAt = new Date(startedAt.getTime() + durationMinutes * 60000);
    } else {
      endedAt = new Date();
      durationMinutes = Math.round((endedAt - startedAt) / 1000 / 60);
    }

    const update = {
      end_time: endedAt.toISOString(),
      duration_minutes: durationMinutes,
      updated_at: new Date().toISOString(),
    };
    if (opts.autoEnded) {
      update.metadata = {
        ...(activeOffRouteSession.metadata || {}),
        auto_ended: true,
        auto_end_reason: opts.autoEnded,
      };
    }

    const { data: endedSession, error } = await supabase
      .from('operation_codes')
      .update(update)
      .eq('id', activeOffRouteSession.id)
      .select()
      .single();

    if (error) throw error;
    return endedSession;
  },
  
  /**
   * Get all 721 segments for today and calculate total street time
   * (Excludes time spent on 732/736)
   */
  async getTotalStreetTimeToday(routeId = null) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return 0;
    
    const user = session.user;
    const today = getLocalDateString();
    const sessionPattern = `rw_%_${user.email?.split('@')[0] || user.id}`;
    
    let query = supabase
      .from('operation_codes')
      .select('duration_minutes, start_time, end_time')
      .eq('code', '721')
      .eq('date', today)
      .like('session_id', sessionPattern);
    // This route only: another route's 721 today is not this street time.
    if (routeId) query = query.or(`route_id.eq.${routeId},route_id.is.null`);
    const { data: streetSegments } = await query.order('start_time', { ascending: true });
    
    if (!streetSegments || streetSegments.length === 0) return 0;
    
    // Sum completed segments
    let totalMinutes = 0;
    let hasActiveSegment = false;
    
    for (const segment of streetSegments) {
      if (segment.end_time) {
        // Completed segment
        totalMinutes += segment.duration_minutes || 0;
      } else {
        // Active segment - calculate current duration
        hasActiveSegment = true;
        const now = new Date();
        const startedAt = new Date(segment.start_time);
        const currentDuration = Math.round((now - startedAt) / 1000 / 60);
        totalMinutes += currentDuration;
      }
    }
    
    return totalMinutes;
  },
  
  /** Recorded 732/736 rows for a route, best-effort ([] on failure,
   *  so accuracy just reads the old way instead of breaking). */
  async fetchOffRouteRows(routeId, { dates = null, daysBack = 180 } = {}) {
    if (!routeId) return [];
    try {
      let q = supabase.from('operation_codes')
        .select('id, date, code, start_time, end_time, duration_minutes, metadata')
        .eq('route_id', routeId).in('code', OFF_ROUTE_CODES);
      if (dates?.length) q = q.in('date', dates);
      else {
        const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - daysBack);
        q = q.gte('date', cutoff.toISOString().slice(0, 10));
      }
      const { data, error } = await q.order('start_time', { ascending: true });
      return error ? [] : (data || []);
    } catch { return []; }
  },

  /**
   * Format seconds as time display
   */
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
