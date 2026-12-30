#!/usr/bin/env node
// Unit tests for day flags (Dana, Dec 22, 2026): carrier-named day
// markers whose street cost the per-route model learns like the
// boxholder — flagged vs unflagged days, everything else in the fit.
//
// Covered, per the build order:
//  - Threshold: no cost quoted or applied before 5 flagged days;
//    at exactly 5 the flag is learned.
//  - Averaging: the fitted cost is the flagged days' average leftover.
//  - Weekday independence: the learned cost folds into any weekday's
//    number by the same amount (the newspaper can land Mon or Thu).
//  - ADVO over boxholder: an ADVO flag checked on boxholder days learns
//    only the leftover above the boxholder's own cost — no double count.
//  - Pure helpers: name/weekday normalization and the 4-flag cap.

import assert from 'node:assert/strict';

import {
  calculatePerRouteModelPrediction,
  cleanHistoryForModel,
  fitRouteModel,
  getRouteImpactSummary,
  MIN_FLAG_DAYS,
} from '../src/services/perRouteModelService.js';
import {
  MAX_DAY_FLAGS_PER_ROUTE,
  activeDayFlags,
  applyFlagToggle,
  canAddDayFlag,
  countDaysWithFlag,
  flagIsBoxholderKind,
  isUsuallyOn,
  normalizeDayFlag,
  normalizeDayFlags,
  stripFlagFromHistoryRow,
  weekdayOfDateStr,
} from '../src/utils/dayFlags.js';
import { RELEASES } from '../src/whatsNew.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getDayType } from '../src/utils/holidays.js';

function ymd(dt) {
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

const FLAG_ADVO = 'flag-advo';
const FLAG_NEWS = 'flag-news';
const FLAG_RARE = 'flag-rare';
const DEFS = [
  { id: FLAG_ADVO, name: 'ADVO' },
  { id: FLAG_NEWS, name: 'Newspaper' },
];

// Synthetic route, Feb–Apr 2026, Sundays skipped. Truth:
//   street = 400 + 30 on a boxholder day + 25 on an ADVO day (ADVO
//   days are a SUBSET of boxholder days — the leftover question)
//   + 18 on a Newspaper day (any weekday, boxholder or not).
// Mail volume is constant, so volume terms drop out of the fit and the
// dummy coefficients are the whole story.
function makeDays({ count = 48, noiseAmp = 0 } = {}) {
  const days = [];
  let d = new Date(2026, 1, 2); // Mon Feb 2, 2026
  let i = 0;
  while (days.length < count) {
    if (d.getDay() !== 0) {
      const box = i % 2 === 0;
      const advo = box && i % 4 === 0;
      const news = i % 5 === 3;
      const noise = noiseAmp ? [0, 3, -2, 5, -5, 1, -1][i % 7] : 0;
      days.push({
        date: ymd(d),
        dps: 1000,
        parcels: 50,
        sprs: 20,
        streetTime: 400 + (box ? 30 : 0) + (advo ? 25 : 0) + (news ? 18 : 0) + noise,
        hasBoxholder: box,
        dayFlags: [...(advo ? [FLAG_ADVO] : []), ...(news ? [FLAG_NEWS] : [])],
      });
      i++;
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return days;
}

// ── cleanHistory carries the marks ────────────────────────────────────
{
  const clean = cleanHistoryForModel(makeDays({ count: 20 }));
  assert.equal(clean.length, 20);
  assert.ok(clean.some((d) => d.dayFlags.includes(FLAG_ADVO)), 'flag marks survive cleaning');
  const bare = cleanHistoryForModel([{ date: '2026-03-02', streetTime: 400 }]);
  assert.deepEqual(bare[0].dayFlags, [], 'a day with no marks cleans to an empty list');
}

// ── ADVO leftover + averaging (exact fit, no noise) ───────────────────
{
  const clean = cleanHistoryForModel(makeDays());
  const fit = fitRouteModel(clean, DEFS);
  const advo = fit.flags.find((f) => f.id === FLAG_ADVO);
  const news = fit.flags.find((f) => f.id === FLAG_NEWS);
  assert.equal(advo.learned, true, 'ADVO learned');
  assert.equal(news.learned, true, 'Newspaper learned');
  assert.ok(Math.abs(advo.minutes - 25) < 1,
    `ADVO learns only the leftover above boxholder: got ${advo.minutes}, want ~25`);
  assert.ok(Math.abs(news.minutes - 18) < 1,
    `Newspaper cost recovered: got ${news.minutes}, want ~18`);
  assert.ok(Math.abs(fit.weights.boxholderMin - 30) < 2,
    `boxholder keeps its own cost (shrunk toward pooled): got ${fit.weights.boxholderMin}, want ~30`);
}

// ── Averaging under noise ─────────────────────────────────────────────
{
  const clean = cleanHistoryForModel(makeDays({ noiseAmp: 1 }));
  const fit = fitRouteModel(clean, DEFS);
  const advo = fit.flags.find((f) => f.id === FLAG_ADVO);
  assert.ok(Math.abs(advo.minutes - 25) <= 4,
    `noisy ADVO average lands near truth: got ${advo.minutes}, want ~25`);
}

// Plain history for the threshold tests: street = 400 + 30 boxholder,
// nothing else, so a rare flag's +40 has nowhere to hide. Rare days are
// picked on NORMAL weekdays (not Mondays/Saturdays/holiday-adjacent),
// spaced out — clustering them on one day type would let that day
// type's dummy absorb part of the cost, which is the model working as
// designed, not a flag bug.
function makePlainDays(rareCount) {
  const days = makeDays({ count: 30 }).map((d) => ({
    ...d,
    streetTime: 400 + (d.hasBoxholder ? 30 : 0),
    dayFlags: [],
  }));
  let picked = 0;
  for (let i = 0; i < days.length && picked < rareCount; i++) {
    if (days[i].hasBoxholder) continue;
    if (getDayType(days[i].date) !== 'normal') continue;
    if (picked > 0 && i - makePlainDays._last < 3) continue;
    days[i] = { ...days[i], streetTime: days[i].streetTime + 40, dayFlags: [FLAG_RARE] };
    makePlainDays._last = i;
    picked++;
  }
  assert.equal(picked, rareCount, 'test setup picked its rare days');
  return days;
}

// ── Threshold: 4 flagged days is still learning, and changes nothing ──
{
  const days = makePlainDays(4);
  const defs = [{ id: FLAG_RARE, name: 'Rare extra' }];
  const fit = fitRouteModel(cleanHistoryForModel(days), defs);
  const rare = fit.flags.find((f) => f.id === FLAG_RARE);
  assert.equal(rare.days, 4);
  assert.equal(rare.learned, false, 'no cost before 5 flagged days');
  assert.equal(rare.minutes, null, 'no number is invented while learning');

  const mail = { dps: 1000, parcels: 50, sprs: 20, hasBoxholder: false, flagDefs: defs };
  const withFlag = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_RARE] }, days, '2026-03-03');
  const without = calculatePerRouteModelPrediction({ ...mail, dayFlags: [] }, days, '2026-03-03');
  assert.equal(withFlag.streetTime, without.streetTime,
    'checking a still-learning flag does not move the morning number');
  const info = withFlag.flagInfo.find((f) => f.id === FLAG_RARE);
  assert.equal(info.learned, false);
  assert.equal(info.days, 4, 'still-learning count is reported honestly');
  assert.equal(info.minDays, MIN_FLAG_DAYS);
  assert.equal(info.costMinutes, null);
  assert.ok(!withFlag.modelBreakdown.some((l) => l.key === `flag:${FLAG_RARE}`),
    'no breakdown line for a flag with no learned cost');
}

// ── Threshold boundary: exactly 5 flagged days is learned ─────────────
{
  const days = makePlainDays(5);
  const fit = fitRouteModel(cleanHistoryForModel(days), [{ id: FLAG_RARE, name: 'Rare extra' }]);
  const rare = fit.flags.find((f) => f.id === FLAG_RARE);
  assert.equal(rare.days, 5);
  assert.equal(rare.learned, true, 'learned at exactly 5 flagged days');
  assert.ok(Math.abs(rare.minutes - 40) < 2, `boundary cost recovered: got ${rare.minutes}, want ~40`);
}

// ── Weekday independence + fold-in ────────────────────────────────────
{
  const days = makeDays();
  const mail = { dps: 1000, parcels: 50, sprs: 20, hasBoxholder: true, flagDefs: DEFS };
  const diffOn = (date) => {
    const on = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_ADVO] }, days, date);
    const off = calculatePerRouteModelPrediction({ ...mail, dayFlags: [] }, days, date);
    return on.streetTime - off.streetTime;
  };
  const tue = diffOn('2026-03-03');
  const thu = diffOn('2026-03-05');
  assert.equal(tue, thu, `same fold-in on different weekdays (Tue ${tue}, Thu ${thu})`);
  assert.ok(Math.abs(tue - 25) <= 1, `fold-in equals the learned cost: got ${tue}, want ~25`);

  const pred = calculatePerRouteModelPrediction({ ...mail, dayFlags: [FLAG_ADVO] }, days, '2026-03-03');
  const info = pred.flagInfo.find((f) => f.id === FLAG_ADVO);
  assert.equal(info.learned, true);
  assert.equal(info.costMinutes, 25);
  assert.equal(info.checkedToday, true);
  assert.ok(pred.modelBreakdown.some((l) => l.key === `flag:${FLAG_ADVO}`),
    'learned flag appears in the morning breakdown');
}

// ── Stats rows ────────────────────────────────────────────────────────
{
  const summary = getRouteImpactSummary(makeDays(), DEFS);
  assert.equal(summary.insufficient, false);
  const advoLine = summary.lines.find((l) => l.key === `flag:${FLAG_ADVO}`);
  assert.ok(advoLine, 'Stats has an ADVO row');
  assert.match(advoLine.text, /ADVO days: adds about 25 min that day \(from \d+ days logged\)/);

  const learningDays = makeDays({ count: 30 }).map((d) => ({ ...d, dayFlags: [] }));
  [2, 10].forEach((idx) => {
    learningDays[idx] = { ...learningDays[idx], dayFlags: [FLAG_RARE] };
  });
  const learning = getRouteImpactSummary(learningDays, [{ id: FLAG_RARE, name: 'Rare extra' }]);
  const line = learning.lines.find((l) => l.key === `flag:${FLAG_RARE}`);
  assert.match(line.text, /still learning \(2 of 5 days logged\)/);
}

// ── Pure helpers: normalization, cap, weekday hint ────────────────────
{
  const f = normalizeDayFlag({ id: 'x', name: '  Newspaper  ', usual_weekday: 4 });
  assert.equal(f.name, 'Newspaper', 'name trimmed');
  assert.equal(f.usualWeekday, 4, 'snake_case weekday read');
  assert.equal(normalizeDayFlag({ id: 'x', name: 'A', usualWeekday: 9 }).usualWeekday, null,
    'out-of-range weekday dropped, never guessed');
  assert.equal(normalizeDayFlag({ id: 'x', name: '   ' }), null, 'blank name is not a flag');
  assert.equal(normalizeDayFlag({ name: 'No id' }), null, 'a flag needs its id — history follows it');
  assert.equal(normalizeDayFlag({ id: 'x', name: 'N'.repeat(40) }).name.length, 25, 'name capped at one row');

  const four = normalizeDayFlags([1, 2, 3, 4].map((n) => ({ id: `f${n}`, name: `Flag ${n}`, created_at: `2026-01-0${n}` })));
  assert.equal(activeDayFlags(four).length, 4);
  assert.equal(canAddDayFlag(four), false, 'cap is 4 active flags per route');
  const oneArchived = four.map((fl, i) => (i === 0 ? { ...fl, archived: true } : fl));
  assert.equal(canAddDayFlag(oneArchived), true, 'an archived flag frees its slot');
  assert.equal(MAX_DAY_FLAGS_PER_ROUTE, 4);

  assert.equal(weekdayOfDateStr('2026-03-05'), 4, 'Mar 5, 2026 is a Thursday');
  assert.equal(isUsuallyOn({ usualWeekday: 4 }, '2026-03-05'), true, 'hint fires on the usual weekday');
  assert.equal(isUsuallyOn({ usualWeekday: 4 }, '2026-03-03'), false, 'hint stays off other days');
  assert.equal(isUsuallyOn({ usualWeekday: null }, '2026-03-05'), false, 'no usual day, no hint');
}

// ── Boxholder kind, auto-check, true delete (Dec 27, 2026, .55) ─────
{
  // The answer is tri-state and survives both naming shapes.
  assert.equal(normalizeDayFlag({ id: 'x', name: 'ADVO', is_boxholder: true }).isBoxholder, true);
  assert.equal(normalizeDayFlag({ id: 'x', name: 'ADVO', isBoxholder: false }).isBoxholder, false);
  assert.equal(normalizeDayFlag({ id: 'x', name: 'ADVO' }).isBoxholder, null,
    'a flag that never answered reads null, not false');
  assert.equal(normalizeDayFlag({ id: 'x', name: 'ADVO', is_boxholder: 'yes' }).isBoxholder, null,
    'a non-boolean answer is no answer');
  assert.equal(flagIsBoxholderKind({ isBoxholder: true }), true);
  assert.equal(flagIsBoxholderKind({ isBoxholder: false }), false);
  assert.equal(flagIsBoxholderKind({ isBoxholder: null }), false);
  assert.equal(flagIsBoxholderKind(null), false);

  const boxFlag = { id: 'fb', name: 'ADVO', isBoxholder: true };
  const plainFlag = { id: 'fp', name: 'Newspaper', isBoxholder: false };
  const unanswered = { id: 'fu', name: 'Old flag', isBoxholder: null };

  // Checking a boxholder-kind flag checks the day's boxholder too.
  let t = applyFlagToggle({ dayFlags: [], hasBoxholder: false }, boxFlag, true);
  assert.deepEqual(t.dayFlags, ['fb']);
  assert.equal(t.hasBoxholder, true, 'the second check cannot be missed');
  // A plain or unanswered flag never touches the boxholder.
  t = applyFlagToggle({ dayFlags: [], hasBoxholder: false }, plainFlag, true);
  assert.equal(t.hasBoxholder, false);
  t = applyFlagToggle({ dayFlags: [], hasBoxholder: false }, unanswered, true);
  assert.equal(t.hasBoxholder, false);
  // Unchecking the flag does not drag the boxholder with it.
  t = applyFlagToggle({ dayFlags: ['fb'], hasBoxholder: true }, boxFlag, false);
  assert.deepEqual(t.dayFlags, []);
  assert.equal(t.hasBoxholder, true, 'the boxholder stays the carrier\'s call');
  // Checking twice never duplicates the mark.
  t = applyFlagToggle({ dayFlags: ['fb'], hasBoxholder: true }, boxFlag, true);
  assert.deepEqual(t.dayFlags, ['fb']);

  // Delete: the day count and the roll-in, on raw history rows.
  const rows = [
    { id: 'r1', day_flags: ['fb', 'fp'], has_boxholder: false },
    { id: 'r2', day_flags: ['fb'], has_boxholder: false },
    { id: 'r3', day_flags: ['fp'], has_boxholder: true },
    { id: 'r4', day_flags: [], has_boxholder: false },
    { id: 'r5', day_flags: null, has_boxholder: false },
  ];
  assert.equal(countDaysWithFlag(rows, 'fb'), 2);
  assert.equal(countDaysWithFlag(rows, 'fp'), 2);
  assert.equal(countDaysWithFlag(rows, 'nope'), 0);
  assert.deepEqual(stripFlagFromHistoryRow(rows[0], 'fb', true),
    { day_flags: ['fp'], has_boxholder: true }, 'boxholder kind rolls its days in');
  assert.deepEqual(stripFlagFromHistoryRow(rows[0], 'fb', false),
    { day_flags: ['fp'], has_boxholder: false }, 'plain delete leaves the day plain');
  assert.deepEqual(stripFlagFromHistoryRow(rows[2], 'fp', false),
    { day_flags: [], has_boxholder: true }, 'plain delete never clears a boxholder already there');
  assert.equal(stripFlagFromHistoryRow(rows[3], 'fb', true), null, 'a day without the flag is untouched');
  assert.equal(stripFlagFromHistoryRow(rows[4], 'fb', true), null);

  // The service carries the delete and the column, with the
  // missing-column fallback (source pins; the service needs a live
  // Supabase to run).
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const service = readFileSync(join(root, 'src/services/dayFlagsService.js'), 'utf8');
  assert.ok(service.includes('export async function deleteDayFlag'), 'service deletes flags');
  assert.ok(service.includes('export async function countFlagDays'), 'service counts flagged days');
  assert.ok(service.includes('is_boxholder'), 'service reads and writes the boxholder answer');
  assert.ok(service.includes('isMissingBoxholderColumn'), 'writes degrade before the migration lands');

  const release = RELEASES.find((r) => r.id === '2026.12.55');
  assert.ok(release, 'What\'s New 2026.12.55 exists');
  assert.ok(release.bullets.some((b) => b.includes('boxholder')), '.55 names the boxholder flag');
  assert.ok(release.bullets.some((b) => b.includes('Days Tracked')), '.55 names the Days Tracked fix');
  assert.ok(!release.bullets.some((b) => b.includes('—')), 'no em dashes in .55 copy');
}

// ── Data Summary Days Tracked (Dec 27, 2026, .55) ────────────────────
// The Settings card must say Days Tracked and count from the same
// source the History summary counts from, never the store's capped
// 90-row history length (source pins; the screen needs the app to run).
{
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const settings = readFileSync(join(root, 'src/components/screens/SettingsScreen.jsx'), 'utf8');
  assert.ok(settings.includes('Days Tracked'), 'Data Summary label is Days Tracked');
  assert.ok(!settings.includes('Routes Tracked'), 'the misleading Routes Tracked label is gone');
  assert.ok(settings.includes('getStreetTimeSummaryByDate'),
    'the count comes from the street time summary, the History count\'s own source');
  assert.ok(settings.includes('daysTrackedTotal'),
    'the card renders the true total, not history.length');
}

// ── Multiple boxholders: the flag toggle's count floor (item 59) ────
// Checking a boxholder-kind flag may only RAISE the day's street
// boxholder count to at least one. A count the carrier set higher
// is theirs and never comes down through a flag, checked or not.
{
  const boxFlag = { id: 'fb', name: 'ADVO', isBoxholder: true };
  const plainFlag = { id: 'fp', name: 'Newspaper', isBoxholder: false };

  let t = applyFlagToggle({ dayFlags: [], hasBoxholder: false, boxholderCount: 3 }, boxFlag, true);
  assert.equal(t.hasBoxholder, true);
  assert.equal(t.boxholderCount, 3, 'the auto-check never lowers a count the carrier set');

  t = applyFlagToggle({ dayFlags: [], hasBoxholder: false }, boxFlag, true);
  assert.equal(t.boxholderCount, 1, 'the auto-check raises an unset count to one');

  t = applyFlagToggle({ dayFlags: [], hasBoxholder: true, boxholderCount: 2 }, boxFlag, true);
  assert.equal(t.boxholderCount, 2, 'a set count survives the auto-check untouched');

  t = applyFlagToggle({ dayFlags: ['fb'], hasBoxholder: true, boxholderCount: 3 }, boxFlag, false);
  assert.equal(t.boxholderCount, 3, 'unchecking a flag never touches the count');

  t = applyFlagToggle({ dayFlags: [], hasBoxholder: false, boxholderCount: 2 }, plainFlag, true);
  assert.equal(t.boxholderCount, 2, 'a plain flag never touches the count');
  assert.equal(t.hasBoxholder, false);
}
console.log('boxholder count flag floor ok');

// ── Multiple boxholders: the street model prices per boxholder ─────
// Converted-shape fixtures (the .64/.65 lesson: mirror what
// convertHistoryFieldNames hands the model, camelCase counts and
// all). Truth: street = 400 + 30 PER boxholder. Count-1 days are
// written in the LEGACY shape (boolean only, no count field), the
// way every saved day read before this build; count-2 days carry
// the count. The learned per-boxholder cost must come out the
// same either way, and a two-boxholder morning must be credited
// two of it.
function makeCountDays({ count = 48 } = {}) {
  const days = [];
  let d = new Date(2026, 1, 2); // Mon Feb 2, 2026
  let i = 0;
  while (days.length < count) {
    if (d.getDay() !== 0) {
      const c = [0, 1, 2, 1][i % 4];
      const day = {
        date: ymd(d),
        dps: 1000,
        parcels: 50,
        sprs: 20,
        streetTime: 400 + 30 * c,
        hasBoxholder: c > 0,
        dayFlags: [],
      };
      if (c === 2) day.boxholderCount = 2; // count-1 days stay legacy-shaped
      days.push(day);
      i++;
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return days;
}
{
  const days = makeCountDays();
  const clean = cleanHistoryForModel(days);
  assert.equal(clean.find((d) => d.boxholderCount === 2)?.boxholderCount, 2,
    'a saved count survives cleaning');
  assert.ok(clean.filter((d) => d.hasBoxholder && d.boxholderCount === 1).length > 0,
    'legacy boolean-only days clean to a count of one');
  assert.ok(clean.filter((d) => !d.hasBoxholder).every((d) => d.boxholderCount === 0),
    'no boxholder cleans to a count of zero');

  const fit = fitRouteModel(clean, []);
  assert.ok(Math.abs(fit.averages.boxholderShare - 1) < 0.05,
    `the pool center is the mean count: got ${fit.averages.boxholderShare}, want ~1`);
  assert.ok(Math.abs(fit.weights.boxholderMin - 30) < 3,
    `per-boxholder cost recovered: got ${fit.weights.boxholderMin}, want ~30`);

  const mail = { dps: 1000, parcels: 50, sprs: 20, dayFlags: [] };
  const pred0 = calculatePerRouteModelPrediction({ ...mail, hasBoxholder: false }, days, '2026-03-03');
  const pred1 = calculatePerRouteModelPrediction({ ...mail, hasBoxholder: true, boxholderCount: 1 }, days, '2026-03-03');
  const predLegacy = calculatePerRouteModelPrediction({ ...mail, hasBoxholder: true }, days, '2026-03-03');
  const pred2 = calculatePerRouteModelPrediction({ ...mail, hasBoxholder: true, boxholderCount: 2 }, days, '2026-03-03');
  assert.equal(predLegacy.streetTime, pred1.streetTime,
    'a legacy boolean-only morning predicts exactly like a count of one');
  assert.ok(pred1.streetTime > pred0.streetTime, 'one boxholder adds street time');
  const step = pred2.streetTime - pred1.streetTime;
  assert.ok(step > 24 && step < 37,
    `the second boxholder adds another per-boxholder cost: got ${step}, want ~30`);
  const line2 = pred2.modelBreakdown.find((l) => l.key === 'boxholder');
  assert.equal(line2.label, 'Boxholder x2', 'the breakdown names the count over one');
  const line1 = pred1.modelBreakdown.find((l) => l.key === 'boxholder');
  assert.equal(line1.label, 'Boxholder day', 'a single boxholder keeps the existing wording');
}
console.log('boxholder count model ok');

// ── Multiple boxholders: wiring + What's New (item 59) ───────────────
{
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const converter = readFileSync(join(root, 'src/services/routeHistoryService.js'), 'utf8');
  assert.ok(converter.includes('boxholderCount: dbRecord.boxholder_count ?? null'),
    'the converted history shape exposes the street count');
  assert.ok(converter.includes('casedBoxholderCount: dbRecord.cased_boxholder_count ?? null'),
    'the converted history shape exposes the cased count');
  const volumes = readFileSync(join(root, 'src/services/todayVolumesService.js'), 'utf8');
  assert.ok(volumes.includes('boxholder_count: effectiveBoxholderCount(boxholderCount, hasBoxholder)'),
    'the morning save writes the street count synced with its boolean');
  assert.ok(volumes.includes('cased_boxholder_count: effectiveBoxholderCount(casedBoxholderCount, casedBoxholder)'),
    'the morning save writes the cased count synced with its boolean');

  const release = RELEASES.find((r) => r.id === '2026.12.66');
  assert.ok(release, 'What\'s New 2026.12.66 exists');
  assert.ok(release.bullets.some((b) => b.includes('two boxholders')), '.66 names the double boxholder day');
  assert.ok(!release.bullets.some((b) => b.includes('—')), 'no em dashes in .66 copy');
}
console.log('boxholder count wiring ok');

console.log('test-day-flags: all assertions passed');
