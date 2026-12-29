import { supabase } from '../lib/supabase';

/**
 * Timer void row delete (build .82; checklist item 78, team review
 * team-review-timer-void-2026-12-29.md).
 *
 * The server half of voiding a timer started by mistake: delete
 * exactly ONE operation_codes row, the one the ended timer wrote,
 * found by route + date + code + start_time. The inserts generate
 * session_id at write time and never store it in breakStore, so
 * start_time (written from the same startTime value the break
 * event carries) is the row's identity; two timers of the same
 * code started in the same second is not a real case.
 *
 * Hard delete, deliberately: every reader of operation_codes
 * re-reads the table fresh with a fixed column list that never
 * selects metadata, so a tombstone flag would be invisible to the
 * segment-learning carve-out query and one missed reader would
 * resurrect the timer in learning. A gone row is gone for every
 * consumer. The mechanic is the one whole-day delete already
 * proved from the client (recoveredDayService): delete, then
 * verify the removed count.
 *
 * Never silent (the .74 lesson): a failure logs at error level
 * and returns ok:false so the caller can keep the local unwind,
 * tell the carrier plainly, and queue the delete for a retry.
 */
export async function deleteTimerOpCodeRow({ routeId, code, date, startTime }) {
  if (!routeId || !code || !date || !Number.isFinite(Number(startTime))) {
    console.error('[timerVoid] row delete skipped, incomplete key:', { routeId, code, date, startTime });
    return { ok: false, removed: 0, error: 'incomplete row key' };
  }
  try {
    const { data, error } = await supabase
      .from('operation_codes')
      .delete()
      .eq('route_id', routeId)
      .eq('date', date)
      .eq('code', code)
      .eq('start_time', new Date(Number(startTime)).toISOString())
      .select('id');
    if (error) {
      console.error(`[timerVoid] operation_code delete failed (${code}):`, error.message || error);
      return { ok: false, removed: 0, error: error.message || String(error) };
    }
    const removed = Array.isArray(data) ? data.length : 0;
    if (removed !== 1) {
      console.error(`[timerVoid] operation_code delete removed ${removed} rows, expected 1 (${code} ${date} ${new Date(Number(startTime)).toISOString()})`);
      return { ok: false, removed, error: `removed ${removed} rows, expected 1` };
    }
    return { ok: true, removed, error: null };
  } catch (e) {
    console.error('[timerVoid] Failed to delete operation_code row:', e?.message || e);
    return { ok: false, removed: 0, error: e?.message || String(e) };
  }
}
