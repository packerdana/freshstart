import { useCallback, useEffect, useRef } from 'react';
import { listInbox, subscribeToAllMessages } from '../services/messagingService';
import useMessageAlertStore from '../stores/messageAlertStore';
import { MESSAGE_ALERT_PREF_EVENT, messageAlertsEnabled } from '../utils/messageAlertPrefs.js';
import {
  mergeArrivals,
  summarizeArrivals,
  totalUnread,
  unreadArrivals,
  unreadSnapshot,
} from '../utils/messageAlerts.js';

/**
 * The app-wide new-message watcher (Design's call, Dana approved
 * Dec 23, 2026). Mounted once in App while a carrier is signed in.
 *
 * How it works: every decision comes from a fresh listInbox read,
 * so the badge, the banner, the inbox counts, and the thread view
 * all run on the one unread rule (messaging.js unreadCount) and can
 * never disagree. A realtime subscription on message inserts (RLS
 * scopes delivery to conversations the carrier is part of) triggers
 * a debounced inbox read; any thread whose unread count went up is
 * an arrival, and arrivals drive the banner through the pure
 * helpers in utils/messageAlerts.js. The first read after sign-in
 * treats everything already unread as arrivals, which is the
 * catch-up banner. The Messages screen bumps refreshSignal after
 * marking a thread read so the badge clears without waiting for an
 * insert.
 *
 * Limits, by design: no OS push exists (no native wrapper until
 * publish prep), so nothing fires while the app is closed; the
 * catch-up banner on next open is the answer to that. If realtime
 * is unavailable the subscription simply never fires and the badge
 * refreshes on sign-in and on Messages screen activity.
 */
export default function useMessageAlerts(user) {
  const userId = user?.id || null;
  const refreshSignal = useMessageAlertStore((s) => s.refreshSignal);
  const viewingConversationId = useMessageAlertStore((s) => s.viewingConversationId);
  const userRef = useRef(user);
  userRef.current = user;
  const snapshotRef = useRef({});
  const debounceRef = useRef(null);

  const refresh = useCallback(async () => {
    const current = userRef.current;
    if (!current?.id) return;
    // Settings > Notifications switch (item 18): off means no banner
    // and no badge. The unread counts themselves are untouched; the
    // inbox still shows them when the carrier opens Texts.
    if (!messageAlertsEnabled()) {
      const store = useMessageAlertStore.getState();
      store.setUnreadTotal(0);
      store.setPendingArrivals([]);
      store.dismissBanner();
      snapshotRef.current = {};
      return;
    }
    const inbox = await listInbox(current);
    const store = useMessageAlertStore.getState();
    if (!inbox.available) {
      store.setUnreadTotal(0);
      snapshotRef.current = {};
      return;
    }
    const threads = inbox.threads;
    const total = totalUnread(threads);
    store.setUnreadTotal(total);

    const viewing = useMessageAlertStore.getState().viewingConversationId;
    const arrivals = unreadArrivals(threads, snapshotRef.current, viewing);
    if (arrivals.length > 0) {
      const merged = mergeArrivals(store.pendingArrivals, arrivals);
      store.setPendingArrivals(merged);
      const summary = summarizeArrivals(merged);
      if (summary) store.showBanner(summary);
    }
    snapshotRef.current = unreadSnapshot(threads);
    if (total === 0) store.dismissBanner();
  }, []);

  // Sign-in lifecycle: catch-up read, then the realtime watcher.
  // Re-runs when the signed-in account changes.
  useEffect(() => {
    if (!userId) {
      useMessageAlertStore.getState().resetMessageAlerts();
      snapshotRef.current = {};
      return;
    }
    let cancelled = false;
    let unsubscribe = () => {};
    snapshotRef.current = {};
    useMessageAlertStore.getState().dismissBanner();
    refresh();
    (async () => {
      unsubscribe = await subscribeToAllMessages(() => {
        if (cancelled) return;
        // A burst of inserts becomes one inbox read.
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => { if (!cancelled) refresh(); }, 300);
      });
    })();
    return () => {
      cancelled = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
      unsubscribe();
    };
  }, [userId, refresh]);

  // The Notifications switch flipped: recompute right away, so off
  // clears a showing banner and on restores the badge without a
  // reload or a new message having to land first.
  useEffect(() => {
    const onPref = () => { if (userId) refresh(); };
    window.addEventListener(MESSAGE_ALERT_PREF_EVENT, onPref);
    return () => window.removeEventListener(MESSAGE_ALERT_PREF_EVENT, onPref);
  }, [userId, refresh]);

  // The Messages screen marked something read (or sent): recompute.
  const seenSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal === seenSignalRef.current) return;
    seenSignalRef.current = refreshSignal;
    if (userId) refresh();
  }, [refreshSignal, userId, refresh]);

  // A thread just opened: a banner aimed at it is pointless now.
  // Drop its arrivals; a multi-thread banner recounts without it.
  useEffect(() => {
    if (!viewingConversationId || !userId) return;
    const store = useMessageAlertStore.getState();
    if (store.banner) {
      const remaining = store.pendingArrivals.filter(
        (a) => a.conversationId !== viewingConversationId
      );
      if (remaining.length !== store.pendingArrivals.length) {
        store.setPendingArrivals(remaining);
        const summary = summarizeArrivals(remaining);
        if (summary) store.showBanner(summary);
        else store.dismissBanner();
      }
    }
    refresh();
  }, [viewingConversationId, userId, refresh]);
}
