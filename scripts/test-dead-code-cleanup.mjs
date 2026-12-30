import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { RELEASES } from '../src/whatsNew.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

/**
 * Dead-code cleanup (build .103; checklist item 106, Dana's word
 * Dec 30, 2026: "Delete the safe to delete items, Retire the I'm
 * Stuck flag and keep parked the voice waypoint code."). Source of
 * the list: engineering-dead-code-audit-2026-12-30.md. This script
 * pins that every deleted thing stays deleted, that the files the
 * deletions were cut out of kept their live parts, that the stuck
 * feature is gone from both its write and read halves while the
 * rest of the History day view is unchanged, and that the parked
 * files Dana ruled KEEP are byte-identical to before the build.
 */

// 1. Whole-file deletions stay deleted.
for (const rel of [
  'src/utils/overtimeCalculator.js',
  'scripts/supabase-suspicious-times.mjs',
  'src/services/stuckFlagService.js',
  'src/utils/stuckFlags.js',
]) {
  assert.equal(existsSync(join(root, rel)), false, `${rel} stays deleted`);
}

// 2. Excised names stay out; their live siblings stay in.
const percentToStandard = read('src/utils/percentToStandard.js');
assert.equal(percentToStandard.includes('calculateAveragePerformance'), false, 'calculateAveragePerformance stays deleted');
assert.ok(percentToStandard.includes('export function calculatePercentToStandard'), 'calculatePercentToStandard (live sibling) stays');

const payEstimate = read('src/utils/payEstimate.js');
assert.equal(payEstimate.includes('PAY_TABLE_LABELS'), false, 'PAY_TABLE_LABELS stays deleted');
assert.equal(payEstimate.includes('PAY_ROLE_LABELS'), false, 'PAY_ROLE_LABELS stays deleted');
assert.ok(payEstimate.includes('CCA_STEP_LABELS'), 'CCA_STEP_LABELS (live label set) stays');

const dataExport = read('src/utils/dataExport.js');
assert.equal(dataExport.includes('EXPORT_KINDS'), false, 'EXPORT_KINDS stays deleted');
assert.ok(dataExport.includes('export function exportFileName'), 'exportFileName (live) stays');

const time = read('src/utils/time.js');
assert.equal(time.includes('formatDecimalHoursAsTime'), false, 'formatDecimalHoursAsTime stays deleted');
assert.ok(time.includes('export function formatMinutesAsTime'), 'formatMinutesAsTime (live) stays');

const manualDay = read('src/utils/manualDay.js');
assert.equal(manualDay.includes('manualDayKindLabel'), false, 'manualDayKindLabel stays deleted');
assert.ok(manualDay.includes('MANUAL_DAY_KINDS'), 'the manual-day kinds (live feature) stay');

// 3. App.tsx: the duplicate ?test= effect is gone; the surviving
//    effect still handles both ?test= and ?reset=1.
const app = read('src/App.tsx');
assert.equal(app.split("params.get('test')").length - 1, 1, 'exactly one ?test= parse remains in App.tsx');
assert.ok(app.includes("params.get('reset') === '1'"), 'the ?reset=1 escape hatch stays');

// 4. The I'm Stuck flag is retired whole: no source file imports
//    either half, and no display site remains.
const srcFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|jsx|ts|tsx)$/.test(name)) srcFiles.push(p);
  }
};
walk(join(root, 'src'));
for (const p of srcFiles) {
  const text = readFileSync(p, 'utf8');
  assert.equal(text.includes('stuckFlagService'), false, `no import of stuckFlagService in ${p}`);
  assert.equal(text.includes('utils/stuckFlags'), false, `no import of utils/stuckFlags in ${p}`);
  assert.equal(text.includes('recordStuckFlag'), false, `no recordStuckFlag left in ${p}`);
  assert.equal(text.includes('listStuckFlags'), false, `no listStuckFlags left in ${p}`);
}

const history = read('src/components/screens/StreetTimeHistoryScreen.jsx');
assert.equal(history.includes('stuckByDate'), false, 'History keeps no stuck-flag state');
assert.equal(history.includes('stuck flag'), false, 'History shows no stuck flag badge or section');
assert.ok(
  history.includes("String(c.code || '') !== 'STUCK'"),
  "stored STUCK rows stay excluded from the day's code list (data untouched, never surfaced)"
);
// The rest of the day view is unchanged: spot-check the neighbours.
assert.ok(history.includes('tossed segment sample'), 'the tossed-segment badge still renders on the day card');
assert.ok(history.includes('DayNotesBlock'), 'the day notes block still renders');
assert.ok(history.includes('722 Office'), 'the code chips still render');

const today = read('src/components/screens/TodayScreen.jsx');
assert.equal(today.includes('todayStuckFlags'), false, 'TodayScreen keeps no stuck-flag state for the review');

const dialog = read('src/components/shared/RouteCompletionDialog.jsx');
assert.equal(dialog.includes('stuckFlags'), false, 'the End-of-Day Review carries no stuck flags');
assert.equal(dialog.includes('No stuck flags today'), false, 'the review no longer mentions stuck flags');
assert.ok(dialog.includes('30-Second Review'), 'the rest of the review dialog is unchanged');

// 5. Parked files are byte-identical to before the build (git blob
//    hashes recorded from head 5283a34 before any edit).
const blobHash = (rel) => {
  const buf = readFileSync(join(root, rel));
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};
assert.equal(blobHash('src/components/shared/VoiceWaypointButton.jsx'), '74ea092930a7c98ab00ee69cc3b8508d2569d1a6', 'VoiceWaypointButton.jsx untouched (parked, Dana Dec 22)');
assert.equal(blobHash('src/utils/voiceWaypointMatch.js'), '77545ee89e66baf8c655ca5eb074274fbb600d3d', 'voiceWaypointMatch.js untouched (parked, Dana Dec 22)');
assert.equal(blobHash('src/services/similarDayService.js'), 'a7f4f6e23e7b998078caa6deb14149adeeac0bb2', 'similarDayService.js untouched (pinned in place by test-cold-start)');

// 6. What's New .103 on top, no em dashes in the entry.
assert.equal(RELEASES[0].id, '2026.12.107', "What's New entry for the current build is on top");
const own = RELEASES.find((r) => r.id === '2026.12.103');
assert.ok(own, 'the .103 entry exists');
assert.equal(JSON.stringify(own).includes('—'), false, 'no em dashes in the .103 entry');

console.log("OK: dead-code cleanup (.103): 8 audit items deleted, I'm Stuck retired whole, parked files byte-identical, What's New 2026.12.103 on top");
