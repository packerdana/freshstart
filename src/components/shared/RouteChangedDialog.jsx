import { useState } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import Input from './Input';
import useRouteStore from '../../stores/routeStore';
import { getLocalDateString } from '../../utils/time';
import {
  ROUTE_CHANGE_DATE_HELP,
  ROUTE_CHANGE_DATE_LABEL,
  ROUTE_CHANGE_EVALUATED_TEXT,
  ROUTE_CHANGE_INTRO_TEXT,
  ROUTE_CHANGE_NOT_COUNTED_HELP,
  ROUTE_CHANGE_NOT_COUNTED_LABEL,
  ROUTE_CHANGE_STOPS_HELP,
  ROUTE_CHANGE_STOPS_LABEL,
  normalizeStreetResetDate,
  routeChangeExistingStampText,
  routeChangeSavedText,
  validateRouteChange,
} from '../../utils/routeChange';

/**
 * "My route changed" (checklist item 52, team proposal
 * Dec 27, 2026): the Settings route card's flow for a route
 * adjustment. The carrier names the first day on the changed
 * route and re-answers the total stops question; the write
 * (services/routeChangeService.js, reached through the store)
 * stamps street_reset_date on the route and saves the count.
 *
 * What the stamp does, stated in the dialog before it saves:
 * street learning restarts from that date, office history
 * and pace do not move, and old days stay in History marked
 * before the change. The stops answer is required because
 * boxholder credit prices off it; a carrier who has not
 * counted yet says so, which clears the old count and puts
 * boxholders on the footage path instead of pricing them
 * off stops the route no longer has.
 *
 * After saving, the flow offers the waypoint wizard for the
 * new stop list. Old waypoints and old days are archived in
 * place, never deleted by this flow.
 */
export default function RouteChangedDialog({ route, onClose, onSaved }) {
  const applyRouteChange = useRouteStore((s) => s.applyRouteChange);

  const existingStamp = normalizeStreetResetDate(route?.streetResetDate ?? route?.street_reset_date);
  const [dateStr, setDateStr] = useState(existingStamp || getLocalDateString());
  const [stopsText, setStopsText] = useState(
    route?.stops != null ? String(route.stops) : ''
  );
  const [notCounted, setNotCounted] = useState(route?.stops == null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedStamp, setSavedStamp] = useState(null);

  if (!route) return null;

  const routeNumber = route?.routeNumber || route?.route_number || '';
  const hasEvaluated = route?.evaluatedStreetTime != null || route?.evaluated_street_time != null;
  const judged = validateRouteChange({ dateStr, stopsText, notCounted });
  const canSave = !judged.error && !saving;

  const handleClose = () => {
    if (!saving) onClose();
  };

  const handleSave = async () => {
    if (!canSave) {
      if (judged.error) setError(judged.error);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await applyRouteChange(route.id, {
        streetResetDate: judged.streetResetDate,
        stops: judged.stops,
      });
      setSavedStamp(saved.streetResetDate);
      setSaving(false);
    } catch (e) {
      setError(e?.message || String(e));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-6 border-b border-gray-200 flex-shrink-0">
          <h2 className="text-xl font-semibold text-gray-800">
            My route changed{routeNumber ? ` (Route ${routeNumber})` : ''}
          </h2>
          <button
            onClick={handleClose}
            disabled={saving}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-50"
          >
            <X size={24} />
          </button>
        </div>

        {savedStamp ? (
          <>
            <div className="p-6 space-y-4 overflow-y-auto overscroll-contain">
              <p className="text-sm text-gray-700">{routeChangeSavedText(savedStamp)}</p>
              <p className="text-sm text-gray-700">
                Your stop list is the other half of a route change. Build the new one
                now and it governs from the change date; your old stops stay on your
                old days, untouched.
              </p>
            </div>
            <div className="flex gap-3 p-6 border-t border-gray-200 flex-shrink-0">
              <Button variant="secondary" className="flex-1" onClick={() => onSaved?.({ openWaypoints: false })}>
                Done
              </Button>
              <Button className="flex-1" onClick={() => onSaved?.({ openWaypoints: true })}>
                Update my stop list
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="p-6 space-y-4 overflow-y-auto overscroll-contain">
              <p className="text-sm text-gray-700">{ROUTE_CHANGE_INTRO_TEXT}</p>

              {existingStamp && (
                <p className="text-sm font-medium text-gray-800">
                  {routeChangeExistingStampText(existingStamp)}
                </p>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {ROUTE_CHANGE_DATE_LABEL}
                </label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => setDateStr(e.target.value)}
                  disabled={saving}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <p className="text-xs text-gray-500 mt-1">{ROUTE_CHANGE_DATE_HELP}</p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {ROUTE_CHANGE_STOPS_LABEL}
                </label>
                <Input
                  type="number"
                  value={stopsText}
                  onChange={(e) => setStopsText(e.target.value)}
                  placeholder="e.g., 450"
                  disabled={saving || notCounted}
                />
                <p className="text-xs text-gray-500 mt-1">{ROUTE_CHANGE_STOPS_HELP}</p>
                <label className="flex items-start gap-2 mt-3">
                  <input
                    type="checkbox"
                    checked={notCounted}
                    onChange={(e) => setNotCounted(e.target.checked)}
                    disabled={saving}
                    className="mt-0.5"
                  />
                  <span className="text-sm text-gray-700">
                    {ROUTE_CHANGE_NOT_COUNTED_LABEL}
                    <span className="block text-xs text-gray-500 mt-0.5">
                      {ROUTE_CHANGE_NOT_COUNTED_HELP}
                    </span>
                  </span>
                </label>
              </div>

              {hasEvaluated && (
                <p className="text-sm text-gray-700">{ROUTE_CHANGE_EVALUATED_TEXT}</p>
              )}

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
                  {error}
                </div>
              )}
            </div>

            <div className="flex gap-3 p-6 border-t border-gray-200 flex-shrink-0">
              <Button variant="secondary" className="flex-1" onClick={handleClose} disabled={saving}>
                Cancel
              </Button>
              <Button className="flex-1" onClick={handleSave} disabled={!canSave}>
                {saving ? 'Saving...' : 'Save the change'}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
