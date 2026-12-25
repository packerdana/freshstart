#!/usr/bin/env node
// Unit tests for new-message alerts (Design's call, Dana approved
// Dec 23, 2026): the banner under the header and the Texts tab
// badge. Covered here is the pure half (utils/messageAlerts.js):
//  - Badge total is the sum of the inbox unread counts, the same
//    unreadCount rule the inbox and thread view already use.
//  - Arrivals are threads whose unread count went UP against the
//    previous snapshot; drops and no-change never announce.
//  - Suppression: the thread currently on screen never banners.
//  - Banner text: one new message in one thread names the sender
//    (App Help reads as RouteWise Support) and taps to that thread;
//    anything else is a count, tapping to the single thread when
//    all arrivals are in it, else to the inbox.
//  - Merging: arrivals fold together so a showing banner updates
//    its count instead of stacking a second banner.

import assert from 'node:assert/strict';

import {
  SUPPORT_SENDER_NAME,
  bannerSenderName,
  isSuppressed,
  mergeArrivals,
  summarizeArrivals,
  totalUnread,
  unreadArrivals,
  unreadSnapshot,
} from '../src/utils/messageAlerts.js';

const thread = (id, unread, extra = {}) => ({
  id,
  kind: 'direct',
  title: `Carrier ${id}`,
  peerName: `Carrier ${id}`,
  unread,
  ...extra,
});

/* Badge total */
assert.equal(totalUnread([]), 0);
assert.equal(totalUnread([thread('a', 2), thread('b', 3), thread('c', 0)]), 5);
assert.equal(totalUnread([thread('a', undefined), { id: 'b' }]), 0);
assert.equal(totalUnread(null), 0);

/* Sender names */
assert.equal(bannerSenderName(thread('a', 1)), 'Carrier a');
assert.equal(
  bannerSenderName({ id: 'h', kind: 'help', title: 'App Help', unread: 1 }),
  SUPPORT_SENDER_NAME
);
assert.equal(bannerSenderName(null), 'A carrier at your station');

/* Suppression */
assert.equal(isSuppressed('a', 'a'), true);
assert.equal(isSuppressed('a', 'b'), false);
assert.equal(isSuppressed('a', null), false);
assert.equal(isSuppressed(null, 'a'), false);

/* Arrivals: only increases count, by the increase */
{
  const before = unreadSnapshot([thread('a', 1), thread('b', 2), thread('c', 0)]);
  assert.deepEqual(before, { a: 1, b: 2, c: 0 });
  const arrivals = unreadArrivals(
    [thread('a', 3), thread('b', 2), thread('c', 0), thread('d', 1)],
    before,
    null
  );
  assert.deepEqual(arrivals, [
    { conversationId: 'a', name: 'Carrier a', count: 2 },
    { conversationId: 'd', name: 'Carrier d', count: 1 },
  ]);
  // A drop (thread got read) and a flat count announce nothing.
  assert.deepEqual(unreadArrivals([thread('a', 0), thread('b', 2)], before, null), []);
  // First read after sign-in: empty snapshot, everything unread is a catch-up arrival.
  assert.deepEqual(unreadArrivals([thread('a', 2)], {}, null), [
    { conversationId: 'a', name: 'Carrier a', count: 2 },
  ]);
}

/* Arrivals: the thread on screen is suppressed, others still fire */
{
  const arrivals = unreadArrivals(
    [thread('a', 1), thread('b', 1)],
    { a: 0, b: 0 },
    'a'
  );
  assert.deepEqual(arrivals, [{ conversationId: 'b', name: 'Carrier b', count: 1 }]);
}

/* Summarize: the banner text and tap target */
assert.equal(summarizeArrivals([]), null);
assert.equal(summarizeArrivals(null), null);
assert.deepEqual(
  summarizeArrivals([{ conversationId: 'a', name: 'Doug W.', count: 1 }]),
  { count: 1, conversationId: 'a', text: 'New message from Doug W.' }
);
assert.deepEqual(
  summarizeArrivals([{ conversationId: 'h', name: SUPPORT_SENDER_NAME, count: 1 }]),
  { count: 1, conversationId: 'h', text: 'New message from RouteWise Support.' }
);
// One thread, several new: count text, tap still goes to that thread.
assert.deepEqual(
  summarizeArrivals([{ conversationId: 'a', name: 'Doug W.', count: 3 }]),
  { count: 3, conversationId: 'a', text: 'You have 3 new messages.' }
);
// Several threads: count text, tap goes to the inbox (null).
assert.deepEqual(
  summarizeArrivals([
    { conversationId: 'a', name: 'Doug W.', count: 1 },
    { conversationId: 'b', name: 'Sam R.', count: 2 },
  ]),
  { count: 3, conversationId: null, text: 'You have 3 new messages.' }
);

/* Groups: the banner names the group and says "in", not "from" */
{
  const g = { id: 'g1', kind: 'group', title: 'Weekend Crew', unread: 1 };
  assert.equal(bannerSenderName(g), 'Weekend Crew');
  assert.equal(bannerSenderName({ id: 'g2', kind: 'group', title: '', unread: 1 }), 'Group text');
  const arrivals = unreadArrivals([g], {}, null);
  assert.deepEqual(arrivals, [{ conversationId: 'g1', name: 'Weekend Crew', count: 1, group: true }]);
  assert.deepEqual(summarizeArrivals(arrivals), {
    count: 1,
    conversationId: 'g1',
    text: 'New message in Weekend Crew.',
  });
  // A group member name list can end in an initial too.
  assert.deepEqual(
    summarizeArrivals([{ conversationId: 'g3', name: 'Mei W., Doug W.', count: 1, group: true }]),
    { count: 1, conversationId: 'g3', text: 'New message in Mei W., Doug W.' }
  );
  // Several new in one group: the count text, tap still to the group.
  assert.deepEqual(
    summarizeArrivals([{ conversationId: 'g1', name: 'Weekend Crew', count: 4, group: true }]),
    { count: 4, conversationId: 'g1', text: 'You have 4 new messages.' }
  );
  // Merging keeps the group flag (and the "in" wording).
  const merged = mergeArrivals(
    [{ conversationId: 'g1', name: 'Weekend Crew', count: 1, group: true }],
    [{ conversationId: 'g1', name: 'Weekend Crew', count: 1, group: true }]
  );
  assert.deepEqual(merged, [{ conversationId: 'g1', name: 'Weekend Crew', count: 2, group: true }]);
}

/* Merge: same thread folds, counts add */
assert.deepEqual(
  mergeArrivals(
    [{ conversationId: 'a', name: 'Doug W.', count: 1 }],
    [
      { conversationId: 'a', name: 'Doug W.', count: 2 },
      { conversationId: 'b', name: 'Sam R.', count: 1 },
    ]
  ),
  [
    { conversationId: 'a', name: 'Doug W.', count: 3 },
    { conversationId: 'b', name: 'Sam R.', count: 1 },
  ]
);
assert.deepEqual(mergeArrivals([], []), []);
assert.deepEqual(mergeArrivals(null, [{ conversationId: 'a', name: 'X', count: 0 }]), []);

// The merged set summarizes as one updated banner, never two.
{
  const merged = mergeArrivals(
    [{ conversationId: 'a', name: 'Doug W.', count: 1 }],
    [{ conversationId: 'a', name: 'Doug W.', count: 1 }]
  );
  assert.deepEqual(summarizeArrivals(merged), {
    count: 2,
    conversationId: 'a',
    text: 'You have 2 new messages.',
  });
}

console.log('message-alerts ok');
