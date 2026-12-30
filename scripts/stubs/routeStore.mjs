// Test-only stub for src/stores/routeStore.js. breakStore only
// ever calls useRouteStore.getState() (current route id, the
// waypoint list for pickup neighbors); a hand-rolled stand-in with
// that surface is enough for the lunch replay.

let state = { currentRouteId: 'test-route-25', waypoints: [] };

const useRouteStoreStub = Object.assign(
  (selector) => (selector ? selector(state) : state),
  {
    getState: () => state,
    setState: (partial) => {
      state = { ...state, ...(typeof partial === 'function' ? partial(state) : partial) };
    },
    subscribe: () => () => {},
  },
);

export default useRouteStoreStub;
