import { useEffect, useRef, useState } from 'react';
import { LifeBuoy, Check } from 'lucide-react';
import { recordStuckFlag } from '../../services/stuckFlagService';

/**
 * "I'm stuck, keep going" — the escape hatch (Dana, Dec 19, 2026).
 *
 * Standing design rule: preserve the day first, explain/fix later. One
 * tap, no confirm, no modal: the carrier keeps working and the day is
 * not lost. The tap NEVER clears or changes any timer, event, or entry.
 * It only:
 *   1. runs the screen's optional onEscape step (Waypoints passes one
 *      that passes the blocking stop with an estimated placeholder, so
 *      the route can move on), and
 *   2. records a stuck flag on today's record (time, this screen, and
 *      the step when known) that History surfaces on the day card.
 *
 * onEscape contract: async () => ({ step, waypointId } | null). Any
 * failure in it is swallowed after a warning — the flag is still
 * recorded, because flagging is the part that must not fail.
 *
 * Props: screen (stable id, e.g. 'waypoints'), screenLabel (shown in
 * History, e.g. 'Waypoints'), onEscape (optional).
 */
export default function StuckButton({ screen, screenLabel, onEscape }) {
  const [busy, setBusy] = useState(false);
  // null = idle; otherwise the step text ('' when there was no step).
  const [flaggedStep, setFlaggedStep] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    let step = null;
    let waypointId = null;
    try {
      const result = onEscape ? await onEscape() : null;
      if (result) {
        step = result.step || null;
        waypointId = result.waypointId || null;
      }
    } catch (e) {
      console.warn('[StuckButton] Escape step failed; recording the flag anyway:', e?.message || e);
    }
    try {
      await recordStuckFlag({ screen, screenLabel, step, waypointId });
    } catch (e) {
      console.warn('[StuckButton] Could not record stuck flag:', e?.message || e);
    }
    setBusy(false);
    setFlaggedStep(step || '');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setFlaggedStep(null), 6000);
  };

  if (flaggedStep !== null) {
    return (
      <div className="mb-4 p-3 rounded-lg border-2 border-green-600 bg-green-50 flex items-start gap-2">
        <Check className="w-5 h-5 text-green-700 flex-shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-bold text-green-900">Flagged for later — keep going.</p>
          <p className="text-xs text-green-800 mt-0.5">
            {flaggedStep
              ? `That stop is marked passed with an estimated time (${flaggedStep}). Nothing was erased. Fix the real time later in History.`
              : 'Nothing was erased. You can find this spot later in History and fix it there.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      className="w-full mb-4 px-4 py-3 rounded-lg border-2 border-amber-500 bg-amber-50 text-amber-900 font-bold text-base flex items-center justify-center gap-2 active:bg-amber-100 disabled:opacity-60"
    >
      <LifeBuoy className="w-5 h-5 flex-shrink-0" />
      {busy ? 'Flagging…' : "I'm stuck — keep going"}
    </button>
  );
}
