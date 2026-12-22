import assert from 'node:assert';
import {
  cleanTemplateNotes, templateFieldsFromWaypoint, findTemplateMatch,
  findTodayMatch, hasExactTemplate, duplicateTemplateRows,
  isAnchorsOnly, nextFreeSequence,
} from '../src/utils/waypointTemplateSync.js';

// Day-only tags never reach the saved set
assert.equal(cleanTemplateNotes('Dog at door | Skipped (assistance)'), 'Dog at door');
assert.equal(cleanTemplateNotes('Estimated (Forgot: expected)'), null);
assert.equal(cleanTemplateNotes(''), null);

// No timing/status in saved fields
const f = templateFieldsFromWaypoint({ address: '1301 28th', sequence_number: 12, notes: 'x | Skipped (assistance)', status: 'completed', delivery_time: '2026-12-18T18:00:00Z' });
assert.deepEqual(Object.keys(f).sort(), ['name', 'notes', 'sequence_number']);
assert.equal(f.notes, 'x');

const templates = [
  { id: 'a', name: 'Leave Post Office', sequence_number: 0 },
  { id: 'b', name: '1301 28th', sequence_number: 12 },
  { id: 'c', name: 'Other', sequence_number: 20 },
  { id: 'd', name: 'Different', sequence_number: 20 },
];
assert.equal(findTemplateMatch(templates, { address: '1301 28th', sequence_number: 12 }).id, 'b');
assert.equal(findTemplateMatch(templates, { address: 'Renamed today', sequence_number: 12 }).id, 'b'); // lone seq
assert.equal(findTemplateMatch(templates, { address: 'Unknown', sequence_number: 20 }), null); // ambiguous, no guess
assert.equal(findTemplateMatch(templates, { address: 'New', sequence_number: 30 }), null);
assert.equal(hasExactTemplate(templates, { address: ' 1301 28TH ', sequence_number: 12 }), true);
assert.deepEqual(duplicateTemplateRows(templates).map((t) => t.id), ['d']);

const today = [{ id: 'w1', address: '1301 28th', sequence_number: 12, status: 'completed', delivery_time: 'x' }];
assert.equal(findTodayMatch(today, templates[1]).id, 'w1');
assert.equal(findTodayMatch(today, templates[0]), null);

assert.equal(isAnchorsOnly([]), true);
assert.equal(isAnchorsOnly([0, 1, 98, 99].map((n) => ({ sequence_number: n }))), true);
assert.equal(isAnchorsOnly([0, 1, 12, 99].map((n) => ({ sequence_number: n }))), false);
assert.equal(isAnchorsOnly(Array.from({ length: 20 }, (_, i) => ({ sequence_number: i }))), false);
assert.equal(nextFreeSequence([{ sequence_number: 0 }, { sequence_number: 1 }, { sequence_number: 2 }]), 3);

console.log('waypoint template sync: all tests pass');
