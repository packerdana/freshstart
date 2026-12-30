// Test-only stub for src/services/breakService.js. Records every
// state handed to saveBreakState so the pin can prove cancelLunch
// SAVED the cleared state whole (the day's other timers inside it)
// instead of nulling the server blob, and that clearBreakState
// (the nulling path) was never called.

export const savedStates = [];
export const clearCalls = [];

const snapshot = (state) => JSON.parse(JSON.stringify(state ?? null));

export const saveBreakState = async (breakState) => {
  savedStates.push(snapshot(breakState));
  return { ok: true };
};

export const loadBreakState = async () => null;

export const clearBreakState = async () => {
  clearCalls.push(Date.now());
  return { ok: true };
};
