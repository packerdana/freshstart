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

export function emptyDay(date, routeId = null) {
  return {
    date,
    route_id: routeId,
    session_id: null,
    total_minutes: 0,
    first_721_start: null,
    codes: { '722': 0, '721': 0, '736': 0, '732': 0, '744': 0 },
    exclude_from_averages: false,
    exclusion_reason: null,
    auxiliary_assistance: false,
    assistance_minutes: 0,
    from_route_history: false,
    from_operation_codes: false,
  };
}

export function mergeHistoryDays({ operationCodes = [], routeHistory = [], routeId = null } = {}) {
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
    d.auxiliary_assistance = !!r.auxiliary_assistance;
    d.assistance_minutes = num(r.assistance_minutes);
    d._stored = {
      '722': num(r.actual_office_time ?? r.office_722_time ?? r.office_time),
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
    // Break rows (BRK_*) are timeline detail, not tour time.
    d.total_minutes = Object.entries(d.codes)
      .filter(([code]) => !String(code).startsWith('BRK_'))
      .reduce((s, [, m]) => s + num(m), 0);
    if (d.total_minutes > 0) out.push(d);
  }
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
