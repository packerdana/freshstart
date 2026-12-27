import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createLatestRunGuard } from '../src/utils/latestRunGuard.js';

/**
 * Stale-prediction race fix (Dana, Dec 26, 2026; team review
 * 2026-12-26, Top 5 item 2): the Office screen's loadPrediction
 * effect and the Street screen's schedule effect are async and
 * re-run on every input change, and both used to land their
 * result unconditionally. A slow earlier run could finish after
 * a newer one and overwrite the screen with a stale clock-out,
 * and on the Office screen the morning snapshot written in the
 * same run could freeze that stale number as the morning
 * prediction the day is later judged against.
 *
 * These tests pin the guard both screens now share: a run may
 * apply its result only while it is still the newest run
 * started. The prediction math is untouched; the guard only
 * decides which run lands.
 */

// A run that is newest when it finishes applies normally.
{
  const guard = createLatestRunGuard();
  const run = guard.begin();
  assert.equal(guard.isNewest(run), true, 'a lone run is newest when it finishes');
}

// An older run finishing after a newer run started is dropped.
{
  const guard = createLatestRunGuard();
  const older = guard.begin();
  const newer = guard.begin();
  assert.equal(guard.isNewest(older), false, 'the older run is superseded the moment the newer one starts');
  assert.equal(guard.isNewest(newer), true, 'the newer run is the one allowed to land');
}

// The newest run wins regardless of finish order: with three
// runs in flight, the first two to finish are both stale.
{
  const guard = createLatestRunGuard();
  const r1 = guard.begin();
  const r2 = guard.begin();
  const r3 = guard.begin();
  assert.equal(guard.isNewest(r2), false, 'middle run finishing first is still stale');
  assert.equal(guard.isNewest(r1), false, 'oldest run finishing second is still stale');
  assert.equal(guard.isNewest(r3), true, 'newest run lands whenever it finishes');
}

// A run that lands while newest applies; once a later run starts,
// a late second landing from the first run is dropped.
{
  const guard = createLatestRunGuard();
  const first = guard.begin();
  assert.equal(guard.isNewest(first), true, 'first run lands while it is newest');
  const second = guard.begin();
  assert.equal(guard.isNewest(first), false, 'first run cannot land again after the second starts');
  assert.equal(guard.isNewest(second), true, 'second run is now the one allowed to land');
}

// The component pattern end to end: runs finish out of order and
// only the newest run's result is applied.
{
  const guard = createLatestRunGuard();
  const applied = [];
  const finish = (runId, value) => {
    if (guard.isNewest(runId)) applied.push(value);
  };
  const slow = guard.begin();
  const fast = guard.begin();
  finish(fast, 'fresh');
  finish(slow, 'stale');
  assert.deepEqual(applied, ['fresh'], 'the stale run finishing last changes nothing');
}

// Guards are independent: two screens never supersede each other.
{
  const office = createLatestRunGuard();
  const street = createLatestRunGuard();
  const officeRun = office.begin();
  street.begin();
  street.begin();
  assert.equal(office.isNewest(officeRun), true, 'runs on another screen do not supersede this one');
}

// Wiring pins: both effects take a run id from the shared guard
// and check it before landing results. The Office pin used to
// also check the guard sat ahead of the morning snapshot write;
// that write left the effect with build .62 (the capture now
// freezes at the Leave Post Office tap and at the End Tour save),
// so the pin now checks no capture write remains in the Today
// prediction path for a stale run to land.
{
  const today = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
  assert.ok(today.includes("from '../../utils/latestRunGuard'"), 'TodayScreen imports the shared guard');
  assert.ok(today.includes('predictionRunGuardRef.current.begin()'), 'TodayScreen starts a guarded run per effect');
  const todayGuard = today.indexOf('predictionRunGuardRef.current.isNewest(runId)');
  const todayLand = today.indexOf('setPrediction(pred)');
  assert.ok(todayGuard !== -1 && todayGuard < todayLand, 'TodayScreen checks the guard before setting the prediction');
  assert.ok(!today.includes('applyMorningCapture(currentLog, capture)'), 'no capture write remains in the Today prediction path');

  const street = readFileSync(new URL('../src/components/screens/WaypointsScreen.jsx', import.meta.url), 'utf8');
  assert.ok(street.includes("from '../../utils/latestRunGuard'"), 'WaypointsScreen imports the shared guard');
  assert.ok(street.includes('scheduleRunGuardRef.current.begin()'), 'WaypointsScreen starts a guarded run per effect');
  const streetGuard = street.indexOf('scheduleRunGuardRef.current.isNewest(runId)');
  const streetLand = street.indexOf('setWaypointPredictions(predictions)');
  assert.ok(streetGuard !== -1 && streetGuard < streetLand, 'WaypointsScreen checks the guard before setting predictions');
}

console.log('test-latest-run-guard: all assertions passed');
