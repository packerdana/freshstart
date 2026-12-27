/**
 * Latest-run guard (Dana, Dec 26, 2026; team review 2026-12-26,
 * Top 5 item 2).
 *
 * Async screen loads that recompute on every input change can
 * finish out of order: a slow earlier run lands after a newer one
 * and overwrites the screen with stale results. On the Office
 * screen that stale result was the day's prediction, and the
 * morning snapshot written in the same run could freeze the stale
 * number as the morning prediction the day is later judged
 * against.
 *
 * The guard hands each run a monotonically increasing id when it
 * STARTS. A run may apply its result only while its id is still
 * the newest one handed out; once a newer run has started, the
 * older run's result is dropped silently whenever it finishes.
 * The computation itself is untouched: same inputs, same math,
 * same outputs for any single run. The only thing the guard
 * decides is which run is allowed to land its result.
 */
export function createLatestRunGuard() {
  let newestRunId = 0;
  return {
    // Start a run and take its id. Every run started earlier is
    // superseded from this moment, whenever it finishes.
    begin() {
      newestRunId += 1;
      return newestRunId;
    },
    // True only while runId is the newest run started.
    isNewest(runId) {
      return runId === newestRunId;
    },
  };
}
