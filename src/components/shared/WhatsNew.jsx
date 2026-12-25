import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import { supabase } from '../../lib/supabase';
import { RELEASES, currentRelease, hasSeen, markSeen, shouldShowWhatsNew } from '../../whatsNew';

export function WhatsNewModal({ onClose, showPast = false }) {
  const releases = showPast ? RELEASES : [currentRelease];
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[85vh] overflow-auto rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog" aria-label="What's new"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold text-gray-900">What’s new</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 text-gray-500 hover:text-gray-800">
            <X className="w-5 h-5" />
          </button>
        </div>
        {releases.map((r) => (
          <div key={r.id} className="mt-3">
            <p className="text-xs text-gray-500">{r.date}</p>
            <ul className="mt-2 space-y-2.5">
              {r.bullets.map((b) => (
                <li key={b} className="flex gap-2 text-sm text-gray-800">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <Button className="w-full mt-5" onClick={onClose}>Got it</Button>
        <p className="text-[11px] text-gray-500 text-center mt-2">
          You can read this again in Settings, at the bottom.
        </p>
        {!showPast && (
          <p className="text-[11px] text-gray-500 text-center mt-1">
            See everything that changed: Settings, What’s New.
          </p>
        )}
      </div>
    </div>
  );
}

// Once per release, after sign-in, established carriers only. Never blocks
// loading: the check runs behind the app and any error means no popup.
export default function WhatsNewGate({ user }) {
  const [open, setOpen] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const storage = typeof window !== 'undefined' ? window.localStorage : null;
      const seen = hasSeen(storage, userId, currentRelease.id);
      if (seen) return;
      let hasRoutes = false;
      let checkFailed = false;
      try {
        const { data, error } = await supabase
          .from('routes').select('id').eq('user_id', userId).limit(1);
        if (error) throw error;
        hasRoutes = (data || []).length > 0;
      } catch {
        checkFailed = true;
      }
      if (cancelled) return;
      if (!checkFailed && !hasRoutes) {
        markSeen(storage, userId, currentRelease.id); // brand new: skip for good
        return;
      }
      if (shouldShowWhatsNew({ userId, seen, hasRoutes, checkFailed })) setOpen(true);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  if (!open) return null;
  const close = () => {
    markSeen(window.localStorage, userId, currentRelease.id);
    setOpen(false);
  };
  return <WhatsNewModal onClose={close} />;
}
