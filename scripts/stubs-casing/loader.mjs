// Test-only module stub loader for scripts/test-casing-timer.mjs.
//
// One loader serves two replays:
//  - casingService, which needs a FUNCTIONAL in-memory supabase
//    (./supabase.mjs), and
//  - predictionService, whose import graph runs through the
//    null-resolving stubs in scripts/stubs/ (the same set the
//    lunch void pin uses).
// The '../lib/supabase' specifier therefore resolves by parent:
// casingService gets the functional stub, everyone else gets
// the shared null chain. Nothing here is imported by the app.

const here = (name) => new URL(`./${name}`, import.meta.url).href;
const shared = (name) => new URL(`../stubs/${name}`, import.meta.url).href;

const BY_SPECIFIER = new Map([
  ['../services/breakService', shared('breakService.mjs')],
  ['../services/smart-load-monitor', shared('smart-load-monitor.mjs')],
  ['../services/timerVoidService', shared('timerVoidService.mjs')],
  ['./routeStore', shared('routeStore.mjs')],
]);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '../lib/supabase') {
    const parent = context.parentURL || '';
    return {
      url: parent.includes('casingService') ? here('supabase.mjs') : shared('supabase.mjs'),
      shortCircuit: true,
    };
  }
  if (BY_SPECIFIER.has(specifier)) {
    return { url: BY_SPECIFIER.get(specifier), shortCircuit: true };
  }
  if (specifier.endsWith('/services/similarWaypointService.js')) {
    return { url: shared('similarWaypointService.mjs'), shortCircuit: true };
  }
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.js`, context);
    }
    throw err;
  }
}
