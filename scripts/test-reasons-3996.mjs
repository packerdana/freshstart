import assert from 'node:assert/strict';

import { buildReasons3996, historyNormal } from '../src/utils/reasons3996.js';

/**
 * 3996 helper upgrade (board meeting follow-up, Dec 23, 2026, Dana):
 * the helper's reasons now use the 40-reason list's form language
 * (numbers next to the route's own normal) and the logged fields the
 * first version never read: curtailed letters/flats, cased boxholder
 * and its size, day flags by name, assistance minutes, and the day's
 * weather context. These tests lock the wording contract.
 *
 * Dec 23, 2026: the Daily Log (Quick) card was removed from Today
 * (no tester ever used it), and the helper no longer reads
 * todayInputs.dailyLog. A populated dailyLog must be ignored, not
 * crash and not produce reasons; that is pinned below.
 */

// --- historyNormal ---------------------------------------------------
assert.equal(historyNormal([{ dps: 100 }, { dps: 200 }], (d) => d.dps), null);
assert.equal(
  historyNormal([{ dps: 100 }, { dps: 200 }, { dps: 300 }, { dps: 400 }, { dps: 500 }], (d) => d.dps),
  300,
);

// --- Full heavy day: numbered reasons, cap of 8 -----------------------
const history = Array.from({ length: 12 }, () => ({
  dps: 1500, parcels: 60, sprs: 30, flats: 5, letters: 4, safetyTalk: 0,
}));
const full = buildReasons3996({
  todayInputs: {
    dps: 2400, parcels: 120, sprs: 95, flats: 5, letters: 4,
    curtailedLetters: 1.5, curtailedFlats: 0.5,
    hasBoxholder: true, casedBoxholder: true, casedBoxholderType: 'flats',
    safetyTalk: 12, dayFlags: ['f1'],
  },
  prediction: { overtime: 30 },
  history,
  baseParcels: 80,
  dayFlagDefs: [{ id: 'f1', name: 'ADVO day' }],
  assistanceToday: { auxiliaryAssistance: true, assistanceMinutes: 45 },
  weatherToday: { snowfallIn: 2, precipIn: 0.3, tempMaxF: 28, tempMinF: 15, windMaxMph: 20 },
});
assert.equal(full.length, 8);
assert.equal(full[0], 'Overtime needed to complete route safely and accurately.');
assert.ok(full.includes('Parcels 120 (route base 80), SPRs 95.'));
assert.ok(full.includes('Heavy DPS: 2,400 pieces (normal about 1,500).'));
assert.ok(full.includes('SPR volume heavy: 95 SPRs (normal about 30).'));
assert.ok(full.includes('Flats 5 ft, letters 4 ft, both above route normal.'));
assert.ok(full.includes('Full coverage today: cased boxholder (flat size), all stops on route.'));
assert.ok(full.includes('Working curtailed mail: 1.5 ft letters, 0.5 ft flats.'));
for (const r of full) {
  assert.ok(!r.includes('—'), `em dash in reason: ${r}`);
  assert.ok(!r.includes(' -- '), `double hyphen in reason: ${r}`);
}

// --- Quiet day: only the newly wired fields speak ---------------------
const quiet = buildReasons3996({
  todayInputs: {
    dps: 0, parcels: 0, sprs: 0, flats: 0, letters: 0,
    curtailedFlats: 2,
    hasBoxholder: true, casedBoxholder: false,
    dayFlags: ['f1', 'unknown-id'],
  },
  prediction: null,
  history: [],
  baseParcels: null,
  dayFlagDefs: [{ id: 'f1', name: 'Newspaper day' }],
  assistanceToday: { auxiliaryAssistance: true, assistanceMinutes: 0 },
  weatherToday: { tempMaxF: 40, snowfallIn: 0, precipIn: 0 },
  weatherYesterday: { snowfallIn: 1.25 },
});
assert.deepEqual(quiet, [
  'Third bundle today: boxholder worked door to door, all stops on route.',
  'Working curtailed mail: 2 ft flats.',
  'Extra load today: Newspaper day.',
  'Assistance received on the route today.',
  'Snow and ice, about 1.25 in of snow, untreated walking surfaces, slowed delivery all day.',
]);

// --- Cased boxholder, letter size -------------------------------------
const casedLetters = buildReasons3996({
  todayInputs: { hasBoxholder: true, casedBoxholder: true, casedBoxholderType: 'letters' },
  prediction: null, history: [], baseParcels: null,
});
assert.deepEqual(casedLetters, [
  'Full coverage today: cased boxholder (letter size), all stops on route.',
]);

// --- Weather: heat and freezing rain ----------------------------------
const heat = buildReasons3996({
  todayInputs: { },
  prediction: null, history: [], baseParcels: null,
  weatherToday: { tempMaxF: 99, snowfallIn: 0, precipIn: 0 },
});
assert.deepEqual(heat, [
  'Extreme heat, high about 99 degrees, working under heat safety rules.',
]);

const ice = buildReasons3996({
  todayInputs: { },
  prediction: null, history: [], baseParcels: null,
  weatherToday: { tempMaxF: 32, precipIn: 0.4, snowfallIn: 0 },
});
assert.deepEqual(ice, [
  'Ice and freezing rain, untreated walking surfaces, slowed delivery all day.',
]);

// --- Assistance minutes and safety talk wording ------------------------
const assist = buildReasons3996({
  todayInputs: { },
  prediction: null, history: [], baseParcels: null,
  assistanceToday: { auxiliaryAssistance: true, assistanceMinutes: 45 },
});
assert.deepEqual(assist, [
  'Assistance received: 45 minutes of the route covered by another carrier.',
]);

const talk = buildReasons3996({
  todayInputs: { safetyTalk: 15 },
  prediction: null, history: [], baseParcels: null,
});
assert.deepEqual(talk, ['Stand-up talk / safety talk: 15 minutes.']);

// --- Nothing logged: the fallback pair, unchanged ----------------------
const empty = buildReasons3996({
  todayInputs: { },
  prediction: null, history: [], baseParcels: null,
});
assert.deepEqual(empty, [
  'Workload conditions require additional time to complete the route safely and accurately.',
  'Unanticipated conditions encountered during the workday.',
]);

// --- Daily Log values are ignored now (card removed Dec 23, 2026) -----
// A todayInputs still carrying a populated dailyLog (an old saved day,
// a restored state) must produce no Daily Log reasons and no crash:
// the helper degrades to the same fallback pair as an empty day.
const staleLog = buildReasons3996({
  todayInputs: {
    dailyLog: {
      lateMail: true, lateParcels: true, waitingOnParcelsMinutes: 25,
      accountablesMinutes: 15, casingInterruptionsMinutes: 10,
      otherDelayMinutes: 30, notes: 'Truck broke down',
    },
  },
  prediction: null, history: [], baseParcels: null,
});
assert.deepEqual(staleLog, [
  'Workload conditions require additional time to complete the route safely and accurately.',
  'Unanticipated conditions encountered during the workday.',
]);

console.log('reasons-3996 ok');
