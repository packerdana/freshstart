// Export Data builders (Settings > Export Data, checklist item 18,
// team proposal settings-three-rows-proposal-2026-12-27.md).
// Pure CSV builders over data the app already holds; the gathering
// and downloading live in services/dataExportService.js.
//
// Standing rules baked in here:
//  - Texts content is never part of an export. There is no builder
//    for it, on purpose.
//  - Pay figures carry the word ESTIMATED in the file's header rows
//    AND in the column names, so the label survives forwarding (the
//    pay estimator's rule: every figure labeled ESTIMATED).
//  - Waypoint completion times are a separate file, built only when
//    the carrier checks that box (default off in the UI). The
//    history file proves the day; the stop-by-stop times prove
//    where the carrier was, minute by minute, and that is a
//    different thing to hand over.

import { getWorkweekStart } from './uspsConstants.js';
import { estimateEntryDayPay, hourlyRateFor, isPayConfigured } from './payEstimate.js';

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const toCsv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

export const EXPORT_KINDS = ['history', 'notes', 'pay', 'waypoints'];

export function exportFileName(kind, from, to) {
  const range = from && to ? `${from}-to-${to}` : 'all-time';
  return `routewise-${kind}-${range}.csv`;
}

/** Inclusive date-range filter over history-shaped rows. */
export function filterByRange(rows, from, to) {
  return (rows || []).filter((r) => {
    if (!r?.date) return false;
    if (from && r.date < from) return false;
    if (to && r.date > to) return false;
    return true;
  });
}

const keyOf = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Range presets for the Export page. The pay period is the two
 * postal workweeks (Saturday to Friday) ending with the current
 * workweek. "Tax year" is last calendar year, the January use case.
 */
export function exportRangePresets(now = new Date()) {
  const year = now.getFullYear();
  const weekStart = getWorkweekStart(now);
  const payPeriodStart = new Date(weekStart.getTime() - 7 * 86400000);
  return [
    { id: 'pay-period', label: 'This pay period', from: keyOf(payPeriodStart), to: keyOf(now) },
    { id: 'this-year', label: 'This year', from: `${year}-01-01`, to: keyOf(now) },
    { id: 'tax-year', label: `Tax year (${year - 1})`, from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
    { id: 'all-time', label: 'All time', from: '', to: '' },
    { id: 'custom', label: 'Custom dates', from: '', to: '' },
  ];
}

const minutes = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : '');

/**
 * The core file: one row per logged day. routeLabels maps route id
 * to the carrier-facing route number.
 */
export function historyToCsv(rows, routeLabels = {}) {
  const header = [
    'date', 'route', 'day_type', 'dps', 'flats', 'letters', 'parcels', 'sprs',
    'boxholder', 'cased_boxholder', 'office_minutes', 'pm_office_minutes',
    'street_minutes', 'leave_office_predicted', 'leave_office_actual',
    'clock_out_predicted', 'clock_out_actual', 'assistance_minutes',
    'excluded_from_averages', 'exclusion_reason', 'notes',
  ];
  const out = [header];
  const sorted = [...(rows || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const r of sorted) {
    const log = r.dailyLog && typeof r.dailyLog === 'object' ? r.dailyLog : {};
    out.push([
      r.date || '',
      routeLabels[r.routeId] || '',
      r.dayType || '',
      r.dps ?? '', r.flats ?? '', r.letters ?? '', r.parcels ?? '', r.sprs ?? '',
      r.hasBoxholder ? 'yes' : '',
      r.casedBoxholder ?? '',
      minutes(r.officeTime), minutes(r.pmOfficeTime), minutes(r.streetTime),
      r.predictedLeaveTime || '', r.actualLeaveTime || '',
      r.predictedClockOut || '', r.actualClockOut || '',
      minutes(r.assistanceMinutes),
      r.excludeFromAverages ? 'yes' : '',
      r.excludeFromAverages ? (r.exclusionReason || log.exclusion_reason || log.exclusionReason || '') : '',
      r.notes || '',
    ]);
  }
  return toCsv(out);
}

/**
 * Pay estimates file. Null when pay is not configured (Dana's rule:
 * table, step, and anniversary date all present, or no estimate).
 * The first two rows and the column names all say ESTIMATED.
 * Paid minutes run on the one shared paid rule (dayPaidMinutes,
 * Dec 27, 2026 pay alignment): lunch out and annual or sick days
 * filled to a full paid day, exactly as Hours by Week counts
 * them. Pricing runs through the one dispatcher
 * (estimateEntryDayPay), so a day added by hand (checklist item
 * 60) exports at its kind's price, the same figure the Paycheck
 * card shows. The .49 build deliberately left this file on the
 * estimator's own plainer count, without the leave fill; Dana's
 * Dec 27, 2026 ruling ("every one should agree") supersedes
 * that. lunchMinutesByRouteId carries each route's own lunch
 * length when the caller holds it (the export can span routes);
 * a route without an entry gets the shared default, the same
 * stand-in Stats uses for a route it does not hold.
 */
export function payEstimatesToCsv(rows, profile, routeLabels = {}, lunchMinutesByRouteId = {}) {
  if (!isPayConfigured(profile)) return null;
  const rate = hourlyRateFor(profile);
  if (!rate) return null;
  const out = [
    ['RouteWise pay figures are ESTIMATED. They are figured from your logged minutes and the pay table and step in your RouteWise settings. They are not official Postal Service pay figures.'],
    [`Hourly rate used (ESTIMATED): $${rate.toFixed(2)}`],
    ['date', 'route', 'paid_hours_ESTIMATED', 'gross_pay_ESTIMATED_dollars'],
  ];
  const sorted = [...(rows || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const r of sorted) {
    const priced = estimateEntryDayPay(r, rate, lunchMinutesByRouteId?.[r.routeId]);
    if (!priced) continue;
    out.push([r.date || '', routeLabels[r.routeId] || '', (priced.minutes / 60).toFixed(2), priced.gross.toFixed(2)]);
  }
  return toCsv(out);
}

/**
 * Waypoint completion times, one row per finished stop. Built only
 * on the carrier's explicit opt-in (see the header note).
 */
export function waypointTimesToCsv(rows, routeLabels = {}) {
  const out = [['date', 'route', 'stop', 'completed_at', 'minutes_after_leave_office']];
  const sorted = [...(rows || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const r of sorted) {
    for (const t of r.waypointTimings || []) {
      out.push([
        r.date || '',
        routeLabels[r.routeId] || '',
        t.name || '',
        t.completedAt || '',
        typeof t.elapsedMinutes === 'number' ? t.elapsedMinutes : '',
      ]);
    }
  }
  return toCsv(out);
}
