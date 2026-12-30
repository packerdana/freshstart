#!/usr/bin/env node
// Pins for Work Off Route in the 744 section (build .86,
// checklist item 82; Dana, Dec 29, 2026 evening call). The hole:
// the Work Off Route button lived only on the street-side cards,
// so a carrier who came in, started a normal end-of-day 744, and
// got sent back out to help another route had no way to time
// that helping work without stopping 744 cold — the PM office
// card had no Work Off Route entry, and its Back Out button
// renders only for a Back-to-Office 744. Shipped: the PM card
// grows the button; starting from there pauses the 744 (the
// street session is already over in this flow) and the off-route
// end resumes it, through the same modal, the same 732/736 rows,
// and the same helping-minutes accounting as the street path,
// which is unchanged. Source pins, house style.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const today = read('src/components/screens/TodayScreen.jsx');
const modal = read('src/components/shared/WorkOffRouteModal.jsx');
const svc = read('src/services/offRouteService.js');

/* ---- The PM office card carries the button ---- */

const pmCardAt = today.indexOf('today-pm-office-timer');
assert.ok(pmCardAt !== -1, 'the PM office card exists');
const pmCard = today.slice(pmCardAt, today.indexOf('{amOfficeSession && (', pmCardAt));
assert.ok(pmCard.includes('Work Off Route'), 'the PM office card has a Work Off Route button');
assert.ok(pmCard.includes("setWorkOffRouteTarget('pmOffice')"), 'the PM card button opens the modal against the 744');
assert.ok(
  pmCard.includes('{!pmOfficeSession.is_paused && !offRouteSession && ('),
  'the PM card button shows only while the 744 is running and no off-route work is going'
);
assert.ok(
  pmCard.indexOf('Stop PM Office Timer') < pmCard.indexOf('Work Off Route'),
  'the button sits below Stop PM Office Timer, in the 744 section'
);

/* ---- The street-side path is untouched ---- */

assert.ok(today.includes("setWorkOffRouteTarget('street')"), 'the street-side button still opens the modal against the 721');
assert.ok(
  svc.includes('pausedStreetSession = await this._pauseStreetTimer();'),
  'the street path still pauses the 721'
);
assert.ok(svc.includes('paused_street: !!pausedStreetSession'), 'the paused_street flag is still written');

/* ---- The service pauses and resumes the 744, metadata-driven ---- */

assert.ok(svc.includes("import { pmOfficeService } from './pmOfficeService';"), 'offRouteService uses pmOfficeService');
assert.ok(svc.includes('if (opts.pausePmOffice) {'), 'the start branches on the pausePmOffice option');
assert.ok(svc.includes('pausedPmOfficeSession = await this._pausePmOfficeTimer();'), 'the 744 path pauses the PM session');
assert.ok(svc.includes('paused_pm_office: !!pausedPmOfficeSession'), 'the row records paused_pm_office');
assert.ok(svc.includes('async _pausePmOfficeTimer()'), 'the PM pause helper exists');
assert.ok(svc.includes('return pmOfficeService.pauseSession(active.id);'), 'the pause goes through pmOfficeService.pauseSession');
assert.ok(
  svc.includes('if (endedOffRouteSession.metadata?.paused_pm_office) {'),
  'the end resumes off the row metadata, so every end path resumes'
);
assert.ok(svc.includes('resumedPmOfficeSession = await this._resumePmOfficeTimer();'), 'the end resumes the 744');
assert.ok(svc.includes('return pmOfficeService.resumeSession(active.id);'), 'the resume goes through pmOfficeService.resumeSession');

/* ---- The modal knows which timer it is pausing ---- */

assert.ok(modal.includes('pauseTarget = \'street\''), 'the modal takes pauseTarget, defaulting to the street path');
assert.ok(modal.includes("{ pausePmOffice: pauseTarget === 'pmOffice' }"), 'the modal passes the 744 pause through to the service');
assert.ok(modal.includes('This will pause your PM office timer (744)'), 'the select stage names the 744 pause');
assert.ok(modal.includes('This will pause your route timer (721)'), 'the select stage still names the 721 pause');
assert.ok(modal.includes("'PM office timer (744) PAUSED'"), 'the timer-active stage can name the paused 744');
assert.ok(modal.includes("'Route timer (721) PAUSED'"), 'the timer-active stage still names the paused 721');
assert.ok(modal.includes('PM office timer (744) resumed'), 'the completed stage can name the resumed 744');
assert.ok(modal.includes('Route timer (721) resumed'), 'the completed stage still names the resumed 721');

/* ---- The off-route card says the 744 is the paused timer ---- */

assert.ok(today.includes('PM office timer (744) PAUSED at {formatPmOfficeTime(pmOfficeTime)}'), 'the off-route card names the paused 744');
assert.ok(today.includes('Route timer (721) PAUSED at {streetTimeService.formatDuration(streetTime)}'), 'the off-route card still names the paused 721');
assert.ok(today.includes('PM office timer will resume from'), 'the off-route card promises the 744 resume');
assert.ok(
  today.includes("setWorkOffRouteTarget(offRouteSession.metadata?.paused_pm_office ? 'pmOffice' : 'street')"),
  'View / End reopens the modal against whichever timer the running session paused'
);

/* ---- The minutes land where helping minutes already land ---- */

assert.ok(
  svc.includes("const code = activityType === 'collections' ? '732' : '736';"),
  'the 744 path records the same 732/736 rows (no second recording path)'
);
const clickAt = today.indexOf('const handleCompleteRouteClick');
const clickBody = today.slice(clickAt, today.indexOf('const handleCompleteRoute =', clickAt));
assert.ok(
  clickBody.includes("endOffRouteActivity({ resumeStreet: false, autoEnded: 'end_tour' })"),
  'End Tour still auto-ends a running off-route activity without inventing a 721 tail (build .110, item 114: the end is stamped auto-ended for the End of Day Report)'
);
assert.ok(
  today.includes("if (offRouteSession) {\n      alert('Off-route work is still running."),
  'a manual 744 resume is refused while off-route work runs off its pause'
);
assert.ok(today.includes('await loadActiveSession();'), 'the PM session reloads after off-route ends, so the card shows the resume');

console.log('off-route-from-744 ok: PM card button, 744 pause/resume through the existing off-route machinery, street path unchanged');
