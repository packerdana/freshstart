import Button from './Button';
import {
  LOAD_FORK_HEADING,
  LOAD_FORK_BODY,
  LOAD_FORK_CASING_LABEL,
  LOAD_FORK_STREET_LABEL,
} from '../../utils/loadFork';

// The Stop Loading fork (build .88, checklist item 86): shown
// when a carrier ends a Load Truck session with his own tap
// from the Office page's load card. (Through build .91 the
// Timers tab's loading screen was a second door; build .92
// closed it.) Same shape as the Back to Office choice, the
// app's established two-door pattern for "a timer just ended
// and two kinds of time could come next." Two big buttons,
// no dismiss: the load is already over when this shows, so
// there is nothing to escape back to.
//
// - Back to casing (722): exactly what ending a load already
//   did. The minutes are banked; morning office time is
//   derived, never sessioned, so nothing needs to start for
//   casing to count. The arm's job is to record that the
//   question was answered "not yet."
// - Out to the street (721): the parent runs the existing
//   Start Route machinery whole (the street arm's landing is
//   the parent's business: the Street page, per Dana's ruling).
export default function LoadForkModal({ open, onBackToCasing, onOutToStreet }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-lg max-w-lg w-full overflow-hidden">
        <div className="p-6">
          <h2 className="text-xl font-bold text-gray-900 mb-2">{LOAD_FORK_HEADING}</h2>
          <p className="text-sm text-gray-600 mb-4">{LOAD_FORK_BODY}</p>

          <div className="space-y-3">
            <Button onClick={onBackToCasing} className="w-full py-4 text-lg">
              {LOAD_FORK_CASING_LABEL}
            </Button>
            <Button onClick={onOutToStreet} variant="secondary" className="w-full py-4 text-lg">
              {LOAD_FORK_STREET_LABEL}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
