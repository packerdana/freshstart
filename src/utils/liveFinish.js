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
// Between taps the chain keeps re-pricing. Live PACE movement is
// absorbed: the finish is held steady by storing it on the device
// and letting the screen's offset soak up the chain's pace drift,
// so every displayed time shifts by (storedFinish −
// currentChainReturnTime) and the finish moves only at taps, by
// exactly the tap's delta against the shown price.
//
// Recorded PAUSES are the exception (build .106; checklist item
// 109, Dana's ruling Dec 30, 2026, given live on route 25: he ended
// a bathroom break and his next stop still showed the old time).
// A pause recorded after the stored finish was captured passes
// through the offset instead of being absorbed: the next stop's
// shown time and the finish move later by the pause right away,
// when the pause ends, not at the next tap. To do that without
// double-counting, the stored entry carries a pause watermark,
// pauseAtCaptureMinutes: the day's whole recorded pause (whole
// minutes, the same Math.round(waypointPausedSeconds / 60) figure
// the chain turns into its pauseMs) in effect when the entry was
// captured. The offset's target finish is the stored finish plus
// (currentPause − pauseAtCapture): a pause that lands between taps
// advances every displayed time by exactly what the chain added,
// a tap dead on the newly shown time still moves the finish by
// zero (the capture re-stamps the watermark), and voiding a break
// (.82) unwinds the landed pause the same way, because the void
// takes the seconds back out of the current pause total. An entry
// written before .106 has no watermark: it behaves exactly as .81
// (no pass-through) until its next capture stamps one.
//
// The stored entry is device-local (a plain localStorage key, the
// displayPrefs pattern): { date, routeId, fromSeq, eotMs,
// pauseAtCaptureMinutes }. It is not synced and there is no
// migration. When no stored finish applies (start of day, a stop
// whose tap was never captured), the screen falls back to the
// previous offset formula unchanged.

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

/* The pause watermark helpers (build .106; checklist item 109).
 * Watermarks and current totals are whole minutes of recorded
 * pause, the same figure the chain's pauseMs is built from
 * (Math.round(waypointPausedSeconds / 60) in WaypointsScreen), so
 * the pass-through below shifts displayed times by exactly what
 * the chain added, no more and no less. A missing watermark (an
 * entry written before .106) or a missing current total means no
 * pass-through can be figured, and the offset keeps its .81
 * behavior. */
function pauseWatermarkOf(entry) {
  const n = Number(entry?.pauseAtCaptureMinutes);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function pauseTotalOf(value) {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * How much of the day's recorded pause landed after the stored
 * finish was captured, in minutes: positive when pauses recorded
 * since the capture must push the displayed times later, negative
 * when a void took pause back out. Zero when the entry carries no
 * watermark or the current total is unknown.
 */
export function pausePassThroughMinutes(entry, currentPauseMinutes) {
  const atCapture = pauseWatermarkOf(entry);
  const current = pauseTotalOf(currentPauseMinutes);
  if (atCapture == null || current == null) return 0;
  return current - atCapture;
}

function finishEntry({ date, routeId, fromSeq, eotMs, watermark }) {
  const out = { date, routeId, fromSeq, eotMs };
  if (watermark != null) out.pauseAtCaptureMinutes = watermark;
  return out;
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
 *
 * `currentPauseMinutes` is the day's recorded-pause total in
 * effect at this tap (the total the pre-tap chain was priced
 * with). A finish derived from that chain is stamped with it as
 * its pause watermark, so the pause already inside the chain is
 * never passed through a second time. A finish KEPT from an
 * earlier capture (the post-hoc and gap branches) keeps that
 * capture's watermark instead: the pass-through it has already
 * earned must survive the marker advancing.
 */
export function captureLiveFinish({ predictions, waypoint, entry, date, routeId, currentPauseMinutes }) {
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

  const keptWatermark = pauseWatermarkOf(matched);
  const currentPause = pauseTotalOf(currentPauseMinutes);
  const freshWatermark = currentPause != null ? currentPause : keptWatermark;

  if (!stopPred || stopPred.confidence === 'actual') {
    // Post-hoc: keep any stored finish; seed from the chain only
    // when there is none. A kept finish keeps its own watermark;
    // a seeded finish is priced off the current chain, so it
    // takes the current pause as its watermark.
    const eotMs = base ?? (Number.isFinite(returnMs) ? returnMs : null);
    if (eotMs == null) return entry;
    return finishEntry({
      date, routeId, fromSeq: seq, eotMs,
      watermark: base != null ? keptWatermark : freshWatermark,
    });
  }

  const stopMs = timeMs(stopPred.predictedTime);
  if (!Number.isFinite(stopMs) || !Number.isFinite(returnMs)) {
    // No price was shown for this stop, so there is nothing to
    // grade the tap against. Advance the marker, keep the finish
    // and its watermark.
    if (base == null) return entry;
    return finishEntry({ date, routeId, fromSeq: seq, eotMs: base, watermark: keptWatermark });
  }

  return finishEntry({
    date, routeId, fromSeq: seq,
    eotMs: returnMs + (tapMs - stopMs),
    watermark: freshWatermark,
  });
}

/**
 * The live offset implied by the stored finish: how far the current
 * chain's return time must shift so the finish reads as the stored
 * finish, plus the pass-through for recorded pauses that landed
 * after the capture (build .106; checklist item 109): the target
 * finish is the stored finish advanced by (currentPause −
 * pauseAtCapture), so a pause that ended between taps moves the
 * finish, and every stop after the captured one, later by exactly
 * the pause, while pace drift stays absorbed. Applies to every
 * stop after the captured one, the same shape as the offset it
 * replaces. Null when no stored finish applies (different day or
 * route, a completion has landed that the stored finish does not
 * cover, or the chain currently has no return time), in which case
 * the caller keeps its previous math.
 */
export function liveFinishOffset({ entry, predictions, date, routeId, lastCompletedSeq, currentPauseMinutes }) {
  if (!liveFinishMatches(entry, date, routeId)) return null;
  if (Number(entry.fromSeq || 0) < 1) return null;
  if (Number(entry.fromSeq || 0) !== Number(lastCompletedSeq || 0)) return null;
  if (!Number.isFinite(entry.eotMs)) return null;
  const returnPred = (predictions || []).find((p) => isReturnToOfficeWaypoint(p));
  const returnMs = timeMs(returnPred?.predictedTime);
  if (!Number.isFinite(returnMs)) return null;
  const targetMs = entry.eotMs + pausePassThroughMinutes(entry, currentPauseMinutes) * 60000;
  return {
    minutes: Math.round((targetMs - returnMs) / 60000),
    fromSeq: Number(entry.fromSeq),
  };
}
