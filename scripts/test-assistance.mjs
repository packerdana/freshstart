import assert from 'node:assert';
import { ASSISTANCE_FACTOR, helpAdjustedStreetMinutes, withHelpAdjustedStreet } from '../src/utils/assistance.js';
import { cleanHistoryForModel } from '../src/services/perRouteModelService.js';
import { calculateRouteAverages } from '../src/services/routeAveragesService.js';

// Fixed pooled factor, not per-route fitted (Dana, Dec 17 2026).
assert.equal(ASSISTANCE_FACTOR, 1.15);

// Route whose normal day is ~440 street minutes.
const normal = Array.from({ length: 12 }, (_, i) => ({
  date: `2026-11-${String(i + 2).padStart(2, '0')}`,
  streetTime: 430 + (i % 3) * 10, dps: 1200, parcels: 60, sprs: 40,
}));
const days = [
  ...normal,
  { date: '2026-12-10', streetTime: 300, auxiliaryAssistance: true, assistanceMinutes: 200, dps: 1600, parcels: 110, sprs: 70 }, // heavy help day
  { date: '2026-12-11', streetTime: 280, auxiliaryAssistance: true, assistanceMinutes: 0 },   // checked, blank
  { date: '2026-12-12', streetTime: 280, auxiliaryAssistance: true },                          // checked, missing
  { date: '2026-04-30', streetTime: 500, auxiliaryAssistance: true, assistanceMinutes: 300 }, // full day + 5h help: typo hole
  { date: '2026-12-13', streetTime: 90, auxiliaryAssistance: true, assistanceMinutes: 60 },   // adjusted still far under route
  { date: '2026-12-14', streetTime: 460, excludeFromAverages: true },
  { date: '2026-12-15', streetTime: 460, exclude_from_averages: true, auxiliary_assistance: true, assistance_minutes: 60 },
  { date: '2026-12-16', streetTime: 40 },                                                       // broken row
  { date: '2026-12-17', street_time: 320, assistance_minutes: 100, street_time_normalized: 999 }, // snake_case, minutes w/o flag
];
const adj = helpAdjustedStreetMinutes(days);
const at = (d) => adj[days.findIndex((x) => x.date === d)];

assert.equal(at('2026-12-10'), 300 + 1.15 * 200);       // 530, heavy day back in
assert.equal(at('2026-12-11'), null);                    // blank minutes hole closed
assert.equal(at('2026-12-12'), null);
assert.equal(at('2026-04-30'), null);                    // 845: over ceiling and 1.75x median
assert.equal(at('2026-12-13'), null);                    // 159: under 0.55x median
assert.equal(at('2026-12-14'), null);                    // excluded stays out
assert.equal(at('2026-12-15'), null);                    // excluded even with help
assert.equal(at('2026-12-16'), null);
assert.equal(at('2026-12-17'), 320 + 115);               // raw base, never normalized 999 + help
assert.equal(adj[0], 430);                               // normal day untouched

// A genuine brutal day (~1.4x median) survives the gate.
const brutal = helpAdjustedStreetMinutes([...normal,
  { date: '2026-12-18', streetTime: 380, auxiliaryAssistance: true, assistanceMinutes: 200 }]);
assert.equal(brutal.at(-1), 610);

// Thin route (no reference median): absolute bounds only, help still counts.
const thin = helpAdjustedStreetMinutes([
  { date: '2026-12-01', streetTime: 400 },
  { date: '2026-12-02', streetTime: 300, auxiliaryAssistance: true, assistanceMinutes: 100 },
  { date: '2026-12-03', streetTime: 600, auxiliaryAssistance: true, assistanceMinutes: 400 },
]);
assert.deepEqual(thin, [400, 415, null]);

// Waypoint segments: help days out entirely.
const seg = helpAdjustedStreetMinutes(days, { includeAssistance: false });
assert.equal(seg[days.findIndex((x) => x.date === '2026-12-10')], null);
assert.equal(cleanHistoryForModel(days, { includeAssistance: false })
  .some((d) => d.date === '2026-12-10'), false);

// Model pool includes the adjusted help day, labeled, December pool too.
const clean = cleanHistoryForModel(days);
const help = clean.find((d) => d.date === '2026-12-10');
assert.equal(help.streetTime, 530); assert.equal(help.helpAdjusted, true);
assert.equal(help.isDecember, true);
assert.equal(clean.some((d) => ['2026-12-11', '2026-04-30', '2026-12-14'].includes(d.date)), false);

// Fallback copies: adjusted, flags cleared so downstream filters keep
// them, stored day untouched, idempotent.
const copies = withHelpAdjustedStreet(days);
const c = copies.find((d) => d.date === '2026-12-10');
assert.equal(c.streetTime, 530); assert.equal(c.auxiliaryAssistance, false);
assert.equal(c._helpAdjusted, true);
assert.equal(days[12].assistanceMinutes, 200);
assert.equal(withHelpAdjustedStreet(copies).find((d) => d.date === '2026-12-10').streetTime, 530);

// Route averages use the same cleaning: the help day lifts, blank and
// excluded days do not drag.
const avgs = calculateRouteAverages(days);
assert.ok(Object.values(avgs).every((v) => v > 380), JSON.stringify(avgs));

console.log('assistance ok');
