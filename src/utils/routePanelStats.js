// The Stats tab's two route computations, moved out of StatsScreen
// (checklist item 102, Build 1) so the per-route Stats panel on the
// Routes tab runs the IDENTICAL math on the route it is opened for.
// One definition of every average, shared by both surfaces: the
// panel and the Stats tab can never disagree about a route, and
// neither can drift from the basis the morning number stands on.
// StatsScreen calls these for the selected route; RouteStatsScreen
// calls them for the route whose Stats button was tapped, fed that
// route's own latest 90 history rows (getRouteHistory(routeId, 90),
// the same load the store makes), its own lunch length, its own
// street-reset stamp, and its own recorded helping by date.

import { helpAdjustedStreetMinutes, meanOfUsable } from './assistance.js';
import { bestPerformanceDay, usablePaidDays, PAID_DAY_MINUTES } from './routeStats.js';
import { isBeforeRouteChange } from './routeChange.js';
import { isSalvagedDay } from './recoveredDay.js';
import { typicalPmOfficeMinutes } from './paidCrossings.js';
import { lunchDeduction, isNoLunch, grossDayMinutes } from './dayMarks.js';

// The StatsScreen `stats` memo, verbatim: volume averages (straight
// means over the loaded rows), the help-adjusted street mean, raw
// overtime against the tour, best day, last-7 street. tourMinutes is
// the route's tour length in minutes, computed by the caller the way
// StatsScreen always computed it.
export function computeRouteStatsSummary(history, { streetResetDate = null, tourMinutes = 510 } = {}) {
  try {
    if (!history || history.length === 0) {
      return null;
    }

    const safeHistory = (history || []).filter(Boolean);
    const totalDays = safeHistory.length;

    if (totalDays === 0) return null;

    const last30Days = safeHistory.filter(day => {
    const dayDate = new Date(day.date);
    const now = new Date();
    const diffDays = (now - dayDate) / (1000 * 60 * 60 * 24);
    return diffDays <= 30;
  });

  const avgDPS = Math.round(
    safeHistory.reduce((sum, day) => sum + (day.dps || 0), 0) / totalDays
  );
  const avgFlats = safeHistory.reduce((sum, day) => sum + (day.flats || 0), 0) / totalDays;
  const avgParcels = Math.round(
    safeHistory.reduce((sum, day) => sum + (day.parcels || 0), 0) / totalDays
  );
  // Street averages are help-adjusted, same cleaning as the model
  // (Dana, Dec 17, 2026): assistance back at 1.15x, excluded and
  // blank-minutes help out. Overtime below stays RAW -- time
  // actually worked. Best day is raw street too, but skips
  // assistance days entirely (Dana, Dec 25, 2026): a help day's low
  // street time is the helper's work, not the carrier's own best.
  // Route change (checklist item 52): on a changed route the
  // street averages and Best Performance read post-change days
  // only; the volume averages and overtime above and below keep
  // the whole history, they are not street figures.
  const streetHistory = streetResetDate
    ? safeHistory.filter((d) => !isBeforeRouteChange(d.date, streetResetDate))
    : safeHistory;
  const adjustedStreet = helpAdjustedStreetMinutes(streetHistory);
  const avgStreetTime = meanOfUsable(adjustedStreet);

  // Overtime: anything past tour length (default 8.5h) counts as OT.
  // We compute this from 722 (office) + 721 (street) + 744 (pm office) to avoid relying on saved overtime fields.
  const getMinutes = (day) => {
    if (!day) return 0;
    const am722 = Number(day.officeTime ?? day.office_time ?? 0) || 0;
    const pm744 = Number(day.pmOfficeTime ?? day.pm_office_time ?? 0) || 0;
    const street721 = Number(day.streetTimeNormalized ?? day.street_time_normalized ?? day.streetTime ?? day.street_time ?? 0) || 0;
    return am722 + pm744 + street721;
  };

  const totalOvertime = safeHistory.reduce((sum, day) => {
    const ot = Math.max(0, getMinutes(day) - tourMinutes);
    return sum + ot;
  }, 0);

  const avgOvertime = totalOvertime / totalDays;

  const bestDay = bestPerformanceDay(safeHistory, { streetResetDate });

  const avgLast7Street = meanOfUsable(streetHistory
    .map((day, i) => ({ day, street: adjustedStreet[i] }))
    .filter(({ day }) => (new Date() - new Date(day.date)) / (1000 * 60 * 60 * 24) <= 7)
    .map(({ street }) => street));

  return {
    totalDays,
    last30Days: last30Days.length,
    avgDPS,
    avgFlats,
    avgParcels,
    avgStreetTime,
    avgOvertime: Math.round(avgOvertime),
    totalOvertime: Math.round(totalOvertime),
    bestDay,
    avgLast7Street,
  };
  } catch (e) {
    console.error('[routePanelStats] stats calc failed:', e);
    return null;
  }
}

// The StatsScreen Average Times composition, verbatim: 722 mean,
// 721 help-adjusted with the day's own lunch taken out, 744 the
// prediction's own typical (the route median from
// typicalPmOfficeMinutes) with its plain average kept for display,
// and the total the card labels Average Route Time. lunchMinutes is
// the route's own lunch length; offRouteMap is the route's recorded
// helping (736) by date, which the lunch floor test counts.
export function computeAverageTimes(history, { streetResetDate = null, offRouteMap = {}, lunchMinutes = 30 } = {}) {
  if (!history || history.length === 0) return null;

  const days = history.filter((d) => {
    // A salvaged day (street time dropped, finished parts kept)
    // is not an average full day: leaving it in would quietly
    // shrink this composition by a street time nobody claimed
    // (team proposal, Dec 27, 2026). Its office minutes still
    // count where office time is measured on its own (the
    // office pace pairs), just not in an all-in day average.
    if (isSalvagedDay(d)) return false;
    const st = d.streetTimeNormalized ?? d.street_time_normalized ?? d.streetTime ?? d.street_time;
    const hasAny = (d.officeTime ?? d.office_time ?? 0) > 0 || (st ?? 0) > 0 || (d.pmOfficeTime ?? d.pm_office_time ?? 0) > 0;
    return hasAny;
  });

  if (days.length === 0) return null;

  const avg = (arr) => arr.reduce((s, n) => s + n, 0) / (arr.length || 1);

  const am722 = avg(days.map((d) => Number(d.officeTime ?? d.office_time ?? 0) || 0));
  // 721 average help-adjusted (whole-history gate, then this subset);
  // 722/744 are the carrier's own office time either way.
  const adjustedAll = helpAdjustedStreetMinutes(history);
  const streetByDay = new Map(history.map((d, i) => [d, adjustedAll[i]]));
  // Route change (checklist item 52): the 721 line is a street
  // figure, so on a changed route it averages the post-change
  // days in this composition only; the 722/744 lines above and
  // below keep every day. With no post-change day yet the street
  // figure is null, not a number built on the old territory.
  const streetSubset = streetResetDate
    ? days.filter((d) => !isBeforeRouteChange(d.date, streetResetDate))
    : days;
  const street721Raw = streetSubset.length
    ? meanOfUsable(streetSubset.map((d) => streetByDay.get(d)))
    : null;
  // 744 the way the prediction itself figures it (aligned to
  // the .38 setup, Dec 27, 2026): the typical PM office is the
  // route MEDIAN of the last 30 days, from the one place the
  // rule lives (utils/paidCrossings.js typicalPmOfficeMinutes),
  // and P85 survives only as the labeled cushion the safe
  // headline adds on top. This block used to cap its own average
  // at its own inline P85, a second and different 744 rule; the
  // average is still returned for display, but the composition
  // below builds on the median, the figure the app itself uses.
  const pmTypical = typicalPmOfficeMinutes(days);
  const pm744 = pmTypical.avg;
  const pm744P85 = pmTypical.p85;

  // Lunch rule (Dana, Dec 25, 2026; utils/dayMarks.js): a day's
  // lunch comes out of its total only when the day ran over six
  // hours and is not marked No lunch taken. The deduction here is
  // the average of each day's own deduction at this route's lunch
  // length, not the old flat 30 off every day alike, so this total
  // reads the same way the History totals do.
  const routeLunch = Number(lunchMinutes ?? 30) || 0;
  // The lunch average belongs to the street line it is taken
  // out of, so on a changed route it averages the same
  // post-change subset; unstamped it is every day, as before.
  const lunchAvg = avg(streetSubset.map((d) => lunchDeduction({
    // The floor test sees the WHOLE worked day (Dana, Dec 26,
    // 2026, .30): the shared grossDayMinutes over the day's
    // fields under their codes, the day's recorded helping
    // minutes (736) included, built exactly the way
    // paidMinutesOfDay builds it. This site used to test
    // own-route minutes only, so a day that crossed six hours
    // only with helping counted kept its lunch in this average
    // while History and the pay paths took it out.
    grossMinutes: grossDayMinutes({
      '722': Number(d.officeTime ?? d.office_time ?? 0) || 0,
      '721': Number(d.streetTime ?? d.street_time ?? 0) || 0,
      '744': Number(d.pmOfficeTime ?? d.pm_office_time ?? 0) || 0,
      '736': Number(offRouteMap?.[d.date]?.minutes || 0) || 0,
    }),
    lunchMinutes: routeLunch,
    noLunch: isNoLunch(d),
  })));
  const street721Adjusted = street721Raw == null ? null : Math.max(0, street721Raw - lunchAvg);

  const total = street721Adjusted == null ? null : am722 + street721Adjusted + pmTypical.used;

  return {
    days: days.length,
    streetDays: streetSubset.length,
    streetResetDate,
    am722: Math.round(am722),
    street721Raw: street721Raw == null ? null : Math.round(street721Raw),
    street721: street721Adjusted == null ? null : Math.round(street721Adjusted),
    pm744: Math.round(pm744),
    pm744P85,
    pm744Used: pmTypical.used,
    total: total == null ? null : Math.round(total),
    lunchDeductedMinutes: Math.round(lunchAvg),
  };
}

// The route-day donut (checklist item 107, build .104): the three
// parts of the composition above, in display order, each with its
// share of the day. The values ARE the composition's figures
// (am722, street721, pm744Used), read off the object
// computeAverageTimes returned: no second computation of any of
// them, so the chart can never disagree with the tiles under it.
// Null when there is no composition or no street figure (a changed
// route with no post-change street day yet): the panel then shows
// its still-learning or no-street-days wording instead of a chart.
export function routeDayDonutSlices(times) {
  if (!times || times.street721 == null || times.total == null) return null;
  const parts = [
    { key: 'office', label: 'AM office', minutes: times.am722 },
    { key: 'street', label: 'Street time', minutes: times.street721 },
    { key: 'pm', label: 'PM office', minutes: times.pm744Used },
  ];
  const total = parts.reduce((s, p) => s + p.minutes, 0);
  if (!(total > 0)) return null;
  return parts.map((p) => ({ ...p, share: p.minutes / total }));
}

// Average overtime per day for the donut's center (checklist item
// 107, build .104), from the pay path and nothing else: the days
// are usablePaidDays over the panel's loaded rows (the same pool
// the workweek card and Hours by week read, paidHoursMinutesOfDay
// and all its rulings: the clock anchor, the short-day fill, the
// recovered and salvaged branches), and a day's overtime is its
// paid minutes past a straight eight (PAID_DAY_MINUTES), the split
// summarizeWorkweek makes. Days at or under eight count zero: the
// average is per day over the whole pool, not per long day. NOT
// the stats summary's avgOvertime above: that one is raw minutes
// past the route's tour length off the piece sums, a different
// figure with a different job (the Overview card). Null when the
// pool is empty.
export function computeAverageOvertime(history, { lunchMinutes = 30, offRouteMap = {} } = {}) {
  if (!history || history.length === 0) return null;
  const usable = usablePaidDays(history, new Date(), lunchMinutes, offRouteMap);
  if (usable.length === 0) return null;
  const total = usable.reduce((s, d) => s + Math.max(0, d.paidMinutes - PAID_DAY_MINUTES), 0);
  return { avgOvertime: Math.round(total / usable.length), days: usable.length };
}
