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
// December correction (Dana, Dec 23, 2026, verified against the
// 2023-2026 National Agreement): there is NO penalty (double)
// pay during the December penalty overtime exclusion period
// (Article 8.4.C), but hours past 12 in a day pay two and a half
// times the base rate year-round, December included (Article
// 8.4.G). The split below is date-aware for exactly this reason.
//
// Day hours come from the app's own recorded totals on the day's
// route_history row (722 AM office + 721 street + 744 PM office),
// figured into PAID minutes by the one paid computation the whole
// app uses, routeStats.paidHoursMinutesOfDay (see dayPaidMinutes
// below): lunch out under the one lunch rule (utils/dayMarks.js),
// and a day marked annual or sick leave filled to a full paid
// 480. No second counting rule lives in this module.
//
// The pay alignment (Dana, Dec 27, 2026: "Every one should
// agree") retired two Dec 23, 2026 positions this module used to
// hold. First, the old dayPaidMinutes took no lunch out of the
// recorded totals, on the theory that lunch was never part of
// them; the unified gross rule (Dec 26, 2026) settled that the
// recorded totals are gross and lunch comes out at the total
// step, which is what the Stats hours cards already did. Second,
// the old count backed the day's logged assistance minutes out
// of the street figure, on the theory that the recorded street
// total includes the helper's minutes. It does not: the street
// figure is the carrier's own street session clock (the save
// path ends the carrier's own session), the helper's minutes run
// in parallel and were never inside it, and routeStats has
// always counted raw street as time actually worked. Backing
// assistance out paid the carrier less than they worked. Raw
// street counts in full now, here exactly as in Stats.

import { getWorkweekStart } from './uspsConstants.js';
import { paidHoursMinutesOfDay, LUNCH_MINUTES } from './routeStats.js';
import { isManualDay, manualDayOf, manualDayPaidMinutesFor } from './manualDay.js';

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
   Date-aware, per the 2023-2026 National Agreement:
   - Normal day: the first 8 hours are straight time (1x), hours
     past 8 up to 10 are overtime (1.5x, Article 8.4.A), hours
     past 10 up to 12 are penalty (2x, Article 8.4.C), and hours
     past 12 pay two and a half times (2.5x, Article 8.4.G).
   - Day inside the December penalty overtime exclusion period:
     NO penalty tier at all (Article 8.4.C: penalty pay "will not
     be paid for any hours worked in the month of December"), so
     hours past 8 up to 12 are all overtime (1.5x), and hours past
     12 still pay 2.5x, because Article 8.4.G has no December
     exclusion and applies year-round.
   "December" in Article 8.4.C means the penalty overtime
   exclusion period: per the JCAM, four consecutive service weeks
   identified each year in the Postal Bulletin. The helper below
   computes it as the four consecutive service weeks (Saturday to
   Friday) starting with the service week that contains
   December 1 of the day's year. For 2026 that is Saturday
   November 28, 2026 through Friday December 25, 2026.
   The weekly side of Article 8 (overtime past 40, penalty past
   56 in the Saturday-to-Friday service week, and Article 8.4.G's
   beyond-60-in-a-week 2.5x tier) is NOT layered on top in v1:
   the weekly figure is the sum of the daily-split estimates,
   each day split by its own date. That understates a week where
   a carrier crosses 40 straight hours without a daily-OT day,
   and it is the documented future refinement, noted here rather
   than built. */

// The December penalty overtime exclusion period for a year, as
// { startKey, endKey } YYYY-MM-DD strings: the four consecutive
// service weeks starting with the service week (Saturday to
// Friday) that contains December 1.
export function decemberExclusionRange(year) {
  const y = Number(year);
  if (!Number.isInteger(y)) return null;
  const dec1 = new Date(y, 11, 1);
  // Days back from Dec 1 to that week's Saturday (getDay: Sun 0
  // through Sat 6; a Saturday start is 0 back, a Sunday 1 back).
  const start = new Date(y, 11, 1 - ((dec1.getDay() + 1) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 27);
  return { startKey: localDateKey(start), endKey: localDateKey(end) };
}

// Is this YYYY-MM-DD day inside the December penalty overtime
// exclusion period (Article 8.4.C, JCAM definition above)?
export function isDecemberExclusionDay(dateKey) {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dateKey)) return false;
  const range = decemberExclusionRange(Number(dateKey.slice(0, 4)));
  if (!range) return false;
  const key = dateKey.slice(0, 10);
  return key >= range.startKey && key <= range.endKey;
}

// Split one day's hours into rate bands. The second argument is
// the day's own YYYY-MM-DD date: the December exclusion turns on
// the date, so a week straddling the boundary splits each day by
// its own date. No date (or an unparseable one) reads as a normal
// day. Returns straight (1x), overtime (1.5x), penalty (2x, the
// 10-to-12 band, zero in the exclusion period), and excess (2.5x,
// everything past 12, Article 8.4.G).
export function splitDayHours(hours, dateKey) {
  const h = typeof hours === 'number' && isFinite(hours) && hours > 0 ? hours : 0;
  const straight = Math.min(h, 8);
  const pastEight = Math.max(h - 8, 0);
  const overtime = isDecemberExclusionDay(dateKey)
    ? Math.min(pastEight, 4)
    : Math.min(pastEight, 2);
  const penalty = isDecemberExclusionDay(dateKey)
    ? 0
    : Math.min(Math.max(h - 10, 0), 2);
  const excess = Math.max(h - 12, 0);
  return { straight, overtime, penalty, excess };
}

/* ---------- Missed days added by hand ----------
   A hand entry (checklist item 60, Dec 27, 2026; the stamp and
   its paid-hours figure live in utils/manualDay.js) prices by
   KIND, off the carrier pay research (ELM 434, Articles 8 and
   11; routewise-team/carrier-pay-rules-2026-12-27.md):
   - worked / training: the ordinary daily split below, on the
     entered paid hours (training time is work time, ELM 434.12).
   - annual / sick: the ordinary split on the filled paid hours
     (the stamp's figure already carries the fill to 480).
   - NS day worked: EVERY hour is an overtime hour (ELM
     434.131: postal overtime applies on a nonscheduled day with
     no straight-time block). First 8 at 1.5x, hours 8 to 12 at
     2x penalty (Article 8.5.F via 8.4.D), past 12 at 2.5x
     (Article 8.4.G). Inside the December exclusion the 8-to-12
     hours pay 1.5x instead of 2x; the 2.5x tier still applies.
     The paid hours already carry the Article 8.8.B floor of 8.
   - holiday (day off): 8 hours of holiday leave pay at 1x
     (ELM 434.43(1)), which is the ordinary split on 8.
   - holiday (worked): the 8 hours of holiday leave pay PLUS
     the worked hours at 1x for the first 8 and the normal
     daily bands past 8 (ELM 434.53a, 434.43(3); Article
     11.4.A): an 8-hour worked holiday pays double, assembled
     as two straight-time payments, NOT time and a half. On
     December 25 the worked hours pay 1.5x total instead (the
     1x holiday-worked payment plus the 50% Christmas-worked
     premium, ELM 434.53b; Article 11.4.B), and the premium is
     not paid on overtime hours, so past 8 the bands are the
     ordinary past-8 bands. */

// The NS-day split: rate bands for one NS day's PAID hours (the
// stamp's figure, guarantee floor already in). Same band shape
// as splitDayHours: straight (1x), overtime (1.5x), penalty
// (2x), excess (2.5x). An NS day has no straight-time hours at
// all; in the December exclusion the 8-to-12 block pays the
// overtime rate instead of penalty.
export function splitNsDayHours(hours, dateKey) {
  const h = typeof hours === 'number' && isFinite(hours) && hours > 0 ? hours : 0;
  const dec = isDecemberExclusionDay(dateKey);
  const firstEight = Math.min(h, 8);
  const pastEight = Math.min(Math.max(h - 8, 0), 4);
  const excess = Math.max(h - 12, 0);
  return {
    straight: 0,
    overtime: firstEight + (dec ? pastEight : 0),
    penalty: dec ? 0 : pastEight,
    excess,
  };
}

// The worked-holiday split: rate bands for the WHOLE day, the
// 8 hours of holiday leave pay included in straight. Worked
// hours are the carrier's entered hours; on December 25 they
// price at 1.5x total for the first 8 (see the section header),
// with the ordinary past-8 bands beyond.
export function splitHolidayWorkedHours(workedHours, dateKey) {
  const w = typeof workedHours === 'number' && isFinite(workedHours) && workedHours > 0 ? workedHours : 0;
  const christmas = typeof dateKey === 'string' && dateKey.slice(5, 10) === '12-25';
  if (!christmas) {
    const worked = splitDayHours(w, dateKey);
    return {
      straight: 8 + worked.straight,
      overtime: worked.overtime,
      penalty: worked.penalty,
      excess: worked.excess,
    };
  }
  const dec = isDecemberExclusionDay(dateKey);
  const firstEight = Math.min(w, 8);
  const nineTen = Math.min(Math.max(w - 8, 0), 2);
  const elevenTwelve = Math.min(Math.max(w - 10, 0), 2);
  const excess = Math.max(w - 12, 0);
  return {
    straight: 8,
    overtime: firstEight + nineTen + (dec ? elevenTwelve : 0),
    penalty: dec ? 0 : elevenTwelve,
    excess,
  };
}

// One hand entry's estimated gross pay, in the estimateDayPay
// shape ({ hours, straight, overtime, penalty, excess, rate,
// gross }), where hours is the day's PAID hours from the stamp.
// Null when there is no rate or the stamp's hours cannot count.
export function estimateManualDayPay(kind, enteredHours, rate, dateKey) {
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return null;
  const paidMinutes = manualDayPaidMinutesFor(kind, enteredHours);
  if (paidMinutes == null) return null;
  const paidHours = paidMinutes / 60;
  const bands = kind === 'ns'
    ? splitNsDayHours(paidHours, dateKey)
    : kind === 'holiday_worked'
      ? splitHolidayWorkedHours(enteredHours, dateKey)
      : splitDayHours(paidHours, dateKey);
  const gross = roundCents(
    bands.straight * rate + bands.overtime * rate * 1.5 + bands.penalty * rate * 2 + bands.excess * rate * 2.5,
  );
  return { hours: paidHours, ...bands, rate, gross };
}

// THE pricing point for one history entry, shared by the
// Paycheck totals, the week-so-far figure, and the pay export,
// so a day can never price two ways on two surfaces: paid
// minutes from the one shared rule (dayPaidMinutes), gross from
// estimateDayPay for a logged day and from the kind pricing
// above for a day added by hand. Returns { minutes, gross, est }
// or null when the day does not count.
export function estimateEntryDayPay(entry, rate, lunchMinutes = LUNCH_MINUTES) {
  if (!entry) return null;
  const minutes = dayPaidMinutes(entry, lunchMinutes);
  if (!(minutes > 0)) return null;
  const key = entryDateKey(entry);
  if (isManualDay(entry)) {
    const stamp = manualDayOf(entry);
    const est = stamp ? estimateManualDayPay(stamp.kind, stamp.hours, rate, key) : null;
    if (!est) return null;
    return { minutes, gross: est.gross, est };
  }
  const est = estimateDayPay(minutes / 60, rate, key);
  if (!est) return null;
  return { minutes, gross: est.gross, est };
}

// One day's estimated gross pay at an hourly rate, split by the
// day's own date when one is given. Gross, before taxes and
// before any deductions. Null when there is no rate.
export function estimateDayPay(hours, rate, dateKey) {
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return null;
  const h = typeof hours === 'number' && isFinite(hours) && hours > 0 ? hours : 0;
  const s = splitDayHours(h, dateKey);
  const gross = roundCents(
    s.straight * rate + s.overtime * rate * 1.5 + s.penalty * rate * 2 + s.excess * rate * 2.5,
  );
  return {
    hours: h, straight: s.straight, overtime: s.overtime, penalty: s.penalty, excess: s.excess, rate, gross,
  };
}

// A week's estimated gross: the sum of the daily-split estimates,
// one per entry. Entries are plain hour numbers (normal-day split)
// or { hours, dateKey } objects, so the week aggregation splits
// every day by its own date. Null when there is no rate.
export function estimateWeekPay(dayHoursList, rate) {
  if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) return null;
  if (!Array.isArray(dayHoursList)) return null;
  let gross = 0;
  for (const entry of dayHoursList) {
    const day = entry && typeof entry === 'object'
      ? estimateDayPay(entry.hours, rate, entry.dateKey)
      : estimateDayPay(entry, rate);
    if (day) gross += day.gross;
  }
  return roundCents(gross);
}

// Paid minutes for one recorded day, under the ONE paid rule
// every pay surface in the app now shares (Dana's pay alignment,
// Dec 27, 2026: "Every one should agree"): the rule that already
// fed the Stats workweek totals and Hours by week, and the 3996
// card, routeStats.paidHoursMinutesOfDay. This function is only
// the translation point between the history-shaped entries this
// module's consumers hold (route_history rows as
// routeHistoryService maps them, camelCase or raw snake_case) and
// that shared computation: the shared function already reads both
// spellings, the day's daily_log marks, and the exclusion fields,
// so the entry passes through as it stands and the null it
// returns for a day that does not count (unusable, excluded for
// another cause, a forgotten-timer shape) reads as 0 here, which
// is what the estimator and the pay export have always skipped
// on. What the shared rule figures, in its own words: raw 722 +
// raw 721 + 744, lunch out under the one lunch rule (no lunch out
// of a day at or under six hours, the No lunch taken mark cancels
// it), a day marked annual or sick leave filled to a full paid
// 480, LWOP and left early at the hours worked, recovered and
// salvaged days at their own rulings. Raw street counts in full:
// it is the carrier's own session clock, and the day's logged
// assistance minutes (help received, worked in parallel by
// somebody else) are not inside it and do not come off it. The
// streetTimeNormalized figure is never read here: it is the
// help-adjusted modeling figure, not time worked.
//
// lunchMinutes is the route's own lunch length (routes
// .lunch_duration), the same value Stats passes for the same
// days; the shared default (30) stands in when a caller does not
// hold it. Helping minutes (732/736, help GIVEN) are not part of
// a route day's history row; they ride their own off-route
// records and are paid there, so they are not passed in here.
// Their only possible effect inside the shared rule would be the
// lunch floor test on a day whose own gross sits under six
// hours, and no pay surface may invent them from a history row.
export function dayPaidMinutes(entry, lunchMinutes = LUNCH_MINUTES) {
  if (!entry) return 0;
  return paidHoursMinutesOfDay(entry, lunchMinutes) ?? 0;
}

// Today's estimated pay for a setup profile, or null when pay is
// not configured (Dana's ruling: no anniversary date, no estimate).
export function estimateDayForProfile(profile, minutes, dateKey) {
  if (!isPayConfigured(profile)) return null;
  return estimateDayPay((Number(minutes) || 0) / 60, hourlyRateFor(profile), dateKey);
}

// The week's estimated pay so far, in the postal service week
// (Saturday to Friday) that contains todayKey: today's minutes
// plus every recorded day in the same week from weekEntries
// (history-shaped rows; today's own row is excluded there and
// counted once, from todayMinutes). todayMinutes must already be
// a PAID figure under the shared rule (dayPaidMinutes on today's
// own totals, the way EstimatedPayCard now passes it): this
// function splits and sums, it does not recount the day.
// lunchMinutes is the route's own lunch length, passed through
// to dayPaidMinutes for the week's history days. Returns null
// when pay is not configured; otherwise { today, weekGross,
// daysCounted } where today is the estimateDayPay result for
// today.
export function estimateWeekSoFar(profile, todayKey, todayMinutes, weekEntries, lunchMinutes = LUNCH_MINUTES) {
  if (!isPayConfigured(profile)) return null;
  const rate = hourlyRateFor(profile);
  const today = estimateDayPay((Number(todayMinutes) || 0) / 60, rate, todayKey);
  if (!today) return null;
  const anchor = new Date(String(todayKey) + 'T00:00:00');
  if (isNaN(anchor)) return { today, weekGross: today.gross, daysCounted: today.hours > 0 ? 1 : 0 };
  const startKey = localDateKey(getWorkweekStart(anchor));
  const endDate = getWorkweekStart(anchor);
  endDate.setDate(endDate.getDate() + 6);
  const endKey = localDateKey(endDate);
  // Every day is split by its own date: a week can straddle the
  // December exclusion boundary, and each side pays differently.
  // History days price through the one dispatcher
  // (estimateEntryDayPay), so a day added by hand in this week
  // prices by its kind here exactly as it does in the Paycheck
  // totals and the pay export.
  let weekGross = today.gross;
  let daysCounted = today.hours > 0 ? 1 : 0;
  for (const entry of Array.isArray(weekEntries) ? weekEntries : []) {
    const key = entryDateKey(entry);
    if (!key || key === todayKey || key < startKey || key > endKey) continue;
    const priced = estimateEntryDayPay(entry, rate, lunchMinutes);
    if (priced) { weekGross = roundCents(weekGross + priced.gross); daysCounted += 1; }
  }
  return { today, weekGross, daysCounted };
}

/* ---------- Pay periods (Stats Paycheck card, .67) ----------
   Carriers are paid biweekly, and until now the app had no
   pay-period view anywhere: the EOD card speaks in today and
   this week, the export only borrows the workweek to name a
   preset range. A period total needs one known period start
   date to anchor to, and guessing one would put wrong money on
   screen (the Stats workweek card's fine print said exactly
   that). The anchor below is derived, not guessed:

   Dana's payday for the check covering this period fell on
   Thursday Dec 31, 2026, because the regular Friday payday,
   January 1, 2027, is a federal holiday and the check moved
   a day early. A Friday payday pays the period that ended
   the Friday before, so that check covers the period that
   ran Saturday Dec 12 through Friday Dec 25, 2026, which is
   USPS pay period 01-2027. Every period is 14 days, Saturday
   through the second Friday, counted forward and backward
   from that one Saturday. The Paycheck card prints each
   period's date range, so a carrier can check the anchor
   against a real pay stub; if it is ever off, this constant
   is the only thing to fix. */
export const PAY_PERIOD_ANCHOR = '2026-12-12';

function dateFromKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(key)) return null;
  const d = new Date(key.slice(0, 10) + 'T00:00:00');
  return isNaN(d) ? null : d;
}

function addDaysToKey(key, days) {
  const d = dateFromKey(key);
  if (!d) return '';
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

// The pay period containing a YYYY-MM-DD day: { index,
// startKey, endKey }, where index counts periods from the
// anchor period (the anchor period itself is 0, the one
// before it is -1). Null for a day with no usable date.
export function payPeriodFor(dateKey) {
  const d = dateFromKey(dateKey);
  const anchor = dateFromKey(PAY_PERIOD_ANCHOR);
  if (!d || !anchor) return null;
  const diffDays = Math.round((d - anchor) / 86400000);
  const index = Math.floor(diffDays / 14);
  const startKey = addDaysToKey(PAY_PERIOD_ANCHOR, index * 14);
  return { index, startKey, endKey: addDaysToKey(startKey, 13) };
}

// The Stats Paycheck card's three totals (Dana, Dec 27, 2026:
// the pay period is the missing unit, year-to-date second):
// the current pay period so far, the previous pay period, and
// the calendar year to date, each as estimated gross dollars,
// paid minutes, and days counted. Every day runs the SAME path
// as the EOD card and the pay export: estimateEntryDayPay, the
// one pricing point (dayPaidMinutes, the shared paid rule,
// priced at the carrier's chart rate and split by the day's own
// date; a day added by hand prices by its kind there), so a
// figure here can never disagree with the same day on those
// surfaces. Days
// after todayKey never count (a period total is a so-far
// total, and a future-dated row is a data error, not earnings),
// and days the shared rule cannot price count 0 and are
// skipped, the same gap the export discloses. Like the weekly
// figure above, the period and year totals inherit the daily
// split only: the weekly 40/56 guarantee and the beyond-60
// tier are not layered on, the documented future refinement.
// Returns null when pay is not configured (Dana's ruling: no
// anniversary date, no estimate, and the card does not render
// at all, exactly as the EOD card behaves).
export function estimatePaycheckTotals(profile, entries, todayKey, lunchMinutes = LUNCH_MINUTES) {
  if (!isPayConfigured(profile)) return null;
  const rate = hourlyRateFor(profile);
  if (!rate) return null;
  const current = payPeriodFor(todayKey);
  if (!current) return null;
  const blank = () => ({ gross: 0, paidMinutes: 0, daysCounted: 0 });
  const cur = { ...blank(), startKey: current.startKey, endKey: current.endKey };
  const prev = {
    ...blank(),
    startKey: addDaysToKey(current.startKey, -14),
    endKey: addDaysToKey(current.startKey, -1),
  };
  const year = Number(String(todayKey).slice(0, 4));
  const ytd = { ...blank(), year };
  const yearStartKey = String(todayKey).slice(0, 4) + '-01-01';
  for (const entry of Array.isArray(entries) ? entries : []) {
    const key = entryDateKey(entry);
    if (!key || key > todayKey) continue;
    const priced = estimateEntryDayPay(entry, rate, lunchMinutes);
    if (!priced) continue;
    const { minutes, gross } = priced;
    const add = (bucket) => {
      bucket.gross = roundCents(bucket.gross + gross);
      bucket.paidMinutes += minutes;
      bucket.daysCounted += 1;
    };
    if (key >= cur.startKey && key <= cur.endKey) add(cur);
    else if (key >= prev.startKey && key <= prev.endKey) add(prev);
    if (key >= yearStartKey) add(ytd);
  }
  return { rate, summaryLabel: paySummaryLabel(profile), current: cur, previous: prev, yearToDate: ytd };
}
