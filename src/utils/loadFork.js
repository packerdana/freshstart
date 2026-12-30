// The Stop Loading fork's words (build .88, checklist item 86).
// Copy is the team's, from team-review-721-timer-on-street-page
// (Dec 29, 2026), kept in one place so the pin script reads the
// same strings the carrier sees. (Through build .91 the fork
// had a second door on the Timers tab asking in the same
// words; build .92 closed that door, and the Office page's
// load card is the fork's one door now.)
//
// The fork is the app's established answer to "a timer just
// ended and two kinds of time could come next" (the Back to
// Office choice asks it mid-day; the finish fork asks it at the
// last stop). Ending a load used to ask nothing and send the
// carrier nowhere: the morning's real decision, leaving now or
// casing more, was expressed as "remember to go tap Start Route
// on another tab if you're leaving."

export const LOAD_FORK_HEADING = 'Done loading';
export const LOAD_FORK_BODY =
  'Your load time counts in your 721 street time either way. What are you doing next?';
export const LOAD_FORK_CASING_LABEL = 'Back to casing (722)';
export const LOAD_FORK_STREET_LABEL = 'Out to the street (721)';

// The handoff flag the Timers screen's street arm leaves for the
// Office page, and the Office page consumes on mount to run
// Start Route with the Street-page landing armed. It carries
// the tap time and is honored only within this window, so a
// stale flag can never start a route on a later open.
export const FORK_START_ROUTE_FLAG = 'rw-fork-start-route';
export const FORK_START_ROUTE_MAX_AGE_MS = 120000;

// The flag the Office page leaves for the Street page after a
// fork-path Start Route, so the strip flashes the amber ring
// when the carrier lands on it (.86's landing treatment).
export const FOCUS_STREET_STRIP_FLAG = 'rw-focus-street-strip';
