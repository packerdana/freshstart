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
