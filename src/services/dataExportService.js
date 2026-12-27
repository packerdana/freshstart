// Export Data gathering + download (Settings > Export Data,
// checklist item 18). The CSV shapes live in utils/dataExport.js;
// this service only fetches what the app already holds, hands each
// file to the phone's download path (the same Blob pattern DayNotes
// and the waypoints export already use), and reports what it saved.
//
// No server changes, no new reads beyond the carrier's own rows,
// and Texts content is never fetched here at all.

import { getRouteHistory } from './routeHistoryService';
import { listDayNotes } from './dayNotesService';
import { notesToCsv } from '../utils/dayNotes';
import { loadSetupProfile } from '../utils/setupProfile';
import {
  exportFileName,
  filterByRange,
  historyToCsv,
  payEstimatesToCsv,
  waypointTimesToCsv,
} from '../utils/dataExport.js';

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Build and download the export files.
 * routes: [{ id, label }] to include. from/to: date keys, '' = open.
 * Returns { files: [names saved], notes: [plain-language caveats] }.
 */
export async function runDataExport({ user, routes, from, to, includeWaypointTimes }) {
  const files = [];
  const notes = [];
  const routeLabels = {};
  for (const r of routes || []) routeLabels[r.id] = r.label;

  let allRows = [];
  for (const r of routes || []) {
    const rows = await getRouteHistory(r.id, 5000);
    allRows = allRows.concat(rows || []);
  }
  const rows = filterByRange(allRows, from, to);

  download(exportFileName('history', from, to), historyToCsv(rows, routeLabels));
  files.push(exportFileName('history', from, to));

  // Day notes ride in their existing export shape (utils/dayNotes),
  // filtered to the same range, so there is one notes format.
  try {
    const allNotes = await listDayNotes();
    const inRange = (allNotes || []).filter((n) => (!from || n.date >= from) && (!to || n.date <= to));
    if (inRange.length > 0) {
      download(exportFileName('notes', from, to), notesToCsv(inRange));
      files.push(exportFileName('notes', from, to));
    }
  } catch {
    notes.push('Your day notes could not be read, so they are not in this export.');
  }

  const profile = loadSetupProfile(user);
  // Each route's own lunch length rides along for the pay file:
  // paid minutes there run on the shared paid rule, which takes
  // the route's own lunch out the same way Stats does (Dec 27,
  // 2026 pay alignment). Routes whose lunch length the caller
  // did not pass fall back to the shared default inside the
  // builder.
  const lunchMinutesByRouteId = {};
  for (const r of routes || []) {
    if (r?.id && r.lunchMinutes != null) lunchMinutesByRouteId[r.id] = r.lunchMinutes;
  }
  const payCsv = payEstimatesToCsv(rows, profile, routeLabels, lunchMinutesByRouteId);
  if (payCsv) {
    download(exportFileName('pay-estimates', from, to), payCsv);
    files.push(exportFileName('pay-estimates', from, to));
  } else {
    notes.push('Pay estimates are not in this export. Add your pay table, step, and anniversary date in Settings, under Pay Estimate, and they will be.');
  }

  if (includeWaypointTimes) {
    download(exportFileName('waypoint-times', from, to), waypointTimesToCsv(rows, routeLabels));
    files.push(exportFileName('waypoint-times', from, to));
  }

  return { files, notes };
}
