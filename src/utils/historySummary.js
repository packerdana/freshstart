import { isNoLunch, shortDayReasonOf, lunchDeduction, grossDayMinutes, clockAnchoredTotal, clockEndsOfDay } from './dayMarks.js';
import { isSalvagedDay } from './recoveredDay.js';
import { isManualDay } from './manualDay.js';

// Merge Daily Timeline days from BOTH tables.
//
// Root cause of the Dec 17 2026 "No street time history found" screen:
// the timeline was built ONLY from operation_codes (timer rows with an
// end_time), while a carrier's actual day history lives in route_history
// (156+ days for Route 25, read fine by Today/Stats). If the codes query
// returned nothing -- no timer rows for that route, a slow query hitting
// the 8s timeout, or RLS -- the whole screen went blank even though the
// history was right there. route_history is now the spine; operation
// codes enrich a day when they exist and win where both have a value.

const num = (v) => Number(v) || 0;

// First POSITIVE value. ?? is not enough here: office_722_time is
// `integer DEFAULT 0` and saveRouteHistory never writes it, and
// actual_office_time is usually null (historyData.actualOfficeTime is
// never set at completion) -- the real 722 is in office_time. The old
// `actual ?? office_722_time ?? office_time` chain stopped at that
// default 0, so History showed no 722 at all (Dana, Dec 17 2026).
export const firstPositive = (...vals) => vals.map(num).find((n) => n > 0) || 0;

// null/undefined/'' = not recorded (show a dash). 0 stays 0.
export const numOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// route_history units, verified against TodayScreen inputs and
// routeHistoryService: dps = pieces, flats/letters = FEET (decimal,
// "Flats (Ft)" / "Letters (Ft)"), parcels = count, SPRs are stored in
// the DB column `spurs`. Never relabel feet as pieces.
export const VOLUME_FIELDS = [
  { key: 'dps', label: 'DPS', unit: '' },
  { key: 'flats', label: 'Flats', unit: ' ft' },
  { key: 'letters', label: 'Letters', unit: ' ft' },
  { key: 'parcels', label: 'Parcels', unit: '' },
  { key: 'sprs', label: 'SPRs', unit: '' },
];

export function formatVolume(value, unit = '') {
  if (value === null || value === undefined) return '—';
  // Feet come in quarter steps (2.25); counts are whole. Trim, don't pad.
  const s = unit ? String(Math.round(value * 100) / 100) : String(Math.round(value));
  return s + unit;
}

// saveRouteHistory writes 0 for blanks, so an all-zero/all-null day is a
// day volumes were never entered -- no real day has 0 DPS and 0 parcels.
// A single recorded 0 next to real numbers stays 0.
export function hasRecordedVolumes(volumes) {
  return VOLUME_FIELDS.some(({ key }) => (volumes?.[key] ?? 0) > 0);
}

export function emptyDay(date, routeId = null) {
  return {
    date,
    route_id: routeId,
    session_id: null,
    total_minutes: 0,
    first_721_start: null,
    begin_time: null,
    actual_clock_out: null,
    total_from_clock: false,
    codes: { '722': 0, '721': 0, '736': 0, '732': 0, '744': 0 },
    exclude_from_averages: false,
    exclusion_reason: null,
    salvaged: false,
    manual_day: false,
    daily_log: null,
    no_lunch: false,
    short_day_reason: null,
    gross_minutes: 0,
    lunch_minutes: 0,
    auxiliary_assistance: false,
    assistance_minutes: 0,
    volumes: { dps: null, flats: null, letters: null, parcels: null, sprs: null },
    curtailed_letters: null,
    curtailed_flats: null,
    has_boxholder: false,
    cased_boxholder: false,
    day_type: null,
    from_route_history: false,
    from_operation_codes: false,
  };
}

export function mergeHistoryDays({ operationCodes = [], routeHistory = [], routeId = null, lunchMinutes = 0, lunchByRoute = null } = {}) {
  const map = new Map();
  const day = (date) => {
    if (!map.has(date)) map.set(date, emptyDay(date, routeId));
    return map.get(date);
  };

  // 1) route_history spine: every logged day shows up.
  for (const r of routeHistory || []) {
    if (!r?.date) continue;
    const d = day(r.date);
    d.from_route_history = true;
    d.exclude_from_averages = !!r.exclude_from_averages;
    d.exclusion_reason = r.exclusion_reason || null;
    // A salvaged day (street time dropped, finished parts kept)
    // carries its meaning in the daily_log stamp, NOT in the
    // exclusion flag; the timeline reads the stamp to label it,
    // so a street-less day reads as salvaged, not broken.
    d.salvaged = isSalvagedDay(r);
    d.manual_day = isManualDay(r);
    d.daily_log = r.daily_log || r.dailyLog || null;
    // The two ends of the clock (build .94), read by the one
    // reader every anchored figure shares (utils/dayMarks.js
    // clockEndsOfDay): the saved clock-out, and the day's begin
    // as the morning capture froze it (the effective start the
    // whole day was figured from: the carrier's start override
    // when they set one, else the route's start time; a capture
    // stamped for a different date is stale and ignored). A
    // salvaged day carries the same pair when its
    // carrier-confirmed save recorded them.
    const ends = clockEndsOfDay({
      date: r.date,
      daily_log: d.daily_log,
      actual_clock_out: r.actual_clock_out || null,
    });
    d.actual_clock_out = ends.clockOutTime;
    d.begin_time = ends.beginTime;
    d.auxiliary_assistance = !!r.auxiliary_assistance;
    d.assistance_minutes = num(r.assistance_minutes);
    d.volumes = {
      dps: numOrNull(r.dps),
      flats: numOrNull(r.flats),
      letters: numOrNull(r.letters),
      parcels: numOrNull(r.parcels),
      sprs: numOrNull(r.spurs ?? r.sprs),
    };
    d.curtailed_letters = numOrNull(r.curtailed_letters);
    d.curtailed_flats = numOrNull(r.curtailed_flats);
    d.has_boxholder = !!r.has_boxholder;
    d.cased_boxholder = !!r.cased_boxholder;
    d.day_type = r.day_type && r.day_type !== 'normal' ? r.day_type : null;
    d._stored = {
      // 722 AM office: same value the End of Day card calls actual 722
      // (clock-in to leaving office, load-truck minutes taken out when
      // captured at Start Route). office_time is where it actually lands.
      '722': firstPositive(r.actual_office_time, r.office_722_time, r.office_time),
      '721': num(r.street_time),
      '744': num(r.pm_office_time),
    };
  }

  // 2) operation codes: real timer rows, summed by code.
  for (const c of operationCodes || []) {
    if (!c?.date || !c?.code) continue;
    const d = day(c.date);
    d.from_operation_codes = true;
    if (!d.session_id) d.session_id = c.session_id || null;
    d.codes[c.code] = (d.codes[c.code] || 0) + num(c.duration_minutes);
    if (c.code === '721' && c.start_time) {
      if (!d.first_721_start || new Date(c.start_time) < new Date(d.first_721_start)) {
        d.first_721_start = c.start_time;
      }
    }
  }

  // 3) Fill gaps from route_history, never double-count a code timers gave.
  const out = [];
  for (const d of map.values()) {
    for (const [code, mins] of Object.entries(d._stored || {})) {
      if ((d.codes[code] || 0) <= 0 && mins > 0) d.codes[code] = mins;
    }
    delete d._stored;
    // Gross is the one shared definition (utils/dayMarks.js
    // grossDayMinutes): all worked codes, breaks out, helping in.
    d.gross_minutes = grossDayMinutes(d.codes);
    // Lunch comes out of the displayed total, once, here and nowhere
    // else (utils/dayMarks.js has the rule: over 6 hours gross, the
    // day's own route's lunch, never on a No lunch taken day). The
    // codes themselves stay raw; a BRK_LUNCH row is never subtracted
    // on top of this, so lunch cannot come out twice.
    d.no_lunch = isNoLunch(d);
    d.short_day_reason = shortDayReasonOf(d);
    const lunch = lunchByRoute ? num(lunchByRoute[d.route_id]) : num(lunchMinutes);
    d.lunch_minutes = lunchDeduction({ grossMinutes: d.gross_minutes, lunchMinutes: lunch, noLunch: d.no_lunch });
    // The displayed total answers to the clock when the day
    // recorded both ends of it (build .94, utils/dayMarks.js
    // clockAnchoredTotal): clock time outside a timer row used to
    // vanish from this total (Dana's Dec 29, 2026 read 8:06
    // against a 7:30 begin and a 16:24 clock-out). The lunch that
    // comes out is the figure just computed, the same one the
    // gross path deducts. Any day missing an end of the clock
    // keeps the gross total exactly as before. This total is a
    // display figure for this timeline only: gross_minutes above
    // is untouched, and the paid-hours paths and prediction
    // grading compute from the day's own fields, never from here.
    const anchored = clockAnchoredTotal({
      beginTime: d.begin_time,
      clockOutTime: d.actual_clock_out,
      lunchMinutes: d.lunch_minutes,
    });
    d.total_from_clock = anchored != null;
    d.total_minutes = anchored != null ? anchored : d.gross_minutes - d.lunch_minutes;
    // A day added by hand (checklist item 60) has no measured
    // time by construction; it still shows, labeled, so the
    // carrier can see it and reach it to edit or delete it.
    if (d.total_minutes > 0 || d.manual_day) out.push(d);
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
