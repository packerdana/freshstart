import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { mergeLoadSession, hasLoadSessionToday } from '../src/utils/loadDay.js';

/**
 * Build .69 (Dec 28, 2026), Dana's two-hamper case, raised by Dana
 * on the route that morning and approved with his semantics in his
 * words: "second entry is the new total, load times add up."
 *
 * The bug, verified in code before the fix: endLoadTruck handed
 * routeStore ONLY the ending session's minutes
 * (setPreRouteLoadingMinutes(duration) is a plain set), so a second
 * End Load overwrote the first session's minutes and they fell out
 * of 721 street time into 722 office time. And every session saved
 * its own loading_history row, so the second row paired the full
 * day's package total with only the second session's minutes,
 * teaching the load-time fit that the whole day loads in the last
 * session's time. The entered count itself overwrote silently.
 *
 * The fix: a per-day accumulator (utils/loadDay) merges each ended
 * session (latest entered count wins, minutes add); endLoadTruck
 * ADDS each session's minutes to preRouteLoadingMinutes, and on a
 * repeat load deletes today's earlier loading_history rows and
 * saves ONE merged row. The day's breaks list still shows both
 * sessions as separate Load Truck entries.
 *
 * breakStore cannot be imported in Node (zustand + supabase chain),
 * so the merge math is pinned by behavior here and the store wiring
 * is pinned from source, the established pattern.
 */

// (a) The two-hamper acceptance case, Dana's numbers shape:
// session 1 is 120 packages in 10 minutes, session 2 is a second
// hamper entered at the new total of 180 packages in 6 minutes.
{
  const day = '2026-12-28';

  let acc = mergeLoadSession(null, { dateStr: day, packageCount: 120, seconds: 600 });
  assert.deepEqual(acc, {
    date: day, packageCount: 120, totalSeconds: 600, totalMinutes: 10, sessions: 1,
  }, 'the first session stands alone: its own count, its own 10 minutes');

  acc = mergeLoadSession(acc, { dateStr: day, packageCount: 180, seconds: 360 });
  assert.equal(acc.packageCount, 180, 'the second entry is the new TOTAL: 180 wins, counts never add to 300');
  assert.equal(acc.totalSeconds, 960, 'combined load time is 960 seconds');
  assert.equal(acc.totalMinutes, 16, 'combined load minutes are 16 (10 + 6)');
  assert.equal(acc.sessions, 2, 'two sessions ended today');

  // The learning row the day teaches: one row, 180 packages, 16
  // minutes (960,000 ms) — never (180 pkgs, 6 min).
  assert.equal(acc.totalSeconds * 1000, 960000, 'the merged learning row carries the combined time in ms');

  // The 721 handoff: each session's rounded minutes ADD to the
  // running pre-route total.
  let preRouteLoadingMinutes = 0;
  preRouteLoadingMinutes = (preRouteLoadingMinutes || 0) + Math.round(600 / 60);
  preRouteLoadingMinutes = (preRouteLoadingMinutes || 0) + Math.round(360 / 60);
  assert.equal(preRouteLoadingMinutes, 16, '721 load minutes for the day are 16, not just the last session\'s 6');
  assert.equal(preRouteLoadingMinutes, acc.totalMinutes, 'the 721 total and the accumulator agree');
}

// (b) A third load keeps the same rules: latest total wins, all
// minutes count.
{
  const day = '2026-12-28';
  let acc = mergeLoadSession(null, { dateStr: day, packageCount: 120, seconds: 600 });
  acc = mergeLoadSession(acc, { dateStr: day, packageCount: 180, seconds: 360 });
  acc = mergeLoadSession(acc, { dateStr: day, packageCount: 205, seconds: 240 });
  assert.equal(acc.packageCount, 205, 'the third entry is the newest total');
  assert.equal(acc.totalMinutes, 20, 'minutes from all three sessions count (10 + 6 + 4)');
  assert.equal(acc.sessions, 3, 'three sessions ended today');
}

// (c) A new day starts fresh: yesterday's accumulator never leaks
// into today, even if the daily reset was missed.
{
  let acc = mergeLoadSession(null, { dateStr: '2026-12-28', packageCount: 180, seconds: 960 });
  acc = mergeLoadSession(acc, { dateStr: '2026-12-29', packageCount: 90, seconds: 300 });
  assert.deepEqual(acc, {
    date: '2026-12-29', packageCount: 90, totalSeconds: 300, totalMinutes: 5, sessions: 1,
  }, 'a session on a new date starts a fresh accumulator from that session alone');
}

// (d) The second-load card line condition: shown only when a load
// session already ended TODAY.
{
  const acc = mergeLoadSession(null, { dateStr: '2026-12-28', packageCount: 120, seconds: 600 });
  assert.equal(hasLoadSessionToday(acc, '2026-12-28'), true, 'a finished load today shows the line');
  assert.equal(hasLoadSessionToday(acc, '2026-12-29'), false, 'yesterday\'s load does not show the line today');
  assert.equal(hasLoadSessionToday(null, '2026-12-28'), false, 'no load yet, no line');
}

// (e) Store wiring, pinned from source: minutes accumulate, the
// merged row replaces today's earlier rows on a repeat load, both
// sessions stay in the day's breaks list, and the accumulator is
// persisted with the break state.
{
  const store = readFileSync(new URL('../src/stores/breakStore.js', import.meta.url), 'utf8');

  assert.ok(store.includes('routeState.setPreRouteLoadingMinutes((routeState.preRouteLoadingMinutes || 0) + duration)'),
    'endLoadTruck ADDS the session minutes to the running 721 total');
  assert.ok(!store.includes('routeStore.getState().setPreRouteLoadingMinutes(duration);'),
    'the old overwrite handoff is gone');
  assert.ok(store.includes('mergeLoadSession(loadDay, {'),
    'endLoadTruck merges the ended session into the day accumulator');
  assert.ok(store.includes('if (mergedLoadDay.sessions > 1) {') && store.includes('await smartLoadMonitor.deleteTodaysLoadingEntries(userId);'),
    'a repeat load deletes today\'s earlier learning rows before saving the merged row');
  assert.ok(store.includes('mergedLoadDay.packageCount') && store.includes('mergedLoadDay.totalSeconds * 1000'),
    'the saved learning row is the merged count and combined time');
  assert.ok(store.includes("type: 'Load Truck',") && store.includes('packages: loadTruckPackageCount,'),
    'each session still lands in the day\'s breaks list as its own Load Truck entry');
  assert.ok(store.includes('loadDay: state.loadDay,'),
    'the accumulator rides the break-state persistence (partialize)');
  assert.ok(store.includes('loadDay: mergedLoadDay,'),
    'endLoadTruck stores the merged accumulator');
}

// (f) The delete behind the merged row: scoped to the user and to
// today's local date, in the database and in memory.
{
  const monitor = readFileSync(new URL('../src/services/smart-load-monitor.js', import.meta.url), 'utf8');
  assert.ok(monitor.includes('async deleteTodaysLoadingEntries(userId)'),
    'smart-load-monitor has deleteTodaysLoadingEntries');
  const del = monitor.slice(monitor.indexOf('async deleteTodaysLoadingEntries'));
  assert.ok(del.includes(".from('loading_history')") && del.includes('.delete()'),
    'it deletes from loading_history');
  assert.ok(del.includes(".eq('user_id', userId)"), 'the delete is scoped to the user');
  assert.ok(del.includes(".gte('created_at', start.toISOString())") && del.includes(".lt('created_at', end.toISOString())"),
    'the delete is bounded to today (local midnight to local midnight)');
  assert.ok(del.includes('this.loadingHistory = (this.loadingHistory || []).filter('),
    'the in-memory history is pruned to match');
}

// (g) The card line itself, word for word as approved, shown only
// on a repeat load. (Build .92: the line lives on the Office
// card, the load card's one home since the Timers slimming.)
{
  const screen = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
  assert.ok(screen.includes('Second load today: enter the new TOTAL package count. Load time from both loads counts.'),
    'the Office Load Truck card carries the second-load line');
  assert.ok(screen.includes('hasLoadSessionToday(loadDay, getLocalDateString())'),
    'the line is gated on a finished load session today');
}

// What's New 2026.12.69 is present and names the behavior.
{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  assert.ok(whatsNew.includes("id: '2026.12.69'"), 'What\'s New 2026.12.69 is present');
  assert.ok(whatsNew.includes('enter the new TOTAL package count'), 'the entry names the new-total rule');
}

console.log('test-load-truck-second-load: all assertions passed');
