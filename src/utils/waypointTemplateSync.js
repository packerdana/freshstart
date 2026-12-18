// Pure matching rules for keeping a route's saved waypoint set
// (waypoint_templates) in step with what the carrier does today.
//
// Template rows have no link back to a day's waypoint row, so identity is
// sequence_number + name. These helpers NEVER look at status,
// delivery_time, skipped/assistance or pace: a day's timing is history,
// the saved set is only "which stops, in what order".

export const ANCHOR_WAYPOINTS = [
  { sequence_number: 0, name: 'Leave Post Office' },
  { sequence_number: 1, name: '1st Stop' },
  { sequence_number: 98, name: 'Last Stop' },
  { sequence_number: 99, name: 'Return to Post Office' },
];

const normName = (v) => String(v ?? '').trim().toLowerCase();
const seqOf = (row) => Number(row?.sequence_number);

/** Strip day-only tags so they never end up in the saved waypoint set. */
export function cleanTemplateNotes(notes) {
  if (!notes) return null;
  const kept = String(notes)
    .split(/\s*(?:\||•)\s*/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s &&
        !/^skipped\s*\(assistance\)$/i.test(s) &&
        !/^estimated\s*\(forgot:/i.test(s)
    );
  return kept.length ? kept.join(' • ') : null;
}

/** The saved-set fields for a day waypoint. Timing/status deliberately absent. */
export function templateFieldsFromWaypoint(wp) {
  return {
    name: String(wp?.address ?? wp?.name ?? '').trim(),
    sequence_number: seqOf(wp),
    notes: cleanTemplateNotes(wp?.notes),
  };
}

/**
 * Find the template row that a day waypoint came from.
 * Exact sequence+name wins; a lone row at that sequence is next.
 * Returns null when there is no safe match (never guess between
 * different stops that happen to share a sequence number).
 */
export function findTemplateMatch(templates, wp) {
  const rows = Array.isArray(templates) ? templates : [];
  const seq = seqOf(wp);
  const name = normName(wp?.address ?? wp?.name);
  const atSeq = rows.filter((t) => seqOf(t) === seq);
  if (!atSeq.length) return null;
  const exact = atSeq.filter((t) => normName(t.name) === name);
  if (exact.length) return exact[0];
  if (atSeq.length === 1) return atSeq[0];
  return null;
}

/** Same rule, other direction: the today row for a saved template row. */
export function findTodayMatch(todayWaypoints, template) {
  const rows = Array.isArray(todayWaypoints) ? todayWaypoints : [];
  const seq = seqOf(template);
  const name = normName(template?.name);
  const atSeq = rows.filter((w) => seqOf(w) === seq);
  if (!atSeq.length) return null;
  const exact = atSeq.filter((w) => normName(w.address) === name);
  if (exact.length) return exact[0];
  if (atSeq.length === 1) return atSeq[0];
  return null;
}

export function hasExactTemplate(templates, wp) {
  const fields = templateFieldsFromWaypoint(wp);
  return (templates || []).some(
    (t) => seqOf(t) === fields.sequence_number && normName(t.name) === normName(fields.name)
  );
}

/** Template rows beyond the first at each sequence number (setup cleanup). */
export function duplicateTemplateRows(templates) {
  const seen = new Set();
  const dupes = [];
  for (const t of templates || []) {
    const seq = seqOf(t);
    if (seen.has(seq)) dupes.push(t);
    else seen.add(seq);
  }
  return dupes;
}

/**
 * Conservative first-open rule: only a route that has nothing but the
 * 4 anchors (or nothing yet). A route with real stops on it is never nagged.
 */
export function isAnchorsOnly(waypoints) {
  const rows = Array.isArray(waypoints) ? waypoints : [];
  if (rows.length > ANCHOR_WAYPOINTS.length) return false;
  const anchorSeqs = new Set(ANCHOR_WAYPOINTS.map((a) => a.sequence_number));
  return rows.every((w) => anchorSeqs.has(seqOf(w)));
}

/** Next free sequence between the anchors, for the Add form. */
export function nextFreeSequence(rows) {
  const used = new Set((rows || []).map(seqOf));
  for (let n = 2; n < 98; n += 1) if (!used.has(n)) return n;
  let n = 100;
  while (used.has(n)) n += 1;
  return n;
}
