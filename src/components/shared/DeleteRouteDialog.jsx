import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import Input from './Input';
import useRouteStore from '../../stores/routeStore';
import { getRouteDeletePreview } from '../../services/routeDeleteService';
import {
  ROUTE_DELETE_ONLY_ROUTE_TEXT,
  routeDeleteBlocker,
  routeDeleteBlockerText,
  routeDeleteConfirmText,
  routeNumberMatches,
} from '../../utils/routeDelete';

/**
 * The one route-delete confirmation, shared by the Routes
 * screen and Settings (checklist item 51, team proposal
 * Dec 27, 2026). It replaces the Routes screen's expiring
 * 3-second arm and native window.prompt, and Settings' native
 * confirm, with a dialog the app controls: it loads what the
 * delete will actually cost (the preview), states the guard
 * refusals in the open when one applies, and asks the carrier
 * to type the route number in-app before the shared delete
 * runs. Nothing is removed until that confirm tap, and the
 * delete itself is the store's, which is the one
 * implementation in services/routeDeleteService.js.
 */
export default function DeleteRouteDialog({ route, onClose, onDeleted }) {
  const currentRouteId = useRouteStore((s) => s.currentRouteId);
  const deleteRoute = useRouteStore((s) => s.deleteRoute);

  const [preview, setPreview] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const routeId = route?.id || null;
  const routeNumber = route?.routeNumber || route?.route_number || '';

  useEffect(() => {
    let live = true;
    if (!routeId) return undefined;
    setPreview(null);
    setLoadError('');
    getRouteDeletePreview(routeId)
      .then((p) => { if (live) setPreview(p); })
      .catch((e) => { if (live) setLoadError(e?.message || String(e)); });
    return () => { live = false; };
  }, [routeId]);

  if (!route) return null;

  const blocker = preview
    ? routeDeleteBlocker({
        isCurrentRoute: routeId === currentRouteId,
        hasUnfinishedDay: preview.hasUnfinishedDay,
      })
    : null;
  const canDelete =
    !!preview && !blocker && routeNumberMatches(typed, preview.routeNumber || routeNumber);

  const handleClose = () => {
    if (!deleting) onClose();
  };

  const handleDelete = async () => {
    if (!canDelete || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await deleteRoute(routeId);
      onDeleted?.();
      onClose();
    } catch (e) {
      setError(e?.message || String(e));
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-6 border-b border-gray-200 flex-shrink-0">
          <h2 className="text-xl font-semibold text-gray-800">
            {blocker ? 'This route cannot be deleted yet' : `Delete Route ${routeNumber}?`}
          </h2>
          <button
            onClick={handleClose}
            disabled={deleting}
            className="text-gray-400 hover:text-gray-600 disabled:opacity-50"
          >
            <X size={24} />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto overscroll-contain">
          {!preview && !loadError && (
            <p className="text-sm text-gray-600">Checking what this route holds...</p>
          )}

          {loadError && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
              {loadError}
            </div>
          )}

          {preview && blocker && (
            <p className="text-sm text-gray-700">{routeDeleteBlockerText(blocker)}</p>
          )}

          {preview && !blocker && (
            <>
              <p className="text-sm text-gray-700">
                {routeDeleteConfirmText({ routeNumber: preview.routeNumber || routeNumber, historyDays: preview.historyDays })}
              </p>
              {preview.isOnlyRoute && (
                <p className="text-sm font-medium text-gray-800">{ROUTE_DELETE_ONLY_ROUTE_TEXT}</p>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Type the route number ({preview.routeNumber || routeNumber}) to confirm
                </label>
                <Input
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={preview.routeNumber || routeNumber}
                  disabled={deleting}
                />
              </div>
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex gap-3 p-6 border-t border-gray-200 flex-shrink-0">
          <Button variant="secondary" className="flex-1" onClick={handleClose} disabled={deleting}>
            Cancel
          </Button>
          {preview && !blocker && (
            <Button
              variant="danger"
              className="flex-1"
              onClick={handleDelete}
              disabled={!canDelete || deleting}
            >
              {deleting ? 'Deleting...' : 'Delete this route'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
