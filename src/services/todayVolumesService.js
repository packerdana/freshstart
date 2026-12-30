import { supabase } from '../lib/supabase';
import { splitSourceFor } from '../utils/sprSplit';
import { effectiveBoxholderCount } from '../utils/boxholderCounts';

/**
 * Persist critical "Today" volumes early so mobile refresh/storage-eviction can't wipe them.
 * This writes into route_history (durable storage) keyed by (route_id, date).
 *
 * NOTE: DB column is spurs; app calls it sprs.
 */
export async function upsertTodayVolumes({
  routeId,
  date,
  dps,
  flats,
  letters,
  parcels,
  sprs,
  scannerTotal,
  packagesManuallyUpdated,
  safetyTalk,
  hasBoxholder,
  boxholderCount,
  casedBoxholder,
  casedBoxholderType,
  casedBoxholderCount,
  curtailedLetters,
  curtailedFlats,
  dailyLog,
  dayFlags,
}) {
  if (!routeId) throw new Error('Missing routeId');
  if (!date) throw new Error('Missing date');

  const payload = {
    route_id: routeId,
    date,
    dps: Math.round(Number(dps || 0)) || 0,
    flats: Number(flats || 0) || 0,
    letters: Number(letters || 0) || 0,
    parcels: Math.round(Number(parcels || 0)) || 0,
    spurs: Math.round(Number(sprs || 0)) || 0,
    // Scanner total + split source (Dec 27, 2026, migration
    // 20261227050000): the day's last entered scanner total rides
    // every autosave, so the saved row ends the day holding the
    // final one, plus the mark of how the split was produced.
    scanner_total: Number(scannerTotal || 0) > 0 ? Math.round(Number(scannerTotal)) : null,
    split_source: splitSourceFor({
      scannerTotal,
      parcels,
      sprs,
      packagesManuallyUpdated,
    }),
    safety_talk: Math.round(Number(safetyTalk || 0)) || 0,
    has_boxholder: !!hasBoxholder,
    // Boxholder counts (Dec 27, 2026, migration 20261227060000):
    // how many of each kind today carries, written synced with
    // the booleans through the one resolver, so the saved row
    // can never hold a count that disagrees with its boolean.
    boxholder_count: effectiveBoxholderCount(boxholderCount, hasBoxholder),
    cased_boxholder: !!casedBoxholder,
    cased_boxholder_type: casedBoxholderType || null,
    cased_boxholder_count: effectiveBoxholderCount(casedBoxholderCount, casedBoxholder),
    curtailed_letters: Number(curtailedLetters || 0) || 0,
    curtailed_flats: Number(curtailedFlats || 0) || 0,
    // daily_log exists on newer DBs; if missing we will retry without it.
    daily_log: dailyLog ?? null,
    // Day flags checked today (flag ids); same newer-DB tolerance.
    day_flags: Array.isArray(dayFlags) ? dayFlags.filter((id) => typeof id === 'string') : [],
    updated_at: new Date().toISOString(),
  };

  const doUpsert = async (p, skipCols = []) => {
    // Build select list dynamically to avoid columns that don't exist
    let selectCols = ['id', 'route_id', 'date', 'dps', 'flats', 'letters', 'parcels', 'spurs', 'scanner_total', 'split_source', 'safety_talk', 'has_boxholder', 'boxholder_count', 'cased_boxholder', 'cased_boxholder_type', 'cased_boxholder_count', 'curtailed_letters', 'curtailed_flats', 'daily_log', 'day_flags', 'updated_at'];
    selectCols = selectCols.filter(col => !skipCols.includes(col));
    
    return supabase
      .from('route_history')
      .upsert(p, { onConflict: 'route_id,date' })
      .select(selectCols.join(', '))
      .maybeSingle();
  };

  let res = await doUpsert(payload);

  if (res.error) {
    const msg = String(res.error.message || res.error);
    const missingDailyLog = msg.includes('daily_log') && msg.includes('does not exist');
    const missingHasBoxholder = msg.includes('has_boxholder') && msg.includes('does not exist');
    const missingCurtailedLetters = msg.includes('curtailed_letters') && msg.includes('does not exist');
    const missingCurtailedFlats = msg.includes('curtailed_flats') && msg.includes('does not exist');
    const missingCasedBoxholder = msg.includes('cased_boxholder') && msg.includes('does not exist');
    const missingCasedBoxholderType = msg.includes('cased_boxholder_type') && msg.includes('does not exist');
    const missingDayFlags = msg.includes('day_flags') && (msg.includes('does not exist') || msg.includes('schema cache'));
    // scanner_total and split_source arrive in the same migration;
    // an error naming either one strips both.
    const missingScannerSplit = (msg.includes('scanner_total') || msg.includes('split_source')) && (msg.includes('does not exist') || msg.includes('schema cache'));
    // boxholder_count and cased_boxholder_count arrive in the
    // same migration (20261227060000); same pair treatment.
    const missingBoxholderCounts = (msg.includes('boxholder_count') || msg.includes('cased_boxholder_count')) && (msg.includes('does not exist') || msg.includes('schema cache'));

    if (missingDailyLog || missingHasBoxholder || missingCurtailedLetters || missingCurtailedFlats || missingCasedBoxholder || missingCasedBoxholderType || missingDayFlags || missingScannerSplit || missingBoxholderCounts) {
      const fallback = { ...payload };
      const skipCols = [];
      if (missingScannerSplit) { delete fallback.scanner_total; delete fallback.split_source; skipCols.push('scanner_total', 'split_source'); }
      if (missingBoxholderCounts) { delete fallback.boxholder_count; delete fallback.cased_boxholder_count; skipCols.push('boxholder_count', 'cased_boxholder_count'); }
      if (missingDayFlags) { delete fallback.day_flags; skipCols.push('day_flags'); }
      if (missingDailyLog) { delete fallback.daily_log; skipCols.push('daily_log'); }
      if (missingHasBoxholder) { delete fallback.has_boxholder; skipCols.push('has_boxholder'); }
      if (missingCurtailedLetters) { delete fallback.curtailed_letters; skipCols.push('curtailed_letters'); }
      if (missingCurtailedFlats) { delete fallback.curtailed_flats; skipCols.push('curtailed_flats'); }
      if (missingCasedBoxholder) { delete fallback.cased_boxholder; skipCols.push('cased_boxholder'); }
      if (missingCasedBoxholderType) { delete fallback.cased_boxholder_type; skipCols.push('cased_boxholder_type'); }
      res = await doUpsert(fallback, skipCols);
    }
  }

  if (res.error) throw res.error;
  return res.data;
}

/**
 * The upsertTodayVolumes argument built from a todayInputs-shaped
 * object: the one field list every volumes save goes through.
 * TodayScreen's debounced autosave builds this same shape inline;
 * a screen that must write the day's volumes through at once
 * builds it here instead, so its write carries every field the
 * autosave would and can never zero out a field it did not mean
 * to touch. (Its first write-through caller was the Timers
 * tab's load-count sync, build .90; build .92 closed that door
 * and the Office door's autosave carries the sync now.)
 * Field-for-field the autosave's payload, coercions included.
 */
export function todayVolumesPayload(routeId, date, inputs = {}) {
  return {
    routeId,
    date,
    dps: inputs.dps || 0,
    flats: inputs.flats || 0,
    letters: inputs.letters || 0,
    parcels: inputs.parcels || 0,
    sprs: inputs.sprs || 0,
    scannerTotal: inputs.scannerTotal || 0,
    packagesManuallyUpdated: !!inputs.packagesManuallyUpdated,
    safetyTalk: inputs.safetyTalk || 0,
    hasBoxholder: inputs.hasBoxholder || false,
    boxholderCount: inputs.boxholderCount ?? null,
    casedBoxholder: inputs.casedBoxholder || false,
    casedBoxholderType: inputs.casedBoxholderType || '',
    casedBoxholderCount: inputs.casedBoxholderCount ?? null,
    curtailedLetters: inputs.curtailedLetters || 0,
    curtailedFlats: inputs.curtailedFlats || 0,
    dailyLog: inputs.dailyLog || null,
    dayFlags: inputs.dayFlags || [],
  };
}
