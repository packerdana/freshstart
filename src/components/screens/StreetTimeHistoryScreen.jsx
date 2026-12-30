import { useState, useEffect, useMemo, useRef } from 'react';
import { History, Calendar, Clock, ChevronDown, ChevronUp, Search, TrendingUp, Trash2, AlertCircle, Check, Ban, Users, NotebookPen, LifeBuoy, Flag } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import ExclusionReasonModal from '../shared/ExclusionReasonModal';
import FixDayEditor from '../shared/FixDayEditor';
import useFixDayStore from '../../stores/fixDayStore';
import useRouteStore from '../../stores/routeStore';
import { getStreetTimeSummaryByDate, getOperationCodesForDate, formatDuration } from '../../services/streetTimeHistoryService';
import { setExcludeFromAverages, patchDayDailyLog, applyShortDayMark } from '../../services/dataQualityService';
import { SHORT_DAY_MARKS, shortDayMarkLabel, withNoLunch, isShortDay } from '../../utils/dayMarks';
import { useDayDeletion } from '../../hooks/useDayDeletion';
import { formatMinutesAsTime } from '../../utils/time';
import { VOLUME_FIELDS, formatVolume, hasRecordedVolumes } from '../../utils/historySummary';
import { helpAdjustedStreetMinutes } from '../../utils/assistance';
import { helpingSegmentLabel, pickupSegmentLabel } from '../../utils/offRoute';
import { format, parseISO, differenceInDays } from 'date-fns';
import { DayNotesBlock, NotesTimelineView } from '../shared/DayNotes';
import { listDayNotes } from '../../services/dayNotesService';
import { listStuckFlags } from '../../services/stuckFlagService';
import { getTossedSegmentsForDate, restoreSegmentSampleById, getTossedCountsByDate } from '../../services/segmentTossService';
import { stuckFlagsByDate, stuckFlagFromOpCode, STUCK_CODE } from '../../utils/stuckFlags';
import { notesByDate } from '../../utils/dayNotes';
import { getLocalDateString } from '../../utils/time';
import { isBeforeRouteChange } from '../../utils/routeChange';

export default function StreetTimeHistoryScreen() {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [historySummary, setHistorySummary] = useState([]);
  const [expandedKey, setExpandedKey] = useState(null);
  const [expandedItem, setExpandedItem] = useState(null);
  const [expandedCodes, setExpandedCodes] = useState([]);
  // Tossed segment samples on the expanded day (Dana, Dec 26, 2026),
  // with Put it back. See utils/segmentToss.js for the rules.
  const [expandedTossed, setExpandedTossed] = useState([]);
  const [tossSaving, setTossSaving] = useState(false);
  // Tossed counts per date, for the day-card badge.
  const [tossedByDate, setTossedByDate] = useState(new Map());
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [dayToDelete, setDayToDelete] = useState(null);
  const [deleteResult, setDeleteResult] = useState(null);
  const [showExclusionModal, setShowExclusionModal] = useState(false);
  const [exclusionModalItem, setExclusionModalItem] = useState(null);
  const [exclusionModalLoading, setExclusionModalLoading] = useState(false);
  // Months collapsed by default (Dana, Dec 17: no endless scroll).
  // Current month open, older closed; this holds only his taps.
  const [monthOpen, setMonthOpen] = useState({});
  const [yearOpen, setYearOpen] = useState({});
  // Private day notes (Dana, Dec 18, 2026): Days | Notes inside History,
  // no new bottom tab. Notes are the carrier's own, all routes in the
  // timeline; a day card shows only this route's (or unrouted) notes.
  const [view, setView] = useState('days');
  // Stuck flags ("I'm stuck, keep going" escape hatch): shown on the day
  // card and in the expanded day, so a placeholder spot can be found and
  // fixed after the fact.
  const [stuckByDate, setStuckByDate] = useState(new Map());
  const [dayNotes, setDayNotes] = useState([]);
  const [notesNotSetUp, setNotesNotSetUp] = useState(false);
  const [notesLoading, setNotesLoading] = useState(true);

  // History is carrier-level (checklist item 102, Build 2): the day
  // list unions every route record the carrier owns, each day stamped
  // with its own route, the way the Settings data export already
  // loops routes and labels each row. The store's routes map is the
  // route list; the loaders read it through a ref so they can key
  // their effects on the set of route ids alone (the map object
  // changes identity whenever any route's stored history refreshes).
  const { currentRouteId, loadRouteHistory, routes } = useRouteStore();
  const { deletingDate, deleteStreetTimeDay } = useDayDeletion();
  const routesList = useMemo(
    () => Object.values(routes || {}).filter((r) => r?.id),
    [routes]
  );
  const routesListRef = useRef(routesList);
  routesListRef.current = routesList;
  const routeIdsKey = routesList.map((r) => r.id).sort().join(',');
  const currentRouteLabel = routesList.find((r) => r.id === currentRouteId)?.routeNumber ?? null;
  const dayKey = (item) => `${item?.route_id || ''}|${item?.date || ''}`;

  const loadDayNotes = async () => {
    try {
      const { notes, notSetUp } = await listDayNotes();
      setDayNotes(notes);
      setNotesNotSetUp(notSetUp);
    } catch (error) {
      console.error('Failed to load notes:', error);
    } finally {
      setNotesLoading(false);
    }
  };

  useEffect(() => { loadDayNotes(); }, []);

  // Stuck flags and tossed counts are per-route reads; the union
  // list keys them by route and date together, so two routes sharing
  // a date never trade badges.
  const loadStuckFlags = async () => {
    const map = new Map();
    await Promise.all(routesListRef.current.map(async (r) => {
      try {
        const byDate = stuckFlagsByDate(await listStuckFlags(r.id));
        for (const [date, flags] of byDate) map.set(`${r.id}|${date}`, flags);
      } catch (error) {
        console.warn('Failed to load stuck flags:', error);
      }
    }));
    setStuckByDate(map);
  };

  useEffect(() => { loadStuckFlags(); }, [routeIdsKey]);

  const loadTossedCounts = async () => {
    const map = new Map();
    await Promise.all(routesListRef.current.map(async (r) => {
      try {
        const byDate = await getTossedCountsByDate(r.id);
        for (const [date, count] of byDate) map.set(`${r.id}|${date}`, count);
      } catch (error) {
        console.warn('Failed to load tossed counts:', error);
      }
    }));
    setTossedByDate(map);
  };

  useEffect(() => { loadTossedCounts(); }, [routeIdsKey]);

  // Day-card notes (Build 2): a routed note belongs to its own
  // route's day card; an unrouted note (route_id null) still shows
  // on the day itself, as it did when the list held one route.
  const routedNotesByKey = useMemo(() => {
    const map = new Map();
    for (const n of dayNotes) {
      if (!n.route_id || !n.date) continue;
      const key = `${n.route_id}|${n.date}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(n);
    }
    return map;
  }, [dayNotes]);
  const unroutedNotesByDate = useMemo(
    () => notesByDate(dayNotes.filter((n) => !n.route_id)),
    [dayNotes]
  );
  const notesForItem = (item) => [
    ...(routedNotesByKey.get(dayKey(item)) || []),
    ...(unroutedNotesByDate.get(item.date) || []),
  ];

  // One fetch per route record the carrier owns, merged newest
  // first (the export's loop, export-style). A route whose read
  // fails contributes nothing rather than blanking the whole list;
  // the error state below only fires when every read failed.
  const loadHistorySummary = async () => {
    const list = routesListRef.current;
    if (list.length === 0) { setHistorySummary([]); return; }
    setLoading(true);
    setLoadError(null);
    try {
      const perRoute = await Promise.all(list.map(async (r) => {
        try {
          const days = await getStreetTimeSummaryByDate(r.id);
          return (days || []).map((d) => ({
            ...d,
            route_id: d.route_id || r.id,
            route_number: r.routeNumber ?? null,
            // Route change (checklist item 52): this day's own
            // route's stamp, for the "Before the change" chip.
            street_reset_date: r.streetResetDate ?? null,
          }));
        } catch (error) {
          console.warn('Failed to load history for a route:', error);
          return null;
        }
      }));
      if (perRoute.every((x) => x === null)) {
        throw new Error('Could not load history');
      }
      const merged = perRoute
        .filter(Boolean)
        .flat()
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      setHistorySummary(merged);
    } catch (error) {
      console.error('Failed to load history:', error);
      setHistorySummary([]);
      setLoadError(error?.message || 'Could not load history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadHistorySummary(); }, [routeIdsKey]);

  // Fix Day editor saves (item 56): the editor lives in a shared
  // store; when it reports a save or a move, reload this screen's
  // own summary so the day card reflects the fix.
  const fixDaySavedCount = useFixDayStore((s) => s.savedCount);
  const seenFixDaySaves = useRef(fixDaySavedCount);
  useEffect(() => {
    if (fixDaySavedCount === seenFixDaySaves.current) return;
    seenFixDaySaves.current = fixDaySavedCount;
    loadHistorySummary();
  }, [fixDaySavedCount]);

  const loadCodesForDate = async (item) => {
    const key = dayKey(item);
    if (expandedKey === key) {
      setExpandedKey(null);
      setExpandedItem(null);
      setExpandedCodes([]);
      setExpandedTossed([]);
      return;
    }

    setLoadingDetails(true);
    setExpandedKey(key);
    setExpandedItem(item);
    try {
      const codes = await getOperationCodesForDate(item.route_id, item.date);
      setExpandedCodes(codes);
    } catch (error) {
      console.error('Failed to load codes:', error);
      setExpandedCodes([]);
    } finally {
      setLoadingDetails(false);
    }
    // Tossed segment samples for this day (Dana, Dec 26, 2026):
    // listed under the day with a way to put each one back. A
    // failed read just leaves the day without the list.
    try {
      setExpandedTossed(await getTossedSegmentsForDate(item.route_id, item.date));
    } catch (error) {
      console.warn('Failed to load tossed segment samples:', error);
      setExpandedTossed([]);
    }
  };

  const handleDeleteClick = (e, item) => {
    e.stopPropagation();
    setDayToDelete(item);
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!dayToDelete) return;

    try {
      const result = await deleteStreetTimeDay(dayToDelete.date, dayToDelete.route_id);

      setDeleteResult({
        success: true,
        message: result.message,
        operationCodesDeleted: result.operationCodesDeleted,
        recoverableUntil: result.recoverableUntil
      });

      await loadHistorySummary();

      setTimeout(() => setDeleteResult(null), 3000);
    } catch (error) {
      setDeleteResult({
        success: false,
        message: error.message || 'Failed to delete day'
      });

      setTimeout(() => setDeleteResult(null), 5000);
    } finally {
      setShowDeleteConfirm(false);
      setDayToDelete(null);
    }
  };

  const cancelDelete = () => {
    setShowDeleteConfirm(false);
    setDayToDelete(null);
  };

  const toggleMonth = (monthKey, currentlyOpen) =>
    setMonthOpen(prev => ({ ...prev, [monthKey]: !currentlyOpen }));

  const formatExclusionReason = (reason) => {
    const reasonLabels = {
      maintenance: 'Maintenance / Box prep',
      unusual_conditions: 'Unusual conditions',
      sick: 'Sick leave',
      annual_leave: 'Annual leave',
      lwop: 'LWOP (leave without pay)',
      different_mail_volume: 'Different mail volume',
      other: 'Other',
    };
    return reasonLabels[reason] || reason;
  };

  // Tossed segment samples (Dana, Dec 26, 2026): putting one back
  // re-includes its sample, and the next stretch's, in the averages.
  const handleRestoreTossed = async (tossed) => {
    if (!expandedItem || tossSaving || !tossed?.waypointId) return;
    try {
      setTossSaving(true);
      await restoreSegmentSampleById(tossed.waypointId, tossed.notes);
      setExpandedTossed(await getTossedSegmentsForDate(expandedItem.route_id, expandedItem.date));
      loadTossedCounts();
    } catch (error) {
      console.error('Failed to restore tossed segment sample:', error);
    } finally {
      setTossSaving(false);
    }
  };

  // Day details (Dana, Dec 25, 2026): the No lunch taken mark and the
  // short-day leave marks, editable here after the fact, same services
  // the End of Day card writes through.
  const [dayMarkSaving, setDayMarkSaving] = useState(false);

  const handleToggleNoLunch = async (item) => {
    if (!item?.route_id || dayMarkSaving) return;
    try {
      setDayMarkSaving(true);
      await patchDayDailyLog({
        routeId: item.route_id,
        date: item.date,
        patch: withNoLunch(item.daily_log, !item.no_lunch),
      });
      await loadHistorySummary();
    } catch (err) {
      console.error('Failed to set No lunch taken:', err);
      alert(err?.message || 'Failed to update day');
    } finally {
      setDayMarkSaving(false);
    }
  };

  const handleShortDayMark = async (item, markId) => {
    if (!item?.route_id || dayMarkSaving) return;
    try {
      setDayMarkSaving(true);
      await applyShortDayMark({
        routeId: item.route_id,
        date: item.date,
        mark: item.short_day_reason === markId ? null : markId,
      });
      await loadHistorySummary();
      if (item.route_id === currentRouteId && typeof loadRouteHistory === 'function') {
        await loadRouteHistory(currentRouteId);
      }
    } catch (err) {
      console.error('Failed to set day mark:', err);
      alert(err?.message || 'Failed to update day');
    } finally {
      setDayMarkSaving(false);
    }
  };

  const handleToggleExclude = async (item, exclude, reason = null) => {
    if (!item?.route_id) return;

    try {
      setExclusionModalLoading(true);
      await setExcludeFromAverages({
        routeId: item.route_id,
        date: item.date,
        exclude,
        reason,
      });
      await loadHistorySummary();
      // Refresh route_history-based stats/averages too, when the
      // day sits on the selected route the store is holding.
      if (item.route_id === currentRouteId && typeof loadRouteHistory === 'function') {
        await loadRouteHistory(currentRouteId);
      }
    } catch (err) {
      console.error('Failed to toggle exclude_from_averages:', err);
      alert(err?.message || 'Failed to update day');
    } finally {
      setExclusionModalLoading(false);
      setShowExclusionModal(false);
      setExclusionModalItem(null);
    }
  };

  const getFilteredHistory = () => {
    const today = new Date();
    return historySummary.filter(item => {
      if (searchQuery) {
        const dateStr = format(parseISO(item.date), 'MMMM d, yyyy');
        if (!dateStr.toLowerCase().includes(searchQuery.toLowerCase())) {
          return false;
        }
      }

      const itemDate = parseISO(item.date);
      const daysDiff = differenceInDays(today, itemDate);

      switch (dateFilter) {
        case 'week': return daysDiff <= 7;
        case 'month': return daysDiff <= 30;
        case '3months': return daysDiff <= 90;
        default: return true;
      }
    });
  };

  const filteredHistory = getFilteredHistory();

  // Header averages are help-adjusted (Dana, Dec 17, 2026): the day's
  // total with 721 replaced by its help-adjusted street time (assistance
  // back at 1.15x), excluded / blank-minutes help / sanity-gate days out
  // of the average. Day cards below stay RAW, with the assistance badge.
  // Gate is referenced to the whole history, not the filtered view.
  const adjustedTotalByItem = useMemo(() => {
    const street = helpAdjustedStreetMinutes(historySummary, {
      getRawStreet: (d) => Number(d.codes?.['721']) || 0,
    });
    return new Map(historySummary.map((d, i) => [d,
      street[i] == null ? null : d.total_minutes - (Number(d.codes?.['721']) || 0) + street[i]]));
  }, [historySummary]);
  const headerAvg = (items) => {
    const usable = items.map((i) => adjustedTotalByItem.get(i)).filter((v) => v != null);
    return usable.length ? Math.round(usable.reduce((a, b) => a + b, 0) / usable.length) : null;
  };

  // Group filtered days by calendar month for the grouped list view
  const groupedHistory = useMemo(() => {
    const map = new Map();
    filteredHistory.forEach(item => {
      const key = item.date.substring(0, 7); // "YYYY-MM"
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    return Array.from(map.entries()).map(([key, items]) => {
      const [yr, mo] = key.split('-');
      const label = format(new Date(Number(yr), Number(mo) - 1, 1), 'MMMM');
      return { key, label, items };
    });
  }, [filteredHistory]);

  // Year > month > day (Dana, Dec 17)
  const groupedYears = useMemo(() => {
    const map = new Map();
    groupedHistory.forEach((m) => {
      const yr = m.key.substring(0, 4);
      if (!map.has(yr)) map.set(yr, []);
      map.get(yr).push(m);
    });
    return Array.from(map.entries()).map(([year, months]) => ({ year, months }));
  }, [groupedHistory]);

  const getCodeColor = (code) => {
    if (String(code || '').startsWith('BRK_')) return 'bg-slate-50 text-slate-700 border-slate-200';
    switch (code) {
      case '722': return 'bg-blue-50 text-blue-700 border-blue-200';
      case '721': return 'bg-green-50 text-green-700 border-green-200';
      case '736': return 'bg-amber-50 text-amber-700 border-amber-200';
      case '732': return 'bg-amber-50 text-amber-700 border-amber-200';
      case '744': return 'bg-purple-50 text-purple-700 border-purple-200';
      default: return 'bg-gray-50 text-gray-700 border-gray-200';
    }
  };

  if (routesList.length === 0) {
    return (
      <div className="p-4 max-w-2xl mx-auto pb-20">
        <div className="mb-6">
          <h2 className="text-2xl font-bold text-gray-900">Daily Timeline</h2>
        </div>
        <Card>
          <div className="text-center py-8">
            <History className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            <p className="text-gray-600 mb-1">No route configured</p>
            <p className="text-sm text-gray-500">Go to Settings to create your first route</p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-2xl mx-auto pb-20">
      {deleteResult && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-4 rounded-lg shadow-lg ${deleteResult.success ? 'bg-green-600 text-white' : 'bg-red-600 text-white'}`}>
          <div className="flex items-center gap-3">
            {deleteResult.success ? <Check className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            <div>
              <p className="font-semibold">{deleteResult.success ? 'Day Deleted' : 'Delete Failed'}</p>
              <p className="text-sm opacity-90">{deleteResult.message}</p>
              {deleteResult.success && deleteResult.operationCodesDeleted > 0 && (
                <p className="text-xs opacity-75 mt-1">{deleteResult.operationCodesDeleted} code(s) removed</p>
              )}
            </div>
          </div>
        </div>
      )}

      {showDeleteConfirm && dayToDelete && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <Card className="max-w-md w-full">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-6 h-6 text-red-600" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-bold text-gray-900 mb-1">Delete This Day?</h3>
                <p className="text-sm text-gray-600 mb-2">Recoverable for 30 days.</p>
                <p className="text-xs text-amber-600 bg-amber-50 p-2 rounded">⚠️ Operation codes will be soft-deleted</p>
              </div>
            </div>

            <div className="bg-gray-50 rounded-lg p-4 mb-4">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">Date:</span>
                  <span className="font-semibold text-gray-900">{format(parseISO(dayToDelete.date), 'MMMM d, yyyy')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Total Time:</span>
                  <span className="font-semibold text-gray-900">{formatDuration(dayToDelete.total_minutes)}</span>
                </div>
                {dayToDelete.route_number && (
                  <div className="flex justify-between">
                    <span className="text-gray-600">Route:</span>
                    <span className="font-semibold text-gray-900">{dayToDelete.route_number}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3">
              <Button onClick={cancelDelete} variant="secondary" className="flex-1" disabled={deletingDate === dayToDelete.date}>Cancel</Button>
              <Button onClick={confirmDelete} className="flex-1 bg-red-600 hover:bg-red-700" disabled={deletingDate === dayToDelete.date}>
                {deletingDate === dayToDelete.date ? (
                  <span className="flex items-center gap-2">
                    <div className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-solid border-white border-r-transparent"></div>
                    Deleting...
                  </span>
                ) : 'Delete Day'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <div className="mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Daily Timeline</h2>
        <p className="text-sm text-gray-500">{filteredHistory.length > 0 ? `${filteredHistory.length} day(s) of timeline data` : 'No historical data yet'}</p>
        <p className="text-xs text-gray-400 mt-1">💡 Tap any day to view timeline details</p>
        <div className="flex gap-2 mt-4">
          {[['days', 'Days'], ['notes', 'My Notes']].map(([id, label]) => (
            <button key={id} onClick={() => setView(id)}
              className={`px-4 py-2 rounded-lg font-medium text-sm ${view === id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === 'notes' ? (
        <NotesTimelineView
          notes={dayNotes}
          notSetUp={notesNotSetUp}
          loading={notesLoading}
          routeId={currentRouteId}
          routeLabel={currentRouteLabel}
          today={getLocalDateString()}
          onChanged={loadDayNotes}
        />
      ) : (<>

      {filteredHistory.length > 0 && (
        <div className="grid grid-cols-3 gap-3 mb-4">
          <Card className="text-center py-3 px-2">
            <div className="text-2xl font-bold text-blue-600">{filteredHistory.length}</div>
            <div className="text-xs text-gray-500 mt-1">Days Tracked</div>
          </Card>
          <Card className="text-center py-3 px-2">
            <div className="text-2xl font-bold text-green-600">
              {headerAvg(filteredHistory) != null ? formatMinutesAsTime(headerAvg(filteredHistory)) : '—'}
            </div>
            <div className="text-xs text-gray-500 mt-1">Avg Per Day (help-adjusted)</div>
          </Card>
          <Card className="text-center py-3 px-2">
            <div className="text-2xl font-bold text-amber-600">
              {filteredHistory.filter(i => i.exclude_from_averages).length}
            </div>
            <div className="text-xs text-gray-500 mt-1">Excluded</div>
          </Card>
        </div>
      )}

      <Card className="mb-4">
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
          <input type="text" placeholder="Search by date..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent" />
        </div>

        <div className="flex gap-2 overflow-x-auto">
          {[
            { id: 'all', label: 'All Time' },
            { id: 'week', label: 'Last 7 Days' },
            { id: 'month', label: 'Last 30 Days' },
            { id: '3months', label: 'Last 90 Days' },
          ].map((filter) => (
            <button key={filter.id} onClick={() => setDateFilter(filter.id)} className={`px-4 py-2 rounded-lg whitespace-nowrap font-medium transition-colors ${dateFilter === filter.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {filter.label}
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <Card>
          <div className="text-center py-8">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-blue-600 border-r-transparent mb-3"></div>
            <p className="text-gray-600">Loading history...</p>
          </div>
        </Card>
      ) : filteredHistory.length === 0 ? (
        <Card>
          <div className="text-center py-8">
            <History className="w-12 h-12 text-gray-400 mx-auto mb-3" />
            {loadError ? (<>
              <p className="text-gray-600 mb-1">History could not load</p>
              <p className="text-sm text-gray-500 mb-3">Your days are still saved. This was a loading problem, not missing history.</p>
              <Button onClick={loadHistorySummary}>Try again</Button>
            </>) : (<>
              <p className="text-gray-600 mb-1">No street time history found</p>
              <p className="text-sm text-gray-500">{searchQuery || dateFilter !== 'all' ? 'Try adjusting your filters' : 'Start tracking routes to build your history'}</p>
            </>)}
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {groupedYears.map(({ year, months }, yearIdx) => {
            const yearDays = months.flatMap((m) => m.items);
            const yearDefaultOpen = yearIdx === 0 || year === String(new Date().getFullYear()) || !!searchQuery || dateFilter !== 'all';
            const isYearOpen = year in yearOpen ? yearOpen[year] : yearDefaultOpen;
            const yearAvg = headerAvg(yearDays);
            return (
            <div key={year}>
              <button
                onClick={() => setYearOpen(prev => ({ ...prev, [year]: !isYearOpen }))}
                className="w-full flex items-center justify-between px-4 py-3 bg-gray-900 text-white rounded-xl mb-2 font-bold"
              >
                <span className="text-lg">{year}</span>
                <span className="flex items-center gap-3 text-gray-300 text-xs font-normal">
                  <span>{yearDays.length} day{yearDays.length !== 1 ? 's' : ''}{yearAvg != null ? ` · avg ${formatMinutesAsTime(yearAvg)} help-adjusted` : ''}</span>
                  {isYearOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </span>
              </button>
              {isYearOpen && (
              <div className="space-y-3 pl-2">
          {months.map(({ key, label, items }, monthIdx) => {
            const now = new Date();
            const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            // Open by default: this month (or the newest month there is),
            // and anything a search / short filter matched.
            const defaultOpen = key === thisMonth || (yearIdx === 0 && monthIdx === 0) || !!searchQuery || dateFilter !== 'all';
            const isOpen = key in monthOpen ? monthOpen[key] : defaultOpen;
            const isMonthCollapsed = !isOpen;
            const monthAvg = headerAvg(items);
            const monthParcels = items.reduce((s, i) => s + (i.volumes?.parcels || 0), 0);
            const monthDps = items.reduce((s, i) => s + (i.volumes?.dps || 0), 0);
            return (
              <div key={key}>
                {/* Month header */}
                <button
                  onClick={() => toggleMonth(key, isOpen)}
                  className="w-full flex items-center justify-between px-4 py-2.5 bg-blue-600 text-white rounded-xl mb-2 font-semibold text-sm"
                >
                  <span className="flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    {label}
                  </span>
                  <span className="flex items-center gap-3 text-blue-100 text-xs font-normal">
                    <span className="text-right">
                      {items.length} day{items.length !== 1 ? 's' : ''}{monthAvg != null ? ` · avg ${formatMinutesAsTime(monthAvg)} help-adjusted` : ''}
                      {monthParcels > 0 && <span className="block text-blue-200">{monthParcels.toLocaleString()} parcels{monthDps > 0 ? ` · ${monthDps.toLocaleString()} DPS` : ''}</span>}
                    </span>
                    {isMonthCollapsed
                      ? <ChevronDown className="w-4 h-4" />
                      : <ChevronUp className="w-4 h-4" />}
                  </span>
                </button>

                {/* Day cards — hidden when month is collapsed */}
                {!isMonthCollapsed && (
                  <div className="space-y-3">
                    {items.map((item) => {
                      const isExpanded = expandedKey === dayKey(item);
                      const daysAgo = differenceInDays(new Date(), parseISO(item.date));
                      const totalTimeHHMM = formatMinutesAsTime(item.total_minutes);
                      // Leave marks belong to short days only (Dec 27,
                      // 2026, .56): on a full day the buttons just sat
                      // there and read like the app was asking the
                      // carrier to pick leave. A day already marked
                      // keeps its buttons so the mark can be cleared.
                      // total_minutes is already net of lunch.
                      const showLeaveMarks = isShortDay(item.total_minutes) || !!item.short_day_reason;

                      return (
              <Card key={dayKey(item)} className="overflow-hidden">
                <div className="cursor-pointer" onClick={() => loadCodesForDate(item)}>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Calendar className="w-5 h-5 text-gray-600" />
                        <h3 className="font-semibold text-gray-900">{format(parseISO(item.date), 'EEEE, MMMM d, yyyy')}</h3>
                      </div>
                      <p className="text-xs text-gray-500">{daysAgo === 0 ? 'Today' : daysAgo === 1 ? 'Yesterday' : `${daysAgo} days ago`}</p>
                      {item.route_number && <p className="text-xs text-gray-500 mt-1">Route: {item.route_number}</p>}
{(item.auxiliary_assistance || item.assistance_minutes > 0) && (
  <p className="text-xs mt-1 inline-flex items-center gap-1 text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
    <Users className="w-3 h-3" />
    Assistance{item.assistance_minutes > 0 ? `: ${formatMinutesAsTime(item.assistance_minutes)}` : ''}
  </p>
)}
{item.exclude_from_averages && (
  <p className="text-xs mt-1 inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
    <Ban className="w-3 h-3" />
    Excluded{item.exclusion_reason ? `: ${formatExclusionReason(item.exclusion_reason)}` : ' from averages'}
  </p>
) }
{item.no_lunch && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-gray-700 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded">
    No lunch taken
  </p>
)}
{item.short_day_reason && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
    {shortDayMarkLabel(item.short_day_reason)}
  </p>
)}
{item.salvaged && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
    Salvaged day: street time not recorded
  </p>
)}
{item.street_reset_date && isBeforeRouteChange(item.date, item.street_reset_date) && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-gray-700 bg-gray-100 border border-gray-300 px-2 py-0.5 rounded">
    Before the change
  </p>
)}
{notesForItem(item).length > 0 && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-gray-700 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded">
    <NotebookPen className="w-3 h-3" />
    {notesForItem(item).length} note{notesForItem(item).length === 1 ? '' : 's'}
  </p>
)}
{(stuckByDate.get(dayKey(item)) || []).length > 0 && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 font-semibold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded">
    <LifeBuoy className="w-3 h-3" />
    {(stuckByDate.get(dayKey(item)) || []).length} stuck flag{(stuckByDate.get(dayKey(item)) || []).length === 1 ? '' : 's'} — tap day to see
  </p>
)}
{(tossedByDate.get(dayKey(item)) || 0) > 0 && (
  <p className="text-xs mt-1 ml-1 inline-flex items-center gap-1 text-gray-700 bg-gray-100 border border-gray-200 px-2 py-0.5 rounded">
    <Flag className="w-3 h-3" />
    {(tossedByDate.get(dayKey(item)) || 0)} tossed segment sample{(tossedByDate.get(dayKey(item)) || 0) === 1 ? '' : 's'} — tap day to see
  </p>
)}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <div className="text-2xl font-bold text-blue-600">{totalTimeHHMM}</div>
                        <div className="text-xs text-gray-500">time</div>
                      </div>
                      {isExpanded ? <ChevronUp className="w-5 h-5 text-gray-400" /> : <ChevronDown className="w-5 h-5 text-gray-400" />}
                    </div>
                  </div>

                  {/* 722 / 721 / 744 always, dash when not recorded, so a
                      missing 722 is visible instead of silently absent.
                      Other codes (736/732) only when they happened. */}
                  <div className="flex flex-wrap gap-2 mb-3">
                    {[['722', '722 Office'], ['721', '721 Street'], ['744', '744 PM']].map(([code, label]) => (
                      <div key={code} className={`px-3 py-1 rounded-full text-xs font-semibold border ${getCodeColor(code)}`}>
                        {label}: {(item.codes[code] || 0) > 0 ? formatDuration(item.codes[code]) : '—'}
                      </div>
                    ))}
                    {Object.entries(item.codes)
                      .filter(([code, minutes]) => minutes > 0 && !['722', '721', '744'].includes(code))
                      .map(([code, minutes]) => (
                        <div key={code} className={`px-3 py-1 rounded-full text-xs font-semibold border ${getCodeColor(code)}`}>
                          {code}: {formatDuration(minutes)}
                        </div>
                      ))}
                  </div>

                  {hasRecordedVolumes(item.volumes) ? (
                    <div className="grid grid-cols-5 gap-1 mb-1 text-center">
                      {VOLUME_FIELDS.map(({ key, label, unit }) => (
                        <div key={key} className="bg-gray-50 border border-gray-200 rounded-lg py-1.5 px-0.5">
                          <div className="text-sm font-bold text-gray-900 tabular-nums leading-tight">
                            {formatVolume(item.volumes?.[key], unit)}
                          </div>
                          <div className="text-[10px] text-gray-500 leading-tight">{label}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-400 mb-1">Volumes not recorded</p>
                  )}
                  {(item.manual_day || item.has_boxholder || item.cased_boxholder || item.day_type ||
                    (item.curtailed_letters || 0) > 0 || (item.curtailed_flats || 0) > 0) && (
                    <p className="text-xs text-gray-500">
                      {[
                        item.manual_day ? 'Added by hand' : null,
                        item.cased_boxholder
                          ? `Cased boxholder${(item.cased_boxholder_count || 0) > 1 ? ` x${item.cased_boxholder_count}` : ''}`
                          : item.has_boxholder
                            ? `Boxholder${(item.boxholder_count || 0) > 1 ? ` x${item.boxholder_count}` : ''}`
                            : null,
                        item.day_type ? String(item.day_type).replace(/_/g, ' ') : null,
                        (item.curtailed_letters || 0) > 0 ? `Curtailed letters ${formatVolume(item.curtailed_letters, ' ft')}` : null,
                        (item.curtailed_flats || 0) > 0 ? `Curtailed flats ${formatVolume(item.curtailed_flats, ' ft')}` : null,
                      ].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>

                {isExpanded && (
                  <div className="border-t border-gray-200 pt-3 mt-3">
                    {loadingDetails ? (
                      <div className="text-center py-4">
                        <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-blue-600 border-r-transparent"></div>
                      </div>
                    ) : expandedCodes.length > 0 ? (
                      <>
                        {(() => {
                          const breaks = (expandedCodes || []).filter((c) => String(c.code || '').startsWith('BRK_'));
                          const main = (expandedCodes || []).filter((c) => !String(c.code || '').startsWith('BRK_') && String(c.code || '') !== STUCK_CODE);
                          // Stuck flags for this day: the merged list loaded
                          // with the summary, falling back to this day's own
                          // STUCK rows so the section never silently misses
                          // one the codes query already returned.
                          const dayStuckFlags = (stuckByDate.get(dayKey(item)) || []).length > 0
                            ? stuckByDate.get(dayKey(item))
                            : (expandedCodes || []).filter((c) => String(c.code || '') === STUCK_CODE).map(stuckFlagFromOpCode).filter(Boolean);
                          return (
                            <>
                              {dayStuckFlags.length > 0 && (
                                <div className="mb-3 p-3 rounded-lg border-2 border-amber-400 bg-amber-50">
                                  <p className="text-sm font-bold text-amber-900 flex items-center gap-1.5">
                                    <LifeBuoy className="w-4 h-4" />
                                    Stuck {dayStuckFlags.length === 1 ? 'flag' : 'flags'} this day ({dayStuckFlags.length})
                                  </p>
                                  <p className="text-xs text-amber-800 mt-1">
                                    You tapped “I’m stuck — keep going” here. If a stop got a placeholder estimated time, fix its real time on the Street screen or in History.
                                  </p>
                                  <div className="mt-2 space-y-1.5">
                                    {dayStuckFlags.map((flag) => (
                                      <p key={flag.id} className="text-sm text-amber-900">
                                        <span className="font-semibold">{format(parseISO(flag.at), 'h:mm a')}</span>
                                        {' · '}{flag.screenLabel}
                                        {flag.step ? <>{' · '}At: <span className="font-semibold">{flag.step}</span></> : ''}
                                        {!flag.synced && <span className="text-xs"> (saved on this phone only)</span>}
                                      </p>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div className="space-y-2 mb-3 max-h-64 overflow-y-auto">
                                {main.map((code) => (
                                  <div key={code.id} className={`flex items-start gap-2 p-3 rounded-lg border ${getCodeColor(code.code)}`}>
                                    <Clock className="w-4 h-4 mt-0.5 flex-shrink-0" />
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between mb-1">
                                        <span className="text-sm font-semibold">{code.code} - {code.code_name}</span>
                                        <span className="text-sm font-bold">{code.duration_formatted}</span>
                                      </div>
                                      <div className="text-xs text-gray-600">
                                        {format(parseISO(code.start_time), 'h:mm a')} → {code.end_time ? format(parseISO(code.end_time), 'h:mm a') : 'Active'}
                                      </div>
                                      {/* Helping, named (Dana, Dec 25, 2026): a 736/732
                                          segment says which route it helped when that
                                          was recorded at the start; a relay with no
                                          route entered reads "another route." */}
                                      {helpingSegmentLabel(code) && (
                                        <div className="text-xs font-semibold text-gray-700 mt-0.5">
                                          {helpingSegmentLabel(code)}
                                        </div>
                                      )}
                                      {/* Package pickup, named (build .71, stretch
                                          wording .75): a PKUP segment names the
                                          stretch it fell on, between the stops
                                          captured when the timer started, so
                                          the record answers "what were you
                                          doing there that long" by itself. */}
                                      {pickupSegmentLabel(code) && (
                                        <div className="text-xs font-semibold text-gray-700 mt-0.5">
                                          {pickupSegmentLabel(code)}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>

                              {breaks.length > 0 ? (
                                <div className="mb-3">
                                  <details className="bg-white rounded-lg border border-gray-200 p-3">
                                    <summary className="cursor-pointer text-sm font-semibold text-gray-900">
                                      Breaks taken ({breaks.length})
                                    </summary>
                                    <div className="mt-3 space-y-2">
                                      {breaks.map((code) => (
                                        <div key={code.id} className="flex items-start justify-between gap-3 p-2 rounded border border-gray-200 bg-gray-50">
                                          <div className="min-w-0">
                                            <div className="text-sm font-semibold text-gray-900">
                                              {code.code_name || code.code}
                                            </div>
                                            <div className="text-xs text-gray-600">
                                              {format(parseISO(code.start_time), 'h:mm a')} → {code.end_time ? format(parseISO(code.end_time), 'h:mm a') : 'Active'}
                                            </div>
                                          </div>
                                          <div className="text-sm font-bold text-gray-900 whitespace-nowrap">
                                            {code.duration_formatted}
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </details>
                                </div>
                              ) : null}
                            </>
                          );
                        })()}
                        
                        <div className="grid grid-cols-1 gap-2">
                          <Button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (item.exclude_from_averages) {
                                // If already excluded, clicking it again will include (no modal needed)
                                handleToggleExclude(item, false, null);
                              } else {
                                // If not excluded, show modal to pick reason
                                setExclusionModalItem(item);
                                setShowExclusionModal(true);
                              }
                            }}
                            variant="secondary"
                            className={`w-full flex items-center justify-center gap-2 ${item.exclude_from_averages ? 'bg-amber-600 hover:bg-amber-700 text-white' : 'bg-gray-200 hover:bg-gray-300 text-gray-900'}`}
                          >
                            <Ban className="w-4 h-4" />
                            {item.exclude_from_averages ? 'Excluded from averages (tap to include)' : 'Exclude from averages'}
                          </Button>

                          <Button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteClick(e, item);
                            }}
                            variant="danger"
                            className="w-full flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700"
                          >
                            <Trash2 className="w-4 h-4" />
                            Delete This Day
                          </Button>
                        </div>
                      </>
                    ) : (
                      <p className="text-sm text-gray-500 text-center py-4">No operation code details available</p>
                    )}
                    {/* Edit this day (checklist item 56, Dec 27, 2026):
                        the Fix Day editor moved here from Stats when
                        the Daily Volume Log and Day History cards
                        retired. Same editor, same save; it opens
                        through the shared fixDayStore. The editor is
                        bound to the selected route (its store reads
                        the current route's history), so in the
                        carrier-level list (item 102, Build 2) the
                        button renders only on the selected route's
                        own days: opening it for another route's day
                        would edit the wrong record. */}
                    {item.route_id === currentRouteId && (
                    <div className="mb-3">
                      <Button
                        onClick={(e) => { e.stopPropagation(); void useFixDayStore.getState().openDay(item.date); }}
                        variant="secondary"
                        className="w-full flex items-center justify-center gap-2 bg-gray-200 hover:bg-gray-300 text-gray-900"
                      >
                        ✏️ Edit this day
                      </Button>
                    </div>
                    )}
                    {/* Day details (Dana, Dec 25, 2026): lunch and the
                        short-day marks, editable after the fact. The
                        total above already has lunch out on days over
                        six hours unless the day is marked No lunch
                        taken; leave marks also set the exclusion. The
                        leave marks and their footnote render only on
                        a short day, or a day already marked (.56, Dec
                        27, 2026); No lunch taken stays on every day. */}
                    <div className="mb-3 p-3 rounded-lg border border-gray-200 bg-gray-50">
                      <p className="text-sm font-bold text-gray-900">Day details</p>
                      <p className="text-xs text-gray-600 mt-0.5">
                        {item.no_lunch
                          ? 'Marked No lunch taken, so this day counts in full.'
                          : item.lunch_minutes > 0
                            ? `Lunch is out of this day's total (${item.lunch_minutes} min).`
                            : 'No lunch came out of this day.'}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-2">
                        <button
                          onClick={(e) => { e.stopPropagation(); handleToggleNoLunch(item); }}
                          disabled={dayMarkSaving}
                          className={`px-3 py-2 rounded-lg border text-sm font-semibold transition-colors disabled:opacity-50 ${
                            item.no_lunch
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-gray-300 text-gray-800 hover:border-blue-400'}`}
                        >
                          No lunch taken
                        </button>
                        {showLeaveMarks && SHORT_DAY_MARKS.map((m) => (
                          <button
                            key={m.id}
                            onClick={(e) => { e.stopPropagation(); handleShortDayMark(item, m.id); }}
                            disabled={dayMarkSaving}
                            className={`px-3 py-2 rounded-lg border text-sm font-semibold transition-colors disabled:opacity-50 ${
                              item.short_day_reason === m.id
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-gray-300 text-gray-800 hover:border-blue-400'}`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      {showLeaveMarks && (
                        <p className="text-xs text-gray-500 mt-2">
                          Annual leave, sick leave, and LWOP also keep the day out of your averages. Tap a mark again to clear it.
                        </p>
                      )}
                    </div>
                    {/* Tossed segment samples (Dana, Dec 26, 2026):
                        times between stops the carrier tossed at End
                        of Day, listed so nothing vanishes silently.
                        Putting one back counts it, and the stretch
                        after it, again. */}
                    {expandedTossed.length > 0 && (
                      <div className="mb-3 p-3 rounded-lg border border-gray-200 bg-gray-50">
                        <p className="text-sm font-bold text-gray-900">Tossed segment samples</p>
                        <p className="text-xs text-gray-600 mt-0.5">
                          You tossed these times between stops, so they stay out of your averages,
                          along with the stretch right after each one. Put one back and both count again.
                        </p>
                        <div className="mt-2 space-y-2">
                          {expandedTossed.map((t) => (
                            <div key={t.waypointId} className="flex items-center justify-between gap-3">
                              <p className="text-sm text-gray-800 min-w-0">
                                <span className="font-semibold">{t.name}</span>
                                {typeof t.minutes === 'number' && (
                                  <span className="text-gray-500"> · {t.minutes} min</span>
                                )}
                              </p>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleRestoreTossed(t); }}
                                disabled={tossSaving}
                                className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm font-semibold text-gray-800 hover:border-blue-400 transition-colors disabled:opacity-50 shrink-0"
                              >
                                Put it back
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <DayNotesBlock
                      date={item.date}
                      notes={notesForItem(item)}
                      notSetUp={notesNotSetUp}
                      routeId={item.route_id}
                      routeLabel={item.route_number}
                      onChanged={loadDayNotes}
                    />
                  </div>
                )}
              </Card>
            );
                    })}
                  </div>
                )}
              </div>
            );
          })}
              </div>
              )}
            </div>
            );
          })}
        </div>
      )}

      {filteredHistory.length > 0 && (
        <Card className="mt-4">
          <div className="flex items-center gap-2 mb-2">
            <TrendingUp className="w-5 h-5 text-blue-600" />
            <h3 className="font-semibold text-gray-900">Summary</h3>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Total Days Tracked:</span>
              <span className="font-semibold text-gray-900">{filteredHistory.length}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Total Time:</span>
              <span className="font-semibold text-blue-600">
                {formatMinutesAsTime(filteredHistory.reduce((sum, item) => sum + item.total_minutes, 0))}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">Average Per Day:</span>
              <span className="font-semibold text-green-600">
                {formatMinutesAsTime(filteredHistory.reduce((sum, item) => sum + item.total_minutes, 0) / filteredHistory.length)}
              </span>
            </div>
          </div>
        </Card>
      )}

      </>)}

      <ExclusionReasonModal
        isOpen={showExclusionModal}
        onClose={() => {
          setShowExclusionModal(false);
          setExclusionModalItem(null);
        }}
        onConfirm={(reason) => {
          if (exclusionModalItem) {
            handleToggleExclude(exclusionModalItem, true, reason);
          }
        }}
        isLoading={exclusionModalLoading}
      />

      {/* The one shared Fix Day editor (item 56): opened from this
          screen's Edit this day buttons, and from Stats' Casing
          Performance Fix button, through the fixDayStore. */}
      <FixDayEditor />
    </div>
  );
}
