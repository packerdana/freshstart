import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import {
  groupOrphanDays,
  ORPHAN_DELETE_LINK_TEXT,
  orphanDeleteConfirmText,
} from '../src/utils/recoveredDay.js';

/**
 * The Close yesterday delete path (Dana's follow-up, Dec 27,
 * 2026, asked for after he used the card live that morning and
 * it surfaced his real orphaned days): a carrier who does not
 * know when the day ended cannot honestly close it, so the card
 * offers "I don't know when I finished," a two-step delete that
 * removes the day's own records (waypoints, the route_history
 * row with its volumes and daily_log, and the day's
 * operation_codes rows) and nothing else.
 *
 * Pinned here: the confirmation copy names the cost before
 * anything is removed; the delete removes the three record sets
 * in the safe order and creates no history row; a deleted day
 * is never offered by detection again; the first tap alone
 * deletes nothing (the service runs only from the confirm
 * step); and the delete exists only in the orphan context, in
 * exactly three files.
 */

// --- The words ---------------------------------------------------------

assert.equal(ORPHAN_DELETE_LINK_TEXT, "I don't know when I finished");

{
  const text = orphanDeleteConfirmText('yesterday');
  assert.ok(text.includes('removes the whole day for good'));
  assert.ok(text.includes('will not appear in your History'));
  assert.ok(text.includes('will not count in your pay'));
  assert.ok(text.includes('no way to bring it back'));
  assert.ok(!text.includes('—'), 'carrier copy carries no em dashes');

  // An older orphan is named by its date, not called yesterday.
  assert.ok(orphanDeleteConfirmText('Friday, December 25').startsWith('Deleting Friday, December 25'));
}

// --- A deleted day is never offered again ------------------------------
// Detection groups open 721 rows dated before today. Removing
// the orphan's route-and-date rows (what the delete does) leaves
// nothing for detection to find.

{
  const todayKey = '2026-12-27';
  const rows = [
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T13:58:00.000Z' },
    { code: '722', end_time: '2026-12-26T13:40:00.000Z', route_id: 'r1', date: '2026-12-26', start_time: '2026-12-26T12:30:00.000Z' },
    // Today's open session belongs to today, not to the orphan.
    { code: '721', end_time: null, route_id: 'r1', date: '2026-12-27', start_time: '2026-12-27T13:58:00.000Z' },
  ];
  const before = groupOrphanDays(rows, todayKey);
  assert.equal(before.length, 1);
  assert.equal(before[0].date, '2026-12-26');

  const remaining = rows.filter((r) => !(r.route_id === 'r1' && r.date === '2026-12-26'));
  assert.equal(groupOrphanDays(remaining, todayKey).length, 0);
}

// --- The service: what it removes, in what order, with what guards -----

{
  const service = readFileSync(new URL('../src/services/recoveredDayService.js', import.meta.url), 'utf8');
  const body = service.slice(service.indexOf('export async function deleteOrphanedDay'));

  // The three record sets, in the safe order: waypoints, the
  // history row, and the timer rows LAST (detection keys on the
  // open 721, so a failure anywhere leaves the day an orphan
  // the card can offer again).
  const waypointsAt = body.indexOf('deleteAllWaypoints(routeId, date)');
  const historyAt = body.indexOf('deleteRouteHistory(existing.id)');
  const timersAt = body.lastIndexOf(".from('operation_codes')");
  assert.ok(waypointsAt > -1, 'waypoints are deleted');
  assert.ok(historyAt > waypointsAt, 'the history row is deleted after the waypoints');
  assert.ok(timersAt > historyAt, 'the timer rows are deleted last');
  assert.ok(body.includes(".from('route_history')"), 'the no-row case still deletes by route and date');

  // It creates nothing: no history save, no exclusion stamp.
  assert.ok(!body.includes('saveRouteHistory('), 'a delete never saves a history row');
  assert.ok(!body.includes('setExcludeFromAverages('), 'a delete never stamps the day');

  // The guards: refuse a day no longer orphaned, and verify the
  // removal actually happened instead of claiming success.
  assert.ok(body.includes('stillOrphaned'));
  assert.ok(body.includes('no longer open'));
  assert.ok(body.includes('could not be fully removed'));
  assert.ok(body.includes('(removed || []).length !== rows.length'));
}

// --- The card: two steps, and the first tap deletes nothing -----------

{
  const card = readFileSync(new URL('../src/components/shared/CloseYesterdayCard.jsx', import.meta.url), 'utf8');

  // The link names the carrier's situation and only opens the
  // confirmation.
  assert.ok(card.includes('ORPHAN_DELETE_LINK_TEXT'));
  assert.ok(card.includes('setConfirmingDelete(true)'));

  // The service is called exactly once in the card, from the
  // confirm step's handler; the link never reaches it.
  assert.equal((card.match(/deleteOrphanedDay\(/g) || []).length, 1);
  assert.ok(card.includes('const handleDelete = async () => {'));
  assert.ok(card.includes('onClick={handleDelete}'));

  // The confirmation names the day, states the cost through the
  // shared copy, and offers a deliberate confirm and a way back.
  assert.ok(card.includes('Delete {deleteDayLabel}?'));
  assert.ok(card.includes('orphanDeleteConfirmText(deleteDayLabel)'));
  assert.ok(card.includes('Delete this day'));
  assert.ok(card.includes('variant="danger"'));
  assert.ok(card.includes('Go back'));
  assert.ok(card.includes('setConfirmingDelete(false)'));

  // The close path is still there beside it, untouched.
  assert.ok(card.includes('Pick a different time'));
  assert.ok(card.includes('Not now'));
  assert.ok(card.includes('closeOrphanedDay('));
}

// --- Scope: the delete lives only in the orphan context ---------------

{
  const srcRoot = new URL('../src/', import.meta.url);
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    return entry.isDirectory() ? walk(child) : [child];
  });
  const allowed = [
    'services/recoveredDayService.js',
    'utils/recoveredDay.js',
    'components/shared/CloseYesterdayCard.jsx',
  ];
  const offenders = walk(srcRoot)
    .filter((u) => /\.(js|jsx)$/.test(u.pathname))
    .filter((u) => {
      const s = readFileSync(u, 'utf8');
      return s.includes('deleteOrphanedDay') || s.includes('ORPHAN_DELETE_LINK_TEXT');
    })
    .map((u) => u.pathname);
  assert.ok(offenders.length > 0, 'the delete exists somewhere');
  for (const path of offenders) {
    assert.ok(
      allowed.some((a) => path.endsWith(a)),
      `delete path leaked outside the orphan context: ${path}`
    );
  }

  // The Office screen passes the resolution through the same
  // handler the close uses, so after a delete the next orphan,
  // oldest first, is what detection offers.
  const todayScreen = readFileSync(new URL('../src/components/screens/TodayScreen.jsx', import.meta.url), 'utf8');
  assert.ok(todayScreen.includes('onDeleted={handleOrphanClosed}'));
}

// --- What's New ---------------------------------------------------------

{
  const whatsNew = readFileSync(new URL('../src/whatsNew.js', import.meta.url), 'utf8');
  const at43 = whatsNew.indexOf("id: '2026.12.43'");
  const at42 = whatsNew.indexOf("id: '2026.12.42'");
  assert.ok(at43 > -1 && at43 < at42, 'the delete release sits on top of 2026.12.42');
}

console.log('recovered-day-delete ok');
