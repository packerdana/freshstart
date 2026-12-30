// Test-only module stubs for scripts/test-trap-audit-batch.mjs.
//
// One loader serves two replays:
//  - breakStore, whose server layer is the recorder stub set in
//    scripts/stubs/ (the same one the lunch void pin uses), and
//  - offRouteService, which needs a FUNCTIONAL in-memory
//    supabase (./supabase.mjs) and a quiet pmOfficeService.
// The '../lib/supabase' specifier therefore resolves by parent:
// offRouteService gets the functional stub, everyone else gets
// the null-resolving chain from scripts/stubs/.
// Nothing here is imported by the app.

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
      url: parent.includes('offRouteService') ? here('supabase.mjs') : shared('supabase.mjs'),
      shortCircuit: true,
    };
  }
  if (specifier === './pmOfficeService' && (context.parentURL || '').includes('offRouteService')) {
    return { url: here('pmOfficeService.mjs'), shortCircuit: true };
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
