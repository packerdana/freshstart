import assert from 'node:assert';
import { selectDecemberPool, decemberNumbersLine, cleanHistoryForModel, MIN_DECEMBER_DAYS } from '../src/services/perRouteModelService.js';
import { filterNotes, notesToTimelineText, notesToCsv, notesByDate, isEditedNote } from '../src/utils/dayNotes.js';

// ── December pool: same selector the model and fallback use ──
const day = (date, street = 400) => ({ date, streetTime: street, dps: 1000, parcels: 80, sprs: 20 });
const normal = ['2026-09-01','2026-09-02','2026-10-01','2026-10-02','2026-11-02','2026-11-03'].map((d) => day(d));
const dec = (n) => Array.from({ length: n }, (_, i) => day(`2026-12-${String(i + 1).padStart(2, '0')}`, 460));

// Before 4: normal days, December days held out.
let pool = selectDecemberPool(cleanHistoryForModel([...normal, ...dec(3)]), '2026-12-10');
assert.equal(pool.usingDecember, false);
assert.equal(pool.poolInfo.decemberDays, 3);
assert.equal(pool.daysUsed.length, normal.length);
assert.equal(decemberNumbersLine(pool.poolInfo, '2026-12-10', 'per-route-model'),
  'December numbers: street time is using normal days until you have 4 December days (3 of 4).');

// At 4, and beyond: ALL December days, nothing else.
for (const n of [4, 9]) {
  pool = selectDecemberPool(cleanHistoryForModel([...normal, ...dec(n)]), '2026-12-18');
  assert.equal(pool.usingDecember, true, `${n} December days`);
  assert.equal(pool.daysUsed.length, n);
  assert.ok(pool.daysUsed.every((d) => d.isDecember));
}
assert.equal(decemberNumbersLine(pool.poolInfo, '2026-12-18', 'per-route-model'),
  'December numbers: street time is using your December days only (9 days).');

// Excluded / broken December days do not count toward the threshold.
pool = selectDecemberPool(cleanHistoryForModel([
  ...normal, ...dec(3),
  { ...day('2026-12-05'), excludeFromAverages: true },
  day('2026-12-06', 30),
]), '2026-12-10');
assert.equal(pool.poolInfo.decemberDays, 3);
assert.equal(pool.usingDecember, false);

// December across years pools together; rest of year never sees December.
pool = selectDecemberPool(cleanHistoryForModel([...normal, ...dec(2), day('2025-12-15', 450), day('2025-12-16', 450)]), '2026-12-10');
assert.equal(pool.poolInfo.decemberDays, 4);
assert.equal(pool.usingDecember, true);
pool = selectDecemberPool(cleanHistoryForModel([...normal, ...dec(9)]), '2027-01-05');
assert.equal(pool.usingDecember, false);
assert.ok(pool.daysUsed.every((d) => !d.isDecember));
assert.equal(decemberNumbersLine(pool.poolInfo, '2027-01-05', 'per-route-model'), null, 'nothing outside December');

// Thin route on evaluation/manual: never claim history is being used.
assert.match(decemberNumbersLine({ decemberDays: 2, minDecemberDays: 4, usingDecember: false }, '2026-12-10', 'evaluation'),
  /not using history yet/);
assert.equal(MIN_DECEMBER_DAYS, 4);

// Raw (fallback-shaped) days work too — no isDecember flag needed.
pool = selectDecemberPool([...normal, ...dec(4)], '2026-12-10');
assert.equal(pool.usingDecember, true);

// ── Private notes ──
const notes = [
  { id: '2', date: '2026-12-10', tag: 'customer', who: '123 Main', body: 'Yelled about a parcel.', witnesses: null, route_label: 'C025', created_at: '2026-12-10T20:00:00Z', updated_at: '2026-12-10T20:00:00Z' },
  { id: '1', date: '2026-12-02', tag: 'supervisor', who: 'John', body: '7:42 AM at my case. He said, "You are too slow."', witnesses: 'Becky', route_label: 'C025', created_at: '2026-12-02T14:00:00Z', updated_at: '2026-12-03T14:00:00Z' },
  { id: '3', date: '2026-12-10', tag: 'supervisor', who: 'John', body: 'Second talk same day.', witnesses: null, route_label: 'C025', created_at: '2026-12-10T15:00:00Z', updated_at: '2026-12-10T15:00:00Z' },
];
assert.equal(notesByDate(notes).get('2026-12-10').length, 2, 'many notes per day');
assert.deepEqual(filterNotes(notes, { tag: 'supervisor' }).map((n) => n.id), ['1', '3']);
assert.deepEqual(filterNotes(notes, { query: 'becky' }).map((n) => n.id), ['1']);
assert.deepEqual(filterNotes(notes, { from: '2026-12-05' }).map((n) => n.id), ['3', '2']);
assert.equal(isEditedNote(notes[1]), true);
assert.equal(isEditedNote(notes[0]), false);

const txt = notesToTimelineText(notes);
assert.ok(txt.indexOf('too slow') < txt.indexOf('Second talk'), 'timeline in order');
assert.match(txt, /\[Supervisor\] John {2}\(Route C025\)/);
assert.match(txt, /Witnesses: Becky/);
assert.match(txt, /Edited:/, 'edits are shown, not hidden');
const csv = notesToCsv(notes);
assert.match(csv, /"date","written_at"/);
assert.match(csv, /""You are too slow\.""/, 'csv quoting');

console.log('OK: December pool/line and private day notes logic');
