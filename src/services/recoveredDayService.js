import { supabase } from '../lib/supabase';
import { getLocalDateString } from '../utils/time';
import { deriveOfficeTimeMinutes } from '../utils/deriveOfficeTime';
import { carveOfficeMinutes } from '../utils/casing';
import { carveCountingMinutes } from '../utils/countMark';
import {
  groupOrphanDays,
  groupUnsavedStreetDays,
  hasCompletionSave,
  pickEndEvidence,
  isReturnToOfficeWaypoint,
  withRecoveredStamp,
  withSalvagedStamp,
  isSalvagedDay,
  salvageWorthKeeping,
  RECOVERED_EXCLUSION_REASON,
} from '../utils/recoveredDay';
import { getOperationCodeRowsForDate } from './streetTimeHistoryService';
import { getWaypointsForRoute, deleteAllWaypoints } from './waypointsService';
import { pmOfficeService } from './pmOfficeService';
import { saveRouteHistory, getTodayRouteHistory, deleteRouteHistory } from './routeHistoryService';
import { setExcludeFromAverages } from './dataQualityService';

/**
 * Recovered days: closing a day whose End Tour was forgotten
 * (team proposal, Dec 27, 2026; the pure rules live in
 * utils/recoveredDay.js).
 *
 * Detection is one extra lookup beside the ones the Office screen
 * already runs: any open 721 row dated before today, on any of the
 * carrier's routes. The close path is the carrier's, never a
 * sweep's: it closes the open 721 at the time the carrier
 * confirmed (end_time and duration computed exactly the way
 * streetTimeService.endSession computes them), runs the day
 * through the normal End of Day save (saveRouteHistory, the same
 * call End Tour makes), stamps the day recovered in its
 * daily_log, and sets exclude_from_averages with the reason
 * "recovered". Pay counts the day in full; averages, learning,
 * and the accuracy report never see it.
 *
 * The second branch (2026.12.85, checklist item 81) reads the
 * same table once more: CLOSED 721 rows dated before today whose
 * route_history row holds no completion save. Starting 744 ends
 * the 721, so the carrier who came back, ran PM office time, and
 * never saved left no open row for the first branch to find; her
 * day is still unfinished, and it gets the same card, close,
 * salvage, and delete paths, with the PM office end as its
 * leading evidence. Read-side only: no table or column changes.
 */

function sessionPatternFor(user) {
  return `rw_%_${user.email?.split('@')[0] || user.id}`;
}

async function requireUser() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user || null;
}

/**
 * True when a day is still unfinished, the test the salvage and
 * delete guards run before touching anything: an open 721
 * segment (the first branch's shape), or a closed street day
 * with no completion save (the second branch's). A day resolved
 * since the card loaded, by either shape's standard, is left
 * alone.
 */
function dayStillUnfinished(rows, existing) {
  const list = rows || [];
  if (list.some((r) => r.code === '721' && !r.end_time)) return true;
  if (hasCompletionSave(existing)) return false;
  return list.some((r) => r.code === '721' && r.end_time);
}

/**
 * Every orphaned street day for this carrier, oldest first:
 * [{ routeId, date, openSegments, streetStartMs, firstStreetStartMs }]
 * from the open-721 branch, and the same shape with
 * { closedSegments, unsaved: true } from the closed-but-unsaved
 * branch. Today's sessions are not orphans and never appear here.
 */
export async function findOrphanedStreetDays() {
  const user = await requireUser();
  if (!user) return [];
  const today = getLocalDateString();
  const pattern = sessionPatternFor(user);

  const { data, error } = await supabase
    .from('operation_codes')
    .select('*')
    .eq('code', '721')
    .is('end_time', null)
    .like('session_id', pattern)
    .lt('date', today)
    .order('date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) throw error;
  const openOrphans = groupOrphanDays(data || [], today);
  const openKeys = new Set(openOrphans.map((o) => `${o.routeId}|${o.date}`));

  // Second branch: closed 721 rows whose day was never saved.
  // The candidate set is every past street day, so the saved
  // test does the real work: one route_history read over the
  // candidate routes, and a key set of the days a completion
  // save (or a salvage) already resolved.
  const { data: closedData, error: closedError } = await supabase
    .from('operation_codes')
    .select('*')
    .eq('code', '721')
    .not('end_time', 'is', null)
    .like('session_id', pattern)
    .lt('date', today)
    .order('date', { ascending: true })
    .order('start_time', { ascending: true });

  if (closedError) throw closedError;
  const closedRows = (closedData || []).filter(
    (r) => r.route_id && r.date && !openKeys.has(`${r.route_id}|${r.date}`)
  );

  let unsavedOrphans = [];
  if (closedRows.length) {
    const routeIds = [...new Set(closedRows.map((r) => r.route_id))];
    const { data: historyRows, error: historyError } = await supabase
      .from('route_history')
      .select('route_id, date, actual_clock_out, daily_log')
      .in('route_id', routeIds)
      .lt('date', today);
    if (historyError) throw historyError;
    const savedKeys = new Set(
      (historyRows || [])
        .filter((h) => hasCompletionSave(h))
        .map((h) => `${h.route_id}|${h.date}`)
    );
    unsavedOrphans = groupUnsavedStreetDays(closedRows, {
      todayKey: today,
      openKeys,
      savedKeys,
    });
  }

  return [...openOrphans, ...unsavedOrphans].sort(
    (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.streetStartMs - b.streetStartMs)
  );
}

async function getRouteConfig(routeId) {
  const { data } = await supabase
    .from('routes')
    .select('start_time, tour_length, lunch_duration')
    .eq('id', routeId)
    .maybeSingle();
  return {
    startTime: data?.start_time || '07:30',
    tourLength: Number(data?.tour_length) || 8.5,
    lunchDuration: Number(data?.lunch_duration) || 30,
  };
}

async function getPmSessionsForDate(date) {
  const start = new Date(`${date}T00:00:00`);
  if (isNaN(start.getTime())) return [];
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
  try {
    return await pmOfficeService.getSessionsForDateRange(start, end);
  } catch {
    return [];
  }
}

/** The day's raw material, read once and shared by evidence,
 *  preview, and close so all three see the same day. */
async function loadOrphanDay(orphan) {
  const [rows, waypoints, pmSessions, existing, route] = await Promise.all([
    getOperationCodeRowsForDate(orphan.routeId, orphan.date),
    getWaypointsForRoute(orphan.routeId, orphan.date).catch(() => []),
    getPmSessionsForDate(orphan.date),
    getTodayRouteHistory(orphan.routeId, orphan.date).catch(() => null),
    getRouteConfig(orphan.routeId),
  ]);
  return { rows: rows || [], waypoints: waypoints || [], pmSessions: pmSessions || [], existing, route };
}

/**
 * The best evidence of when the orphaned day really ended, per
 * the ranking in utils/recoveredDay.js. Returns
 * { kind, timeMs, isFloor } or null when the day left no sign.
 */
export async function getOrphanEvidence(orphan) {
  const { rows, waypoints, pmSessions } = await loadOrphanDay(orphan);

  const pmOfficeStarts = pmSessions.map((s) => new Date(s.started_at).getTime());
  const pmOfficeEnds = pmSessions
    .filter((s) => s.ended_at)
    .map((s) => new Date(s.ended_at).getTime());
  const officeRestarts = rows
    .filter((r) => r.code === '722' && r.start_time)
    .map((r) => new Date(r.start_time).getTime());

  const completed = (waypoints || []).filter((w) => w?.status === 'completed' && w?.delivery_time);
  const returnTaps = completed
    .filter((w) => isReturnToOfficeWaypoint(w))
    .map((w) => new Date(w.delivery_time).getTime());
  const deliveries = completed.map((w) => new Date(w.delivery_time).getTime());

  // The end of the day's last closed timer row: street rows are
  // the thing being closed, and break/lunch ends are mid-day
  // events the proposal counts as corroboration only, so both
  // stay out of this candidate.
  const closedEnds = rows
    .filter((r) => r.end_time && r.code !== '721' && !String(r.code || '').startsWith('BRK_'))
    .map((r) => new Date(r.end_time).getTime());

  return pickEndEvidence({
    streetStartMs: orphan.streetStartMs,
    pmOfficeEnds,
    pmOfficeStarts,
    officeRestarts,
    returnTapMs: returnTaps.length ? Math.max(...returnTaps) : null,
    lastClosedRowEndMs: closedEnds.length ? Math.max(...closedEnds) : null,
    lastDeliveryMs: deliveries.length ? Math.max(...deliveries) : null,
  });
}

/**
 * The totals the day will save with, figured without writing
 * anything: the card runs the End of Day sanity warnings against
 * these before the carrier confirms, the same warnings End Tour
 * shows. An open 721 segment counts at the proposed end time,
 * with endSession's duration math (rounded, never under a
 * minute once closed).
 */
function computeDayTotals({ rows, pmSessions, existing, route }, endMs) {
  let streetMinutes = 0;
  let officeMinutes = 0;
  let first721StartMs = null;

  for (const row of rows || []) {
    const startMs = row.start_time ? new Date(row.start_time).getTime() : null;
    if (row.code === '721') {
      if (startMs != null && (first721StartMs == null || startMs < first721StartMs)) {
        first721StartMs = startMs;
      }
      if (row.end_time) {
        streetMinutes += Number(row.duration_minutes) || 0;
      } else if (startMs != null && endMs != null) {
        streetMinutes += Math.max(1, Math.round((endMs - startMs) / 60000));
      }
    } else if (row.code === '722') {
      officeMinutes += Number(row.duration_minutes) || 0;
    }
  }

  // No 722 timer rows: derive the morning office the way History
  // does, from the route start to the first 721 start. Casing
  // another route (build .111) comes out of the derivation the
  // same way: those minutes were never this route's office time.
  if (officeMinutes <= 0 && first721StartMs != null) {
    const derived = deriveOfficeTimeMinutes(route.startTime, new Date(first721StartMs).toISOString());
    if (derived > 0) {
      const [sh, sm] = String(route.startTime || '07:30').split(':').map(Number);
      const spanStart = new Date(first721StartMs);
      spanStart.setHours(Number.isFinite(sh) ? sh : 7, Number.isFinite(sm) ? sm : 30, 0, 0);
      // Counting carve (build .117, item 134): a recovered
      // 1838-C day's derived morning also comes back net of its
      // Line 23 minutes, off the stamp on the day's existing
      // record, so the recovered save stores casing-only office
      // time like an End Tour save does.
      officeMinutes = carveCountingMinutes(
        carveOfficeMinutes(derived, rows, spanStart.getTime(), first721StartMs, endMs ?? undefined),
        existing);
    }
  }

  const endedPmSeconds = (pmSessions || [])
    .filter((s) => s.ended_at)
    .reduce((sum, s) => sum + (Number(s.duration_seconds) || 0), 0);
  const pmOfficeMinutes = endedPmSeconds > 0
    ? Math.round(endedPmSeconds / 60)
    : Math.round(Number(existing?.pmOfficeTime) || 0);

  return {
    officeMinutes: Math.round(officeMinutes),
    streetMinutes: Math.round(streetMinutes),
    pmOfficeMinutes,
    totalMinutes: Math.round(officeMinutes) + Math.round(streetMinutes) + pmOfficeMinutes,
    first721StartMs,
  };
}

export async function previewOrphanClose(orphan, endMs) {
  const day = await loadOrphanDay(orphan);
  return computeDayTotals(day, endMs);
}

const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-US', {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Close the orphaned day at the carrier-confirmed time. Steps,
 * in order: close the open 721 row(s) at that time, run the day
 * through the normal End of Day save, stamp it recovered, and
 * exclude it from averages with the reason "recovered". The 721
 * closes first on purpose: if the save then fails, the day still
 * shows its real totals in History from the timer rows, and no
 * orphan is left to close twice.
 */
export async function closeOrphanedDay({ orphan, endMs, evidence }) {
  if (!orphan?.routeId || !orphan?.date) throw new Error('Missing orphaned day');
  if (!Number.isFinite(endMs)) throw new Error('Missing finish time');

  const day = await loadOrphanDay(orphan);
  const { rows, waypoints, existing, route } = day;
  const endISO = new Date(endMs).toISOString();

  // 1) Close every open 721 segment for the day at the confirmed
  // time, duration figured exactly as endSession figures it.
  for (const row of rows) {
    if (row.code !== '721' || row.end_time) continue;
    const startedAt = new Date(row.start_time);
    const durationMinutes = Math.max(1, Math.round((endMs - startedAt.getTime()) / 60000));
    const { error } = await supabase
      .from('operation_codes')
      .update({
        end_time: endISO,
        duration_minutes: durationMinutes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id);
    if (error) throw error;
  }

  // 2) Totals, from the same computation the preview showed.
  const totals = computeDayTotals(day, endMs);
  const tourLengthMinutes = route.tourLength * 60;

  // 3) The recovered stamp rides the day's daily_log into the
  // save, merged over whatever the day already recorded (the
  // morning snapshot, day marks, boxholder footage).
  const dailyLog = withRecoveredStamp(existing?.dailyLog || null, {
    evidence: evidence?.kind || 'none',
    evidenceTimeMs: evidence?.timeMs ?? null,
    confirmedEndMs: endMs,
    confirmedAtMs: Date.now(),
  });

  // The morning's own prediction, when the day captured one, so
  // the record keeps its predicted times beside the actuals. The
  // day is excluded from averages, so the accuracy report never
  // grades these against the rebuilt finish.
  const snap = dailyLog?.morningPrediction && dailyLog.morningPrediction.date === orphan.date
    ? dailyLog.morningPrediction
    : null;

  const historyData = {
    date: orphan.date,
    dps: existing?.dps || 0,
    flats: existing?.flats || 0,
    letters: existing?.letters || 0,
    parcels: existing?.parcels || 0,
    sprs: existing?.sprs || 0,
    curtailed: existing?.curtailed || 0,
    curtailedLetters: existing?.curtailedLetters || 0,
    curtailedFlats: existing?.curtailedFlats || 0,
    safetyTalk: existing?.safetyTalk || 0,
    officeTime: totals.officeMinutes,
    streetTime: totals.streetMinutes,
    pmOfficeTime: totals.pmOfficeMinutes,
    overtime: Math.max(0, totals.totalMinutes - tourLengthMinutes),
    actualLeaveTime: totals.first721StartMs != null ? hhmm(totals.first721StartMs) : null,
    actualClockOut: hhmm(endMs),
    streetTimerStartTime: totals.first721StartMs != null ? new Date(totals.first721StartMs).toISOString() : null,
    predictedOfficeTime: snap?.officeMinutes ?? 0,
    predictedClockOut: snap?.clockOut ?? null,
    predictedReturnTime: snap?.pointClockOut ?? snap?.clockOut ?? null,
    auxiliaryAssistance: existing?.auxiliaryAssistance || false,
    assistanceMinutes: existing?.assistanceMinutes ?? null,
    mailNotDelivered: existing?.mailNotDelivered || false,
    notes: existing?.notes ?? null,
    hasBoxholder: existing?.hasBoxholder || false,
    boxholderCount: existing?.boxholderCount ?? null,
    casedBoxholder: existing?.casedBoxholder || false,
    casedBoxholderType: existing?.casedBoxholderType || null,
    casedBoxholderCount: existing?.casedBoxholderCount ?? null,
    dayFlags: existing?.dayFlags || [],
    dailyLog,
  };

  const waypointsForSave = (waypoints || []).map((w) => ({
    id: w.id,
    name: w.address,
    order: w.sequence_number,
    status: w.status,
    completedAt: w.delivery_time,
  }));

  const saved = await saveRouteHistory(orphan.routeId, historyData, waypointsForSave);

  // 4) Out of averages and learning, with the reason History
  // already renders. Pay is untouched by this flag: History sums
  // the day's codes either way, and the paid-hours computation
  // counts a recovered day's worked minutes under the same
  // rescue that counts a marked short day's (utils/routeStats).
  await setExcludeFromAverages({
    routeId: orphan.routeId,
    date: orphan.date,
    exclude: true,
    reason: RECOVERED_EXCLUSION_REASON,
  });

  return saved;
}

/**
 * What salvage would keep from an orphaned day, figured without
 * writing anything: the finished office minutes (closed 722
 * rows, or derived from the route start to the first 721 start,
 * the same computation the close preview runs, with no finish
 * time so the open street contributes nothing), the ended PM
 * minutes, the completed stop count, whether any volumes were
 * recorded, and the worth-keeping verdict the card gates on.
 */
export async function getOrphanSalvagePreview(orphan) {
  const day = await loadOrphanDay(orphan);
  const totals = computeDayTotals(day, null);
  const completedStops = (day.waypoints || [])
    .filter((w) => w?.status === 'completed' && w?.delivery_time).length;
  const e = day.existing;
  const hasVolumes = !!e && ['dps', 'flats', 'letters', 'parcels', 'sprs']
    .some((k) => (Number(e[k]) || 0) > 0);
  return {
    officeMinutes: totals.officeMinutes,
    pmOfficeMinutes: totals.pmOfficeMinutes,
    completedStops,
    hasVolumes,
    worthKeeping: salvageWorthKeeping({
      officeMinutes: totals.officeMinutes,
      hasVolumes,
      completedStops,
    }),
  };
}

/**
 * Salvage an orphaned day (team proposal
 * orphan-delete-salvage-proposal-2026-12-27.md; Dana approved
 * Dec 27, 2026): the primary "I don't know when I finished"
 * resolution. The unknown on the day is one number, when street
 * time ended, so salvage keeps the finished facts (the morning
 * office time, the autosaved volumes, the completed stops),
 * drops the street time and the day's OPEN timer rows, and
 * stamps the day salvaged in its daily_log.
 *
 * The day is deliberately NOT excluded from averages: the
 * office pair selector and the waypoint segment sampler key
 * off that flag, and the salvaged day exists to feed them.
 * Street consumers reject the day on their own (no street
 * time, no clock-out), and the paid path counts the finished
 * parts under its salvaged branch (utils/routeStats.js).
 *
 * Order is deliberate, as with the delete: the save and the
 * street-time clearing land BEFORE the open timer rows are
 * removed, because detection keys on the open 721. A failure
 * anywhere leaves the day an orphan the card offers again,
 * never a half-saved day out of the card's reach. Guards: the
 * day must still be orphaned, and it must hold something worth
 * keeping (the same test the card gates on).
 */
export async function salvageOrphanedDay(orphan) {
  if (!orphan?.routeId || !orphan?.date) throw new Error('Missing orphaned day');
  const { routeId, date } = orphan;

  const day = await loadOrphanDay(orphan);
  const { rows, waypoints, existing, route } = day;

  const stillOrphaned = dayStillUnfinished(rows, existing);
  if (!stillOrphaned) {
    throw new Error('This day is no longer open, so there is nothing to save.');
  }

  // Finished parts only: no finish time, so the open street
  // contributes nothing to the totals read here.
  const totals = computeDayTotals(day, null);
  const completedStops = (waypoints || [])
    .filter((w) => w?.status === 'completed' && w?.delivery_time).length;
  const hasVolumes = !!existing && ['dps', 'flats', 'letters', 'parcels', 'sprs']
    .some((k) => (Number(existing[k]) || 0) > 0);
  if (!salvageWorthKeeping({
    officeMinutes: totals.officeMinutes,
    hasVolumes,
    completedStops,
  })) {
    throw new Error('There is nothing finished to keep from this day.');
  }

  const dailyLog = withSalvagedStamp(existing?.dailyLog || null, {
    salvagedAtMs: Date.now(),
    officeMinutes: totals.officeMinutes,
    pmOfficeMinutes: totals.pmOfficeMinutes,
    completedStops,
  });

  // The morning snapshot's office prediction, so the office
  // learning pair is complete (actual against predicted). A day
  // that captured no snapshot saves 0 here and its pair is
  // skipped by the selector's own plausibility rules; the day
  // still counts for pay and percent-to-standard inputs that do
  // not need the pair.
  const snap = dailyLog?.morningPrediction && dailyLog.morningPrediction.date === date
    ? dailyLog.morningPrediction
    : null;

  const tourLengthMinutes = route.tourLength * 60;
  const historyData = {
    date,
    dps: existing?.dps || 0,
    flats: existing?.flats || 0,
    letters: existing?.letters || 0,
    parcels: existing?.parcels || 0,
    sprs: existing?.sprs || 0,
    curtailed: existing?.curtailed || 0,
    curtailedLetters: existing?.curtailedLetters || 0,
    curtailedFlats: existing?.curtailedFlats || 0,
    safetyTalk: existing?.safetyTalk || 0,
    officeTime: totals.officeMinutes,
    streetTime: null,
    pmOfficeTime: totals.pmOfficeMinutes,
    overtime: Math.max(0, totals.officeMinutes + totals.pmOfficeMinutes - tourLengthMinutes),
    actualLeaveTime: totals.first721StartMs != null ? hhmm(totals.first721StartMs) : null,
    actualClockOut: null,
    streetTimerStartTime: totals.first721StartMs != null ? new Date(totals.first721StartMs).toISOString() : null,
    predictedOfficeTime: snap?.officeMinutes ?? 0,
    auxiliaryAssistance: existing?.auxiliaryAssistance || false,
    assistanceMinutes: existing?.assistanceMinutes ?? null,
    mailNotDelivered: existing?.mailNotDelivered || false,
    notes: existing?.notes ?? null,
    hasBoxholder: existing?.hasBoxholder || false,
    boxholderCount: existing?.boxholderCount ?? null,
    casedBoxholder: existing?.casedBoxholder || false,
    casedBoxholderType: existing?.casedBoxholderType || null,
    casedBoxholderCount: existing?.casedBoxholderCount ?? null,
    dayFlags: existing?.dayFlags || [],
    dailyLog,
  };

  const waypointsForSave = (waypoints || []).map((w) => ({
    id: w.id,
    name: w.address,
    order: w.sequence_number,
    status: w.status,
    completedAt: w.delivery_time,
  }));

  const saved = await saveRouteHistory(routeId, historyData, waypointsForSave);

  // saveRouteHistory stores street_time as a number (0 when the
  // caller passes none). A salvaged day's street time is not
  // zero, it is not recorded, and the distinction is the whole
  // point of the day, so clear the column back to empty and
  // read it back to prove it.
  const { error: clearError } = await supabase
    .from('route_history')
    .update({ street_time: null })
    .eq('route_id', routeId)
    .eq('date', date);
  if (clearError) throw clearError;
  const after = await getTodayRouteHistory(routeId, date).catch(() => null);
  if (!after || !isSalvagedDay(after) || after.streetTime != null) {
    throw new Error('The day saved, but its street time could not be cleared. It is still open above; try again.');
  }

  // Last, the open timer rows go: the open 721 segments and any
  // other dangling open row for the date (an unended mid-day
  // 722, an open break). Closed rows of every code stay; they
  // are finished facts. Detection keys on the open 721 for the
  // first branch, so once these are gone that branch never
  // offers the day again; for the second branch the salvaged
  // stamp on the saved row is what resolves the day.
  const { data: removed, error: removeError } = await supabase
    .from('operation_codes')
    .delete()
    .eq('route_id', routeId)
    .eq('date', date)
    .is('end_time', null)
    .select('id');
  if (removeError) throw removeError;
  const openCount = (rows || []).filter((r) => !r.end_time).length;
  if ((removed || []).length !== openCount) {
    throw new Error('The day saved, but some of its open timers could not be removed. It may be offered again; saving it again is safe.');
  }

  return saved;
}

/**
 * Delete an orphaned day outright (Dana's follow-up, Dec 27,
 * 2026, asked for after he used the close card live that
 * morning): the carrier who does not know when the day ended
 * cannot honestly close it, so the day goes away instead. This
 * exists ONLY for a never-completed orphaned day; completed
 * days and History entries have no delete anywhere near here.
 *
 * What is removed, all for the orphan's route and date:
 *  - the day's waypoint rows (waypoints), completions included;
 *  - the day's route_history row, which carries the day's
 *    volumes and its daily_log with them;
 *  - the day's operation_codes rows, every timer row that day,
 *    including the open 721 segments that made the day an
 *    orphan.
 * With those gone the day produces no history row, counts in no
 * pay total, average, or learning pool, and can never be
 * offered by detection again. Records that are not the day's
 * own stay untouched: PM office sessions are the carrier's
 * timer sessions keyed by start time, not route-and-date
 * records, and the weather table is a derived cache the
 * backfill rebuilds from History days.
 *
 * Order is deliberate: waypoints and the history row go first
 * and the timer rows go LAST, because detection keys on the
 * open 721. If any step fails, the day is still an orphan, the
 * card returns, and the carrier can try again; nothing can
 * strand the day out of the card's reach with pieces left
 * behind in History. Two guards keep the delete honest: it
 * refuses a day that is no longer orphaned (closed elsewhere
 * since the card loaded), and it verifies afterward that the
 * timer rows and the history row are actually gone, so a
 * delete the database quietly declined surfaces as an error
 * instead of a false success.
 */
export async function deleteOrphanedDay(orphan) {
  if (!orphan?.routeId || !orphan?.date) throw new Error('Missing orphaned day');
  const { routeId, date } = orphan;

  // The day's timer rows, read first: the delete has to account
  // for every one of them, and the day must still be unfinished
  // (an open 721 among them, or a closed street day no save ever
  // landed for) or there is nothing to delete.
  const { data: timerRows, error: readError } = await supabase
    .from('operation_codes')
    .select('id, code, end_time')
    .eq('route_id', routeId)
    .eq('date', date);
  if (readError) throw readError;
  const rows = timerRows || [];
  const existing = await getTodayRouteHistory(routeId, date).catch(() => null);
  const stillOrphaned = dayStillUnfinished(rows, existing);
  if (!stillOrphaned) {
    throw new Error('This day is no longer open, so there is nothing to delete.');
  }

  await deleteAllWaypoints(routeId, date);

  if (existing?.id) {
    await deleteRouteHistory(existing.id);
  } else {
    const { error } = await supabase
      .from('route_history')
      .delete()
      .eq('route_id', routeId)
      .eq('date', date);
    if (error) throw error;
  }

  const { data: removed, error: deleteError } = await supabase
    .from('operation_codes')
    .delete()
    .eq('route_id', routeId)
    .eq('date', date)
    .select('id');
  if (deleteError) throw deleteError;
  if ((removed || []).length !== rows.length) {
    throw new Error('The day could not be fully removed. Try again, or close it with a finish time instead.');
  }

  // The history row went before the timer rows, so it should
  // already be gone; if it is somehow still there, one retry by
  // id, then say so plainly rather than claim a clean delete.
  let historyAfter = await getTodayRouteHistory(routeId, date).catch(() => null);
  if (historyAfter?.id) {
    await deleteRouteHistory(historyAfter.id).catch(() => {});
    historyAfter = await getTodayRouteHistory(routeId, date).catch(() => null);
  }
  if (historyAfter) {
    throw new Error('The day\'s timer rows are gone, but its history record could not be removed. It may still show in your History.');
  }

  return true;
}

