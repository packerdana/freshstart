import assert from 'node:assert';
import { mergeHistoryDays } from '../src/utils/historySummary.js';
// The Dec 17 bug: route_history days, zero operation codes -> days show
let r = mergeHistoryDays({ operationCodes: [], routeHistory: [
  { date:'2026-12-17', street_time:520, actual_office_time:62, pm_office_time:10 },
  { date:'2026-12-16', street_time:500, office_time:60, pm_office_time:8, auxiliary_assistance:true, assistance_minutes:270 },
  { date:'2026-12-15', street_time:0, office_time:0 },
]});
assert.equal(r.length, 2); assert.equal(r[0].total_minutes, 592);
assert.equal(r[0].codes['721'], 520); assert.equal(r[1].assistance_minutes, 270);
// Timers win, no double count; breaks not in total
r = mergeHistoryDays({
  routeHistory: [{ date:'2026-12-17', street_time:520, office_time:62, pm_office_time:10 }],
  operationCodes: [
    { date:'2026-12-17', code:'721', duration_minutes:515, start_time:'2026-12-17T15:00:00Z' },
    { date:'2026-12-17', code:'BRK_LUNCH', duration_minutes:30 },
    { date:'2026-12-14', code:'721', duration_minutes:400 },
  ]});
assert.equal(r.length, 2); assert.equal(r[0].codes['721'], 515);
assert.equal(r[0].total_minutes, 515+62+10);
console.log('history summary ok');
// Volumes: spurs->SPRs, feet stay feet, dash vs zero, all-zero = not recorded
import { formatVolume, hasRecordedVolumes } from '../src/utils/historySummary.js';
r = mergeHistoryDays({ routeHistory: [
  { date:'2026-12-17', street_time:520, dps:1450, flats:2.25, letters:1.5, parcels:86, spurs:64, has_boxholder:true, day_type:'normal' },
  { date:'2026-12-16', street_time:500, dps:0, flats:0, letters:0, parcels:0, spurs:0 },
  { date:'2026-12-15', street_time:480, dps:900, flats:null, parcels:40, spurs:0 },
]});
assert.deepEqual(r[0].volumes, { dps:1450, flats:2.25, letters:1.5, parcels:86, sprs:64 });
assert.equal(r[0].has_boxholder, true); assert.equal(r[0].day_type, null);
assert.equal(hasRecordedVolumes(r[0].volumes), true);
assert.equal(hasRecordedVolumes(r[1].volumes), false);
assert.equal(formatVolume(r[2].volumes.flats, ' ft'), '—');
assert.equal(formatVolume(r[2].volumes.sprs), '0');
assert.equal(formatVolume(2.25, ' ft'), '2.25 ft');
console.log('history volumes ok');
// 722: real DB shape -- actual_office_time null, office_722_time DEFAULT 0,
// real minutes in office_time. The ?? chain used to stop at 0.
r = mergeHistoryDays({ routeHistory: [
  { date:'2026-12-17', street_time:520, actual_office_time:null, office_722_time:0, office_time:62, pm_office_time:10 },
  { date:'2026-12-16', street_time:500, actual_office_time:58, office_722_time:0, office_time:62, pm_office_time:0 },
  { date:'2026-12-15', street_time:480, actual_office_time:null, office_722_time:0, office_time:0, pm_office_time:9 },
]});
assert.equal(r[0].codes['722'], 62); assert.equal(r[0].total_minutes, 62+520+10);
assert.equal(r[1].codes['722'], 58); // captured actual wins when present
assert.equal(r[2].codes['722'], 0);  // genuinely missing -> dash on card
// Timer 722 still wins, stored never added on top
r = mergeHistoryDays({
  routeHistory: [{ date:'2026-12-17', street_time:520, office_722_time:0, office_time:62, pm_office_time:10 }],
  operationCodes: [{ date:'2026-12-17', code:'722', duration_minutes:60 }]});
assert.equal(r[0].codes['722'], 60); assert.equal(r[0].total_minutes, 60+520+10);
console.log('history 722 ok');
// A day added by hand (checklist item 60, .68): no measured time
// and no codes, but it still shows in the Timeline, flagged, so
// the carrier can see it and reach it to edit or delete it. An
// unstamped zero-time day still stays hidden.
r = mergeHistoryDays({ operationCodes: [], routeHistory: [
  { date:'2026-12-20', street_time:0, office_time:0, pm_office_time:0, daily_log: { manualDay: { kind:'ns', hours:6 } } },
  { date:'2026-12-19', street_time:0, office_time:0, pm_office_time:0 },
]});
assert.equal(r.length, 1); assert.equal(r[0].date, '2026-12-20');
assert.equal(r[0].manual_day, true); assert.equal(r[0].total_minutes, 0);
console.log('history manual day ok');
