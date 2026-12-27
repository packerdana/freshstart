import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import {
  SPR_SHARE_FALLBACK,
  MIN_SPR_SHARE_DAYS,
  normalizeSprHandling,
  sprShareDays,
  learnedSprShare,
  autoSplitPackages,
  sprsForOffice,
  splitSourceFor,
} from '../src/utils/sprSplit.js';
import { USPS_STANDARDS } from '../src/utils/uspsConstants.js';
import { routeDraftToCreateInput } from '../src/utils/addRoute.js';
import { blankSetupRoute } from '../src/utils/setupProfile.js';
import { RELEASES } from '../src/whatsNew.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

/**
 * Parcel / SPR split build (Dec 27, 2026, from the counting
 * study and Dana's decisions on its phase 2 draft). The traps:
 *  1. The early split learns the route's own share: a route
 *     whose days run 48 percent SPRs estimates near 48, not the
 *     flat 56. Below the cold-start threshold (10 qualifying
 *     days) the flat 56 percent fallback runs and says so.
 *  2. One-sided days (a zero on either side) are not split
 *     evidence and never teach the share.
 *  3. Until parcels are entered, the breakdown lines read
 *     Estimated; once entered, the word comes off. The split
 *     stays out of the street prediction either way.
 *  4. A 'load' route's office estimate prices ZERO SPR casing
 *     minutes and zero SPR pulldown pieces, while a 'case'
 *     route's matches today's math bit for bit on the same
 *     fixture. Percent to Standard applies the same answer.
 *     Anything unanswered reads 'case'.
 *  5. The saved day carries the scanner total and the
 *     split-source mark, estimated vs entered, on both save
 *     paths (autosave and End Tour).
 */

const day = (parcels, sprs, extra = {}) => ({ parcels, sprs, ...extra });

// ---------- 1 + 2. The learned share ----------

{
  // Twelve days at exactly 48 percent SPRs.
  const exact = Array.from({ length: 12 }, () => day(52, 48));
  const learned = learnedSprShare(exact);
  assert.equal(learned.learned, true, 'twelve qualifying days learn');
  assert.equal(learned.daysUsed, 12);
  assert.ok(Math.abs(learned.share - 0.48) < 1e-9, `share ${learned.share} should be 0.48, not 0.56`);
  const split = autoSplitPackages(200, learned.share);
  assert.equal(split.sprs, 96, 'a 200-piece morning estimates 96 SPRs at the learned 48 percent');
  assert.equal(split.parcels, 104);
  assert.equal(split.sprs + split.parcels, 200, 'the split always adds back to the total');

  // The old flat number on the same morning, for contrast.
  assert.equal(autoSplitPackages(200, SPR_SHARE_FALLBACK).sprs, 112);

  // Pooled, not an average of daily shares: one heavy day counts
  // for more than one light day (ratio of sums).
  const pooled = learnedSprShare([
    ...Array.from({ length: 9 }, () => day(50, 50)),
    day(900, 100),
  ]);
  assert.equal(pooled.daysUsed, 10);
  assert.ok(Math.abs(pooled.share - 550 / 1900) < 1e-9, 'share is total SPRs over total pieces');
}

{
  // Below the threshold the fallback runs, and learned says false.
  const nine = learnedSprShare(Array.from({ length: MIN_SPR_SHARE_DAYS - 1 }, () => day(52, 48)));
  assert.equal(nine.learned, false);
  assert.equal(nine.share, SPR_SHARE_FALLBACK);
  assert.equal(nine.share, 0.56);
  assert.equal(nine.daysUsed, MIN_SPR_SHARE_DAYS - 1);

  // At the threshold it learns.
  const ten = learnedSprShare(Array.from({ length: MIN_SPR_SHARE_DAYS }, () => day(52, 48)));
  assert.equal(ten.learned, true);
  assert.ok(Math.abs(ten.share - 0.48) < 1e-9);

  // One-sided days do not count toward the threshold.
  const mixed = learnedSprShare([
    ...Array.from({ length: 9 }, () => day(52, 48)),
    day(333, 0), // the study's Nov 18 shape: a total in the Parcels box
    day(0, 86),
    day(0, 0),
  ]);
  assert.equal(mixed.daysUsed, 9, 'one-sided and empty days are not split evidence');
  assert.equal(mixed.learned, false);
  assert.equal(sprShareDays([day(333, 0), day(10, 5)]).length, 1);

  // No history at all: fallback, zero days.
  assert.deepEqual(learnedSprShare([]), { share: 0.56, daysUsed: 0, learned: false });
  assert.deepEqual(learnedSprShare(null), { share: 0.56, daysUsed: 0, learned: false });
}

// ---------- 4 (unit half). The handling answer ----------

{
  assert.equal(normalizeSprHandling('load'), 'load');
  assert.equal(normalizeSprHandling('case'), 'case');
  assert.equal(normalizeSprHandling(null), 'case', 'a row without the column reads case');
  assert.equal(normalizeSprHandling(undefined), 'case');
  assert.equal(normalizeSprHandling(''), 'case', 'an unanswered setup reads case');
  assert.equal(normalizeSprHandling('LOAD'), 'case', 'only the stored value counts');

  assert.equal(sprsForOffice(80, 'case'), 80);
  assert.equal(sprsForOffice(80, 'load'), 0);
  assert.equal(sprsForOffice(80, null), 80, 'unanswered prices SPRs as today');
  assert.equal(sprsForOffice(0, 'load'), 0);
}

// ---------- 4 (fixture half). Office math, case vs load ----------

{
  // The office formula's SPR terms, recomputed exactly as
  // predictionService composes them: casing at the flats rate,
  // pulldown on total cased pieces. utils/constants.js cannot be
  // imported in Node (extensionless imports Vite resolves), so
  // its flats case rate is source-pinned here and the fixture
  // math uses the pinned value, the test-cased-boxholder pattern.
  const constantsSource = read('../src/utils/constants.js');
  assert.ok(constantsSource.includes('FLATS_CASE_RATE: 8'), 'the flats case rate is still 8 pieces a minute');
  const FLATS_CASE_RATE = 8;

  const sprTerms = (sprs, handling, flatsPieces, lettersPieces) => {
    const officeSprs = sprsForOffice(sprs, handling);
    return {
      sprsCaseTime: officeSprs / FLATS_CASE_RATE,
      pullDownTime: (flatsPieces + lettersPieces + officeSprs) / USPS_STANDARDS.PULLDOWN_RATE,
    };
  };

  const caseTerms = sprTerms(80, 'case', 230, 454);
  assert.equal(caseTerms.sprsCaseTime, 10, 'case route: 80 SPRs case at 8 a minute, 10 minutes, today\u2019s math');
  assert.ok(Math.abs(caseTerms.pullDownTime - 764 / 70) < 1e-9, 'case route: SPRs ride the pulldown pieces');

  const loadTerms = sprTerms(80, 'load', 230, 454);
  assert.equal(loadTerms.sprsCaseTime, 0, 'load route: zero SPR casing minutes');
  assert.ok(Math.abs(loadTerms.pullDownTime - 684 / 70) < 1e-9, 'load route: no SPR pieces in pulldown');

  const unansweredTerms = sprTerms(80, undefined, 230, 454);
  assert.deepEqual(unansweredTerms, caseTerms, 'unanswered matches the case route exactly');
}

// ---------- 5 (unit half). The split-source mark ----------

{
  assert.equal(
    splitSourceFor({ scannerTotal: 150, parcels: 78, sprs: 72, packagesManuallyUpdated: false }),
    'estimated',
    'an untouched auto-split day saves as estimated',
  );
  assert.equal(
    splitSourceFor({ scannerTotal: 150, parcels: 70, sprs: 80, packagesManuallyUpdated: true }),
    'entered',
    'a typed parcel count saves as entered',
  );
  assert.equal(
    splitSourceFor({ scannerTotal: 0, parcels: 40, sprs: 0, packagesManuallyUpdated: false }),
    'entered',
    'parcels typed with no scanner total still came from the carrier',
  );
  assert.equal(splitSourceFor({ scannerTotal: 0, parcels: 0, sprs: 0 }), null, 'no split, no mark');
  assert.equal(splitSourceFor({}), null);
  assert.equal(splitSourceFor(), null);
}

// ---------- Setup mapping ----------

{
  const blank = blankSetupRoute();
  assert.equal(blank.sprHandling, '', 'the setup draft starts unanswered');
  assert.equal(
    routeDraftToCreateInput({ ...blank, number: 'C1', sprHandling: 'load' }, {}).sprHandling,
    'load',
    'an explicit load answer creates as load',
  );
  assert.equal(
    routeDraftToCreateInput({ ...blank, number: 'C1', sprHandling: 'case' }, {}).sprHandling,
    'case',
  );
  assert.equal(
    routeDraftToCreateInput({ ...blank, number: 'C1' }, {}).sprHandling,
    'case',
    'unanswered creates as case, today\u2019s behavior',
  );
}

// ---------- Source pins: TodayScreen ----------

{
  const today = read('../src/components/screens/TodayScreen.jsx');

  assert.ok(!today.includes('0.56'), 'the flat 0.56 literal is gone from TodayScreen');
  assert.ok(today.includes('learnedSprShare('), 'the auto-split reads the learned share');
  assert.ok(today.includes('autoSplitPackages(value, sprShare.share)'), 'the scanner total handler splits at the learned share');
  assert.ok(today.includes("'Estimated SPRs'"), 'the SPRs line reads Estimated before entry');
  assert.ok(today.includes("'Estimated parcels'"), 'the parcels line reads Estimated before entry');
  assert.ok(today.includes('Auto-Split (estimated):'), 'the split header says estimated');
  assert.ok(!today.includes('Auto-Split: 56% SPRs / 44% Parcels'), 'the old flat-percentage header is gone');
  // The Estimated labels are conditional on the manual flag: once
  // parcels are entered (packagesManuallyUpdated) the plain labels
  // render instead.
  assert.ok(
    today.includes("todayInputs.packagesManuallyUpdated ? 'SPRs' : 'Estimated SPRs'"),
    'the Estimated word comes off the SPRs line once parcels are entered',
  );
  assert.ok(
    today.includes("todayInputs.packagesManuallyUpdated ? 'Parcels' : 'Estimated parcels'"),
    'the Estimated word comes off the parcels line once parcels are entered',
  );
  // The autosave and the End Tour save both carry the scanner
  // total and the manual flag, so the saved row holds them.
  assert.ok(today.includes('scannerTotal: nextInputs.scannerTotal || 0'), 'the volumes autosave carries the scanner total');
  assert.ok(today.includes('packagesManuallyUpdated: !!nextInputs.packagesManuallyUpdated'), 'the volumes autosave carries the split source inputs');
  assert.ok(today.includes('packagesManuallyUpdated: !!todayInputs.packagesManuallyUpdated'), 'the End Tour save carries the split source inputs');
  assert.ok(today.includes('sprHandling: normalizeSprHandling(getCurrentRouteConfig()?.sprHandling)'), 'the EOD report data carries the route\u2019s SPR answer');
}

// ---------- Source pins: prediction + evening grade ----------

{
  const prediction = read('../src/services/predictionService.js');
  assert.ok(prediction.includes("sprsForOffice(todayMail.sprs || 0, routeConfig?.sprHandling)"), 'the office formula prices SPRs through the route answer');
  assert.ok(prediction.includes('const sprsCaseTime = officeSprs / TIME_CONSTANTS.FLATS_CASE_RATE'), 'SPR casing time comes from the priced count');
  assert.ok(prediction.includes('flatsInPieces + lettersInPieces + officeSprs'), 'pulldown pieces come from the priced count');
  assert.ok(!prediction.includes('(todayMail.sprs || 0) / TIME_CONSTANTS.FLATS_CASE_RATE'), 'no raw SPR casing term remains');
  // The load fallback still prices the COMBINED count: the split
  // never enters street or load math.
  assert.ok(prediction.includes('((todayMail.parcels || 0) + (todayMail.sprs || 0)) * USPS_STANDARDS.LOAD_TRUCK_TIME'), 'load pricing stays combined');

  const eod = read('../src/components/shared/EndOfDayReport.jsx');
  assert.ok(eod.includes('sprsForOffice(mailVolumes.sprs || 0, sprHandling)'), 'Percent to Standard applies the same route answer');
}

// ---------- Source pins: the saves ----------

{
  const volumes = read('../src/services/todayVolumesService.js');
  assert.ok(volumes.includes('scanner_total:'), 'the autosave writes scanner_total');
  assert.ok(volumes.includes('split_source: splitSourceFor({'), 'the autosave writes the split-source mark');

  const historySvc = read('../src/services/routeHistoryService.js');
  assert.ok(historySvc.includes('scanner_total: historyData.scannerTotal'), 'the End Tour save writes scanner_total');
  assert.ok(historySvc.includes('split_source: splitSourceFor({'), 'the End Tour save writes the split-source mark');
  assert.ok(historySvc.includes('scannerTotal: dbRecord.scanner_total ?? null'), 'saved rows read the scanner total back (Stats shows it)');
  assert.ok(historySvc.includes('splitSource: dbRecord.split_source ?? null'), 'saved rows read the split source back');
  assert.ok(historySvc.includes("updates.sprHandling !== undefined) updateData.spr_handling = normalizeSprHandling(updates.sprHandling)"), 'the Settings update path writes the answer');

  const mgmt = read('../src/services/routeManagementService.js');
  assert.ok(mgmt.includes('insert.spr_handling = normalizeSprHandling(routeData.sprHandling)'), 'route creation writes the answer');
  assert.ok(mgmt.includes('updateData.spr_handling = normalizeSprHandling(updates.sprHandling)'), 'route update writes the answer');

  const store = read('../src/stores/routeStore.js');
  assert.ok(store.includes('sprHandling: normalizeSprHandling(route.spr_handling)'), 'loaded routes carry the answer');
  assert.ok(store.includes("sprHandling: 'case',"), 'the fallback route config reads case');

  const steps = read('../src/components/shared/RouteDraftSteps.jsx');
  assert.ok(steps.includes('Do you case your SPRs, or load them straight to the truck?'), 'setup asks Dana\u2019s question in his words');
  const editModal = read('../src/components/shared/EditRouteModal.jsx');
  assert.ok(editModal.includes('Do you case your SPRs, or load them straight to the truck?'), 'Edit Route asks the same question');
  const setupModal = read('../src/components/shared/RouteSetupModal.jsx');
  assert.ok(setupModal.includes('Do you case your SPRs, or load them straight to the truck?'), 'the Settings route form asks the same question');
}

// ---------- Migrations on disk, unapplied by this build ----------

{
  const routesMigration = read('../supabase/migrations/20261227040000_add_spr_handling_to_routes.sql');
  assert.ok(routesMigration.includes('ADD COLUMN IF NOT EXISTS spr_handling'), 'the routes migration adds spr_handling');
  assert.ok(routesMigration.includes("DEFAULT 'case'"), 'existing routes default to case');
  const historyMigration = read('../supabase/migrations/20261227050000_add_scanner_total_to_route_history.sql');
  assert.ok(historyMigration.includes('ADD COLUMN IF NOT EXISTS scanner_total integer'), 'the history migration adds scanner_total');
  assert.ok(historyMigration.includes('ADD COLUMN IF NOT EXISTS split_source text'), 'the history migration adds split_source');
  assert.ok(existsSync(new URL('../supabase/migrations/20261227040000_add_spr_handling_to_routes.sql', import.meta.url)));
  assert.ok(existsSync(new URL('../supabase/migrations/20261227050000_add_scanner_total_to_route_history.sql', import.meta.url)));
}

// ---------- What's New ----------

{
  const release = RELEASES.find((r) => r.id === '2026.12.60');
  assert.ok(release, "What's New 2026.12.60 exists");
  assert.equal(RELEASES[0].id, '2026.12.60', 'it is the newest release');
  assert.ok(release.bullets.length >= 3 && release.bullets.length <= 5);
  for (const b of release.bullets) {
    assert.ok(!b.includes('\u2014'), 'no em dashes in the release bullets');
  }
  const text = release.bullets.join(' ');
  assert.ok(text.includes('Estimated'), 'the release names the Estimated labels');
  assert.ok(text.includes('case your SPRs'), 'the release names the setup question');
  assert.ok(text.includes('scanner total is saved'), 'the release names the saved scanner total');
}

console.log('spr-split ok: learned share, Estimated labels, SPR handling in office + standard, scanner total + split source saved');
