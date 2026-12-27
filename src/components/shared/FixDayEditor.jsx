import { format } from 'date-fns';
import Button from './Button';
import Input from './Input';
import useRouteStore from '../../stores/routeStore';
import useFixDayStore from '../../stores/fixDayStore';
import { updateRouteHistory, moveDayToRoute } from '../../services/routeHistoryService';
import { syncPmOfficeToHistory } from '../../services/pmOfficeSyncService';
import { parseLocalDate } from '../../utils/time';

// The Fix This Day editor (checklist item 56, Dec 27, 2026).
//
// One shared editor for correcting a past day's volumes and times.
// It lived inside StatsScreen until item 56 retired the Daily
// Volume Log and Day History cards that hosted two of its three
// buttons; it now renders from the History Daily Timeline (and
// from Stats, which embeds the Timeline at its top), and opens
// through stores/fixDayStore.openDay. The form, the save, the 744
// backfill, and the move-day-to-another-route flow are the ones
// StatsScreen ran, unchanged.
export default function FixDayEditor() {
  const { routes, currentRouteId, loadRouteHistory } = useRouteStore();
  const {
    open, record, form, moveRouteId, saving, moving,
    close, setForm, setMoveRouteId, setSaving, setMoving, markSaved,
  } = useFixDayStore();

  if (!open || !record || !form) return null;

  const fixDayRecord = record;
  const fixDayForm = form;
  const fixDayMoveRouteId = moveRouteId;
  const fixDaySaving = saving;
  const fixDayMoving = moving;
  const setFixDayForm = setForm;
  const setFixDayMoveRouteId = setMoveRouteId;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-6 pb-0 shrink-0">
          <h2 className="text-xl font-bold text-gray-900 mb-1">Fix This Day</h2>
          <p className="text-sm text-gray-600">
            {format(parseLocalDate(fixDayRecord.date), 'EEEE, MMMM d, yyyy')}
          </p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
          <div className="space-y-3">
            {/* T-6 / multi-route recovery: move this day to another route */}
            {Object.keys(routes || {}).length > 1 ? (
              <div className="p-3 border border-gray-200 rounded-lg bg-gray-50">
                <p className="font-semibold text-gray-900 text-sm">Route for this day</p>
                <p className="text-sm text-gray-600 mb-2">If this day saved under the wrong route, move it here.</p>
                <select
                  value={fixDayMoveRouteId || ''}
                  onChange={(e) => setFixDayMoveRouteId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  {Object.values(routes || {}).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.routeNumber ? `Route ${r.routeNumber}` : r.id}
                    </option>
                  ))}
                </select>
                <div className="flex gap-2 mt-2">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    disabled={fixDayMoving || fixDaySaving || !fixDayMoveRouteId || fixDayMoveRouteId === currentRouteId}
                    onClick={async () => {
                      if (!fixDayRecord?.date) return;
                      if (!fixDayMoveRouteId || fixDayMoveRouteId === currentRouteId) return;
                      const ok = window.confirm(
                        `Move ${fixDayRecord.date} from the current route to the selected route?\n\nThis will move BOTH the day totals and timers for that date.`
                      );
                      if (!ok) return;

                      try {
                        setMoving(true);

                        // If destination already has data, offer overwrite.
                        // We don't pre-check via API here; just ask if they want overwrite when needed.
                        let overwrite = window.confirm(
                          `If the selected route already has data for ${fixDayRecord.date}, should we overwrite it?\n\nOK = overwrite if needed\nCancel = do not overwrite`
                        );

                        await moveDayToRoute({
                          fromRouteId: currentRouteId,
                          toRouteId: fixDayMoveRouteId,
                          date: fixDayRecord.date,
                          overwrite,
                        });

                        alert('Moved day to the selected route.');
                        await loadRouteHistory(currentRouteId);
                        markSaved();
                        close();
                      } catch (e) {
                        alert(e?.message || 'Failed to move day');
                      } finally {
                        setMoving(false);
                      }
                    }}
                  >
                    {fixDayMoving ? 'Moving…' : 'Move day'}
                  </Button>
                </div>
              </div>
            ) : null}

            <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
              <input
                type="checkbox"
                checked={!!fixDayForm.excludeFromAverages}
                onChange={(e) => setFixDayForm((s) => ({ ...s, excludeFromAverages: e.target.checked }))}
                className="w-5 h-5"
              />
              <div>
                <p className="font-semibold text-gray-900">Exclude from averages</p>
                <p className="text-sm text-gray-600">Use for bad data days so predictions stay clean.</p>
              </div>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <Input label="DPS" type="number" value={fixDayForm.dps} onChange={(e) => setFixDayForm((s) => ({ ...s, dps: e.target.value }))} />
              <Input label="Parcels" type="number" value={fixDayForm.parcels} onChange={(e) => setFixDayForm((s) => ({ ...s, parcels: e.target.value }))} />
              <Input label="Flats (ft)" type="number" step="0.1" value={fixDayForm.flats} onChange={(e) => setFixDayForm((s) => ({ ...s, flats: e.target.value }))} />
              <Input label="SPRs" type="number" value={fixDayForm.sprs} onChange={(e) => setFixDayForm((s) => ({ ...s, sprs: e.target.value }))} />
              <Input label="Letters (ft)" type="number" step="0.1" value={fixDayForm.letters} onChange={(e) => setFixDayForm((s) => ({ ...s, letters: e.target.value }))} />
              <Input label="Safety/Training (min)" type="number" value={fixDayForm.safetyTalk} onChange={(e) => setFixDayForm((s) => ({ ...s, safetyTalk: e.target.value }))} />
              <Input label="AM Office 722 (min)" type="number" value={fixDayForm.amOfficeTime} onChange={(e) => setFixDayForm((s) => ({ ...s, amOfficeTime: e.target.value }))} />
              <Input label="Street 721 (min)" type="number" value={fixDayForm.streetTime} onChange={(e) => setFixDayForm((s) => ({ ...s, streetTime: e.target.value }))} />
              <Input label="PM Office 744 (min)" type="number" value={fixDayForm.pmOfficeTime} onChange={(e) => setFixDayForm((s) => ({ ...s, pmOfficeTime: e.target.value }))} />
            </div>

            <div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={!!fixDayForm.hasBoxholder}
                  onChange={(e) => setFixDayForm((s) => ({ ...s, hasBoxholder: e.target.checked }))}
                  className="w-4 h-4"
                />
                Boxholder/ECRWSS
              </label>
              {!!fixDayForm.hasBoxholder && (
                <div className="flex items-center gap-2 mt-2 ml-6">
                  <label className="text-sm text-gray-700" htmlFor="fix-boxholder-count">How many?</label>
                  <select
                    id="fix-boxholder-count"
                    className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                    value={fixDayForm.boxholderCount || 1}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, boxholderCount: Number(e.target.value) || 1 }))}
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={!!fixDayForm.casedBoxholder}
                  onChange={(e) => setFixDayForm((s) => ({ ...s, casedBoxholder: e.target.checked }))}
                  className="w-4 h-4"
                />
                Cased boxholder
              </label>
              {!!fixDayForm.casedBoxholder && (
                <div className="mt-2 ml-6 space-y-2">
                  <div className="flex items-center gap-2">
                    <label className="text-sm text-gray-700" htmlFor="fix-cased-boxholder-count">How many cased?</label>
                    <select
                      id="fix-cased-boxholder-count"
                      className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                      value={fixDayForm.casedBoxholderCount || 1}
                      onChange={(e) => setFixDayForm((s) => ({ ...s, casedBoxholderCount: Number(e.target.value) || 1 }))}
                    >
                      <option value={1}>1</option>
                      <option value={2}>2</option>
                      <option value={3}>3</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-sm text-gray-700" htmlFor="fix-cased-boxholder-type">Size</label>
                    <select
                      id="fix-cased-boxholder-type"
                      className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                      value={fixDayForm.casedBoxholderType || 'flats'}
                      onChange={(e) => setFixDayForm((s) => ({ ...s, casedBoxholderType: e.target.value }))}
                    >
                      <option value="letters">Letter size</option>
                      <option value="flats">Flat size</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
              <input
                type="checkbox"
                checked={!!fixDayForm.assistance}
                onChange={(e) => setFixDayForm((s) => ({ ...s, assistance: e.target.checked }))}
                className="w-5 h-5"
              />
              <div className="flex-1">
                <p className="font-semibold text-gray-900">Assistance / gave away part of route</p>
                <p className="text-sm text-gray-600">If yes, enter the minutes of your street work someone else delivered, all helpers combined.</p>
              </div>
            </label>

            {fixDayForm.assistance && (
              <Input
                label="Minutes of your street work someone else delivered (all helpers combined)"
                type="number"
                value={fixDayForm.assistanceMinutes}
                onChange={(e) => setFixDayForm((s) => ({ ...s, assistanceMinutes: e.target.value }))}
              />
            )}

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Notes</label>
              <textarea
                value={fixDayForm.notes}
                onChange={(e) => setFixDayForm((s) => ({ ...s, notes: e.target.value }))}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
              />
            </div>
          </div>
        </div>

        <div className="flex gap-3 px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white shrink-0">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={fixDaySaving}
            onClick={() => {
              close();
            }}
          >
            Cancel
          </Button>
          <Button
              className="flex-1"
              disabled={fixDaySaving}
              onClick={async () => {
                try {
                  setSaving(true);
                  const updates = {
                    dps: Number(fixDayForm.dps || 0) || 0,
                    flats: Number(fixDayForm.flats || 0) || 0,
                    letters: Number(fixDayForm.letters || 0) || 0,
                    parcels: Number(fixDayForm.parcels || 0) || 0,
                    spurs: Number(fixDayForm.sprs || 0) || 0,
                    safety_talk: Number(fixDayForm.safetyTalk || 0) || 0,
                    office_time: Number(fixDayForm.amOfficeTime || 0) || 0,
                    street_time: Number(fixDayForm.streetTime || 0) || 0,
                    street_time_normalized: Number(fixDayForm.streetTime || 0) || 0,
                    pm_office_time: Number(fixDayForm.pmOfficeTime || 0) || 0,
                    has_boxholder: !!fixDayForm.hasBoxholder,
                    // Boxholder counts (Dec 27, 2026, item 59),
                    // written synced with their checkboxes: an
                    // unchecked kind stores 0, a checked one its
                    // picked count.
                    boxholder_count: fixDayForm.hasBoxholder ? (Number(fixDayForm.boxholderCount) || 1) : 0,
                    cased_boxholder: !!fixDayForm.casedBoxholder,
                    cased_boxholder_type: fixDayForm.casedBoxholder ? (fixDayForm.casedBoxholderType || 'flats') : null,
                    cased_boxholder_count: fixDayForm.casedBoxholder ? (Number(fixDayForm.casedBoxholderCount) || 1) : 0,
                    exclude_from_averages: !!fixDayForm.excludeFromAverages,
                    auxiliary_assistance: !!fixDayForm.assistance,
                    assistance_minutes: fixDayForm.assistance ? (Number(fixDayForm.assistanceMinutes || 0) || 0) : 0,
                    notes: String(fixDayForm.notes || '').trim() || null,
                    updated_at: new Date().toISOString(),
                  };

                  try {
                    await updateRouteHistory(fixDayRecord.id, updates);
                  } catch (e) {
                    // A database without the count columns yet
                    // (migration 20261227060000) rejects the whole
                    // update over two fields; retry without them,
                    // the same tolerance the save services run.
                    const msg = String(e?.message || e);
                    if (!msg.includes('boxholder_count') && !msg.includes('cased_boxholder_count')) throw e;
                    const { boxholder_count, cased_boxholder_count, ...withoutCounts } = updates;
                    await updateRouteHistory(fixDayRecord.id, withoutCounts);
                  }

                  // If the carrier fixed 744 minutes manually, backfill an operation_codes row so
                  // the History -> Daily Timeline can display 744.
                  try {
                    const fixed744 = Number(updates.pm_office_time || 0) || 0;
                    if (fixed744 > 0 && currentRouteId && fixDayRecord?.date) {
                      await syncPmOfficeToHistory({
                        routeId: currentRouteId,
                        date: fixDayRecord.date,
                        minutes: fixed744,
                        startedAt: null,
                        endedAt: null,
                      });
                    }
                  } catch (e) {
                    // Non-fatal; route_history already saved.
                    console.warn('[FixDayEditor] Failed to backfill 744 operation code:', e?.message || e);
                  }

                  await loadRouteHistory(currentRouteId);
                  markSaved();
                  close();
                } catch (e) {
                  alert(e?.message || 'Failed to save day');
                } finally {
                  setSaving(false);
                }
              }}
            >
              {fixDaySaving ? 'Saving…' : 'Save'}
            </Button>
        </div>
      </div>
    </div>
  );
}
