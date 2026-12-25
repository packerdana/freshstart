import { useEffect, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';

// The new-message banner (Design's call, Dana approved Dec 23,
// 2026): a slim strip that slides in under the header. NOT a modal:
// it never covers the street bar, never steals a tap, and goes away
// on its own after about 6 seconds untouched. Tapping it opens the
// thread (or the Texts inbox for a multi-thread count); the X
// dismisses it. No sound, no buzz. State lives in
// stores/messageAlertStore.js; the watcher is
// hooks/useMessageAlerts.js.
export default function NewMessageBanner({ banner, onOpen, onDismiss }) {
  const [shown, setShown] = useState(false);

  // Slide in on mount; when the banner's text or count updates in
  // place (more messages arrived), it stays put and the clock
  // below restarts.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!banner) return undefined;
    const t = setTimeout(() => onDismiss?.(), 6000);
    return () => clearTimeout(t);
  }, [banner, onDismiss]);

  if (!banner) return null;

  return (
    <div
      className={`mx-4 mt-3 transition-all duration-300 ${
        shown ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
      }`}
    >
      <div className="flex items-center gap-2 rounded-xl bg-blue-700 text-white shadow-md pl-3 pr-1.5 py-2">
        <button
          type="button"
          onClick={() => onOpen?.(banner.conversationId)}
          className="flex items-center gap-2 flex-1 min-w-0 text-left py-1"
        >
          <MessageCircle className="w-5 h-5 flex-shrink-0" />
          <span className="text-sm font-semibold truncate">{banner.text}</span>
        </button>
        <button
          type="button"
          onClick={() => onDismiss?.()}
          className="p-2 text-blue-100"
          aria-label="Dismiss new message notice"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
