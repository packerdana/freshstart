/**
 * dayNotes — pure logic for private carrier day notes (Dana, Dec 18, 2026).
 *
 * Notes are the carrier's own record: a supervisor conversation, an angry
 * customer, a safety problem, written while it is fresh. They never feed
 * predictions, never appear on a supervisor-facing screen or in a 3996 /
 * morning export, and the only export is the carrier's own timeline here.
 */

export const NOTE_TAGS = [
  { id: 'supervisor', label: 'Supervisor' },
  { id: 'customer', label: 'Customer' },
  { id: 'safety', label: 'Safety' },
  { id: 'route', label: 'Route' },
  { id: 'other', label: 'Other' },
];

export const noteTagLabel = (tag) =>
  NOTE_TAGS.find((t) => t.id === tag)?.label || 'Other';

/** A note counts as edited only when updated_at is meaningfully later. */
export function isEditedNote(note) {
  if (!note?.created_at || !note?.updated_at) return false;
  return new Date(note.updated_at).getTime() - new Date(note.created_at).getTime() > 1000;
}

/** Oldest first — a timeline reads in the order things happened. */
export function sortNotesChronological(notes) {
  return [...(notes || [])].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
    || String(a.created_at || '').localeCompare(String(b.created_at || '')));
}

export function notesByDate(notes) {
  const map = new Map();
  for (const n of notes || []) {
    if (!map.has(n.date)) map.set(n.date, []);
    map.get(n.date).push(n);
  }
  for (const [date, list] of map) map.set(date, sortNotesChronological(list));
  return map;
}

export function filterNotes(notes, { tag = 'all', query = '', from = '', to = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  return sortNotesChronological(notes).filter((n) => {
    if (tag !== 'all' && n.tag !== tag) return false;
    if (from && n.date < from) return false;
    if (to && n.date > to) return false;
    if (!q) return true;
    return [n.who, n.body, n.witnesses, n.route_label, noteTagLabel(n.tag), n.date]
      .some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function localDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
}

function dayLabel(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  if (!y || !m || !d) return String(dateStr);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
}

/**
 * Clean readable timeline for a steward. Facts only, in order, with when
 * each note was written — and when it was edited, if it was. Hiding an
 * edit would hurt the carrier's credibility, not help it.
 */
export function notesToTimelineText(notes, { title = 'My notes' } = {}) {
  const list = sortNotesChronological(notes);
  const lines = [title, '='.repeat(Math.max(title.length, 8)), ''];
  if (!list.length) {
    lines.push('No notes.', '');
    return lines.join('\n');
  }
  lines.push(`${list.length} note${list.length === 1 ? '' : 's'}, ${list[0].date} to ${list[list.length - 1].date}`, '');
  let currentDate = null;
  for (const n of list) {
    if (n.date !== currentDate) {
      currentDate = n.date;
      lines.push(dayLabel(n.date), '-'.repeat(dayLabel(n.date).length), '');
    }
    lines.push(`[${noteTagLabel(n.tag)}]${n.who ? ` ${n.who}` : ''}${n.route_label ? `  (Route ${n.route_label})` : ''}`);
    lines.push(`Written: ${localDateTime(n.created_at)}${isEditedNote(n) ? `  ·  Edited: ${localDateTime(n.updated_at)}` : ''}`);
    lines.push('');
    lines.push(String(n.body || '').trim());
    if (n.witnesses) lines.push('', `Witnesses: ${n.witnesses}`);
    lines.push('');
  }
  return lines.join('\n');
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function notesToCsv(notes) {
  const rows = [['date', 'written_at', 'edited_at', 'tag', 'who', 'route', 'what_happened', 'witnesses']];
  for (const n of sortNotesChronological(notes)) {
    rows.push([
      n.date, n.created_at || '', isEditedNote(n) ? n.updated_at : '',
      noteTagLabel(n.tag), n.who || '', n.route_label || '', n.body || '', n.witnesses || '',
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
