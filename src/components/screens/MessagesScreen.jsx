import { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, LifeBuoy, LogOut, MessageCircle, Send, ShieldAlert, Ban, Flag, Trash2, Users } from 'lucide-react';
import Card from '../shared/Card';
import Button from '../shared/Button';
import useAuthStore from '../../stores/authStore';
import useMessageAlertStore from '../../stores/messageAlertStore';
import {
  blockCarrier,
  clearHelpThread,
  createGroupConversation,
  getMyCarrierProfile,
  getOrCreateDirectConversation,
  getOrCreateHelpConversation,
  leaveGroupConversation,
  listInbox,
  listMessages,
  listStationDirectory,
  markConversationRead,
  markGroupConversationRead,
  reportMessage,
  sendMessage,
  subscribeToConversation,
} from '../../services/messagingService';
import { GROUP_MIN_OTHERS, isDirectoryEligible, threadTitle } from '../../utils/messaging';
import useDictation from '../../hooks/useDictation';
import DictationButton from '../shared/DictationButton';

// Messages (board meeting Dec 23, 2026; Dana approved the build the
// same day). Three things live here:
// - App Help: your thread with the RouteWise Support inbox. Ask how to do
//   something in the app, report a bug, suggest a feature.
// - Station texting: carriers at your own station who opted in to
//   the directory, one to one.
// - Group texts (Dana ordered them Dec 23, 2026): one thread with
//   two or more of those same directory carriers. Members only,
//   per-member read state, and anyone can leave. Nobody can be
//   added after a group starts.
// Carrier to carrier only. Nothing here is visible to management,
// and nothing here shows anyone's times or history.
//
// No push notifications exist yet (the app has no native wrapper
// until publish prep), so a thread updates live while it is open
// (realtime) and refreshes when you open it. That limit is stated
// in the What's New and in Settings, not hidden.

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function ThreadView({ user, conversation, onBack, onChanged }) {
  const [messages, setMessages] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  // Dictation (Dana, Dec 24, 2026): one mic for every thread kind,
  // since they all share this composer. Interim words preview in
  // the box through displayValue and commit only when final.
  const dictation = useDictation({ value: draft, onChange: setDraft });
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const scrollRef = useRef(null);
  const isHelp = conversation.kind === 'help';
  const isGroup = conversation.kind === 'group';
  // Read state is per thread kind: direct and help threads mark
  // messages read; a group marks MY membership row instead, so my
  // reading never clears anyone else's unread count.
  const markRead = useCallback(async () => {
    if (isGroup) return markGroupConversationRead(user, conversation.id);
    return markConversationRead(user, conversation.id);
  }, [user, conversation.id, isGroup]);
  const memberNameById = new Map((conversation.members || []).map((m) => [m.userId, m.displayName]));

  const refresh = useCallback(async () => {
    const list = await listMessages(user, conversation.id);
    setMessages(list);
    setLoaded(true);
    await markRead();
    // Keep the Texts tab badge honest without waiting for an insert.
    useMessageAlertStore.getState().requestRefresh();
  }, [user, conversation.id, markRead]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};
    (async () => {
      await refresh();
      unsubscribe = await subscribeToConversation(conversation.id, (msg) => {
        if (cancelled) return;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        if (msg.senderId !== user.id) {
          markRead();
        }
      });
    })();
    return () => { cancelled = true; unsubscribe(); };
  }, [conversation.id, refresh, user, markRead]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const sent = await sendMessage(user, conversation.id, body);
      if (sent) {
        setDraft('');
        setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
        onChanged?.();
      } else {
        setNotice('That message did not go through. Check your connection and try again.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleBlock = async () => {
    if (!conversation.peerId) return;
    const ok = window.confirm(
      `Block ${threadTitle(conversation)}? Their messages will stop arriving, ` +
      'they will leave your station directory, and they will not be told.'
    );
    if (!ok) return;
    const done = await blockCarrier(user, conversation.peerId);
    if (done) {
      onChanged?.();
      onBack();
    } else {
      setNotice('Blocking did not save. Try again in a moment.');
    }
  };

  const handleLeaveGroup = async () => {
    const ok = window.confirm(
      'Leave this group? Its messages will stop arriving and the thread ' +
      'will leave your inbox. In this version nobody can add you back, ' +
      'so leaving is final.'
    );
    if (!ok) return;
    const done = await leaveGroupConversation(user, conversation.id);
    if (done) {
      onChanged?.();
      onBack();
    } else {
      setNotice('Leaving did not save. Try again in a moment.');
    }
  };

  const handleClearThread = async () => {
    const ok = window.confirm(
      'Clear this App Help thread? Every message in it, yours and ' +
      'RouteWise Support\u2019s, will be deleted. This cannot be undone.'
    );
    if (!ok) return;
    const done = await clearHelpThread(user, conversation.id);
    if (done) {
      setMessages([]);
      setNotice('Thread cleared. Ask a new question any time.');
      onChanged?.();
    } else {
      setNotice('Clearing did not work. Try again in a moment.');
    }
  };

  const handleReport = async (message) => {
    const reason = window.prompt('Report this message? You can say why in a few words, or leave it blank.', '');
    if (reason === null) return;
    const done = await reportMessage(user, message, reason);
    setNotice(done ? 'Reported. Thank you — a person will look at it.' : 'The report did not save. Try again in a moment.');
  };

  return (
    <div className="flex flex-col" style={{ height: 'calc(100dvh - 8.5rem)' }}>
      <div className="flex items-center gap-2 mb-3">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-sm font-semibold text-blue-700 p-2 -ml-2"
          aria-label="Back to messages"
        >
          <ArrowLeft className="w-5 h-5" /> Messages
        </button>
        <h2 className="text-lg font-bold text-gray-900 truncate">{threadTitle(conversation)}</h2>
        {!isHelp && conversation.peerId && (
          <button
            onClick={handleBlock}
            className="ml-auto flex items-center gap-1 text-xs font-semibold text-red-700 p-2"
          >
            <Ban className="w-4 h-4" /> Block
          </button>
        )}
        {isGroup && (
          <button
            onClick={handleLeaveGroup}
            className="ml-auto flex items-center gap-1 text-xs font-semibold text-red-700 p-2"
          >
            <LogOut className="w-4 h-4" /> Leave group
          </button>
        )}
        {isHelp && (
          <button
            onClick={handleClearThread}
            className="ml-auto flex items-center gap-1 text-xs font-semibold text-red-700 p-2"
          >
            <Trash2 className="w-4 h-4" /> Clear thread
          </button>
        )}
      </div>

      {isHelp && (
        <p className="text-xs text-gray-600 mb-2">
          Ask how to do something in the app, report a bug, or suggest a feature.
          RouteWise Support answers app help questions right here, and an answer can take up to 30 minutes. Feature ideas go up to Dana.
        </p>
      )}
      {isGroup && (conversation.members || []).length > 0 && (
        <p className="text-xs text-gray-600 mb-2">
          Group with {(conversation.members || []).map((m) => m.displayName || 'A carrier').join(', ')}.
          Only members can read this thread.
        </p>
      )}
      {notice && <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg p-2 mb-2">{notice}</p>}

      <div ref={scrollRef} className="flex-1 overflow-y-auto space-y-2 pr-1">
        {!loaded && <p className="text-sm text-gray-500">Loading…</p>}
        {loaded && messages.length === 0 && (
          <p className="text-sm text-gray-500">
            {isHelp ? 'No messages yet. Say hello or ask the first question.' : 'No messages yet. Start the conversation.'}
          </p>
        )}
        {messages.map((m) => {
          const mine = m.senderId === user.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                  mine ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-900'
                }`}
              >
                {isGroup && !mine && memberNameById.get(m.senderId) && (
                  <p className="text-[10px] font-bold text-gray-500">{memberNameById.get(m.senderId)}</p>
                )}
                <p>{m.body}</p>
                <p className={`text-[10px] mt-1 ${mine ? 'text-blue-100' : 'text-gray-500'}`}>
                  {formatWhen(m.createdAt)}
                  {!mine && (
                    <button onClick={() => handleReport(m)} className="ml-2 underline inline-flex items-center gap-0.5">
                      <Flag className="w-3 h-3" /> Report
                    </button>
                  )}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex gap-2 pt-3">
        <input
          type="text"
          value={dictation.displayValue}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); }}
          placeholder={isHelp ? 'Ask App Help…' : 'Write a message…'}
          className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        {dictation.supported && (
          <DictationButton listening={dictation.listening} error={dictation.error} toggle={dictation.toggle} />
        )}
        <Button onClick={handleSend} disabled={sending || !draft.trim()}>
          <span className="inline-flex items-center gap-1"><Send className="w-4 h-4" /> Send</span>
        </Button>
      </div>
    </div>
  );
}

export default function MessagesScreen({ onOpenSettings }) {
  const user = useAuthStore((state) => state.user);
  const [profile, setProfile] = useState(null);
  const [threads, setThreads] = useState([]);
  const [available, setAvailable] = useState(true);
  const [directory, setDirectory] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [openThread, setOpenThread] = useState(null);
  const [groupMode, setGroupMode] = useState(false);
  const [groupSelected, setGroupSelected] = useState(() => new Set());
  const [groupName, setGroupName] = useState('');
  const [groupNotice, setGroupNotice] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const openRequest = useMessageAlertStore((state) => state.openRequest);
  const setViewingConversationId = useMessageAlertStore((state) => state.setViewingConversationId);

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    const [mine, inbox] = await Promise.all([getMyCarrierProfile(user), listInbox(user)]);
    setProfile(mine);
    setAvailable(inbox.available);
    setThreads(inbox.threads);
    if (mine && isDirectoryEligible(mine)) {
      setDirectory(await listStationDirectory(user, mine));
    } else {
      setDirectory([]);
    }
    setLoaded(true);
    useMessageAlertStore.getState().requestRefresh();
  }, [user]);

  useEffect(() => { refresh(); }, [refresh]);

  // The app-wide alert watcher suppresses arrivals for the thread
  // on screen: register the open thread (and clear it on the way
  // out) so a message never banners the conversation being read.
  useEffect(() => {
    setViewingConversationId(openThread?.id || null);
    return () => setViewingConversationId(null);
  }, [openThread, setViewingConversationId]);

  // A banner tap asks for one thread by id: open it once the inbox
  // has loaded. If it is not in the inbox (should not happen, the
  // banner only fires for real threads), the request is dropped and
  // the carrier lands on the inbox instead.
  useEffect(() => {
    if (!openRequest?.conversationId || !loaded) return;
    const target = threads.find((t) => t.id === openRequest.conversationId);
    useMessageAlertStore.getState().clearOpenRequest();
    if (target) setOpenThread(target);
  }, [openRequest, threads, loaded]);

  const openHelp = async () => {
    const conv = await getOrCreateHelpConversation(user);
    if (conv) setOpenThread(conv);
  };

  const openDirect = async (peer) => {
    const conv = await getOrCreateDirectConversation(user, peer.userId);
    if (conv) setOpenThread({ ...conv, peerName: peer.displayName });
  };

  const toggleGroupPick = (peer) => {
    setGroupSelected((prev) => {
      const next = new Set(prev);
      if (next.has(peer.userId)) next.delete(peer.userId);
      else next.add(peer.userId);
      return next;
    });
  };

  const cancelGroupMode = () => {
    setGroupMode(false);
    setGroupSelected(new Set());
    setGroupName('');
    setGroupNotice('');
  };

  const startGroup = async () => {
    if (creatingGroup || groupSelected.size < GROUP_MIN_OTHERS) return;
    setCreatingGroup(true);
    setGroupNotice('');
    try {
      const picked = directory.filter((p) => groupSelected.has(p.userId));
      const conv = await createGroupConversation(user, picked.map((p) => p.userId), groupName);
      if (conv) {
        const members = [
          { userId: user.id, displayName: profile?.displayName || '' },
          ...picked.map((p) => ({ userId: p.userId, displayName: p.displayName })),
        ];
        cancelGroupMode();
        setOpenThread({
          ...conv,
          groupName: conv.groupName || groupName.trim(),
          memberNames: picked.map((p) => p.displayName),
          members,
        });
      } else {
        setGroupNotice('That group did not start. Try again in a moment.');
      }
    } finally {
      setCreatingGroup(false);
    }
  };

  if (openThread) {
    return (
      <div className="p-4 pb-24 max-w-2xl mx-auto w-full">
        <ThreadView
          user={user}
          conversation={openThread}
          onBack={() => { setOpenThread(null); refresh(); }}
          onChanged={refresh}
        />
      </div>
    );
  }

  const helpThread = threads.find((t) => t.kind === 'help');
  const chatThreads = threads.filter((t) => t.kind !== 'help');
  const eligible = profile && isDirectoryEligible(profile);

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto w-full space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <MessageCircle className="w-6 h-6 text-blue-600" /> Messages
        </h1>
        <p className="text-xs text-gray-600 mt-1 flex items-start gap-1">
          <ShieldAlert className="w-4 h-4 flex-shrink-0 text-gray-500" />
          Carrier to carrier only. Nothing here is visible to management, and
          messages never show anyone&apos;s times or history. There are no push
          notifications yet, so check back here for replies.
        </p>
      </div>

      {!available && loaded && (
        <Card className="border-2 border-amber-200 bg-amber-50">
          <p className="text-sm text-amber-900">
            Messaging is not switched on in the database yet. Everything else in
            the app works as before; this screen will light up on its own once
            it is.
          </p>
        </Card>
      )}

      <Card>
        <button onClick={openHelp} className="w-full flex items-center gap-3 text-left">
          <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
            <LifeBuoy className="w-5 h-5 text-blue-600" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-gray-900">App Help</p>
            <p className="text-xs text-gray-600 truncate">
              {helpThread?.lastMessage ? helpThread.lastMessage.body : 'Questions, bugs, and ideas — ask here'}
            </p>
          </div>
          {!!helpThread?.unread && (
            <span className="flex-shrink-0 min-w-6 h-6 px-1 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
              {helpThread.unread}
            </span>
          )}
        </button>
      </Card>

      {chatThreads.length > 0 && (
        <Card>
          <h3 className="text-sm font-bold text-gray-900 mb-2">Your conversations</h3>
          <div className="divide-y divide-gray-100">
            {chatThreads.map((t) => (
              <button
                key={t.id}
                onClick={() => setOpenThread(t)}
                className="w-full flex items-center gap-3 py-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 truncate">
                    {threadTitle(t)}
                    {t.kind === 'group' && (
                      <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide text-green-700 bg-green-100 rounded px-1.5 py-0.5">Group</span>
                    )}
                  </p>
                  <p className="text-xs text-gray-600 truncate">{t.lastMessage ? t.lastMessage.body : 'No messages yet'}</p>
                </div>
                <span className="text-[11px] text-gray-500 flex-shrink-0">{formatWhen(t.lastMessage?.createdAt || t.lastMessageAt)}</span>
                {!!t.unread && (
                  <span className="flex-shrink-0 min-w-6 h-6 px-1 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                    {t.unread}
                  </span>
                )}
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
            <Users className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Your station</h3>
            <p className="text-xs text-gray-600">
              {eligible
                ? `Carriers at station ${profile.stationZip} who chose to be listed`
                : 'Carriers at your station who chose to be listed'}
            </p>
          </div>
        </div>

        {!loaded && <p className="text-sm text-gray-500">Loading…</p>}

        {loaded && !eligible && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">
              You are not listed in the station directory. Listing is your
              choice: turn it on in Settings, add the name you want shown and
              your station ZIP, and you can text the other carriers at your
              station who listed themselves. Nobody is listed unless they
              turn it on.
            </p>
            {onOpenSettings && (
              <Button variant="secondary" onClick={onOpenSettings} className="w-full">
                Open Settings to set it up
              </Button>
            )}
          </div>
        )}

        {loaded && eligible && directory.length === 0 && (
          <p className="text-sm text-gray-600">
            Nobody else at your station has listed themselves yet. When they
            do, they will show up here.
          </p>
        )}

        {loaded && eligible && directory.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs text-gray-600">
                {groupMode ? 'Tap carriers to add them to the group.' : 'Tap a carrier to text them one to one.'}
              </p>
              <button
                onClick={() => (groupMode ? cancelGroupMode() : setGroupMode(true))}
                className="text-xs font-semibold text-blue-700 p-2 -mr-2 flex-shrink-0"
              >
                {groupMode ? 'Cancel' : 'Start a group text'}
              </button>
            </div>
            <div className="divide-y divide-gray-100">
              {directory.map((p) => {
                const picked = groupMode && groupSelected.has(p.userId);
                return (
                  <button
                    key={p.userId}
                    onClick={() => (groupMode ? toggleGroupPick(p) : openDirect(p))}
                    className={`w-full flex items-center gap-3 py-3 text-left ${picked ? 'bg-blue-50' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.displayName}</p>
                      <p className="text-xs text-gray-600">Station {p.stationZip}</p>
                    </div>
                    <span className="text-xs font-semibold text-blue-700 flex-shrink-0">
                      {groupMode ? (picked ? 'Added' : 'Add') : 'Text'}
                    </span>
                  </button>
                );
              })}
            </div>
            {groupMode && (
              <div className="pt-3 space-y-2">
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name (optional)"
                  maxLength={60}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                />
                <p className="text-xs text-gray-600">
                  {groupSelected.size < GROUP_MIN_OTHERS
                    ? `Pick at least ${GROUP_MIN_OTHERS} carriers. A group cannot gain members after it starts, so pick everyone now.`
                    : `${groupSelected.size} carriers picked. Nobody can be added after the group starts.`}
                </p>
                {groupNotice && (
                  <p className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg p-2">{groupNotice}</p>
                )}
                <Button
                  onClick={startGroup}
                  disabled={creatingGroup || groupSelected.size < GROUP_MIN_OTHERS}
                  className="w-full"
                >
                  Start group text
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
