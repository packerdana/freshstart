import { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, ArrowUp, BookOpen, LifeBuoy, LogOut, MessageCircle, ShieldAlert, Ban, Flag, Trash2, Users } from 'lucide-react';
import Card from '../shared/Card';
import ResourceShelf from '../shared/ResourceShelf';
import NewCarrierShelf from '../shared/NewCarrierShelf';
import { shouldShowNewCarrierShelf } from '../../utils/resourceShelf';
import { loadSetupProfile } from '../../utils/setupProfile';
import Button from '../shared/Button';
import InitialsAvatar from '../shared/InitialsAvatar';
import useAuthStore from '../../stores/authStore';
import useMessageAlertStore from '../../stores/messageAlertStore';
import {
  blockCarrier,
  clearHelpThread,
  createGroupConversation,
  getDirectPeerHidden,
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
import { GROUP_MIN_OTHERS, buildThreadBlocks, inboxWhenLabel, isDirectoryEligible, threadTitle } from '../../utils/messaging';
import useDictation from '../../hooks/useDictation';
import DictationButton from '../shared/DictationButton';

// Messages (board meeting Dec 23, 2026; Dana approved the build the
// same day). Three things live here:
// - App Help: your thread with the RouteWise Support inbox. Ask how to do
//   something in the app, report a bug, suggest a feature.
// - Station texting: carriers across your whole office (tier 1,
//   Dec 27, 2026: an office can span several ZIPs) who are listed
//   in the directory, one to one.
// - Group texts (Dana ordered them Dec 23, 2026): one thread with
//   two or more of those same directory carriers. Members only,
//   per-member read state, and anyone can leave. Nobody can be
//   added after a group starts.
// - The Hide switch (Dec 27, 2026): a hidden carrier sees the
//   "You are hidden" banner here, the directory card goes away,
//   their group memberships have ended, and their direct threads
//   freeze for BOTH sides (the database refuses the sends; this
//   screen closes the composer with a neutral line instead of
//   letting a send fail unexplained). App Help never freezes.
// Carrier to carrier only. Nothing here is visible to management,
// and nothing here shows anyone's times or history.
//
// No push notifications exist yet (the app has no native wrapper
// until publish prep), so a thread updates live while it is open
// (realtime) and refreshes when you open it. That limit is stated
// in the What's New and in Settings, not hidden.
//
// Texts facelift (Dana, Dec 27, 2026; Design's Concept 1, Clean
// Modern, picked over Concept 2): soft round bubbles (blue
// gradient for mine, white for theirs), initials avatars, the
// time moved out of the bubbles into quiet stamps between
// message groups, a day divider pill, a read mark under your
// last message, a pill composer with a round send button, and
// App Help pinned at the top of the inbox with a navy Support
// tag. Presentation only: every behavior above is untouched.
// The layout math lives in utils/messaging.js (buildThreadBlocks
// and friends); this file styles what it hands back. Two mockup
// details were NOT followed, on purpose: the send button is
// 48px round, not the drawn 40px, because today's Send button
// stands 48px tall and no target shrinks; and the dictation mic
// stays the full-size DictationButton beside the composer, not
// a small icon inside the pill, because that button is a
// deliberate 56px glove target (Dec 24, 2026).
//
// Composer pin (Dec 27, 2026; checklist item 50; Dana reported
// it himself through App Help: the text box sat too low on the
// screen and users had to scroll down to find it). The thread
// panel used to size itself with a magic subtraction, height:
// calc(100dvh - 8.5rem), but the chrome actually around it (the
// app header, the TEST banner on this branch, this screen's
// wrapper padding, the fixed bottom nav) adds up to well more
// than 8.5rem, so the panel ran long and its last row, the
// composer, landed below the fold; the screen scrolled to
// reveal it. The fix is structural, not a better constant: the
// panel fills the height the app shell hands it (h-full through
// the open-thread wrapper; the shell in App.tsx is h-dvh with
// main as the one scroller), the message list is the only part
// that scrolls (flex-1, min-h-0, overflow-y-auto), and the
// composer is always on screen, keyboard open included. The
// App Help header paragraph was not the cause: it sits inside
// the panel's column, where the flexible list absorbs it.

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

// The quiet stamp under a message group: the time only. The day
// itself is already named by the divider pill above the group.
function formatTimeOnly(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function ThreadView({ user, conversation, onBack, onChanged, myProfile }) {
  const [messages, setMessages] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [peerHidden, setPeerHidden] = useState(false);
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
  const isDirect = conversation.kind === 'direct';
  // Hide freeze (Dec 27, 2026): in a direct thread, if either side
  // is hidden the composer closes. The database refuses the sends
  // either way; these lines say why, in neutral words, instead of
  // a send failing unexplained. Help threads never freeze (App
  // Help always stays reachable) and group threads need no frozen
  // state: a hidden member's membership has ended, so they are
  // simply gone from the roster, as a leave looks.
  const iAmHidden = !!myProfile?.hidden;
  const frozen = isDirect && (iAmHidden || peerHidden);
  const frozenLine = iAmHidden
    ? 'You are hidden right now, so this thread is paused. Turn off Hide me in Settings to pick it back up.'
    : 'This carrier is not receiving messages right now.';
  // Read state is per thread kind: direct and help threads mark
  // messages read; a group marks MY membership row instead, so my
  // reading never clears anyone else's unread count.
  const markRead = useCallback(async () => {
    if (isGroup) return markGroupConversationRead(user, conversation.id);
    return markConversationRead(user, conversation.id);
  }, [user, conversation.id, isGroup]);
  const memberNameById = new Map((conversation.members || []).map((m) => [m.userId, m.displayName]));
  // Clean Modern layout (Dec 27, 2026): the thread renders as day
  // dividers and sender groups, not one flat list. The grouping,
  // stamps, and read mark are figured in utils/messaging.js.
  const blocks = buildThreadBlocks(messages, { myUserId: user.id, isGroup });
  const helpAvatar = (
    <InitialsAvatar name="App Help" toneClass="bg-[#1e3a5f] text-white">
      <LifeBuoy className="w-[18px] h-[18px]" />
    </InitialsAvatar>
  );
  const headerAvatar = isHelp ? helpAvatar : (
    <InitialsAvatar name={threadTitle(conversation)} seed={conversation.peerId || conversation.id} />
  );
  const theirAvatar = (m) => {
    if (isHelp) return helpAvatar;
    const name = isGroup ? (memberNameById.get(m.senderId) || '') : threadTitle(conversation);
    const seed = isGroup ? m.senderId : (conversation.peerId || m.senderId);
    return <InitialsAvatar name={name} seed={seed} />;
  };

  const refresh = useCallback(async () => {
    const list = await listMessages(user, conversation.id);
    setMessages(list);
    setLoaded(true);
    if (isDirect) {
      // Re-asked on every refresh, so a peer hiding (or unhiding)
      // while this thread sits open lands without a reopen.
      setPeerHidden(await getDirectPeerHidden(user, conversation.id));
    }
    await markRead();
    // Keep the Texts tab badge honest without waiting for an insert.
    useMessageAlertStore.getState().requestRefresh();
  }, [user, conversation.id, markRead, isDirect]);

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
    <div className="flex flex-col h-full min-h-0 bg-gray-100 rounded-[24px] px-3 pb-3 pt-2">
      <div className="flex items-center gap-2.5 bg-white border border-[#e3e9f0] rounded-2xl px-3 py-2 mb-3">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-sm font-semibold text-blue-600 p-2 -ml-2 flex-none"
          aria-label="Back to messages"
        >
          <ArrowLeft className="w-5 h-5" /> Messages
        </button>
        {headerAvatar}
        <h2 className="text-[15.5px] font-extrabold text-gray-900 truncate">{threadTitle(conversation)}</h2>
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

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
        {!loaded && <p className="text-sm text-gray-500 px-1">Loading…</p>}
        {loaded && messages.length === 0 && (
          <p className="text-sm text-gray-500 px-1">
            {isHelp ? 'No messages yet. Say hello or ask the first question.' : 'No messages yet. Start the conversation.'}
          </p>
        )}
        {blocks.map((b) => {
          if (b.type === 'day') {
            if (!b.label) return null;
            return (
              <div key={b.key} className="flex justify-center mt-1 mb-2.5">
                <span className="text-[10.5px] font-bold px-2.5 py-[3px] rounded-full bg-gray-200 text-gray-500">{b.label}</span>
              </div>
            );
          }
          return (
            <div key={b.key} className="mb-1">
              <div className="space-y-[3px]">
                {b.messages.map((m, i) => {
                  const mine = m.senderId === user.id;
                  const first = i === 0;
                  const senderName = isGroup && !mine && first ? memberNameById.get(m.senderId) : null;
                  return (
                    <div key={m.id} className={`flex items-end gap-[7px] ${mine ? 'justify-end' : 'justify-start'}`}>
                      {!mine && (first
                        ? theirAvatar(m)
                        : <span className="w-[34px] flex-none" aria-hidden="true" />)}
                      <div className={`flex flex-col max-w-[76%] ${mine ? 'items-end' : 'items-start'}`}>
                        {senderName && (
                          <p className="text-[10px] font-bold text-gray-500 ml-1 mb-0.5">{senderName}</p>
                        )}
                        <div
                          className={`px-[13px] py-[9px] text-[14.5px] leading-[1.42] rounded-[20px] whitespace-pre-wrap break-words ${
                            mine
                              ? 'bg-gradient-to-br from-[#2f6df0] to-blue-600 text-white rounded-br-[6px]'
                              : 'bg-white border border-gray-200 shadow-sm text-gray-900 rounded-bl-[6px]'
                          }`}
                        >
                          <p>{m.body}</p>
                        </div>
                        {!mine && (
                          <button
                            onClick={() => handleReport(m)}
                            className="mt-0.5 ml-1 text-[10px] text-gray-400 underline inline-flex items-center gap-0.5"
                          >
                            <Flag className="w-3 h-3" /> Report
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-center text-[11px] text-gray-400 mt-1.5">{formatTimeOnly(b.stampAt)}</p>
              {b.readAt && (
                <p className="text-right text-[10px] text-gray-400 mt-0.5">Read {formatWhen(b.readAt)}</p>
              )}
            </div>
          );
        })}
      </div>

      {frozen ? (
        <p className="mt-3 text-sm text-gray-600 bg-white border border-[#dbe2ec] rounded-2xl px-4 py-3 text-center">
          {frozenLine}
        </p>
      ) : (
        <div className="flex items-end gap-2 pt-3">
          <input
            type="text"
            value={dictation.displayValue}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSend(); }}
            placeholder={isHelp ? 'Ask App Help…' : 'Write a message…'}
            className="flex-1 px-4 py-2.5 bg-white border border-[#dbe2ec] rounded-full text-[15px] focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
          {dictation.supported && (
            <DictationButton listening={dictation.listening} error={dictation.error} toggle={dictation.toggle} />
          )}
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            className="flex-none w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-sm hover:bg-blue-700 active:bg-blue-800 transition-colors disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed"
          >
            <ArrowUp className="w-6 h-6" />
          </button>
        </div>
      )}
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
  // Carrier resources (build .112, checklist item 130): the App
  // Help shelf of NALC/USPS document links, sorted by situation.
  // A view of its own off the inbox, like a thread: the Pinned
  // section opens it, its back button returns here.
  const [showResources, setShowResources] = useState(false);
  // New carrier resources (build .121, checklist item 141): the
  // second shelf, written for CCAs. Its pinned row shows when
  // shouldShowNewCarrierShelf says so: every carrier in test
  // (.121, so Dana can review it on his regular account); the
  // CCA-only gate (setup payTable === 'cca') lands at main
  // promotion, at the one switch point in utils/resourceShelf.
  const [showNewCarrierResources, setShowNewCarrierResources] = useState(false);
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
      <div className="p-4 pb-24 max-w-2xl mx-auto w-full h-full">
        <ThreadView
          user={user}
          conversation={openThread}
          onBack={() => { setOpenThread(null); refresh(); }}
          onChanged={refresh}
          myProfile={profile}
        />
      </div>
    );
  }

  if (showResources) {
    return (
      <div className="p-4 pb-24 max-w-2xl mx-auto w-full">
        <ResourceShelf onBack={() => setShowResources(false)} />
      </div>
    );
  }

  if (showNewCarrierResources) {
    return (
      <div className="p-4 pb-24 max-w-2xl mx-auto w-full">
        <NewCarrierShelf onBack={() => setShowNewCarrierResources(false)} />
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

      {!!profile?.hidden && (
        <Card className="border-2 border-gray-300 bg-gray-50">
          <p className="text-sm text-gray-800 font-semibold">
            You are hidden. Other carriers cannot find or text you.
          </p>
          <p className="text-xs text-gray-600 mt-1">
            Your direct threads are paused and you are out of your groups.
            App Help above still works. Turn Hide off in Settings to come back.
          </p>
          {onOpenSettings && (
            <Button variant="secondary" onClick={onOpenSettings} className="w-full mt-3">
              Open Settings
            </Button>
          )}
        </Card>
      )}

      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-[1.1px] text-gray-400 px-1 pb-1.5">Pinned</p>
        <button
          onClick={openHelp}
          className="w-full flex items-center gap-[11px] text-left bg-white border border-[#e5ebf2] border-l-[5px] border-l-[#1e3a5f] rounded-[18px] px-[13px] py-3 shadow-sm"
        >
          <InitialsAvatar name="App Help" toneClass="bg-[#1e3a5f] text-white">
            <LifeBuoy className="w-[18px] h-[18px]" />
          </InitialsAvatar>
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-bold text-gray-900 flex items-center gap-1.5">
              App Help
              <span className="text-[9px] font-extrabold uppercase tracking-[0.8px] bg-[#1e3a5f] text-white rounded-[5px] px-1.5 py-0.5">Support</span>
            </p>
            <p className="text-[12.5px] text-gray-500 truncate">
              {helpThread?.lastMessage ? helpThread.lastMessage.body : 'Questions, bugs, and ideas — ask here'}
            </p>
          </div>
          {!!helpThread?.lastMessage?.createdAt && (
            <span className="text-[11px] text-gray-400 flex-none">{inboxWhenLabel(helpThread.lastMessage.createdAt)}</span>
          )}
          {!!helpThread?.unread && (
            <span className="flex-none min-w-[21px] h-[21px] px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-bold flex items-center justify-center">
              {helpThread.unread}
            </span>
          )}
        </button>
        <button
          onClick={() => setShowResources(true)}
          className="w-full flex items-center gap-[11px] text-left bg-white border border-[#e5ebf2] rounded-[18px] px-[13px] py-3 shadow-sm mt-2"
        >
          <InitialsAvatar name="Carrier resources" toneClass="bg-[#1e3a5f] text-white">
            <BookOpen className="w-[18px] h-[18px]" />
          </InitialsAvatar>
          <div className="min-w-0 flex-1">
            <p className="text-[14.5px] font-bold text-gray-900">Carrier resources</p>
            <p className="text-[12.5px] text-gray-500 truncate">
              NALC and USPS documents, sorted by the situation you are in
            </p>
          </div>
        </button>
        {shouldShowNewCarrierShelf(loadSetupProfile(user)) && (
          <button
            onClick={() => setShowNewCarrierResources(true)}
            className="w-full flex items-center gap-[11px] text-left bg-white border border-[#e5ebf2] rounded-[18px] px-[13px] py-3 shadow-sm mt-2"
          >
            <InitialsAvatar name="New carrier resources" toneClass="bg-[#1e3a5f] text-white">
              <BookOpen className="w-[18px] h-[18px]" />
            </InitialsAvatar>
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-bold text-gray-900">New carrier resources</p>
              <p className="text-[12.5px] text-gray-500 truncate">
                The CCA job in plain words, with the documents underneath
              </p>
            </div>
          </button>
        )}
      </div>

      {chatThreads.length > 0 && (
        <div className="space-y-2">
          {chatThreads.map((t) => {
            let preview = t.lastMessage ? t.lastMessage.body : 'No messages yet';
            if (t.lastMessage && t.kind === 'group' && t.lastMessage.senderId !== user.id) {
              const sender = (t.members || []).find((mm) => mm.userId === t.lastMessage.senderId);
              const firstName = (sender?.displayName || '').trim().split(/\s+/)[0];
              if (firstName) preview = `${firstName}: ${t.lastMessage.body}`;
            }
            return (
              <button
                key={t.id}
                onClick={() => setOpenThread(t)}
                className="w-full flex items-center gap-[11px] text-left bg-white border border-[#e5ebf2] rounded-[18px] px-[13px] py-3 shadow-sm"
              >
                <InitialsAvatar name={threadTitle(t)} seed={t.kind === 'group' ? t.id : (t.peerId || t.id)} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-bold text-gray-900 truncate">
                    {threadTitle(t)}
                    {t.kind === 'group' && (
                      <span className="ml-1.5 align-[2px] text-[9px] font-extrabold uppercase tracking-[0.8px] text-green-700 bg-green-100 rounded-[5px] px-1.5 py-0.5">Group</span>
                    )}
                  </p>
                  <p className="text-[12.5px] text-gray-500 truncate">{preview}</p>
                </div>
                <span className="text-[11px] text-gray-400 flex-none">{inboxWhenLabel(t.lastMessage?.createdAt || t.lastMessageAt)}</span>
                {!!t.unread && (
                  <span className="flex-none min-w-[21px] h-[21px] px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-bold flex items-center justify-center">
                    {t.unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!profile?.hidden && (
      <Card>
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
            <Users className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">Your office</h3>
            <p className="text-xs text-gray-600">
              Carriers across your whole office who are listed
            </p>
          </div>
        </div>

        {!loaded && <p className="text-sm text-gray-500">Loading…</p>}

        {loaded && !eligible && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">
              You are not listed in the office directory right now. Listing is
              on by default: add the name you want shown and the ZIP of the
              side you work out of in Settings, and check the listing is on,
              and you can text the other carriers in your office. If you
              turned the listing off, that is where it turns back on.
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
            Nobody else in your office has listed themselves yet. When they do, they will show up here, from every ZIP in your office.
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
                    <InitialsAvatar name={p.displayName} seed={p.userId} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.displayName}</p>
                      <p className="text-xs text-gray-600">ZIP {p.stationZip}</p>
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
      )}
    </div>
  );
}
