import { useCallback, useEffect, useState } from 'react';
import { X, Plus, Trash2, ChevronUp, ChevronDown } from 'lucide-react';
import Button from './Button';
import {
  getTemplatesForRoute,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  bulkCreateTemplates,
} from '../../services/waypointTemplateService';
import {
  getWaypointsForRoute,
  createWaypoint,
  updateWaypoint,
  deleteWaypoint,
} from '../../services/waypointsService';
import {
  ANCHOR_WAYPOINTS,
  duplicateTemplateRows,
  findTodayMatch,
  nextFreeSequence,
} from '../../utils/waypointTemplateSync';
import {
  USUAL_PAUSE_SLOTS,
  USUAL_PAUSE_LABELS,
  BEFORE_FIRST_STOP,
  normalizeUsualPauses,
  slotAfterSequence,
  slotBeforeFirstStop,
  usualPauseLine,
  usualPauseBeforeFirstLine,
  withUsualPause,
  swapUsualPauseSequences,
} from '../../utils/usualPauses';
import useRouteStore from '../../stores/routeStore';
import { getLocalDateString } from '../../utils/time';

/**
 * Settings > My Routes > a route > Waypoints.
 *
 * This edits the route's SAVED stops, the set that loads by itself each
 * day. Today is kept in step only where that cannot hurt a day already
 * being run:
 *  - a stop added here also appears today (pending), if today is started
 *  - a rename / reorder updates the matching today stop's name and
 *    sequence only, never its status or delivery time
 *  - a deleted stop is removed today only if it is still pending with
 *    no delivery time; a stop already tapped stays on today, and is
 *    simply gone next time
 */
export default function RouteWaypointSetupModal({ route, onClose }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState(null); // template row or 'new'
  const [form, setForm] = useState({ name: '', sequence_number: 2, notes: '', usualPause: '' });
  // Usual breaks and lunch (Dec 27, 2026): this route's anchored
  // marks, { break1, lunch, break2 } of sequence numbers or null.
  const [anchors, setAnchors] = useState(() => normalizeUsualPauses(route?.usualPauses));

  const routeId = route?.id;

  // Save a new set of marks through the store, so the prediction
  // screens see them without a reload. A failure (for example the
  // database column is not there yet) is said plainly and never
  // undoes the stop change that went with it.
  const saveAnchors = async (next) => {
    try {
      const saved = await useRouteStore.getState().setRouteUsualPauses(routeId, next);
      setAnchors(saved);
      return true;
    } catch (e) {
      console.warn('[waypoint setup] usual pause save failed:', e?.message || e);
      setMsg('Your stop saved, but the usual break and lunch marks did not. They need a small app update on our side first; your stops are fine.');
      return false;
    }
  };

  // The before-first-stop position (Dec 27, 2026): a pause that sits
  // before the first stop on the list, like a break taken after
  // loading and before leaving the office. It belongs to no stop, so
  // it is set on its own row above the list. Picking a slot that is
  // marked after a stop moves it here, the same takeover rule as
  // everywhere else; picking "No usual pause" clears it.
  const saveBeforeFirst = async (slot) => {
    let next = anchors;
    if (slot) {
      next = withUsualPause(next, slot, BEFORE_FIRST_STOP);
    } else {
      const held = slotBeforeFirstStop(anchors);
      if (held) next = withUsualPause(next, held, null);
    }
    if (JSON.stringify(next) === JSON.stringify(anchors)) return;
    setBusy(true);
    try { await saveAnchors(next); } finally { setBusy(false); }
  };

  const reload = useCallback(async () => {
    if (!routeId) return;
    setLoading(true);
    try {
      setTemplates(await getTemplatesForRoute(routeId));
    } catch (e) {
      setMsg(e?.message || 'Could not load this route’s waypoints.');
    } finally {
      setLoading(false);
    }
  }, [routeId]);

  useEffect(() => { reload(); }, [reload]);

  if (!route) return null;

  const todayRows = async () => {
    try { return await getWaypointsForRoute(routeId, getLocalDateString()); }
    catch { return []; }
  };

  // Today-sync is best effort: the saved set is already updated, and a
  // failure here must never undo it or block the carrier.
  const syncToday = async (fn) => {
    try { await fn(await todayRows()); }
    catch (e) { console.warn('[waypoint setup] today sync skipped:', e?.message || e); }
  };

  const startAdd = () => {
    setEditing('new');
    setForm({ name: '', sequence_number: nextFreeSequence(templates), notes: '', usualPause: '' });
    setMsg('');
  };

  const startEdit = (t) => {
    setEditing(t);
    setForm({
      name: t.name || '',
      sequence_number: t.sequence_number,
      notes: t.notes || '',
      usualPause: slotAfterSequence(anchors, t.sequence_number) || '',
    });
    setMsg('');
  };

  const saveForm = async () => {
    const name = form.name.trim();
    if (!name) { setMsg('Give the stop a name or address first.'); return; }
    const fields = {
      name,
      sequence_number: Number(form.sequence_number) || 0,
      notes: form.notes.trim() || null,
    };
    setBusy(true);
    try {
      if (editing === 'new') {
        const created = await createTemplate({ route_id: routeId, ...fields });
        await syncToday(async (today) => {
          if (today.length && !findTodayMatch(today, created)) {
            await createWaypoint({
              route_id: routeId,
              date: getLocalDateString(),
              address: fields.name,
              sequence_number: fields.sequence_number,
              notes: fields.notes,
              status: 'pending',
              delivery_time: null,
            });
          }
        });
      } else {
        const before = editing;
        await updateTemplate(before.id, fields);
        await syncToday(async (today) => {
          const match = findTodayMatch(today, before);
          // Name and order only. Status and delivery time are the day's.
          if (match) {
            await updateWaypoint(match.id, {
              address: fields.name,
              sequence_number: fields.sequence_number,
            });
          }
        });
      }
      // Usual pause mark, per the form's answer. Editing first
      // clears the mark this stop held, then sets the chosen one at
      // the stop's (possibly new) number, so a mark follows its
      // stop when the stop is renumbered.
      let nextAnchors = anchors;
      if (editing !== 'new') {
        const held = slotAfterSequence(anchors, editing.sequence_number);
        if (held) nextAnchors = withUsualPause(nextAnchors, held, null);
      }
      if (form.usualPause) {
        nextAnchors = withUsualPause(nextAnchors, form.usualPause, fields.sequence_number);
      }
      if (JSON.stringify(nextAnchors) !== JSON.stringify(anchors)) {
        await saveAnchors(nextAnchors);
      }
      setEditing(null);
      await reload();
    } catch (e) {
      setMsg(e?.message || 'Could not save that stop.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t) => {
    if (!confirm(`Remove “${t.name}” from Route ${route.routeNumber}? It will not be there next time you run this route.`)) return;
    setBusy(true);
    try {
      await deleteTemplate(t.id);
      // A usual pause mark on a stop that is gone goes with it.
      const held = slotAfterSequence(anchors, t.sequence_number);
      if (held) await saveAnchors(withUsualPause(anchors, held, null));
      await syncToday(async (today) => {
        const match = findTodayMatch(today, t);
        // A stop already tapped today is history. Leave it on today.
        if (match && match.status !== 'completed' && !match.delivery_time) {
          await deleteWaypoint(match.id);
        }
      });
      await reload();
    } catch (e) {
      setMsg(e?.message || 'Could not remove that stop.');
    } finally {
      setBusy(false);
    }
  };

  const move = async (index, dir) => {
    const other = templates[index + dir];
    const row = templates[index];
    if (!row || !other) return;
    if (Number(row.sequence_number) === Number(other.sequence_number)) {
      setMsg('Those two stops share a number. Edit one number first, then reorder.');
      return;
    }
    setBusy(true);
    try {
      // Swap the two sequence numbers, so the rest of the route keeps
      // the numbers its history was recorded under.
      await updateTemplate(row.id, { sequence_number: other.sequence_number });
      await updateTemplate(other.id, { sequence_number: row.sequence_number });
      // Usual pause marks follow their stops through the swap.
      const swapped = swapUsualPauseSequences(anchors, row.sequence_number, other.sequence_number);
      if (JSON.stringify(swapped) !== JSON.stringify(anchors)) {
        await saveAnchors(swapped);
      }
      await syncToday(async (today) => {
        const a = findTodayMatch(today, row);
        const b = findTodayMatch(today, other);
        if (a) await updateWaypoint(a.id, { sequence_number: other.sequence_number });
        if (b) await updateWaypoint(b.id, { sequence_number: row.sequence_number });
      });
      await reload();
    } catch (e) {
      setMsg(e?.message || 'Could not reorder those stops.');
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const addAnchors = async () => {
    setBusy(true);
    try {
      await bulkCreateTemplates(
        ANCHOR_WAYPOINTS.map((a) => ({
          route_id: routeId, name: a.name, sequence_number: a.sequence_number, notes: null,
        }))
      );
      await reload();
    } catch (e) {
      setMsg(e?.message || 'Could not add the anchors.');
    } finally {
      setBusy(false);
    }
  };

  const dupes = duplicateTemplateRows(templates);
  const removeDupes = async () => {
    if (!confirm(`Remove ${dupes.length} duplicate saved stop(s)? The first stop at each number is kept. Days you already ran are not touched.`)) return;
    setBusy(true);
    try {
      for (const d of dupes) await deleteTemplate(d.id);
      await reload();
    } catch (e) {
      setMsg(e?.message || 'Could not remove the duplicates.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60] p-4">
      <div className="bg-white rounded-lg max-w-lg w-full max-h-[90vh] overflow-y-auto">
        <div className="p-5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xl font-bold text-gray-900">Route {route.routeNumber} waypoints</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">
              <X className="w-6 h-6" />
            </button>
          </div>
          <p className="text-sm text-gray-600 mb-4">
            Waypoints are stops you tap as you get to them, so RouteWise can tell you
            whether you are ahead or behind and when you should finish. These saved
            stops load by themselves every time you run this route. A few is plenty,
            and you can also add one out on the street as you go.
          </p>

          {msg && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">{msg}</p>}

          {loading ? (
            <p className="text-sm text-gray-600 py-6 text-center">Loading stops…</p>
          ) : templates.length === 0 ? (
            <div className="text-center py-6 bg-gray-50 rounded-lg mb-4">
              <p className="text-gray-700 font-medium mb-1">No saved stops yet</p>
              <p className="text-sm text-gray-500 mb-4">
                Start with Leave Post Office, 1st Stop, Last Stop and Return, then add
                your own between them.
              </p>
              <Button onClick={addAnchors} disabled={busy} className="mx-auto">
                Add the 4 anchors
              </Button>
            </div>
          ) : (
            <>
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg mb-2">
              <p className="text-sm font-semibold text-gray-900">Before your first stop</p>
              {slotBeforeFirstStop(anchors) && (
                <p className="text-xs font-semibold text-blue-700">
                  {usualPauseBeforeFirstLine(slotBeforeFirstStop(anchors))}
                </p>
              )}
              <label className="block text-xs font-medium text-gray-600 mt-2">
                Usual pause before your first stop
                <select
                  value={slotBeforeFirstStop(anchors) || ''}
                  onChange={(e) => saveBeforeFirst(e.target.value)}
                  disabled={busy}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="">No usual pause</option>
                  {USUAL_PAUSE_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{USUAL_PAUSE_LABELS[slot]}</option>
                  ))}
                </select>
                <span className="block mt-1 font-normal text-gray-500">
                  Take the same break after loading, before you head out? Mark it
                  once here. That stretch is before your first stop, so it never
                  counted in your pace between stops. RouteWise just knows that
                  slot is your usual one. A day you record it somewhere else, the
                  recorded one counts instead.
                </span>
              </label>
            </div>
            <div className="space-y-2 mb-4">
              {templates.map((t, i) => (
                <div key={t.id} className="flex items-center gap-2 p-3 bg-gray-50 border border-gray-200 rounded-lg">
                  <span className="text-xs font-bold text-gray-500 w-8 flex-shrink-0">#{t.sequence_number}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{t.name}</p>
                    {t.notes && <p className="text-xs text-gray-500 truncate">{t.notes}</p>}
                    {slotAfterSequence(anchors, t.sequence_number) && (
                      <p className="text-xs font-semibold text-blue-700 truncate">
                        {usualPauseLine(slotAfterSequence(anchors, t.sequence_number))}
                      </p>
                    )}
                  </div>
                  <button onClick={() => move(i, -1)} disabled={busy || i === 0} className="p-1.5 text-gray-500 disabled:opacity-30" aria-label="Move earlier">
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button onClick={() => move(i, 1)} disabled={busy || i === templates.length - 1} className="p-1.5 text-gray-500 disabled:opacity-30" aria-label="Move later">
                    <ChevronDown className="w-4 h-4" />
                  </button>
                  <button onClick={() => startEdit(t)} disabled={busy} className="text-xs font-semibold text-blue-700 px-2 py-1.5">
                    Edit
                  </button>
                  <button onClick={() => remove(t)} disabled={busy} className="p-1.5 text-red-600" aria-label={`Remove ${t.name}`}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            </>
          )}

          {editing ? (
            <div className="border border-blue-200 bg-blue-50 rounded-lg p-4 space-y-3 mb-4">
              <p className="text-sm font-bold text-gray-900">{editing === 'new' ? 'Add a stop' : 'Edit stop'}</p>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Address or name, like 1301 28th Street South"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              <label className="block text-xs font-medium text-gray-600">
                Stop number (0 is Leave, 99 is Return)
                <input
                  type="number"
                  min="0"
                  value={form.sequence_number}
                  onChange={(e) => setForm({ ...form, sequence_number: e.target.value })}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                />
              </label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Notes (optional)"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg"
              />
              <label className="block text-xs font-medium text-gray-600">
                Usual pause after this stop
                <select
                  value={form.usualPause}
                  onChange={(e) => setForm({ ...form, usualPause: e.target.value })}
                  className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="">No usual pause</option>
                  {USUAL_PAUSE_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>{USUAL_PAUSE_LABELS[slot]}</option>
                  ))}
                </select>
                <span className="block mt-1 font-normal text-gray-500">
                  If you take the same break or lunch after this stop most days, mark it
                  once here. RouteWise then knows that stretch holds your pause, with no
                  timer to tap. A day you record it somewhere else, the recorded one
                  counts instead.
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditing(null)} className="flex-1">Cancel</Button>
                <Button onClick={saveForm} disabled={busy} className="flex-1">{busy ? 'Saving…' : 'Save stop'}</Button>
              </div>
            </div>
          ) : (
            <Button onClick={startAdd} disabled={busy || loading} className="w-full flex items-center justify-center gap-2 mb-3">
              <Plus className="w-4 h-4" /> Add a stop
            </Button>
          )}

          {dupes.length > 0 && (
            <Button variant="secondary" onClick={removeDupes} disabled={busy} className="w-full mb-3">
              Remove {dupes.length} duplicate saved stop{dupes.length === 1 ? '' : 's'}
            </Button>
          )}

          <p className="text-xs text-gray-500">
            Changes are saved for next time right away. Today is kept in step where it is
            safe: a stop you already tapped today keeps its time, whatever you change here.
          </p>
        </div>
      </div>
    </div>
  );
}
