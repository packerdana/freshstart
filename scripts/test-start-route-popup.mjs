import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildStartRouteSnapshot } from '../src/utils/startRouteSnapshot.js';
import { RELEASES } from '../src/whatsNew.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// Start Route pop-up (Dana's proposal, team review Dec 27, 2026;
// Dana's rulings the same day, What's New 2026.12.61). Tapping
// Start Route shows one pop-up with two labeled times, Projected
// leave and Actual leave, no ahead or behind wording. OK
// originally took the carrier straight to the Street screen;
// build .86 (checklist item 83, Dana Dec 29, 2026) replaced that
// landing: OK now lands on the running street timer on the
// Office page. These pins cover the review's QA matrix.

// ---------- Behavior: the snapshot itself ----------

{
  const prediction = {
    projectedDepartTime: '2026-12-28T15:30:00.000Z',
    pointDepartTime: '2026-12-28T15:24:00.000Z',
  };
  const snap = buildStartRouteSnapshot(prediction, '2026-12-28T15:42:00.000Z');
  assert.equal(snap.projectedLeave, '2026-12-28T15:30:00.000Z', 'Projected leave is the safe projectedDepartTime');
  assert.equal(snap.actualLeave, '2026-12-28T15:42:00.000Z', 'Actual leave is the Start Route time just recorded');
  assert.notEqual(snap.projectedLeave, prediction.pointDepartTime, 'Projected leave is never the middle estimate');

  // Frozen at the tap: the live prediction recomputing later
  // (a new prediction object with a different depart) cannot
  // move the snapshot the pop-up is showing.
  const laterPrediction = { projectedDepartTime: '2026-12-28T16:05:00.000Z' };
  assert.equal(laterPrediction.projectedDepartTime, '2026-12-28T16:05:00.000Z');
  assert.equal(snap.projectedLeave, '2026-12-28T15:30:00.000Z', 'the snapshot keeps the tap-time projected leave');

  // No-prediction morning: Actual leave only.
  const noPred = buildStartRouteSnapshot(null, '2026-12-28T15:42:00.000Z');
  assert.equal(noPred.projectedLeave, null, 'no prediction means no Projected leave line');
  assert.equal(noPred.actualLeave, '2026-12-28T15:42:00.000Z', 'Actual leave still shows');
  assert.equal(buildStartRouteSnapshot({}, '2026-12-28T15:42:00.000Z').projectedLeave, null, 'a prediction without a projected depart reads the same');
  assert.equal(buildStartRouteSnapshot({ pointDepartTime: '2026-12-28T15:24:00.000Z' }, '2026-12-28T15:42:00.000Z').projectedLeave, null, 'a middle estimate alone never becomes Projected leave');

  // No actual leave recorded, no snapshot, no pop-up.
  assert.equal(buildStartRouteSnapshot(prediction, null), null);
  assert.equal(buildStartRouteSnapshot(prediction, undefined), null);
}

// ---------- Source pins: TodayScreen fires it once, first start only ----------

{
  const today = read('../src/components/screens/TodayScreen.jsx');

  assert.ok(today.includes("import { buildStartRouteSnapshot } from '../../utils/startRouteSnapshot';"), 'TodayScreen imports the snapshot builder');
  assert.ok(today.includes('export default function TodayScreen({ onOpenWaypoints } = {})'), 'TodayScreen takes the onOpenWaypoints prop');
  assert.ok(today.includes('const [startRoutePopup, setStartRoutePopup] = useState(null);'), 'the pop-up state exists');

  // Exactly one firing site in the whole screen: nothing else
  // can pop it, so split days and Back to Office cannot either.
  assert.equal(today.split('setStartRoutePopup(buildStartRouteSnapshot(').length - 1, 1, 'the pop-up fires from exactly one place');

  // The firing site sits inside handleStartRoute, AFTER the
  // split-day guard (a later start returns at that guard), so
  // only the first Start Route of the day reaches it.
  const startAt = today.indexOf('const handleStartRoute');
  const guardAt = today.indexOf('if (todayInputs.streetTimerStartTime)', startAt);
  const fireAt = today.indexOf('setStartRoutePopup(buildStartRouteSnapshot(', startAt);
  const handlerEnd = today.indexOf('const handleCancelRoute', startAt);
  assert.ok(startAt !== -1 && guardAt > startAt, 'the split-day guard is inside handleStartRoute');
  assert.ok(fireAt > guardAt, 'the snapshot is taken after the split-day guard, in the first-start branch');
  assert.ok(fireAt < handlerEnd, 'the snapshot is taken inside handleStartRoute');
  assert.ok(today.includes('buildStartRouteSnapshot(prediction, session.start_time)'), 'the snapshot freezes the tap-time prediction beside the session start');

  // The Back to Office return path starts street time again
  // through handleStartRoute, but the morning start time is
  // still on the day, so the guard turns it away before the
  // firing site. Pin that the guard reads that same field.
  const backOutAt = today.indexOf('const handleBackOutToStreet');
  const backOutBody = today.slice(backOutAt, today.indexOf('const handleEndOffRouteNow', backOutAt));
  assert.ok(backOutBody.includes('await handleStartRoute();'), 'Back Out to Street restarts through handleStartRoute (guarded, no pop-up)');
}

// ---------- Source pins: the pop-up itself ----------

{
  const today = read('../src/components/screens/TodayScreen.jsx');
  const popAt = today.indexOf('{startRoutePopup && (');
  assert.ok(popAt !== -1, 'the pop-up renders off the snapshot state');
  const popEnd = today.indexOf('{showBackToOfficeChoice && (', popAt);
  const pop = today.slice(popAt, popEnd === -1 ? popAt + 4000 : popEnd);

  assert.ok(pop.includes('Route started'), 'the pop-up title is Route started');
  assert.ok(pop.includes('Projected leave'), 'the pop-up labels Projected leave');
  assert.ok(pop.includes('Actual leave'), 'the pop-up labels Actual leave');
  assert.ok(pop.includes('startRoutePopup.projectedLeave &&'), 'Projected leave shows only when the morning had an estimate');
  assert.ok(pop.includes('new Date(startRoutePopup.projectedLeave)'), 'Projected leave renders the snapshot value');
  assert.ok(pop.includes('new Date(startRoutePopup.actualLeave)'), 'Actual leave renders the snapshot value');
  assert.ok(!/prediction\?\./.test(pop), 'the pop-up reads only the snapshot, never the live prediction');
  assert.ok(!/ahead|behind/i.test(pop), 'no ahead or behind wording anywhere in the pop-up');
  assert.ok(!pop.includes('Variance'), 'no difference line in the pop-up');

  // The one button is plainly OK, glove sized like the Back to
  // Office pop-up, and its handler closes the pop-up and lands
  // through the landing helper (the Street page since build
  // .91; the Office street timer in .86-.90 — that landing is
  // pinned in scripts/test-start-route-landing.mjs).
  assert.ok(pop.includes('onClick={handleStartRoutePopupOk}'), 'the pop-up button runs the OK handler');
  assert.ok(/<Button onClick=\{handleStartRoutePopupOk\} className="w-full py-4 text-lg">\s*OK\s*<\/Button>/.test(pop), 'the button is a full-width glove-size OK');
  const okAt = today.indexOf('const handleStartRoutePopupOk');
  const okBody = today.slice(okAt, today.indexOf('};', okAt));
  assert.ok(okBody.includes('setStartRoutePopup(null)'), 'OK closes the pop-up');
  assert.ok(okBody.includes('landFromStartRoute();'), 'OK lands through the landing helper: the Street page (build .91; the fork path landed there since .88, every start since .91)');
  assert.ok(!okBody.includes('onOpenWaypoints'), 'OK does not switch tabs itself: the landing helper owns the landing');
}

// ---------- Source pins: App wires both TodayScreen render sites ----------

{
  const app = read('../src/App.tsx');
  assert.equal(app.split("<TodayScreen onOpenWaypoints={() => setActiveTab('waypoints')} />").length - 1, 2, 'both TodayScreen render sites pass onOpenWaypoints to the waypoints tab');
  assert.ok(!app.includes('<TodayScreen />'), 'no bare TodayScreen render remains');
}

// ---------- What's New ----------

{
  const release = RELEASES.find((r) => r.id === '2026.12.61');
  assert.ok(release, "What's New 2026.12.61 exists");
  assert.ok(release.bullets.length >= 3 && release.bullets.length <= 5);
  for (const b of release.bullets) {
    assert.ok(!b.includes('—'), 'no em dashes in the release bullets');
  }
  const text = release.bullets.join(' ');
  assert.ok(text.includes('Start Route'), 'the release names Start Route');
  assert.ok(text.includes('projected leave'), 'the release names the projected leave time');
  assert.ok(text.includes('actual leave'), 'the release names the actual leave time');
  assert.ok(text.includes('Street screen'), 'the release names the move to the Street screen');
}

console.log('start-route-popup ok: snapshot frozen at tap, fires once on first start, OK lands through the landing helper');
