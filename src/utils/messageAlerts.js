// New-message alerts (Design's call, Dana approved Dec 23, 2026):
// a slim banner under the header plus a count badge on the Texts
// tab. No modal, no sound, no buzz, no OS push. This module is the
// pure half: given inbox threads (the same shape listInbox returns,
// unread already counted by messaging.js unreadCount) it decides
// the badge total and what the banner should say. The app-wide
// listener and the banner component live in
// hooks/useMessageAlerts.js, stores/messageAlertStore.js, and
// components/shared/NewMessageBanner.jsx.

import { HELP_THREAD_TITLE, UNKNOWN_PEER_NAME } from './messaging.js';

// In the banner, an App Help reply is from RouteWise Support; the
// inbox titles that thread HELP_THREAD_TITLE, which reads wrong
// after "New message from".
export const SUPPORT_SENDER_NAME = 'RouteWise Support';

/** Total unread across all my threads: the Texts tab badge number. */
export function totalUnread(threads) {
  let n = 0;
  for (const t of threads || []) n += Math.max(0, Number(t?.unread) || 0);
  return n;
}

/** The name the banner puts after "New message from" for a thread. */
export function bannerSenderName(thread) {
  if (!thread) return UNKNOWN_PEER_NAME;
  if (thread.kind === 'help') return SUPPORT_SENDER_NAME;
  // A group arrival is announced by the group (its name, or its
  // members' names, which is what the inbox titles it), and the
  // banner text says "in", not "from" (see summarizeArrivals).
  if (thread.kind === 'group') return thread.title || 'Group text';
  return thread.title && thread.title !== HELP_THREAD_TITLE
    ? thread.title
    : (thread.peerName || UNKNOWN_PEER_NAME);
}

/** A message arrival never banners the thread already on screen. */
export function isSuppressed(conversationId, viewingConversationId) {
  return !!conversationId && !!viewingConversationId && conversationId === viewingConversationId;
}

/**
 * Compare the fresh inbox against the previous unread snapshot and
 * return the arrivals: threads whose unread count went UP, as
 * { conversationId, name, count } with count = how many new unread.
 * Threads being viewed are suppressed (their messages are being
 * read as they land). Own messages never raise an unread count, so
 * they can never appear here.
 */
export function unreadArrivals(threads, previousUnreadById, viewingConversationId) {
  const prev = previousUnreadById || {};
  const out = [];
  for (const t of threads || []) {
    const now = Math.max(0, Number(t?.unread) || 0);
    const was = Math.max(0, Number(prev[t.id]) || 0);
    if (now > was && !isSuppressed(t.id, viewingConversationId)) {
      const arrival = { conversationId: t.id, name: bannerSenderName(t), count: now - was };
      if (t.kind === 'group') arrival.group = true;
      out.push(arrival);
    }
  }
  return out;
}

/** Snapshot of unread counts by conversation id, for unreadArrivals. */
export function unreadSnapshot(threads) {
  const out = {};
  for (const t of threads || []) out[t.id] = Math.max(0, Number(t?.unread) || 0);
  return out;
}

/** Fold new arrivals into the ones a showing banner already covers. */
export function mergeArrivals(existing, incoming) {
  const byId = new Map();
  for (const a of [...(existing || []), ...(incoming || [])]) {
    if (!a || !a.conversationId || !(a.count > 0)) continue;
    const cur = byId.get(a.conversationId);
    if (cur) {
      cur.count += a.count;
      if (a.group) cur.group = true;
    } else {
      const folded = { conversationId: a.conversationId, name: a.name, count: a.count };
      if (a.group) folded.group = true;
      byId.set(a.conversationId, folded);
    }
  }
  return [...byId.values()];
}

/**
 * What the banner says for a set of arrivals, or null when there is
 * nothing to announce. Exactly one new message in one thread names
 * the sender and taps straight to that thread. Anything else is a
 * count; the tap target is that thread when all the arrivals are in
 * one thread, otherwise the Texts inbox (conversationId null).
 */
export function summarizeArrivals(arrivals) {
  const list = (arrivals || []).filter((a) => a && a.conversationId && a.count > 0);
  if (list.length === 0) return null;
  const total = list.reduce((n, a) => n + a.count, 0);
  if (list.length === 1 && total === 1) {
    const name = list[0].name;
    // A name can end in an initial ("Doug W."): do not double the period.
    const period = name.endsWith('.') ? '' : '.';
    return {
      count: 1,
      conversationId: list[0].conversationId,
      // A group is named, not sent "from": "New message in Weekend Crew."
      text: list[0].group
        ? `New message in ${name}${period}`
        : `New message from ${name}${period}`,
    };
  }
  return {
    count: total,
    conversationId: list.length === 1 ? list[0].conversationId : null,
    text: `You have ${total} new message${total === 1 ? '' : 's'}.`,
  };
}
