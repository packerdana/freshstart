// Pay estimator (Dana, Dec 23, 2026): an OPTIONAL end-of-day line
// that tells a carrier what the day paid, from the hours the app
// already recorded and the carrier's rate on the NALC pay chart.
//
// Rates: NALC Letter Carrier Pay Schedule, City Carrier Wage Schedule
// effective March 7, 2026 (Sixth COLA), Grade 2, Full-Time/Part-Time
// Regular hourly basic rates. Source chart saved with the team notes
// (routewise-team/pay-estimator/nalc-paychart-2026-03-07.pdf); the
// step alignment below was verified against the PDF's printed
// columns, not the text extraction:
// - Table 1 (career appointment before Jan. 12, 2013) runs A to P.
//   The chart prints an AA column header over both tables, but
//   Table 1's first rate sits under A; there is no Table 1 AA rate.
// - Table 2 (career appointment on or after Jan. 12, 2013) runs B
//   to P. Steps AA and A were eliminated from Table 2 on July 12,
//   2025, so those columns print blank.
// - Table 3 is the CCA schedule; the TE columns are for CCAs with
//   previous TE service who were on the rolls as of Jan. 10, 2013.
// - Carrier Technicians get the chart's additional 2.1%, applied
//   here as an uplift and rounded to the cent (the chart's printed
//   technician rows match that math).
// The chart is superseded roughly every March and September (COLAs
// land the second full pay period after the January and July CPI
// releases), so this table needs a fresh copy each time NALC posts
// one. Until then every figure carries the word "estimated", which
// is Dana's hard rule for anything this module feeds: an estimate,
// before taxes, never the check itself.
//
// When is pay "configured"? Dana's ruling, Dec 23, 2026: table,
// step, AND anniversary date must all be present. No anniversary
// date, no estimate, and the End-of-Day Review shows no pay line
// at all, exactly as if pay were never set up. The anniversary
// date is the carrier's career appointment date; it is what makes
// the table choice checkable (Table 1 vs Table 2 turns on Jan. 12,
// 2013) and it anchors future step-increase rolls.
//
// Day hours come from the app's own recorded totals, the same sum
// the End Tour sanity check uses: 722 AM office + 721 street + 744
// PM office minutes on the day's route_history row. The street
// figure already excludes the unpaid lunch (lunch is never part of
// those three totals) and includes paid breaks, which is how the
// app itself totals a day. No new time source is invented here.

import { getWorkweekStart } from './uspsConstants.js';

// Date keys: history rows carry their date as a YYYY-MM-DD string
// already, so week membership is string comparison on local keys.
// (dateKey.js is not imported here: its extensionless imports do
// not resolve in the Node unit tests, the same reason setupProfile
// keeps its pure helpers import-free.)
function localDateKey(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function entryDateKey(entry) {
  const raw = entry?.date;
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  if (raw instanceof Date && !isNaN(raw)) return localDateKey(raw);
  return '';
}

export const PAY_CHART_EFFECTIVE = 'March 7, 2026';
export const TECHNICIAN_UPLIFT = 1.021;

export const PAY_TABLE_LABELS = {
  table1: 'Table 1 (hired before Jan. 12, 2013)',
  table2: 'Table 2 (hired Jan. 12, 2013 or later)',
  cca: 'CCA (Table 3)',
};

export const PAY_ROLE_LABELS = {
  carrier: 'City Carrier',
  technician: 'Carrier Technician',
};

// Grade 2 full-time regular hourly rates by step, chart of
// March 7, 2026. See the header for the step alignment proof.
export const PAY_RATES = {
  table1: {
    A: 32.91, B: 35.13, C: 35.18, D: 36.78, E: 37.01, F: 37.24,
    G: 37.47, H: 37.70, I: 37.93, J: 38.15, K: 38.39, L: 38.62,
    M: 38.85, N: 39.08, O: 39.31, P: 40.01,
  },
  table2: {
    B: 25.25, C: 26.33, D: 27.41, E: 28.49, F: 29.57, G: 30.65,
    H: 31.73, I: 32.81, J: 33.89, K: 34.97, L: 36.05, M: 37.13,
    N: 38.21, O: 39.29, P: 40.01,
  },
  cca: {
    BB: 21.21, AA: 21.71, BBTE: 22.88, AATE: 23.38,
  },
};

export const CCA_STEP_LABELS = {
  BB: 'BB',
  AA: 'AA',
  BBTE: 'BB, with TE service',
  AATE: 'AA, with TE service',
};

// [value, label] pairs for pickers, in chart order.
export function payStepOptions(table) {
  const rates = PAY_RATES[table];
  if (!rates) return [];
  return Object.keys(rates).map((step) => [
    step,
    table === 'cca' ? (CCA_STEP_LABELS[step] || step) : 'Step ' + step,
  ]);
}

const roundCents = (n) => Math.round(n * 100) / 100;

// The carrier's hourly rate from the chart, or null when the table
// or step is missing or not on the chart. The technician uplift is
// applied here so every caller sees the one rate the estimate uses.
export function hourlyRateFor(pay) {
  if (!pay) return null;
  const rates = PAY_RATES[pay.payTable];
  if (!rates) return null;
  const base = rates[pay.payStep];
  if (typeof base !== 'number') return null;
  return pay.payRole === 'technician' ? roundCents(base * TECHNICIAN_UPLIFT) : base;
}

// Dana's ruling: all three of table, step, and anniversary date, or
// there is no estimate. A resolvable chart rate is also required
// (a step the chosen table does not have is not configured).
export function isPayConfigured(profile) {
  if (!profile) return false;
  if (!profile.payTable || !profile.payStep || !profile.payAnniversary) return false;
  return hourlyRateFor(profile) != null;
}

// Short label for review screens, e.g. "Table 1, Step P". Empty
// string when pay is not fully configured.
export function paySummaryLabel(profile) {
  if (!isPayConfigured(profile)) return '';
  const tableShort = { table1: 'Table 1', table2: 'Table 2', cca: 'CCA Table 3' }[profile.payTable] || '';
  const step = profile.payTable === 'cca'
    ? (CCA_STEP_LABELS[profile.payStep] || profile.payStep)
    : 'Step ' + profile.payStep;
  const role = profile.payRole === 'technician' ? ', Carrier Technician' : '';
  return tableShort + ', ' + step + role;
}

export function formatMoney(n) {
  if (typeof n !== 'number' || !isFinite(n)) return '';
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ---------- Article 8 daily split ----------
   V1 math, kept simple and defensible: within one day, the first
   8 hours are straight time (1x), hours past 8 up to 10 are
   overtime (1.5x), and anything past 10 is penalty (2x).
   The weekly side of Article 8 (overtime past 40, penalty past
   56 in the Saturday-to-Friday service week) is NOT layered on
   top in v1: the weekly figure is the sum of the daily-split
   estimates. That understates a week where a carrier crosses 40
   straight hours without a daily-OT day, and it is the documented
   future refinement, noted here rather than built. */

export function splitDayHours(hours) {
  const h = typeof hours === 'number' && isFinite(hours) && hours > 0 ? hours : 0;
  const straight = Math.min(h, 8);
  const overtime = Math.min(Math.max(h - 8, 0), 2);
  const penalty = Math.max(h - 10, 0);
  return { straight, overtime, penalty };
}

// One day's estimated gross pay at an hourly rate. Gross, before
// taxes and before any deductions. Null when there is no rate.
export function estimateDayPay(hours, rate) {
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return null;
  const h = typeof hours === 'number' && isFinite(hours) && hours > 0 ? hours : 0;
  const s = splitDayHours(h);
  const gross = roundCents(s.straight * rate + s.overtime * rate * 1.5 + s.penalty * rate * 2);
  return { hours: h, straight: s.straight, overtime: s.overtime, penalty: s.penalty, rate, gross };
}

// A week's estimated gross: the sum of the daily-split estimates,
// one per day-hours entry. Null when there is no rate.
export function estimateWeekPay(dayHoursList, rate) {
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return null;
  if (!Array.isArray(dayHoursList)) return null;
  let gross = 0;
  for (const h of dayHoursList) {
    const day = estimateDayPay(h, rate);
    if (day) gross += day.gross;
  }
  return roundCents(gross);
}

// Paid minutes for one recorded day, from the app's own history
// shape (route_history row as routeHistoryService maps it):
// 722 AM office + 744 PM office + street, with the normalized
// street figure preferred exactly the way the service's own week
// total prefers it.
export function dayPaidMinutes(entry) {
  if (!entry) return 0;
  const office = (Number(entry.officeTime) || 0) + (Number(entry.pmOfficeTime) || 0);
  const street = Number(entry.streetTimeNormalized) || Number(entry.streetTime) || 0;
  return office + street;
}

// Today's estimated pay for a setup profile, or null when pay is
// not configured (Dana's ruling: no anniversary date, no estimate).
export function estimateDayForProfile(profile, minutes) {
  if (!isPayConfigured(profile)) return null;
  return estimateDayPay((Number(minutes) || 0) / 60, hourlyRateFor(profile));
}

// The week's estimated pay so far, in the postal service week
// (Saturday to Friday) that contains todayKey: today's minutes
// plus every recorded day in the same week from weekEntries
// (history-shaped rows; today's own row is excluded there and
// counted once, from todayMinutes). Returns null when pay is not
// configured; otherwise { today, weekGross, daysCounted } where
// today is the estimateDayPay result for today.
export function estimateWeekSoFar(profile, todayKey, todayMinutes, weekEntries) {
  if (!isPayConfigured(profile)) return null;
  const rate = hourlyRateFor(profile);
  const today = estimateDayPay((Number(todayMinutes) || 0) / 60, rate);
  if (!today) return null;
  const anchor = new Date(String(todayKey) + 'T00:00:00');
  if (isNaN(anchor)) return { today, weekGross: today.gross, daysCounted: today.hours > 0 ? 1 : 0 };
  const startKey = localDateKey(getWorkweekStart(anchor));
  const endDate = getWorkweekStart(anchor);
  endDate.setDate(endDate.getDate() + 6);
  const endKey = localDateKey(endDate);
  const dayHours = [today.hours];
  let daysCounted = today.hours > 0 ? 1 : 0;
  for (const entry of Array.isArray(weekEntries) ? weekEntries : []) {
    const key = entryDateKey(entry);
    if (!key || key === todayKey || key < startKey || key > endKey) continue;
    const minutes = dayPaidMinutes(entry);
    if (minutes > 0) { dayHours.push(minutes / 60); daysCounted += 1; }
  }
  return { today, weekGross: estimateWeekPay(dayHours, rate), daysCounted };
}
