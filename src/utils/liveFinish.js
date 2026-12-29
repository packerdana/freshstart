import { isReturnToOfficeWaypoint } from './recoveredDay.js';

// One yardstick for the live finish (build .81; checklist item 77,
// Dana, Dec 29, 2026).
//
// The bug: the Street screen showed each stop an adjusted expected
// time from the re-priced segment chain, but the End of Tour's live
// shift graded the tap against a different figure (the stop's
// predictedMinutes with recorded pauses subtracted, in
// WaypointsScreen's scheduleOffset). The two never agreed, so a tap
// dead on the shown time still moved the finish (Dana, stop 5 on
// Dec 29, 2026: shown 1:47 PM, tapped 1:47:23 PM, finish moved 6
// minutes earlier), and a tap 4 minutes late moved it only 1
// (stop 4 the same day). Dana's ruling: "It should go off an
// average" — the shown times already come from the averaged chain,
// so the finish must be graded against the shown time itself.
//
// The fix: when a stop is completed, the finish moves by exactly
// (tap time − the chain price the carrier was shown for that stop),
// applied to the finish the chain showed just before the tap. The
// displayed offset cancels out of that math (it was inside both the
// shown stop time and the shown finish), so the new finish derives
// purely from the pre-tap chain plus the tap delta:
//
//   newFinish = preTapChainReturnTime + (tap − preTapChainStopPrice)
//
// Between taps the chain keeps re-pricing (live pace, pauses), so
// the finish is held steady by storing it on the device and letting
// the screen's offset absorb the chain's movement: every displayed
// time, the next stop's expected time and the End of Tour alike,
// shifts by (storedFinish − currentChainReturnTime). One number,
// every surface, the same yardstick the carrier was shown.
//
// The stored entry is device-local (a plain localStorage key, the
// displayPrefs pattern): { date, routeId, fromSeq, eotMs }. It is
// not synced and there is no migration. When no stored finish
// applies (start of day, a stop whose tap was never captured), the
// screen falls back to the previous offset formula unchanged.

const STORAGE_KEY = 'rw-live-finish';

export function readLiveFinish() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Number.isFinite(parsed.eotMs) || !Number.isFinite(parsed.fromSeq)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLiveFinish(entry) {
  try {
    if (!entry) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
    }
  } catch {}
}

export function liveFinishMatches(entry, date, routeId) {
  return !!entry && entry.date === date && entry.routeId === routeId;
}

function timeMs(value) {
  if (value == null) return NaN;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

/**
 * Fold one newly completed stop into the stored finish.
 *
 * `predictions` must be the chain as it stood BEFORE this stop was
 * completed (its entry still carries the chain price, not the
 * actual). The screen captures in the same commit the completion
 * lands, before the async re-price replaces the array, so this is
 * the normal case. When the entry already reads 'actual' (the
 * capture ran late, or the app opened mid-day with the stop already
 * done), the pre-tap price is gone: any stored finish is kept as
 * the anchor and only the marker advances; with no stored finish,
 * the current chain finish seeds it. A stop the chain never priced
 * (a gap segment, no time was shown) moves nothing: the marker
 * advances and the finish stands.
 *
 * Returns the next entry, or the input entry unchanged when the
 * stop was already handled or nothing can be said.
 */
export function captureLiveFinish({ predictions, waypoint, entry, date, routeId }) {
  const seq = Number(waypoint?.sequence_number || 0);
  if (!waypoint || seq < 1 || !waypoint.delivery_time) return entry;
  const tapMs = timeMs(waypoint.delivery_time);
  if (!Number.isFinite(tapMs)) return entry;

  const matched = liveFinishMatches(entry, date, routeId) ? entry : null;
  if (matched && Number(matched.fromSeq || 0) >= seq) return entry;

  const preds = predictions || [];
  const stopPred = preds.find((p) => p.id === waypoint.id);
  const returnPred = preds.find((p) => isReturnToOfficeWaypoint(p));
  const returnMs = timeMs(returnPred?.predictedTime);
  const base = matched && Number.isFinite(matched.eotMs) ? matched.eotMs : null;

  if (!stopPred || stopPred.confidence === 'actual') {
    // Post-hoc: keep any stored finish; seed from the chain only
    // when there is none.
    const eotMs = base ?? (Number.isFinite(returnMs) ? returnMs : null);
    if (eotMs == null) return entry;
    return { date, routeId, fromSeq: seq, eotMs };
  }

  const stopMs = timeMs(stopPred.predictedTime);
  if (!Number.isFinite(stopMs) || !Number.isFinite(returnMs)) {
    // No price was shown for this stop, so there is nothing to
    // grade the tap against. Advance the marker, keep the finish.
    if (base == null) return entry;
    return { date, routeId, fromSeq: seq, eotMs: base };
  }

  return { date, routeId, fromSeq: seq, eotMs: returnMs + (tapMs - stopMs) };
}

/**
 * The live offset implied by the stored finish: how far the current
 * chain's return time must shift so the finish reads as the stored
 * finish. Applies to every stop after the captured one, the same
 * shape as the offset it replaces. Null when no stored finish
 * applies (different day or route, a completion has landed that
 * the stored finish does not cover, or the chain currently has no
 * return time), in which case the caller keeps its previous math.
 */
export function liveFinishOffset({ entry, predictions, date, routeId, lastCompletedSeq }) {
  if (!liveFinishMatches(entry, date, routeId)) return null;
  if (Number(entry.fromSeq || 0) < 1) return null;
  if (Number(entry.fromSeq || 0) !== Number(lastCompletedSeq || 0)) return null;
  if (!Number.isFinite(entry.eotMs)) return null;
  const returnPred = (predictions || []).find((p) => isReturnToOfficeWaypoint(p));
  const returnMs = timeMs(returnPred?.predictedTime);
  if (!Number.isFinite(returnMs)) return null;
  return {
    minutes: Math.round((entry.eotMs - returnMs) / 60000),
    fromSeq: Number(entry.fromSeq),
  };
}
