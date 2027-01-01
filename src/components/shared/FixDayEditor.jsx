import { useState } from 'react';
import { format } from 'date-fns';
import Button from './Button';
import Input from './Input';
import useRouteStore from '../../stores/routeStore';
import useFixDayStore from '../../stores/fixDayStore';
import { updateRouteHistory, moveDayToRoute, getTodayRouteHistory } from '../../services/routeHistoryService';
import { syncPmOfficeToHistory, removePmOfficeFromHistory } from '../../services/pmOfficeSyncService';
import { saveManualDay, deleteManualDay } from '../../services/manualDayService';
import {
  MANUAL_DAY_KINDS,
  isManualDay,
  manualDayPaidMinutesFor,
  nsGuaranteeApplies,
} from '../../utils/manualDay';
import { parseLocalDate } from '../../utils/time';
import { preserveDayNotesSummary } from '../../utils/dayNotesSummary';
import { feetFromPieces } from '../../utils/volumeCount';
import { countMarkOf, COUNT_MARK_LABEL, COUNTING_FIELD_LABEL, COUNTING_HELP_TEXT } from '../../utils/countMark';
import { examinationOf, EXAMINATION_DAY_LABEL } from '../../utils/examinationDay';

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
  const [deletingHandDay, setDeletingHandDay] = useState(false);
  const [showCountingHelp, setShowCountingHelp] = useState(false);

  if (!open || !record || !form) return null;

  const fixDayRecord = record;
  const fixDayForm = form;
  const fixDayMoveRouteId = moveRouteId;
  const fixDaySaving = saving;
  const fixDayMoving = moving;
  const setFixDayForm = setForm;
  const setFixDayMoveRouteId = setMoveRouteId;

  // A day added by hand (checklist item 60) has no volumes or
  // times to fix: the editor shows its hand panel instead of the
  // volume grid. Kind and hours edit through the same service
  // the entry form used, and deleting removes the hand-created
  // day outright. The panel only governs while the stamp does:
  // a row that has since gained logged times is a logged day and
  // gets the ordinary editor (the stamp gives way, by design).
  if (fixDayForm.manualDay && isManualDay(fixDayRecord)) {
    const handKind = fixDayForm.manualKind;
    const handHours = fixDayForm.manualHours === '' ? NaN : Number(fixDayForm.manualHours);
    const handPaid = handKind === 'holiday_off'
      ? manualDayPaidMinutesFor('holiday_off', 0)
      : manualDayPaidMinutesFor(handKind, handHours);
    const handGuarantee = nsGuaranteeApplies(handKind, handHours);
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
        <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
          <div className="p-6 pb-0 shrink-0">
            <h2 className="text-xl font-bold text-gray-900 mb-1">Added by hand</h2>
            <p className="text-sm text-gray-600">
              {format(parseLocalDate(fixDayRecord.date), 'EEEE, MMMM d, yyyy')}
            </p>
            <p className="text-sm text-gray-600 mt-2">
              This day was added by hand because the app was never opened that day. It
              counts in your pay totals only, and never in your averages, records, or
              predictions. Entered hours are paid hours; no lunch comes out of them.
            </p>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
            <div className="space-y-3">
              <div className="mb-4">
                <label className="label">What kind of day was it?</label>
                <select
                  value={handKind}
                  onChange={(e) => setFixDayForm((f) => ({ ...f, manualKind: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  {MANUAL_DAY_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>{k.label}</option>
                  ))}
                </select>
              </div>

              {handKind === 'holiday_off' ? (
                <p className="text-sm text-gray-600">
                  A holiday you did not work pays 8 hours of holiday leave pay.
                </p>
              ) : (
                <Input
                  label={handKind === 'annual' || handKind === 'sick'
                    ? 'Hours you worked that day (0 if you took the whole day)'
                    : 'Hours you worked'}
                  type="number"
                  step="0.25"
                  min="0"
                  max="16"
                  value={fixDayForm.manualHours}
                  onChange={(e) => setFixDayForm((f) => ({ ...f, manualHours: e.target.value }))}
                />
              )}

              {handGuarantee && (
                <div className="p-3 border border-blue-200 rounded-lg bg-blue-50">
                  <p className="text-sm text-blue-900">
                    Day-off guarantee: an NS day pays at least 8 hours, so this day
                    counts 8 paid hours even though you worked {handHours}.
                  </p>
                </div>
              )}

              {handPaid != null && (
                <p className="text-sm font-semibold text-gray-900">
                  This day counts {Number((handPaid / 60).toFixed(2))} paid hours.
                </p>
              )}
            </div>
          </div>

          <div className="p-6 pt-0 shrink-0 space-y-2">
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={close} disabled={fixDaySaving || deletingHandDay}>
                Cancel
              </Button>
              <Button
                className="flex-1"
                disabled={fixDaySaving || deletingHandDay || handPaid == null}
                onClick={async () => {
                  try {
                    setSaving(true);
                    await saveManualDay({
                      routeId: fixDayRecord.routeId || currentRouteId,
                      date: fixDayRecord.date,
                      kind: handKind,
                      hours: handKind === 'holiday_off' ? 0 : handHours,
                    });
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
                {fixDaySaving ? 'Saving...' : 'Save'}
              </Button>
            </div>
            <Button
              variant="danger"
              className="w-full"
              disabled={fixDaySaving || deletingHandDay}
              onClick={async () => {
                const ok = window.confirm(
                  'Delete this added day?\n\nIt will stop counting in your pay totals. This cannot be undone.'
                );
                if (!ok) return;
                try {
                  setDeletingHandDay(true);
                  await deleteManualDay(fixDayRecord);
                  await loadRouteHistory(currentRouteId);
                  markSaved();
                  close();
                } catch (e) {
                  alert(e?.message || 'Failed to delete day');
                } finally {
                  setDeletingHandDay(false);
                }
              }}
            >
              {deletingHandDay ? 'Deleting...' : 'Delete this day'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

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

                        // Build .110 (checklist item 121): ask the
                        // overwrite question ONLY when the
                        // destination actually has a record for
                        // this date. Before this build the question
                        // was asked blind and Cancel still moved
                        // the day whenever the destination was
                        // empty, so one button did two different
                        // things depending on data the carrier
                        // could not see. Now: an empty destination
                        // just moves, and Cancel on the question
                        // means do not move. If the pre-check
                        // itself fails, fall through with overwrite
                        // false; moveDayToRoute still refuses to
                        // overwrite without it.
                        let overwrite = false;
                        try {
                          const destRecord = await getTodayRouteHistory(fixDayMoveRouteId, fixDayRecord.date);
                          if (destRecord) {
                            overwrite = window.confirm(
                              `The selected route already has data for ${fixDayRecord.date}. Overwrite it?\n\nOK = overwrite\nCancel = do not move the day`
                            );
                            if (!overwrite) return;
                          }
                        } catch (preCheckError) {
                          console.warn('[FixDayEditor] Move-day destination pre-check failed:', preCheckError?.message || preCheckError);
                        }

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

            {/* The 1838-C mark (build .117, checklist item 133):
                editable here like the day's other marks. A marked
                day stays out of office learning and the Prediction
                Accuracy average; checking it reveals the Line 23
                counting field in the grid below (item 134), and
                the save settles the day's office time on the
                minutes as they stand when it closes. */}
            <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
              <input
                type="checkbox"
                checked={!!fixDayForm.countMarked}
                onChange={(e) => setFixDayForm((s) => ({ ...s, countMarked: e.target.checked }))}
                className="w-5 h-5"
              />
              <div>
                <p className="font-semibold text-gray-900">{COUNT_MARK_LABEL}</p>
                <p className="text-sm text-gray-600">Management counted your casing on an 1838-C. The day stays out of your office averages.</p>
              </div>
            </label>

            {/* The 3999 mark (build .118, checklist item 132):
                editable here like the day's other marks, with
                the waypoints choice the morning prompt asked.
                A marked day's street time stays out of street
                learning and the Accuracy average; its office
                time still counts. The End of Day breaks/lunch
                answers ride the stamp through untouched. */}
            <label className="flex items-center gap-3 p-3 border border-gray-200 rounded-lg">
              <input
                type="checkbox"
                checked={!!fixDayForm.examMarked}
                onChange={(e) => setFixDayForm((s) => ({ ...s, examMarked: e.target.checked }))}
                className="w-5 h-5"
              />
              <div>
                <p className="font-semibold text-gray-900">{EXAMINATION_DAY_LABEL}</p>
                <p className="text-sm text-gray-600">Route examination day: an examiner was with you all day. The day's street time stays out of your street averages.</p>
              </div>
            </label>
            {!!fixDayForm.examMarked && (
              <div className="p-3 border border-gray-200 rounded-lg flex items-center gap-2">
                <label className="text-sm text-gray-700" htmlFor="fix-exam-waypoints">Waypoints that day?</label>
                <select
                  id="fix-exam-waypoints"
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  value={fixDayForm.examWaypoints || 'yes'}
                  onChange={(e) => setFixDayForm((s) => ({ ...s, examWaypoints: e.target.value }))}
                >
                  <option value="yes">Used waypoints</option>
                  <option value="no">No waypoints (two taps)</option>
                </select>
              </div>
            )}

            {/* Counted by hand (build .115, item 131): a
                hand-counted day edits in the pieces it was
                counted in, never the feet it converts to. The
                stamp's curtailed pieces ride the save untouched;
                this editor has never had curtailed fields. */}
            {!!fixDayForm.volumeCount && (
              <div className="p-3 border border-blue-200 rounded-lg bg-blue-50">
                <p className="text-sm text-blue-900">
                  Counted by hand: this day's letters and flats were counted piece by piece
                  (inspection week). Edit the piece counts; the footage they convert to
                  updates with them.
                </p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Input label="DPS" type="number" value={fixDayForm.dps} onChange={(e) => setFixDayForm((s) => ({ ...s, dps: e.target.value }))} />
              <Input label="Parcels" type="number" value={fixDayForm.parcels} onChange={(e) => setFixDayForm((s) => ({ ...s, parcels: e.target.value }))} />
              {fixDayForm.volumeCount ? (
                <Input label="Flats (pieces)" type="number" value={fixDayForm.flatsPieces} onChange={(e) => setFixDayForm((s) => ({ ...s, flatsPieces: e.target.value, flats: feetFromPieces('flats', e.target.value) }))} />
              ) : (
                <Input label="Flats (ft)" type="number" step="0.1" value={fixDayForm.flats} onChange={(e) => setFixDayForm((s) => ({ ...s, flats: e.target.value }))} />
              )}
              <Input label="SPRs" type="number" value={fixDayForm.sprs} onChange={(e) => setFixDayForm((s) => ({ ...s, sprs: e.target.value }))} />
              {fixDayForm.volumeCount ? (
                <Input label="Letters (pieces)" type="number" value={fixDayForm.lettersPieces} onChange={(e) => setFixDayForm((s) => ({ ...s, lettersPieces: e.target.value, letters: feetFromPieces('letters', e.target.value) }))} />
              ) : (
                <Input label="Letters (ft)" type="number" step="0.1" value={fixDayForm.letters} onChange={(e) => setFixDayForm((s) => ({ ...s, letters: e.target.value }))} />
              )}
              <Input label="Safety/Training (min)" type="number" value={fixDayForm.safetyTalk} onChange={(e) => setFixDayForm((s) => ({ ...s, safetyTalk: e.target.value }))} />
              {/* Counting mail, Line 23 (build .117, item 134):
                  revealed only while the day is marked, in red,
                  exactly as on Morning Inputs. Its own field,
                  never part of Safety/Training. */}
              {!!fixDayForm.countMarked && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <label htmlFor="fix-counting-minutes" className="text-sm font-semibold text-red-700">
                      {COUNTING_FIELD_LABEL}
                    </label>
                    <button
                      type="button"
                      aria-label="What is Line 23?"
                      aria-expanded={showCountingHelp}
                      onClick={() => setShowCountingHelp((v) => !v)}
                      className="w-5 h-5 shrink-0 rounded-full border border-red-400 text-red-700 text-xs font-bold leading-none flex items-center justify-center"
                    >
                      ?
                    </button>
                  </div>
                  <input
                    id="fix-counting-minutes"
                    type="number"
                    value={fixDayForm.countingMinutes}
                    onChange={(e) => setFixDayForm((s) => ({ ...s, countingMinutes: e.target.value }))}
                    placeholder="0"
                    className="w-full px-3 py-2 border-2 border-red-400 rounded-lg bg-red-50 text-red-900 font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-red-400"
                  />
                  {showCountingHelp && (
                    <p className="text-xs text-red-700 mt-1 leading-relaxed">{COUNTING_HELP_TEXT}</p>
                  )}
                </div>
              )}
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
                  // The 1838-C mark settlement (build .117, items
                  // 133 + 134): the day's stored office_time is on
                  // the carved basis (the old stamp's minutes
                  // already out of it), and the form's office
                  // field opens on that same basis. Changing the
                  // minutes settles the stored figure by the
                  // delta: un-carve the old figure, carve the
                  // new one. Unmarking puts the old minutes back;
                  // marking a day for the first time takes the
                  // new minutes out. No change to the mark, no
                  // change to the figure.
                  const oldCounting = countMarkOf(fixDayRecord)?.countingMinutes || 0;
                  const newMarked = !!fixDayForm.countMarked;
                  const newCounting = newMarked
                    ? Math.max(0, Math.round(Number(fixDayForm.countingMinutes) || 0))
                    : 0;
                  const markChanged = newMarked !== !!countMarkOf(fixDayRecord) || newCounting !== oldCounting;
                  const settledOfficeTime = Math.max(0,
                    (Number(fixDayForm.amOfficeTime || 0) || 0) + oldCounting - newCounting);
                  // The day's log after this save: the record's
                  // log, with the pieces stamp rewritten when the
                  // day is hand counted and the count stamp set
                  // or removed when the mark changed. Written
                  // only when one of the stamps is in play, as
                  // before.
                  const baseLog = fixDayRecord.dailyLog ?? fixDayRecord.daily_log ?? {};
                  let nextLog = null;
                  if (fixDayForm.volumeCount) {
                    nextLog = {
                      ...baseLog,
                      volumeCount: {
                        letters: Math.max(0, Math.round(Number(fixDayForm.lettersPieces) || 0)),
                        flats: Math.max(0, Math.round(Number(fixDayForm.flatsPieces) || 0)),
                        curtailedLetters: fixDayForm.volumeCount.curtailedLetters || 0,
                        curtailedFlats: fixDayForm.volumeCount.curtailedFlats || 0,
                      },
                    };
                  }
                  if (markChanged) {
                    nextLog = { ...(nextLog || baseLog) };
                    if (newMarked) nextLog.countMark = { countingMinutes: newCounting };
                    else delete nextLog.countMark;
                  }
                  // The 3999 mark settlement (build .118, item
                  // 132): no office-time delta to settle (the
                  // mark never carved anything out of the day's
                  // stored figures; it only steers learning and
                  // grading, which read the stamp). The stamp
                  // is set or removed when the mark or the
                  // waypoints choice changed, and the day's End
                  // of Day answers ride through on it.
                  const oldExam = examinationOf(fixDayRecord);
                  const newExamWaypoints = fixDayForm.examWaypoints !== 'no';
                  const examChanged = !!fixDayForm.examMarked !== !!oldExam
                    || (!!oldExam && !!fixDayForm.examMarked && oldExam.waypoints !== newExamWaypoints);
                  if (examChanged) {
                    nextLog = { ...(nextLog || baseLog) };
                    if (fixDayForm.examMarked) {
                      nextLog.examinationDay = {
                        waypoints: newExamWaypoints,
                        breaksTaken: oldExam?.breaksTaken ?? null,
                        lunchTaken: oldExam?.lunchTaken ?? null,
                      };
                    } else {
                      delete nextLog.examinationDay;
                    }
                  }
                  const updates = {
                    dps: Number(fixDayForm.dps || 0) || 0,
                    flats: Number(fixDayForm.flats || 0) || 0,
                    letters: Number(fixDayForm.letters || 0) || 0,
                    parcels: Number(fixDayForm.parcels || 0) || 0,
                    spurs: Number(fixDayForm.sprs || 0) || 0,
                    safety_talk: Number(fixDayForm.safetyTalk || 0) || 0,
                    office_time: settledOfficeTime,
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
                    // Build .74: an End Tour day's notes can carry
                    // the auto breaks-and-timers summary block.
                    // preserveDayNotesSummary keeps exactly one
                    // block, after the carrier's text, however the
                    // text above was edited.
                    notes: preserveDayNotesSummary(fixDayForm.notes),
                    // Counted by hand (build .115, item 131): the
                    // edited pieces write back into the day's log
                    // stamp, the curtailed pieces riding through
                    // exactly as they were counted. The 1838-C
                    // count stamp (build .117) rides the same
                    // write when the mark changed. A day with
                    // neither stamp in play writes no daily_log
                    // here, as before.
                    ...(nextLog ? { daily_log: nextLog } : {}),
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
                  // the History -> Daily Timeline can display 744. Build .110 (checklist
                  // item 118): the zero case is part of the same sync. Zeroing the 744
                  // used to leave the old row standing, so the timeline kept showing
                  // minutes the day's record said were gone; now the row is removed.
                  try {
                    const fixed744 = Number(updates.pm_office_time || 0) || 0;
                    if (currentRouteId && fixDayRecord?.date) {
                      if (fixed744 > 0) {
                        await syncPmOfficeToHistory({
                          routeId: currentRouteId,
                          date: fixDayRecord.date,
                          minutes: fixed744,
                          startedAt: null,
                          endedAt: null,
                        });
                      } else {
                        await removePmOfficeFromHistory({
                          routeId: currentRouteId,
                          date: fixDayRecord.date,
                        });
                      }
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
