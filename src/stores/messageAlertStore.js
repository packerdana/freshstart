import { create } from 'zustand';

// Shared state for new-message alerts (Design's call, Dana approved
// Dec 23, 2026). The app-wide listener (hooks/useMessageAlerts.js,
// mounted once in App) writes here; the banner, the Texts tab
// badge, and the Messages screen read here.
//
// - unreadTotal: badge number on the Texts tab.
// - banner: { count, conversationId, text } while a banner shows,
//   null otherwise. conversationId null means the tap goes to the
//   Texts inbox instead of one thread.
// - pendingArrivals: the arrivals the current banner covers, so a
//   further arrival updates the banner's count instead of stacking
//   a second banner. Dismissing the banner clears them: what was
//   announced is not announced again.
// - viewingConversationId: the thread the carrier has open right
//   now (set by the Messages screen). Arrivals in it never banner.
// - openRequest: { conversationId, nonce } set by a banner tap;
//   the Messages screen consumes it and opens that thread.
// - refreshSignal: bumped by the Messages screen after it marks a
//   thread read, so the listener recomputes the badge.
const useMessageAlertStore = create((set) => ({
  unreadTotal: 0,
  banner: null,
  pendingArrivals: [],
  viewingConversationId: null,
  openRequest: null,
  refreshSignal: 0,

  setUnreadTotal: (n) => set({ unreadTotal: Math.max(0, Number(n) || 0) }),
  showBanner: (banner) => set({ banner }),
  setPendingArrivals: (list) => set({ pendingArrivals: Array.isArray(list) ? list : [] }),
  dismissBanner: () => set({ banner: null, pendingArrivals: [] }),
  setViewingConversationId: (id) => set({ viewingConversationId: id || null }),
  requestOpenConversation: (conversationId) =>
    set({ openRequest: { conversationId, nonce: Date.now() } }),
  clearOpenRequest: () => set({ openRequest: null }),
  requestRefresh: () => set((s) => ({ refreshSignal: s.refreshSignal + 1 })),
  resetMessageAlerts: () =>
    set({
      unreadTotal: 0,
      banner: null,
      pendingArrivals: [],
      viewingConversationId: null,
      openRequest: null,
    }),
}));

export default useMessageAlertStore;
