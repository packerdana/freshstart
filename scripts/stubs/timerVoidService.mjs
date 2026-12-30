// Test-only stub for src/services/timerVoidService.js. The lunch
// replay never deletes a row (a running timer has written none);
// this just has to exist with the export the store imports.

export async function deleteTimerOpCodeRow() {
  return { ok: true, rowRemoved: false };
}
