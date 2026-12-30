// Test-only stub for src/services/similarWaypointService.js.
// utils/pickupTimer imports only trimStopName from it; this mirrors
// the real one exactly (src/services/similarWaypointService.js:91).

export function trimStopName(v) {
  return String(v ?? '').trim();
}
