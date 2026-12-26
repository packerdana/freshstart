import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { getDayType } from '../src/utils/holidays.js';
import {
  DAY_TYPE_BACKFILL_INTERVAL_MS,
  dayTypeBackfillStampKey,
  parseDayTypeBackfillStamp,
  shouldRunDayTypeBackfill,
} from '../src/utils/dayTypeBackfill.js';

/**
 * Day-type label fix (Dana, Dec 26, 2026): getDayType always knew
 * 2026-12-26 was a day-after-holiday, but Dana's saved row for that
 * day said 'normal'. Two holes let that happen: the history save
 * stamped a caller-passed dayType (or 'normal' when none was passed)
 * instead of the computed type, and the repair backfill ran once per
 * device and never again. These tests pin the computed values the
 * save now stamps, the wiring that stamps them on every write path,
 * and the backfill gate that keeps re-checking.
 */

// --- The values a save stamps (the save passes no dayType of its
// own anymore; it stamps getDayType(date) verbatim) ------------------
assert.equal(getDayType('2026-12-26'), 'day-after-holiday', 'day after Christmas 2026, a Saturday: day-after-holiday overrides saturday');
assert.equal(getDayType('2026-11-27'), 'day-after-holiday', 'day after Thanksgiving 2026');
assert.equal(getDayType('2026-12-19'), 'saturday', 'a Saturday not after a holiday stays saturday');
assert.equal(getDayType('2026-12-21'), 'monday', 'an ordinary Monday stays monday');
assert.equal(getDayType('2026-12-22'), 'normal', 'an ordinary Tuesday stays normal');

// --- Wiring: every route_history write path stamps the computed type
{
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

  const svc = read('../src/services/routeHistoryService.js');
  assert.ok(svc.includes('day_type: getDayType(historyData.date)'), 'saveRouteHistory stamps the computed day type');
  assert.ok(!svc.includes("historyData.dayType || 'normal'"), 'no save path may fall back to a caller label or normal');
  assert.ok(svc.includes('destPayload.day_type = getDayType(date)'), 'moveDayToRoute re-stamps the computed type');
  assert.ok(svc.includes('day_type: getDayType(date)'), 'ensureRouteHistoryDay stamps the computed type on the rows it creates');

  const dq = read('../src/services/dataQualityService.js');
  assert.ok(dq.includes('day_type: getDayType(date)'), 'setExcludeFromAverages stamps the computed type on the minimal row it inserts');

  const bf = read('../src/services/dayTypeBackfillService.js');
  assert.ok(bf.includes('shouldRunDayTypeBackfill'), 'backfill runs through the interval gate');
  assert.ok(bf.includes('dayTypeBackfillStampKey'), 'backfill stamps its runs under the v2 key');
  assert.ok(!bf.includes('rw_daytype_backfill_v1'), 'the one-time v1 gate is gone');
  assert.ok(!bf.includes("=== 'done'"), 'no done-flag gate remains');
}

// --- The gate: re-runs after the interval, never repeatedly in it --
const NOW = 1_800_000_000_000;
assert.equal(shouldRunDayTypeBackfill(null, NOW), true, 'never ran: run');
assert.equal(shouldRunDayTypeBackfill(NaN, NOW), true, 'unreadable stamp: run');
assert.equal(shouldRunDayTypeBackfill(undefined, NOW), true, 'missing stamp: run');
assert.equal(shouldRunDayTypeBackfill(NOW, NOW), false, 'just ran: skip');
assert.equal(shouldRunDayTypeBackfill(NOW - DAY_TYPE_BACKFILL_INTERVAL_MS + 1, NOW), false, 'inside the interval: skip');
assert.equal(shouldRunDayTypeBackfill(NOW - DAY_TYPE_BACKFILL_INTERVAL_MS, NOW), true, 'exactly at the interval: run again');
assert.equal(shouldRunDayTypeBackfill(NOW - 40 * 24 * 60 * 60 * 1000, NOW), true, 'a stamp from last month: run (a version bump alone would not be enough)');
assert.equal(shouldRunDayTypeBackfill(NOW + 60_000, NOW), false, 'a stamp in the future (clock skew): skip, do not spin');

// --- Stamp parsing: the old v1 'done' value must not read as a run --
assert.equal(parseDayTypeBackfillStamp(null), null);
assert.equal(parseDayTypeBackfillStamp('done'), null, "the v1 'done' flag is not a timestamp");
assert.equal(parseDayTypeBackfillStamp('not a number'), null);
assert.equal(parseDayTypeBackfillStamp(''), null);
assert.equal(parseDayTypeBackfillStamp(String(NOW)), NOW);
assert.ok(dayTypeBackfillStampKey('route-1').includes('v2'), 'v2 key, so v1 devices re-check once after this ships');
assert.ok(dayTypeBackfillStampKey('route-1').includes('route-1'), 'stamp is per route');
assert.notEqual(dayTypeBackfillStampKey('route-1'), dayTypeBackfillStampKey('route-2'), 'routes gate independently');

console.log('day-type tests passed');
