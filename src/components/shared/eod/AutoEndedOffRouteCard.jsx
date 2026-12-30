import { useState } from 'react';
import Card from '../Card';
import { offRouteService } from '../../../services/offRouteService';

// AutoEndedOffRouteCard (build .110, checklist item 114)
//
// The End of Day Report's flag for off-route sessions the APP
// ended on its own: the Work Off Route 3x auto-end, and the End
// Tour backstop that ends a still-running session as the tour
// closes. Before build .110 the modal's auto-ended screen
// claimed this flag existed when nothing was recorded at all;
// now the end is real, the row carries metadata.auto_ended, and
// this card is the surface the claim pointed at. The carrier
// can correct the recorded minutes here: saving rewrites the
// row's duration and end time (offRouteService
// .updateOffRouteDuration), the same record the day's totals
// were computed from.
export default function AutoEndedOffRouteCard({ items }) {
  const [drafts, setDrafts] = useState({});
  const [savedIds, setSavedIds] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState(null);

  if (!Array.isArray(items) || items.length === 0) return null;

  const nameFor = (item) => {
    const base = item.code === '732' ? 'Collections (732)' : 'Relay assistance (736)';
    return item.helpingRoute ? `${base} for Route ${item.helpingRoute}` : base;
  };

  const reasonFor = (item) => {
    if (item.reason === 'three_x_expected') return 'It ran to 3 times the expected time, so the app ended it.';
    if (item.reason === 'end_tour') return 'It was still running when you ended the tour, so the app ended it.';
    return 'The app ended it because it was still running.';
  };

  const handleSave = async (item) => {
    const raw = drafts[item.id];
    const minutes = Math.round(Number(raw));
    if (!Number.isFinite(minutes) || minutes < 0) {
      setError('Enter the minutes as a number, 0 or more.');
      return;
    }
    setSavingId(item.id);
    setError(null);
    try {
      await offRouteService.updateOffRouteDuration(item.id, minutes);
      item.minutes = minutes;
      setSavedIds((prev) => ({ ...prev, [item.id]: true }));
    } catch (e) {
      console.error('Failed to correct auto-ended off-route minutes:', e);
      setError('Could not save that fix. Check your connection and try again.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Card className="p-4 border-2 border-amber-400 bg-amber-50">
      <h3 className="text-base font-bold text-amber-900 mb-1">⏱️ Off-route work the app ended for you</h3>
      <p className="text-sm text-amber-800 mb-3">
        These timers were still running, so the app ended them and recorded the time below. If the minutes are wrong, fix them here.
      </p>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.id || `${item.code}-${item.startTime}`} className="bg-white rounded-lg border border-amber-200 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-gray-900">{nameFor(item)}</span>
              <span className="text-sm font-bold text-gray-900">{item.minutes} min recorded</span>
            </div>
            <p className="text-sm text-gray-600 mt-1">{reasonFor(item)}</p>
            <div className="flex items-center gap-2 mt-2">
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={drafts[item.id] ?? String(item.minutes)}
                onChange={(e) => {
                  setDrafts((prev) => ({ ...prev, [item.id]: e.target.value }));
                  setSavedIds((prev) => ({ ...prev, [item.id]: false }));
                }}
                className="w-24 px-3 py-2 border border-gray-300 rounded-lg text-base"
                aria-label={`Minutes for ${nameFor(item)}`}
              />
              <span className="text-sm text-gray-600">minutes</span>
              <button
                onClick={() => handleSave(item)}
                disabled={savingId === item.id}
                className="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-50"
              >
                {savingId === item.id ? 'Saving...' : 'Save'}
              </button>
              {savedIds[item.id] && <span className="text-sm font-semibold text-green-700">Saved ✓</span>}
            </div>
          </div>
        ))}
      </div>
      {error && <p className="text-sm text-red-700 mt-2">{error}</p>}
    </Card>
  );
}
