// Test-only module stubs for scripts/test-lunch-void-button.mjs.
//
// breakStore cannot be imported in plain Node: its import graph
// runs through the supabase client, the server break service, the
// load monitor and the route store, and Vite-style extensionless
// specifiers. The loader below redirects exactly those modules to
// the stubs in this folder and adds the missing .js to relative
// specifiers, so the pin script can replay the REAL store (start
// lunch, void it) with the server layer replaced by a recorder.
// Nothing here is imported by the app.

const stubUrl = (name) => new URL(`./${name}`, import.meta.url).href;

const STUBS = new Map([
  ['../services/breakService', stubUrl('breakService.mjs')],
  ['../services/smart-load-monitor', stubUrl('smart-load-monitor.mjs')],
  ['../services/timerVoidService', stubUrl('timerVoidService.mjs')],
  ['../lib/supabase', stubUrl('supabase.mjs')],
  ['./routeStore', stubUrl('routeStore.mjs')],
]);

export async function resolve(specifier, context, nextResolve) {
  if (STUBS.has(specifier)) {
    return { url: STUBS.get(specifier), shortCircuit: true };
  }
  if (specifier.endsWith('/services/similarWaypointService.js')) {
    return { url: stubUrl('similarWaypointService.mjs'), shortCircuit: true };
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
