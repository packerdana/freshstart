import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import Card from './Card';
import Button from './Button';
import { formatTimeAMPM, parseLocalDate } from '../../utils/time';
import { getLocalYesterdayKey } from '../../utils/dateKey';
import { evidenceSentence, ORPHAN_DELETE_LINK_TEXT, orphanDeleteConfirmText } from '../../utils/recoveredDay';
import {
  getOrphanEvidence,
  previewOrphanClose,
  closeOrphanedDay,
  deleteOrphanedDay,
} from '../../services/recoveredDayService';

/**
 * "Close yesterday" (team proposal, Dec 27, 2026; Dana approved
 * the design the same night). When the Office screen loads and a
 * past date still has a street session open (End Tour was never
 * hit), this card sits at the top of the screen, above the
 * morning prediction, because closing yesterday is the first job
 * of the morning. It never blocks starting today.
 *
 * The finish time is pre-filled from the best evidence the app
 * holds (utils/recoveredDay.js ranks it), the card names that
 * evidence in plain words, and one confirm tap closes the 721
 * and runs the day through the normal End of Day save. "Pick a
 * different time" opens a time picker starting from the evidence
 * time. "Not now" snoozes the card for the rest of today only;
 * it returns the next morning until the day is closed.
 *
 * The same sanity warnings End Tour shows apply to the saved
 * totals: an unusual recovered day asks before it saves.
 *
 * The delete path (Dana's follow-up, Dec 27, 2026, after he used
 * this card live that morning): a carrier who does not know when
 * the day ended cannot honestly close it, so a quiet link,
 * "I don't know when I finished," opens a confirmation that
 * names what deleting means (no History, no pay, no way back)
 * before anything is removed. Two steps, always: the link alone
 * deletes nothing. It exists only here, on a never-completed
 * day; there is no delete for completed days or History entries.
 */
export default function CloseYesterdayCard({ orphan, routeLabel, onClosed, onDeleted, onSnooze }) {
  const [evidence, setEvidence] = useState(null);
  const [evidenceLoaded, setEvidenceLoaded] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [timeValue, setTimeValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const isYesterday = orphan?.date === getLocalYesterdayKey();
  const dayDate = orphan ? parseLocalDate(orphan.date) : null;
  const longDate = dayDate ? format(dayDate, 'EEEE, MMMM d') : orphan?.date;
  const shortDate = dayDate ? format(dayDate, 'MMM d') : orphan?.date;
  const startLabel = orphan ? formatTimeAMPM(new Date(orphan.streetStartMs)) : '';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const picked = await getOrphanEvidence(orphan);
        if (cancelled) return;
        setEvidence(picked);
        const startMs = picked?.timeMs ?? orphan.streetStartMs;
        const d = new Date(startMs);
        setTimeValue(
          `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
        );
      } catch (e) {
        if (!cancelled) {
          console.warn('[CloseYesterdayCard] Evidence lookup failed:', e?.message || e);
          setEvidence(null);
          const d = new Date(orphan.streetStartMs);
          setTimeValue(
            `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
          );
        }
      } finally {
        if (!cancelled) setEvidenceLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [orphan]);

  if (!orphan) return null;

  const chosenMs = (() => {
    const m = String(timeValue || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const d = parseLocalDate(orphan.date);
    if (!d) return null;
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return d.getTime();
  })();
  const chosenLabel = chosenMs != null ? formatTimeAMPM(new Date(chosenMs)) : '';
  const deleteDayLabel = isYesterday ? 'yesterday' : longDate;

  const handleConfirm = async () => {
    if (chosenMs == null) {
      setError('Pick a finish time first.');
      return;
    }
    if (chosenMs < orphan.streetStartMs) {
      setError(`That is before street time started (${startLabel}). Pick the time you actually got back.`);
      return;
    }
    try {
      setBusy(true);
      setError(null);

      // The existing End of Day sanity warnings apply to the
      // saved totals, same thresholds End Tour uses.
      const totals = await previewOrphanClose(orphan, chosenMs);
      const warnings = [];
      const st = totals.streetMinutes || 0;
      const am = totals.officeMinutes || 0;
      const pm = totals.pmOfficeMinutes || 0;
      const total = totals.totalMinutes || 0;
      if (st > 0 && st < 120) warnings.push(`721 street time looks too low: ${st} min`);
      if (st > 720) warnings.push(`721 street time looks very high: ${st} min`);
      if (am > 240) warnings.push(`722 AM office time looks very high: ${am} min`);
      if (pm > 120) warnings.push(`744 PM office time looks very high: ${pm} min`);
      if (total > 14 * 60) warnings.push(`Total day time looks very high: ${total} min`);
      if (warnings.length) {
        const ok = window.confirm(
          `⚠️ This day has unusual times.\n\n${warnings.map((w) => `• ${w}`).join('\n')}\n\nSaving this can mess up predictions.\n\nPress OK to Save anyway, or Cancel to go back and fix.`
        );
        if (!ok) {
          setBusy(false);
          return;
        }
      }

      await closeOrphanedDay({ orphan, endMs: chosenMs, evidence });
      onClosed?.(orphan);
    } catch (e) {
      console.error('[CloseYesterdayCard] Close failed:', e);
      setError(`That did not save: ${e?.message || 'unknown error'}. The day is still open; try again.`);
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    try {
      setBusy(true);
      setError(null);
      await deleteOrphanedDay(orphan);
      if (onDeleted) {
        onDeleted(orphan);
      } else {
        onClosed?.(orphan);
      }
    } catch (e) {
      console.error('[CloseYesterdayCard] Delete failed:', e);
      setError(`That did not delete: ${e?.message || 'unknown error'}. The day is still open; try again.`);
      setBusy(false);
    }
  };

  return (
    <Card className="border-2 border-amber-500 bg-amber-50 shadow-md">
      <h3 className="text-lg font-bold text-gray-900">
        {isYesterday ? 'Yesterday is still open' : `${longDate} is still open`}
      </h3>
      {routeLabel ? (
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mt-0.5">Route {routeLabel}</p>
      ) : null}
      <p className="text-sm text-gray-800 mt-2">
        You started street time at {startLabel} {isYesterday ? 'yesterday' : `on ${longDate}`} and never hit
        End Tour, so {isYesterday ? 'yesterday' : 'that day'} never landed in your history or your pay totals.
      </p>
      <p className="text-sm text-gray-800 mt-2">
        {evidenceLoaded
          ? evidenceSentence(evidence?.kind, evidence ? formatTimeAMPM(new Date(evidence.timeMs)) : startLabel)
          : 'Looking for the last sign of that day...'}
      </p>

      {showPicker ? (
        <div className="mt-3">
          <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="close-yesterday-time">
            Finish time
          </label>
          <input
            id="close-yesterday-time"
            type="time"
            value={timeValue}
            onChange={(e) => setTimeValue(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-white text-base focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
        </div>
      ) : null}

      {error ? (
        <p className="text-sm text-red-700 font-medium mt-3">{error}</p>
      ) : null}

      {confirmingDelete ? (
        <div className="mt-4 rounded-lg border border-red-300 bg-white p-3">
          <p className="text-sm font-bold text-gray-900">Delete {deleteDayLabel}?</p>
          <p className="text-sm text-gray-800 mt-1">{orphanDeleteConfirmText(deleteDayLabel)}</p>
          <div className="flex gap-2 mt-3">
            <Button variant="danger" onClick={handleDelete} disabled={busy} className="flex-1">
              {busy ? 'Deleting...' : 'Delete this day'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => { setConfirmingDelete(false); setError(null); }}
              disabled={busy}
              className="flex-1"
            >
              Go back
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 mt-4">
            <Button onClick={handleConfirm} disabled={busy || !evidenceLoaded || chosenMs == null} className="w-full">
              {busy ? 'Closing...' : `Close ${isYesterday ? 'yesterday' : shortDate} at ${chosenLabel}`}
            </Button>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => setShowPicker((v) => !v)}
                disabled={busy}
                className="flex-1"
              >
                Pick a different time
              </Button>
              <Button
                variant="secondary"
                onClick={() => onSnooze?.(orphan)}
                disabled={busy}
                className="flex-1"
              >
                Not now
              </Button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setError(null); setConfirmingDelete(true); }}
            disabled={busy}
            className="mt-3 w-full text-center text-sm font-medium text-gray-600 underline disabled:opacity-50"
          >
            {ORPHAN_DELETE_LINK_TEXT}
          </button>
          <p className="text-xs text-gray-600 mt-3">
            Closing it runs the day through the same save as End Tour. The day is marked recovered:
            it counts in your pay, and it stays out of your averages.
          </p>
        </>
      )}
    </Card>
  );
}
