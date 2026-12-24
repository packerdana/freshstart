import { useEffect, useMemo, useState } from 'react';
import { NotebookPen, Pencil, Trash2, Download, Lock, X } from 'lucide-react';
import Card from './Card';
import Button from './Button';
import { NOTE_TAGS, noteTagLabel, isEditedNote, filterNotes, notesToTimelineText, notesToCsv } from '../../utils/dayNotes';
import { createDayNote, updateDayNote, deleteDayNote } from '../../services/dayNotesService';
import useDictation from '../../hooks/useDictation';
import DictationButton from './DictationButton';

/**
 * Private day notes UI (Dana, Dec 18, 2026).
 *
 * Note content renders ONLY here — History and the note modal the carrier
 * opened on purpose. Today gets a small Add Note button and nothing else:
 * no note text, no count, nothing a supervisor looking at the phone in a
 * go-around could read. Notes never feed predictions or any 3996 export.
 */

const TAG_STYLES = {
  supervisor: 'bg-red-50 text-red-700 border-red-200',
  customer: 'bg-amber-50 text-amber-800 border-amber-200',
  safety: 'bg-orange-50 text-orange-800 border-orange-200',
  route: 'bg-blue-50 text-blue-700 border-blue-200',
  other: 'bg-gray-50 text-gray-700 border-gray-200',
};

const when = (ts) => ts
  ? new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  : '';

const dayTitle = (dateStr) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return y ? new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : dateStr;
};

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DayNoteModal({ isOpen, onClose, date, routeId, routeLabel, note = null, onSaved }) {
  const [form, setForm] = useState({ date: '', tag: 'supervisor', who: '', body: '', witnesses: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  // Dictation (Dana, Dec 24, 2026): the same mic as the Texts
  // composer, on the "What happened" box, so a carrier can talk a
  // note out while it is fresh. It writes into form.body through
  // the same state the textarea uses; only final results commit,
  // and the note saves exactly as it did before, on Save.
  const bodyDictation = useDictation({
    value: form.body,
    onChange: (v) => setForm((f) => ({ ...f, body: v })),
  });

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setForm(note
      ? { date: note.date, tag: note.tag, who: note.who || '', body: note.body || '', witnesses: note.witnesses || '' }
      : { date: date || '', tag: 'supervisor', who: '', body: '', witnesses: '' });
  }, [isOpen, date, note]);

  if (!isOpen) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        routeId: note ? note.route_id : routeId,
        routeLabel: note ? note.route_label : routeLabel,
      };
      const saved = note ? await updateDayNote(note.id, payload) : await createDayNote(payload);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      // Keep the modal and the carrier's words on screen. A note that did
      // not save must never look saved.
      setError(e?.message || 'This note did not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-50 p-4">
      <Card className="max-w-md w-full max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between mb-1">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <NotebookPen className="w-5 h-5" /> {note ? 'Edit note' : 'Add a note'}
          </h3>
          <button onClick={onClose} aria-label="Close" className="p-1 text-gray-500"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-gray-500 mb-4 flex items-start gap-1.5">
          <Lock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          Private to your account. It shows in History only, never on your
          morning number. Write the facts and the exact words while it is fresh.
        </p>

        <label className="block text-sm font-medium text-gray-700 mb-1">Day it happened</label>
        <input type="date" value={form.date} onChange={set('date')}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3" />

        <label className="block text-sm font-medium text-gray-700 mb-1">What kind</label>
        <div className="flex flex-wrap gap-2 mb-3">
          {NOTE_TAGS.map((t) => (
            <button key={t.id} onClick={() => setForm((f) => ({ ...f, tag: t.id }))}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border ${form.tag === t.id ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300'}`}>
              {t.label}
            </button>
          ))}
        </div>

        <label className="block text-sm font-medium text-gray-700 mb-1">Who <span className="text-gray-400 font-normal">(optional)</span></label>
        <input value={form.who} onChange={set('who')} placeholder="Supervisor's name, address, whoever it was"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3" />

        <div className="flex items-center justify-between gap-2 mb-1">
          <label className="block text-sm font-medium text-gray-700">What happened, and what was said</label>
          {bodyDictation.supported && (
            <DictationButton listening={bodyDictation.listening} error={bodyDictation.error} toggle={bodyDictation.toggle} />
          )}
        </div>
        <textarea value={bodyDictation.displayValue} onChange={set('body')} rows={6}
          placeholder={'Time, place, and the exact words as close as you can. Example: 7:42 AM at my case. He said, "..." I said, "..."'}
          className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3" />

        <label className="block text-sm font-medium text-gray-700 mb-1">Witnesses <span className="text-gray-400 font-normal">(optional)</span></label>
        <input value={form.witnesses} onChange={set('witnesses')} placeholder="Who else heard or saw it"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-4" />

        {note && (
          <p className="text-xs text-gray-500 mb-3">
            First written {when(note.created_at)}. Editing keeps that time and marks the note edited.
          </p>
        )}
        {error && <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">{error}</p>}

        <div className="flex gap-3">
          <Button onClick={onClose} variant="secondary" className="flex-1" disabled={saving}>Cancel</Button>
          <Button onClick={save} className="flex-1" disabled={saving || !form.body.trim()}>
            {saving ? 'Saving…' : note ? 'Save changes' : 'Save note'}
          </Button>
        </div>
      </Card>
    </div>
  );
}

function NoteCard({ note, onEdit, onChanged, showDate = false }) {
  const remove = async () => {
    if (!window.confirm(`Delete this ${noteTagLabel(note.tag).toLowerCase()} note from ${dayTitle(note.date)}? This cannot be undone.`)) return;
    try {
      await deleteDayNote(note.id);
      onChanged?.();
    } catch (e) {
      alert(e?.message || 'Could not delete that note.');
    }
  };
  return (
    <div className="border border-gray-200 rounded-lg p-3 bg-white">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${TAG_STYLES[note.tag] || TAG_STYLES.other}`}>
            {noteTagLabel(note.tag)}
          </span>
          {note.who && <span className="text-sm font-semibold text-gray-900">{note.who}</span>}
          {note.route_label && <span className="text-xs text-gray-500">Route {note.route_label}</span>}
        </div>
        <div className="flex gap-1 flex-shrink-0">
          <button onClick={() => onEdit(note)} aria-label="Edit note" className="p-1.5 text-gray-500 hover:text-gray-900"><Pencil className="w-4 h-4" /></button>
          <button onClick={remove} aria-label="Delete note" className="p-1.5 text-gray-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
        </div>
      </div>
      {showDate && <p className="text-xs font-medium text-gray-700 mt-1">{dayTitle(note.date)}</p>}
      <p className="text-sm text-gray-800 whitespace-pre-wrap mt-2">{note.body}</p>
      {note.witnesses && <p className="text-xs text-gray-600 mt-2"><span className="font-semibold">Witnesses:</span> {note.witnesses}</p>}
      <p className="text-[11px] text-gray-400 mt-2">
        Written {when(note.created_at)}{isEditedNote(note) ? ` · edited ${when(note.updated_at)}` : ''}
      </p>
    </div>
  );
}

const NotSetUp = () => (
  <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
    Notes are not turned on at the server yet, so nothing can be saved here
    yet. Your history is untouched.
  </p>
);

/** One day's notes, inside that day's History card. */
export function DayNotesBlock({ date, notes, notSetUp, routeId, routeLabel, onChanged }) {
  const [modal, setModal] = useState(null); // 'new' | note
  return (
    <div className="mt-3" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
          <NotebookPen className="w-4 h-4" /> My notes{notes.length ? ` (${notes.length})` : ''}
        </h4>
        {!notSetUp && (
          <button onClick={() => setModal('new')} className="text-sm font-medium text-blue-700">+ Add note</button>
        )}
      </div>
      {notSetUp ? <NotSetUp /> : notes.length === 0 ? (
        <p className="text-xs text-gray-400">No notes this day. Supervisor talk, an angry customer, a safety problem — write it while it is fresh.</p>
      ) : (
        <div className="space-y-2">
          {notes.map((n) => <NoteCard key={n.id} note={n} onEdit={setModal} onChanged={onChanged} />)}
        </div>
      )}
      <DayNoteModal isOpen={!!modal} onClose={() => setModal(null)} date={date}
        routeId={routeId} routeLabel={routeLabel}
        note={modal && modal !== 'new' ? modal : null} onSaved={onChanged} />
    </div>
  );
}

/** History > Notes: the whole timeline, searchable, exportable for a steward. */
export function NotesTimelineView({ notes, notSetUp, loading, routeId, routeLabel, today, onChanged }) {
  const [tag, setTag] = useState('all');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modal, setModal] = useState(null);
  const shown = useMemo(() => filterNotes(notes, { tag, query, from, to }), [notes, tag, query, from, to]);
  const stamp = today || '';

  if (loading) return <Card><p className="text-center text-gray-600 py-6">Loading your notes…</p></Card>;
  if (notSetUp) return <Card><NotSetUp /></Card>;

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Lock className="w-4 h-4" /> My notes</h3>
            <p className="text-xs text-gray-500 mt-0.5">Private to your account. Never on your morning number, never in a 3996.</p>
          </div>
          <Button onClick={() => setModal('new')} className="flex-shrink-0">+ Add note</Button>
        </div>
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search notes, names, witnesses…"
          className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-3" />
        <div className="flex flex-wrap gap-2 mb-3">
          {[{ id: 'all', label: 'All' }, ...NOTE_TAGS].map((t) => (
            <button key={t.id} onClick={() => setTag(t.id)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium ${tag === t.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-gray-500">From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full px-2 py-1.5 border border-gray-300 rounded-lg mt-1 text-sm text-gray-900" />
          </label>
          <label className="text-xs text-gray-500">To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full px-2 py-1.5 border border-gray-300 rounded-lg mt-1 text-sm text-gray-900" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <span className="text-xs text-gray-500 mr-auto">{shown.length} of {(notes || []).length} note{(notes || []).length === 1 ? '' : 's'}</span>
          <Button variant="secondary" disabled={!shown.length}
            onClick={() => download(`my-notes-${stamp}.txt`, notesToTimelineText(shown), 'text/plain;charset=utf-8')}>
            <span className="flex items-center gap-1.5"><Download className="w-4 h-4" /> Timeline (.txt)</span>
          </Button>
          <Button variant="secondary" disabled={!shown.length}
            onClick={() => download(`my-notes-${stamp}.csv`, notesToCsv(shown), 'text/csv;charset=utf-8')}>
            CSV
          </Button>
        </div>
        <p className="text-[11px] text-gray-400 mt-2">Export gives you the notes shown above, in order, to hand your steward. Nothing is sent anywhere.</p>
      </Card>

      {shown.length === 0 ? (
        <Card><p className="text-center text-sm text-gray-500 py-6">
          {(notes || []).length ? 'No notes match that.' : 'No notes yet. Add one here, on Office, or on any day in History.'}
        </p></Card>
      ) : shown.map((n) => (
        <NoteCard key={n.id} note={n} onEdit={setModal} onChanged={onChanged} showDate />
      ))}

      <DayNoteModal isOpen={!!modal} onClose={() => setModal(null)} date={today}
        routeId={routeId} routeLabel={routeLabel}
        note={modal && modal !== 'new' ? modal : null} onSaved={onChanged} />
    </div>
  );
}
