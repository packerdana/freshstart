// Test-only stub for src/services/pmOfficeService.js, used by
// the off-route replay in scripts/test-trap-audit-batch.mjs.
// The replay never runs with a 744 active, so getActiveSession
// reports none; pause/resume record their calls in case a path
// unexpectedly reaches for them.

export const pmCalls = [];

export const pmOfficeService = {
  getActiveSession: async () => null,
  pauseSession: async (id) => { pmCalls.push(['pause', id]); return null; },
  resumeSession: async (id) => { pmCalls.push(['resume', id]); return null; },
};
