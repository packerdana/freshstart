// Street clock math, shared by the Office page's 721 timer card
// and the Street page's one-line strip (build .88, checklist
// item 87). The team review (team-review-721-timer-on-street-page,
// Dec 29, 2026) was explicit: one clock, two windows. The total a
// carrier sees must be computed ONCE, here, from the same inputs
// both screens read (today's 721 segments via
// offRouteService.getTotalStreetTimeToday, which already includes
// the open segment's elapsed minutes, plus the day's banked
// pre-route loading seconds from the route store). Copying
// TodayScreen's accumulation math into WaypointsScreen is how the
// two numbers would come to disagree on a December morning.
//
// Terms, matching TodayScreen's long-standing usage:
// - banked seconds: every finished segment + the open segment's
//   elapsed-so-far (both inside totalMinutes) + the preload.
// - accumulated seconds: banked minus the open segment's elapsed,
//   i.e. everything except the currently running segment. The
//   Office card's tick is accumulated + the segment's live
//   duration; the strip reads the same pair through the same
//   functions, so the digits cannot disagree.

export function streetSegmentSeconds(session, nowMs) {
  if (!session || session.end_time) return 0;
  const started = new Date(session.start_time).getTime();
  if (!Number.isFinite(started)) return 0;
  const elapsed = Math.floor((nowMs - started) / 1000);
  return Math.max(0, elapsed);
}

export function streetBankedSeconds(totalMinutes, preloadSeconds) {
  const mins = Math.max(0, Number(totalMinutes) || 0);
  const preload = Math.max(0, Number(preloadSeconds) || 0);
  return Math.floor(mins * 60) + preload;
}

export function streetAccumulatedSeconds({ totalMinutes, preloadSeconds, session, nowMs }) {
  const banked = streetBankedSeconds(totalMinutes, preloadSeconds);
  if (!session) return banked;
  return Math.max(0, banked - streetSegmentSeconds(session, nowMs));
}

export function streetDisplaySeconds({ accumulatedSeconds, session, nowMs }) {
  const acc = Math.max(0, Number(accumulatedSeconds) || 0);
  if (!session) return acc;
  return acc + streetSegmentSeconds(session, nowMs);
}

// The strip's visibility and state, keyed off the street session
// itself (never off the waypoint chain: comfort stops and pickups
// pause the chain, not the 721, and a strip that said "paused"
// for a bathroom stop would be lying about the clock). Mirrors
// the Office page's own reading: an active off-route session
// whose stamp is not paused_pm_office is holding the 721 (the
// .86 metadata rule, legacy rows included); one holding the 744
// leaves the strip hidden, because the street session had
// already ended before the 744 started.
export function streetStripState({ session, offRouteSession }) {
  if (offRouteSession && !offRouteSession.metadata?.paused_pm_office) return 'paused';
  if (session && !session.end_time) return 'counting';
  return 'hidden';
}
