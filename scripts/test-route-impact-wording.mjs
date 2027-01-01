#!/usr/bin/env node
// Pins for the "What moves your street time" wording (Dana, Dec 30, 2026,
// checklist item 99, build .97). Team review Candidate A (memo
// team-review-street-time-drivers-wording-2026-12-30.md), with Dana's one
// modification: "average day" everywhere the candidate said "typical day".
//
// The card's math never moved: same fit, same weights, same gates, same
// minutes. Only the words changed, so this pin replays Dana's own card
// (route 25, from his Dec 30 screenshot) on an engineered history whose
// fitted weights land on his numbers, and checks the rendered lines word
// for word, then checks by source read that the card (on the
// per-route Stats panel since Build 2 of item 102, 2026.12.101)
// carries the
// comparison sentence, the swing sentence, the "Your average day" tiles
// heading, and the footer with its em dash split into two sentences.
//
// The engineered history: 78 clean days (13 Mon-Sat weeks from Mon
// Feb 2, 2026), street time an exact linear truth. The fit blends its
// OLS slopes toward the pooled weights with w = 78/(78+30), so the
// truth coefficients below are pre-solved through that blend to land
// the BLENDED weights mid-bucket on Dana's figures: dpsPer100 3.20
// (500 extra = 16), piecesPerPiece 0.48 (50 extra = 24), boxholder 19,
// Monday 6, Saturday -4. Four days are stamped day-after-holiday with
// a -16 truth, which blends to about 0, under the 5-minute gate, so
// no day-after-holiday line prints, exactly as on Dana's card.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { getRouteImpactSummary } from '../src/services/perRouteModelService.js';
import { formatMinutesAsTime } from '../src/utils/time.js';
import { RELEASES } from '../src/whatsNew.js';

function ymd(dt) {
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

const A = 0.0345785; // per DPS piece
const B = 0.599231; // per combined piece (parcels + SPRs)
const BOX = 14.1923;
const MON = -1.26923;
const SAT = -4.76923;
const DAH = -16;

const dpsOff = [-450, -300, -150, 0, 150, 300, 450, -350, -50, 50, 350, -250, 250];
const parOff = [-30, -20, -10, 0, 10, 20, 30, -25, -5, 5, 25, -15, 15];
const sprOff = [25, -30, 10, -15, 0, 15, -25, 5, -5, 20, -10, -20, 30];
const DAH_IDX = new Set([20, 43, 57, 70]);

function danaCardDays() {
  const raw = [];
  let d = new Date(2026, 1, 2); // Mon Feb 2, 2026
  let i = 0;
  while (raw.length < 78) {
    if (d.getDay() !== 0) {
      const wd = d.getDay();
      let dayType = wd === 1 ? 'monday' : wd === 6 ? 'saturday' : 'normal';
      if (DAH_IDX.has(i)) dayType = 'day-after-holiday';
      raw.push({
        date: ymd(d),
        dayType,
        dps: 1193 + dpsOff[i % 13],
        parcels: 54 + parOff[i % 13],
        sprs: 56 + sprOff[i % 13],
        box: i % 3 === 0,
      });
      i++;
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  const share = (f) => raw.filter(f).length / raw.length;
  const base = 477 - (A * 1193 + B * 110 + BOX * share((r) => r.box)
    + MON * share((r) => r.dayType === 'monday')
    + SAT * share((r) => r.dayType === 'saturday')
    + DAH * share((r) => r.dayType === 'day-after-holiday'));
  return raw.map((r) => ({
    date: r.date,
    dayType: r.dayType,
    dps: r.dps,
    parcels: r.parcels,
    sprs: r.sprs,
    streetTime: base + A * r.dps + B * (r.parcels + r.sprs) + (r.box ? BOX : 0)
      + (r.dayType === 'monday' ? MON : 0)
      + (r.dayType === 'saturday' ? SAT : 0)
      + (r.dayType === 'day-after-holiday' ? DAH : 0),
    hasBoxholder: r.box,
    dayFlags: [],
  }));
}

// ── Dana's card, replayed: figures identical, words new ─────────────
{
  const s = getRouteImpactSummary(danaCardDays(), []);
  assert.equal(s.insufficient, false);
  assert.equal(s.cleanDays, 78, 'the card still reads From 78 days');

  // The figures did not move: the blended weights are the ones the old
  // wording printed from, and the averages are Dana's.
  assert.ok(Math.abs(s.weights.dpsPer100 - 3.2) < 0.01, `dpsPer100 ${s.weights.dpsPer100}`);
  assert.ok(Math.abs(s.weights.piecesPerPiece - 0.48) < 0.01, `piecesPerPiece ${s.weights.piecesPerPiece}`);
  assert.ok(Math.abs(s.weights.boxholderMin - 19) < 0.01, `boxholderMin ${s.weights.boxholderMin}`);
  assert.ok(Math.abs(s.weights.mondayMin - 6) < 0.01, `mondayMin ${s.weights.mondayMin}`);
  assert.ok(Math.abs(s.weights.saturdayMin - -4) < 0.01, `saturdayMin ${s.weights.saturdayMin}`);
  assert.deepEqual(s.averages, { dps: 1193, parcels: 54, sprs: 56, streetTime: 477 });
  assert.equal(formatMinutesAsTime(s.averages.streetTime), '7:57');

  // The headline driver is still Parcels & SPRs.
  assert.equal(s.biggestDriver.key, 'pieces');
  assert.equal(s.biggestDriver.label, 'Parcels & SPRs');

  // The lines, word for word as Candidate A renders them on Dana's
  // numbers (with "average" standing where the candidate's lines tie
  // back to the average day). No plus signs, no symbols, no em dashes,
  // no "typical" anywhere.
  assert.deepEqual(
    s.lines.map((l) => l.text),
    [
      'DPS: 500 extra pieces, about 16 min longer on the street',
      'Parcels & SPRs: 50 extra pieces counted together, about 24 min longer',
      'Boxholder day: adds about 19 min that day',
      'Mondays: about 6 min longer than a normal day',
      'Saturdays: about 4 min shorter than a normal day',
    ],
  );
  for (const l of s.lines) {
    assert.ok(!/[+−≈—]/.test(l.text), `no symbol shorthand left in: ${l.text}`);
    assert.ok(!/typical/i.test(l.text), `no "typical" left in: ${l.text}`);
    assert.ok(!/Heavy/.test(l.text), `no undefined "Heavy" left in: ${l.text}`);
  }
  console.log('OK: Dana\'s card replays with identical figures in the new wording');
}

// ── The card around the lines, by source read ───────────────────────
{
  const stats = readFileSync('src/components/screens/RouteStatsScreen.jsx', 'utf8');
  const svc = readFileSync('src/services/perRouteModelService.js', 'utf8');

  // The headline gains its swing sentence (verb and pronoun follow the
  // driver: DPS moves/Its, the plural labels move/Their).
  assert.ok(stats.includes('street time the most.'), 'headline first sentence stands');
  assert.ok(stats.includes("routeImpact.biggestDriver.key === 'dps' ? 'moves' : 'move'"), 'headline verb follows the driver');
  assert.ok(stats.includes("routeImpact.biggestDriver.key === 'dps' ? 'Its' : 'Their'"), 'headline pronoun follows the driver');
  assert.ok(stats.includes('count swings the most from'), 'headline swing sentence present');

  // The comparison sentence, with Dana's word.
  assert.ok(
    stats.includes('Everything below compares with your average day, shown at the bottom of this card.'),
    'comparison sentence names the average day',
  );
  assert.ok(!stats.includes('your typical day'), 'no "typical day" left on the card');

  // The tiles are headed Your average day and labelled Average.
  assert.ok(stats.includes('>Your average day</p>'), 'tiles heading reads Your average day');
  for (const label of ['Average DPS', 'Average parcels', 'Average SPRs', 'Average street']) {
    assert.ok(stats.includes(`>${label}</p>`), `tile label ${label}`);
  }
  for (const old of ['Typical DPS', 'Typical parcels', 'Typical SPRs', 'Typical street']) {
    assert.ok(!stats.includes(old), `old tile label gone: ${old}`);
  }

  // The footer's em dash is split into two sentences.
  assert.ok(
    stats.includes("Letters and flats don't move street time on any route with enough data. They're office time."),
    'footer reads as two sentences',
  );
  assert.ok(!stats.includes("enough data — they're office time"), 'footer em dash gone');

  // The old line shapes are gone from the service.
  assert.ok(!svc.includes('Heavy DPS'), 'Heavy DPS line gone');
  assert.ok(!svc.includes('≈'), 'the about symbol is gone');
  assert.ok(!svc.includes('vs a normal day'), 'vs a normal day gone');
  assert.ok(svc.includes('500 extra pieces'), 'rate line says extra pieces');
  assert.ok(svc.includes('counted together'), 'pieces line says counted together');
  console.log('OK: card copy by source read (headline, comparison, tiles, footer)');
}

// ── What's New on top ───────────────────────────────────────────────
{
  assert.equal(RELEASES[0].id, '2026.12.121', "What's New entry for the current build is on top");
  console.log('OK: What\'s New 2026.12.102 on top');
}
