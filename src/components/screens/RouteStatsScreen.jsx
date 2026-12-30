import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft } from 'lucide-react';
import { format } from 'date-fns';
import Card from '../shared/Card';
import { getRouteHistory } from '../../services/routeHistoryService';
import { offRouteService } from '../../services/offRouteService';
import { offRouteByDate } from '../../utils/offRoute';
import { computeRouteStatsSummary, computeAverageTimes } from '../../utils/routePanelStats';
import { formatMinutesAsTime, parseLocalDate } from '../../utils/time';
import { MIN_DAYS_FOR_MODEL } from '../../services/perRouteModelService';

// Per-route Stats panel (checklist item 102, Build 1; team memo
// team-review-route-stats-and-history-tab-2026-12-30.md). Opened
// from the Stats button on a route card, for THAT route, without
// switching the active route: this screen holds only its own local
// state and makes only read-only fetches, so the carrier's day in
// progress is never disturbed by looking.
//
// The figures are the Stats tab's own computations
// (utils/routePanelStats.js), fed this route's latest 90 history
// rows (the identical load the store makes for the Stats tab), this
// route's lunch length, its street-reset stamp, and its recorded
// helping by date. No new math and no second definition of any
// average: what this panel says about a route is what Stats says
// about it when the route is selected.
//
// route_history has no carrier column, so a route record's rows are
// its owner's days only. The standing line below says so on its
// face: "Your days on this route." For a regular that is invisible
// truth; for a T6 it is the difference between the app informing
// her and the app misleading her.
export default function RouteStatsScreen({ route, onBack }) {
  const [rows, setRows] = useState(null);
  const [offRouteMap, setOffRouteMap] = useState({});
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setOffRouteMap({});
    setLoadFailed(false);
    if (!route?.id) return undefined;
    getRouteHistory(route.id, 90)
      .then((r) => { if (!cancelled) setRows(Array.isArray(r) ? r : []); })
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    offRouteService.fetchOffRouteRows(route.id)
      .then((r) => { if (!cancelled) setOffRouteMap(offRouteByDate(r)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [route?.id]);

  const summary = useMemo(() => {
    if (!rows) return null;
    return computeRouteStatsSummary(rows, {
      streetResetDate: route?.streetResetDate ?? null,
      tourMinutes: Math.round(Number(route?.tourLength ?? 8.5) * 60),
    });
  }, [rows, route]);

  const times = useMemo(() => {
    if (!rows) return null;
    return computeAverageTimes(rows, {
      streetResetDate: route?.streetResetDate ?? null,
      offRouteMap,
      lunchMinutes: Number(route?.lunchDuration ?? 30) || 0,
    });
  }, [rows, route, offRouteMap]);

  const span = useMemo(() => {
    if (!rows || rows.length === 0) return null;
    const dates = rows.map((r) => r?.date).filter(Boolean).sort();
    if (dates.length === 0) return null;
    const fmt = (s) => {
      const d = parseLocalDate(s);
      return d ? format(d, 'MMM d, yyyy') : s;
    };
    return { from: fmt(dates[0]), to: fmt(dates[dates.length - 1]) };
  }, [rows]);

  const learning = (count) => count < MIN_DAYS_FOR_MODEL;

  return (
    <div className="p-4 max-w-4xl mx-auto pb-20">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-medium text-gray-600 hover:text-gray-900 mb-4"
      >
        <ArrowLeft size={18} />
        <span>Back to routes</span>
      </button>

      <h1 className="text-2xl font-bold text-gray-800">Route {route?.routeNumber} Stats</h1>
      <p className="text-gray-700 mt-1 font-medium">Your days on this route.</p>
      {span && (
        <p className="text-gray-600 mt-1">
          Your last {rows.length} logged {rows.length === 1 ? 'day' : 'days'} on this route, {span.from} to {span.to}.
        </p>
      )}

      {loadFailed ? (
        <Card className="mt-6">
          <p className="text-gray-700">Could not load this route's days. Check your connection and try again.</p>
        </Card>
      ) : rows == null ? (
        <Card className="mt-6">
          <p className="text-gray-600">Loading…</p>
        </Card>
      ) : (
        <>
          <Card className="mt-6">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Stops</p>
                <p className="text-xl font-bold text-gray-900">{route?.stops ?? '—'}</p>
                <p className="text-sm text-gray-500 mt-1">Route setup</p>
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average DPS</p>
                {summary ? (
                  <>
                    <p className="text-xl font-bold text-gray-900">{summary.avgDPS}</p>
                    <p className="text-sm text-gray-500 mt-1">{summary.totalDays} {summary.totalDays === 1 ? 'day' : 'days'}</p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average flats (feet)</p>
                {summary ? (
                  <>
                    <p className="text-xl font-bold text-gray-900">{summary.avgFlats.toFixed(1)}</p>
                    <p className="text-sm text-gray-500 mt-1">{summary.totalDays} {summary.totalDays === 1 ? 'day' : 'days'}</p>
                  </>
                ) : (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average street time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.streetDays) ? (
                  <>
                    <p className="text-base font-semibold text-gray-700">still learning, {times.streetDays} of {MIN_DAYS_FOR_MODEL} days</p>
                    {route?.streetResetDate && times.streetDays === 0 ? (
                      <p className="text-sm text-gray-500 mt-1">No street days since the change yet</p>
                    ) : null}
                  </>
                ) : times.street721 == null ? (
                  <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.street721}m</p>
                    <p className="text-sm text-gray-500 mt-1">Help-adjusted, lunch out. {times.streetDays} {times.streetDays === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average office time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.am722}m</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">Average PM office</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-gray-900">{times.pm744Used}m</p>
                    <p className="text-sm text-gray-500 mt-1">Typical day (median). Average: {times.pm744}m</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>

              <div className="bg-gray-50 rounded-lg p-4 border border-indigo-200">
                <p className="text-sm text-gray-600 mb-1">Average Route Time</p>
                {!times ? (
                  <p className="text-sm font-semibold text-gray-700">No days yet</p>
                ) : times.total == null ? (
                  <p className="text-sm font-semibold text-gray-700">No street days since the change yet</p>
                ) : learning(times.days) ? (
                  <p className="text-base font-semibold text-gray-700">still learning, {times.days} of {MIN_DAYS_FOR_MODEL} days</p>
                ) : (
                  <>
                    <p className="text-xl font-bold text-indigo-700">{formatMinutesAsTime(times.total)}</p>
                    <p className="text-sm text-gray-500 mt-1">{times.days} {times.days === 1 ? 'day' : 'days'}</p>
                  </>
                )}
              </div>
              {/* Item 100 (not yet approved): the route-day vs paid-day
                  comparison lands directly under Average Route Time
                  here, this figure's final home, when Dana gives it
                  its word. Nothing of it is in this build. */}
            </div>
          </Card>

          {rows.length === 0 && (
            <p className="text-gray-600 mt-4">
              No days logged on this route yet. Your averages start with your first finished day.
            </p>
          )}
        </>
      )}
    </div>
  );
}
