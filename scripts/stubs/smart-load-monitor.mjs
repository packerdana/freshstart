// Test-only stub for src/services/smart-load-monitor.js. Only the
// named export has to exist for breakStore to import; the lunch
// replay never calls it.

export const MIN_DECEMBER_LOAD_ENTRIES = 4;

export const smartLoadMonitor = {
  deleteTodaysLoadingEntries: async () => {},
  saveLoadingEntry: async () => {},
  estimateLoadTime: () => null,
  loadHistoryFromDatabase: async () => {},
};
