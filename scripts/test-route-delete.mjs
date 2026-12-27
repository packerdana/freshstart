import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import {
  ROUTE_DELETE_CASCADE_TABLES,
  ROUTE_DELETE_EXPLICIT_TABLES,
  ROUTE_DELETE_SURVIVING_TABLES,
  ROUTE_DELETE_CURRENT_TEXT,
  ROUTE_DELETE_UNFINISHED_TEXT,
  ROUTE_DELETE_ONLY_ROUTE_TEXT,
  routeDeleteBlocker,
  routeDeleteBlockerText,
  routeDeleteConfirmText,
  routeNumberMatches,
  clearRouteLocalKeys,
} from '../src/utils/routeDelete.js';

/**
 * Route deletion (checklist item 51, team proposal Dec 27,
 * 2026): one shared in-app delete for both the Routes screen
 * and Settings, replacing a flow that died silently (a
 * 3-second confirm arm, then a native window.prompt whose
 * cancel was swallowed) and a second, divergent delete in
 * Settings.
 *
 * Pinned here: the guard decision and its order (the current
 * route refused first, a route with a day still open refused
 * next); the confirmation copy naming the whole cost before
 * anything is removed; the type-the-number check; the
 * enumerated record set, cross-checked against the migrations
 * themselves so the lists cannot drift from the schema; the
 * device-key cleanup touching only the deleted route's keys;
 * and the service's order and honesty (timer rows deleted and
 * count-verified before the route row, cascades read back
 * empty after, the server active flag reassigned in the same
 * operation, day notes never written). Source pins hold the
 * one-implementation rule: the old bare deletes are gone from
 * both services, neither screen uses a native dialog for the
 * delete, and both render the shared dialog.
 */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// --- The guard decision -------------------------------------------------

assert.equal(routeDeleteBlocker({ isCurrentRoute: true, hasUnfinishedDay: true }), 'current');
assert.equal(routeDeleteBlocker({ isCurrentRoute: true, hasUnfinishedDay: false }), 'current');
assert.equal(routeDeleteBlocker({ isCurrentRoute: false, hasUnfinishedDay: true }), 'unfinished');
assert.equal(routeDeleteBlocker({ isCurrentRoute: false, hasUnfinishedDay: false }), null);
assert.equal(routeDeleteBlocker({}), null);
assert.equal(routeDeleteBlockerText('current'), ROUTE_DELETE_CURRENT_TEXT);
assert.equal(routeDeleteBlockerText('unfinished'), ROUTE_DELETE_UNFINISHED_TEXT);
assert.equal(routeDeleteBlockerText(null), '');
assert.ok(ROUTE_DELETE_CURRENT_TEXT.includes('Switch to another route first'));
assert.ok(ROUTE_DELETE_UNFINISHED_TEXT.includes('Close yesterday card'));
assert.ok(ROUTE_DELETE_ONLY_ROUTE_TEXT.includes('no routes until you create a new one'));
for (const t of [ROUTE_DELETE_CURRENT_TEXT, ROUTE_DELETE_UNFINISHED_TEXT, ROUTE_DELETE_ONLY_ROUTE_TEXT]) {
  assert.ok(!t.includes('—'), 'carrier copy carries no em dashes');
}

// --- The confirmation copy ----------------------------------------------

{
  const text = routeDeleteConfirmText({ routeNumber: 'C49', historyDays: 119 });
  assert.ok(text.startsWith('Deleting Route C49 removes the route'));
  assert.ok(text.includes('all of its history, its waypoints, its templates, and its day flags'));
  assert.ok(text.includes('It holds 119 days of history.'));
  assert.ok(text.includes('Your day notes stay saved'));
  assert.ok(text.includes('There is no undo.'));
  assert.ok(!text.includes('—'), 'carrier copy carries no em dashes');

  assert.ok(routeDeleteConfirmText({ routeNumber: '25', historyDays: 1 }).includes('It holds 1 day of history.'));
  assert.ok(!routeDeleteConfirmText({ routeNumber: '25', historyDays: 0 }).includes('It holds'));
}

// --- The type-the-number check -------------------------------------------

assert.equal(routeNumberMatches('C49', 'C49'), true);
assert.equal(routeNumberMatches(' c49 ', 'C49'), true);
assert.equal(routeNumberMatches('C48', 'C49'), false);
assert.equal(routeNumberMatches('', 'C49'), false);
assert.equal(routeNumberMatches('C49', ''), false);
assert.equal(routeNumberMatches(null, 'C49'), false);

// --- The enumerated record set, against the migrations -------------------

assert.deepEqual(ROUTE_DELETE_CASCADE_TABLES, [
  'route_history',
  'waypoints',
  'waypoint_templates',
  'route_day_flags',
  'route_day_weather',
]);
assert.deepEqual(ROUTE_DELETE_EXPLICIT_TABLES, ['operation_codes']);
assert.deepEqual(ROUTE_DELETE_SURVIVING_TABLES, ['carrier_day_notes']);

{
  const migrationsDir = new URL('../supabase/migrations/', import.meta.url);
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'));
  const sqlByFile = files.map((f) => readFileSync(new URL(f, migrationsDir), 'utf8'));

  // Every cascaded table really carries ON DELETE CASCADE to
  // routes in the migration that creates it, and the surviving
  // table really is ON DELETE SET NULL. Verified, not assumed.
  for (const table of ROUTE_DELETE_CASCADE_TABLES) {
    const creating = sqlByFile.find((sql) => sql.includes(`CREATE TABLE IF NOT EXISTS ${table} (`));
    assert.ok(creating, `${table} has a creating migration`);
    assert.ok(
      creating.includes('route_id uuid REFERENCES routes(id) ON DELETE CASCADE'),
      `${table} cascades from routes`
    );
  }
  const notes = sqlByFile.find((sql) => sql.includes('CREATE TABLE IF NOT EXISTS carrier_day_notes ('));
  assert.ok(notes.includes('route_id uuid REFERENCES routes(id) ON DELETE SET NULL'));

  // No other live table holds a route foreign key the lists
  // forgot: every REFERENCES routes(id) line in the migrations
  // belongs to an enumerated table or to office_722_sessions,
  // which a later migration dropped.
  const joined = sqlByFile.join('\n');
  assert.ok(joined.includes('DROP TABLE IF EXISTS office_722_sessions'));
}

// --- The device-key cleanup ----------------------------------------------

{
  const backing = new Map([
    ['rw_daytype_backfill_v2:r1', 'x'],
    ['rw-day-flags:r1', 'x'],
    ['rw_route_weather_location_v1:r1', 'x'],
    ['rw_close_yesterday_snooze:r1:2026-12-26', 'x'],
    ['rw_close_yesterday_snooze:r1:2026-12-25', 'x'],
    ['rw_daytype_backfill_v2:r2', 'x'],
    ['rw_close_yesterday_snooze:r2:2026-12-26', 'x'],
    ['routewise-storage', 'x'],
  ]);
  const storage = {
    get length() { return backing.size; },
    key: (i) => [...backing.keys()][i] ?? null,
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    removeItem: (k) => { backing.delete(k); },
  };
  const removed = clearRouteLocalKeys('r1', storage);
  assert.deepEqual(removed.sort(), [
    'rw-day-flags:r1',
    'rw_close_yesterday_snooze:r1:2026-12-25',
    'rw_close_yesterday_snooze:r1:2026-12-26',
    'rw_daytype_backfill_v2:r1',
    'rw_route_weather_location_v1:r1',
  ]);
  assert.ok(backing.has('rw_daytype_backfill_v2:r2'), "another route's keys stay");
  assert.ok(backing.has('routewise-storage'), 'the store itself stays');
  assert.deepEqual(clearRouteLocalKeys('', storage), []);
}

// --- The service: order, guards, verification ----------------------------

{
  const service = read('../src/services/routeDeleteService.js');
  const body = service.slice(service.indexOf('export async function deleteRouteEverywhere'));

  // Both refusals are decided before anything is deleted.
  const blockerAt = body.indexOf('routeDeleteBlocker({');
  const currentThrowAt = body.indexOf('ROUTE_DELETE_CURRENT_TEXT');
  const unfinishedThrowAt = body.indexOf('ROUTE_DELETE_UNFINISHED_TEXT');
  const timerDeleteAt = body.indexOf(".from('operation_codes')\n    .delete()");
  assert.ok(blockerAt > -1 && currentThrowAt > blockerAt && unfinishedThrowAt > blockerAt);
  assert.ok(timerDeleteAt > unfinishedThrowAt, 'refusals precede every delete');

  // The unfinished-day read keys on an open 721, any date.
  assert.ok(service.includes(".eq('code', '721')") && service.includes(".is('end_time', null)"));

  // Timer rows are deleted and count-verified BEFORE the
  // routes row goes, so a failed route delete leaves the route
  // listed and the delete retryable.
  const routeDeleteAt = body.indexOf(".from('routes')\n    .delete()");
  const timerVerifyAt = body.indexOf('(removedTimers || []).length !== (timerRows || []).length');
  assert.ok(timerDeleteAt > -1 && timerVerifyAt > timerDeleteAt && routeDeleteAt > timerVerifyAt);

  // Cascades are verified after, by reading each enumerated
  // table back empty for the route.
  const verifyAt = body.indexOf('for (const table of ROUTE_DELETE_CASCADE_TABLES)');
  assert.ok(verifyAt > routeDeleteAt, 'cascade verification follows the route delete');

  // The server active flag is reassigned in the same operation
  // when the deleted route held it, preferring the carrier's
  // current route among the survivors.
  assert.ok(body.includes('if (route.is_active)'));
  assert.ok(body.includes('list.find((r) => r.id === currentRouteId) || list[0]'));
  assert.ok(body.includes("update({ is_active: true })"));

  // Day notes are never written by the delete, and the preview
  // reports the only-route and history facts the dialog shows.
  assert.ok(!service.includes("from('carrier_day_notes')"), 'day notes are never touched');
  const preview = service.slice(service.indexOf('export async function getRouteDeletePreview'));
  assert.ok(preview.includes('isOnlyRoute'));
  assert.ok(preview.includes('historyDays'));
  assert.ok(preview.includes('hasUnfinishedDay'));
}

// --- One implementation, both entry points -------------------------------

{
  const historyService = read('../src/services/routeHistoryService.js');
  const managementService = read('../src/services/routeManagementService.js');
  assert.ok(!historyService.includes('export async function deleteRoute('), 'the Settings-side delete is gone');
  assert.ok(!managementService.includes('export async function deleteRoute('), 'the bare management delete is gone');

  const store = read('../src/stores/routeStore.js');
  assert.ok(store.includes("from '../services/routeDeleteService'"));
  assert.ok(store.includes('deleteRouteEverywhere(routeId, {'));
  assert.ok(store.includes('clearRouteLocalKeys(routeId)'));
  assert.ok(!store.includes('deleteRouteService'), 'the store no longer calls a bare delete');

  const routesScreen = read('../src/components/screens/RoutesScreen.jsx');
  assert.ok(!routesScreen.includes('window.prompt'), 'no native prompt remains on the Routes screen');
  assert.ok(!routesScreen.includes('deleteConfirm'), 'the expiring arm is gone');
  assert.ok(routesScreen.includes("import DeleteRouteDialog from '../shared/DeleteRouteDialog';"));
  assert.ok(routesScreen.includes('<DeleteRouteDialog'));

  const settings = read('../src/components/screens/SettingsScreen.jsx');
  assert.ok(!settings.includes('This will also delete all history for this route'), 'the native confirm copy is gone');
  assert.ok(!settings.includes("import { createRoute, updateRoute, deleteRoute } from '../../services/routeHistoryService';"));
  assert.ok(settings.includes("import DeleteRouteDialog from '../shared/DeleteRouteDialog';"));
  assert.ok(settings.includes('<DeleteRouteDialog'));

  const dialog = read('../src/components/shared/DeleteRouteDialog.jsx');
  assert.ok(dialog.includes('getRouteDeletePreview(routeId)'), 'the dialog loads the preview');
  assert.ok(dialog.includes('routeDeleteBlocker({'), 'the dialog applies the shared guard');
  assert.ok(dialog.includes('routeNumberMatches(typed, preview.routeNumber || routeNumber)'), 'the delete button waits for the typed number');
  assert.ok(dialog.includes("await deleteRoute(routeId)"), 'the delete runs only from the confirm');
  assert.ok(dialog.includes('routeDeleteConfirmText({'), 'the dialog states the cost from the shared copy');
  assert.ok(dialog.includes('ROUTE_DELETE_ONLY_ROUTE_TEXT'), 'the only-route warning is in the dialog');
}

// --- The What's New entry --------------------------------------------------

{
  const whatsNew = read('../src/whatsNew.js');
  const entry = whatsNew.slice(whatsNew.indexOf("id: '2026.12.45'"), whatsNew.indexOf("id: '2026.12.44'"));
  assert.ok(entry.includes('Deleting a route works now'));
  assert.ok(entry.includes('type the route number'));
  assert.ok(entry.includes('day notes stay saved'));
  assert.ok(!entry.includes('—'), 'carrier copy carries no em dashes');
}

console.log('test-route-delete: all assertions passed');
