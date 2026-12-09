import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { format, isToday, isYesterday } from 'date-fns';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDown, BellOff, BellRing, ChevronDown, ChevronLeft, ChevronUp, Info, MoreVertical, Phone, Pin, PinOff, Search, Trash2, User, Video, X } from 'lucide-react-native';
import { clearMessageNotification } from '@/lib/message-notify';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Composer, type SendPayload } from '@/components/chat/composer';
import { ConversationAvatar, ConversationInfo, DeleteMessageSheet, ForwardSheet, MessageMenu } from '@/components/chat/dialogs';
import { MessageBubble, useChatColors, type GroupPos, type Receipt } from '@/components/chat/message-bubble';
import { ImageViewer } from '@/components/media-grid';
import { ReportSheet } from '@/components/post-card';
import { TopBar } from '@/components/top-bar';
import { Button, Center, Sheet, SheetItem, Spinner, Verified } from '@/components/ui';
import { useTyping } from '@/hooks/use-dm';
import { ApiError, del, errorMessage, get, patch, post, put } from '@/lib/api';
import { appendMessage, convTitle, dmKeys, patchConversation, patchMessage, presenceText, removeMessage } from '@/lib/dm';
import type { ChatMessage, Conversation, Media, MessagePage } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useCalls, type Kind } from '@/providers/calls';
import { useToast } from '@/providers/toast';

const GROUP_GAP = 5 * 60_000;

function dayLabel(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return d.getFullYear() === new Date().getFullYear() ? format(d, 'd MMMM') : format(d, 'd MMMM yyyy');
}
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();
// Anonymous messages never group (two in a row may be from different people)
const same = (a?: ChatMessage, b?: ChatMessage) =>
  !!a && !!b && a.kind !== 'system' && b.kind !== 'system' && !!a.sender && a.sender.id === b.sender?.id && !!a.anonymous === !!b.anonymous &&
  sameDay(a.createdAt, b.createdAt) && Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) < GROUP_GAP;

const makeClientId = () => `c-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

type Send = SendPayload & { replyTo?: ChatMessage | null; anonymous?: boolean };

/**
 * Send a message, trying again a few times on a brief hiccup instead of showing "failed" straight away: a busy server
 * (429 / 502 / 504) or, for photos and voice notes, a dropped connection (the server recognises the same attachments
 * and returns the message it already saved, so a retry never posts twice). Text isn't retried after a dropped
 * connection: it may have arrived, and sending it again could duplicate it.
 */
async function sendWithRetry(path: string, body: { mediaIds?: string[] } & Record<string, unknown>): Promise<{ message: ChatMessage }> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await post<{ message: ChatMessage }>(path, body);
    } catch (e) {
      const busy = e instanceof ApiError && [429, 502, 504].includes(e.status);
      const dropped = e instanceof ApiError && e.status === 0 && !!body.mediaIds?.length;
      if (attempt >= 3 || !(busy || dropped)) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}

export default function Thread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c, wall, bubble, chip, chipFg } = useChatColors();
  const { user } = useAuth();
  const myId = user?.id ?? '';
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const calls = useCalls();
  const list = useRef<ComponentRef<typeof FlatList<ChatMessage>>>(null);
  const retryMap = useRef(new Map<string, Send>());
  const atBottomRef = useRef(true);
  const lastSeen = useRef<string | undefined>(undefined);
  const [anonMode, setAnonMode] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [deleting, setDeleting] = useState<ChatMessage | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [chatMenu, setChatMenu] = useState(false);
  const [viewer, setViewer] = useState<{ images: Media[]; index: number } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [hit, setHit] = useState(0);
  const [atBottom, setAtBottom] = useState(true);
  const [newWhileUp, setNewWhileUp] = useState(0);

  const convQ = useQuery({ queryKey: dmKeys.conv(id), queryFn: async () => (await get<{ conversation: Conversation }>(`/conversations/${id}`)).conversation });
  const msgsQ = useInfiniteQuery({
    queryKey: dmKeys.msgs(id),
    queryFn: ({ pageParam }) => get<MessagePage>(`/conversations/${id}/messages${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.hasMore ? last.cursor : null),
  });
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const searchQ = useQuery({
    queryKey: ['dm', 'search', id, term],
    queryFn: async () => (await get<{ messages: ChatMessage[] }>(`/conversations/${id}/search?q=${encodeURIComponent(term)}`)).messages,
    enabled: searchOpen && term.length > 0,
  });
  const cv = convQ.data;
  // Inverted list → newest first
  const messages = useMemo(() => msgsQ.data?.pages.flatMap((p) => [...p.messages].reverse()) ?? [], [msgsQ.data]);
  const newest = messages[0];
  const typers = useTyping(id);


  // Group chats: is a call running here?
  const isGroup = !!cv?.isGroup;
  useEffect(() => { if (isGroup) calls.watchGroup(id); }, [isGroup, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Count messages that arrive while scrolled up
  useEffect(() => {
    if (!newest || newest.id === lastSeen.current) return;
    if (lastSeen.current && !atBottomRef.current && newest.sender?.id !== myId) setNewWhileUp((n) => n + 1);
    lastSeen.current = newest.id;
  }, [newest, myId]);

  // Opened the chat → clear its phone notification
  useEffect(() => { void clearMessageNotification(id); }, [id, newest?.id]);

  // Read receipts
  useEffect(() => {
    if (!cv || !newest || newest.pending) return;
    if (newest.sender?.id === myId && cv.unreadCount === 0) return;
    const t = setTimeout(() => {
      post(`/conversations/${id}/read`).then(() => void qc.invalidateQueries({ queryKey: dmKeys.unread })).catch(() => {});
      patchConversation(qc, id, (x) => ({ ...x, unreadCount: 0 }));
    }, 300);
    return () => clearTimeout(t);
  }, [id, newest?.id, cv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollToBottom = () => { list.current?.scrollToOffset({ offset: 0, animated: true }); setNewWhileUp(0); };

  // Jump to a message (loads older pages until found)
  const jumpTo = async (mid: string) => {
    for (let i = 0; i < 15; i++) {
      const all = qc.getQueryData<{ pages: MessagePage[] }>(dmKeys.msgs(id))?.pages.flatMap((p) => [...p.messages].reverse()) ?? [];
      const idx = all.findIndex((m) => m.id === mid);
      if (idx >= 0) {
        setTimeout(() => {
          list.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
          setHighlight(mid);
          setTimeout(() => setHighlight(null), 1600);
        }, 60);
        return;
      }
      const r = await msgsQ.fetchNextPage();
      if (!r.hasNextPage && !r.data?.pages.some((p) => p.messages.some((m) => m.id === mid))) break;
    }
    toast('That message is no longer available.');
  };

  // ── actions ──
  const send = (p: Send) => {
    if (!user) return;
    const clientId = makeClientId();
    const reply = p.replyTo === undefined ? replyTo : p.replyTo;
    const temp: ChatMessage = {
      id: `tmp-${clientId}`, clientId, pending: true, conversationId: id,
      kind: p.heart ? 'heart' : p.mediaIds?.length ? 'media' : 'text',
      content: p.heart ? '❤️' : p.content ?? '',
      media: (p.media ?? []).map((m) => ({ id: m.id, url: m.url, type: m.kind, mime: m.mime, ...(p.voiceDuration ? { duration: p.voiceDuration } : {}) }) as Media),
      unsent: false, removed: false, anonymous: !!p.anonymous,
      sender: { id: myId, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl, isVerified: user.isVerified },
      replyTo: reply ? { id: reply.id, senderId: reply.sender?.id ?? null, senderName: reply.sender?.displayName ?? null, kind: reply.kind, content: reply.content, hasMedia: reply.media.length > 0, unsent: reply.unsent } : null,
      reactions: [], editedAt: null, forwardedFrom: null, createdAt: new Date().toISOString(),
    };
    retryMap.current.set(temp.id, { ...p, replyTo: reply });
    appendMessage(qc, id, temp);
    setReplyTo(null);
    scrollToBottom();
    sendWithRetry(`/conversations/${id}/messages`, { content: p.content, mediaIds: p.mediaIds, heart: p.heart, replyToId: reply?.id ?? null, clientId, voiceDuration: p.voiceDuration, anonymous: p.anonymous || undefined })
      .then(({ message }) => {
        appendMessage(qc, id, message, clientId);
        retryMap.current.delete(temp.id);
        void qc.invalidateQueries({ queryKey: ['dm', 'list'] });
        if (cv?.status === 'pending') void qc.invalidateQueries({ queryKey: dmKeys.conv(id) });
      })
      .catch((e) => {
        patchMessage(qc, id, temp.id, (m) => ({ ...m, pending: false, failed: true }));
        toast(errorMessage(e), 'error');
      });
  };
  const retry = (m: ChatMessage) => {
    const p = retryMap.current.get(m.id);
    removeMessage(qc, id, m.id);
    if (p) send(p);
  };
  const react = (m: ChatMessage, emoji: string | null) => {
    const before = m.reactions;
    patchMessage(qc, id, m.id, (x) => ({ ...x, reactions: emoji ? [...x.reactions.filter((r) => r.userId !== myId), { emoji, userId: myId }] : x.reactions.filter((r) => r.userId !== myId) }));
    post(`/messages/${m.id}/react`, { emoji }).catch((e) => { patchMessage(qc, id, m.id, (x) => ({ ...x, reactions: before })); toast(errorMessage(e), 'error'); });
  };
  const saveEdit = (m: ChatMessage, content: string) => {
    const before = m;
    patchMessage(qc, id, m.id, (x) => ({ ...x, content, editedAt: new Date().toISOString() }));
    patch<{ message: ChatMessage }>(`/messages/${m.id}`, { content })
      .then(({ message }) => patchMessage(qc, id, m.id, () => message))
      .catch((e) => { patchMessage(qc, id, m.id, () => before); toast(errorMessage(e), 'error'); });
  };
  const doDelete = (m: ChatMessage, scope: 'me' | 'everyone') => {
    setDeleting(null);
    removeMessage(qc, id, m.id); // both "for me" and "for everyone" leave no trace in the chat
    del(`/messages/${m.id}?scope=${scope}`)
      .then(() => void qc.invalidateQueries({ queryKey: ['dm', 'list'] }))
      .catch((e) => { toast(errorMessage(e), 'error'); void qc.invalidateQueries({ queryKey: dmKeys.msgs(id) }); });
  };
  const togglePinMessage = (m: ChatMessage | null) =>
    put<{ conversation: Conversation }>(`/conversations/${id}/pin-message`, { messageId: m?.id ?? null })
      .then(({ conversation }) => { qc.setQueryData(dmKeys.conv(id), conversation); toast(m ? 'Message pinned' : 'Message unpinned', 'success'); })
      .catch((e) => toast(errorMessage(e), 'error'));
  const togglePinChat = () =>
    put<{ conversation: Conversation }>(`/conversations/${id}/pin`, { pinned: !cv!.pinned })
      .then(({ conversation }) => { qc.setQueryData(dmKeys.conv(id), conversation); void qc.invalidateQueries({ queryKey: ['dm', 'list'] }); })
      .catch((e) => toast(errorMessage(e), 'error'));
  const toggleMute = () =>
    patch<{ conversation: Conversation }>(`/conversations/${id}`, { muted: !cv!.muted })
      .then(({ conversation }) => { qc.setQueryData(dmKeys.conv(id), conversation); void qc.invalidateQueries({ queryKey: ['dm', 'list'] }); })
      .catch((e) => toast(errorMessage(e), 'error'));

  if (convQ.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <TopBar active="messages" />
        <Center>
          <Text style={{ color: c.mutedFg, marginBottom: 12 }}>This conversation isn&apos;t available.</Text>
          <Button title="Back to messages" variant="outline" size="sm" onPress={() => router.replace('/messages')} />
        </Center>
      </View>
    );
  }

  const name = cv ? convTitle(cv) : '';
  const other = cv && !cv.isGroup ? cv.participants[0] : undefined;
  const typingNames = cv?.participants.filter((p) => typers.includes(p.id)) ?? [];
  const status = typingNames.length ? (cv?.isGroup ? `${typingNames[0].displayName.split(' ')[0]} is typing…` : 'typing…') : cv ? presenceText(cv) : null;
  const inCall = calls.busy;
  // 1:1 calls — only when both sides can actually talk
  const canCall = !!other && cv?.status === 'accepted' && !cv.blockedByMe && !cv.blockedMe && !other.deactivated;
  const call = (kind: Kind) => other && calls.startCall(id, { id: other.id, username: other.username, displayName: other.displayName, avatarUrl: other.avatarUrl }, kind);
  // Group calls: anyone in the group can start one, or join the one already running
  const canGroupCall = !!cv?.isGroup && cv.status === 'accepted' && cv.participants.length > 0;
  const groupCallHere = calls.groupCalls[id] ?? null;
  const results = searchQ.data ?? [];

  const receiptFor = (m: ChatMessage): Receipt => {
    if (m.sender?.id !== myId) return null;
    if (m.failed) return 'failed';
    if (m.pending) return 'pending';
    const at = new Date(m.createdAt);
    const others = cv?.participants ?? [];
    if (others.some((p) => p.lastReadAt && new Date(p.lastReadAt) >= at)) return 'read';
    if (others.some((p) => (p.lastDeliveredAt && new Date(p.lastDeliveredAt) >= at) || p.online)) return 'delivered';
    return 'sent';
  };
  const callBack = canCall && !inCall ? call : canGroupCall && !inCall && !groupCallHere ? (k: Kind) => calls.startGroup(id, name, k) : undefined;

  const ico = c.mutedFg;
  const chipStyle = { backgroundColor: chip, color: chipFg, fontSize: 12, fontWeight: '600' as const, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, overflow: 'hidden' as const, textAlign: 'center' as const };

  return (
    <View style={{ flex: 1, backgroundColor: wall }}>
      <TopBar active="messages" />

      {/* ── Header ── */}
      <View style={{ height: 64, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, backgroundColor: c.card, borderBottomWidth: 1, borderColor: c.border }}>
        <HdrBtn icon={<ChevronLeft size={26} color={c.foreground} />} onPress={() => (router.canGoBack() ? router.back() : router.replace('/messages'))} label='Back' />
        {searchOpen ? (
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 999, paddingHorizontal: 10 }}>
              <Search size={16} color={c.mutedFg} />
              <TextInput
                autoFocus
                value={q}
                onChangeText={(t) => { setQ(t); setHit(0); }}
                onSubmitEditing={() => { if (results.length) { const i = Math.min(hit, results.length - 1); void jumpTo(results[i].id); setHit(Math.min(hit + 1, results.length - 1)); } }}
                placeholder="Search in chat"
                placeholderTextColor={c.mutedFg}
                returnKeyType="search"
                style={{ flex: 1, height: 40, marginLeft: 6, color: c.foreground, fontSize: 14 }}
              />
            </View>
            {!!q && <Text style={{ color: c.mutedFg, fontSize: 12, marginHorizontal: 2 }}>{results.length ? `${Math.min(hit + 1, results.length)} of ${results.length}` : searchQ.isFetching ? '…' : 'No results'}</Text>}
            <HdrBtn icon={<ChevronUp size={20} color={ico} />} onPress={() => { const i = Math.min(hit + 1, results.length - 1); setHit(i); void jumpTo(results[i].id); }} label='Older result' disabled={!results.length} />
            <HdrBtn icon={<ChevronDown size={20} color={ico} />} onPress={() => { const i = Math.max(hit - 1, 0); setHit(i); void jumpTo(results[i].id); }} label='Newer result' disabled={!results.length} />
            <HdrBtn icon={<X size={20} color={ico} />} onPress={() => { setSearchOpen(false); setQ(''); }} label='Close search' />
          </View>
        ) : (
          <>
            <Pressable onPress={() => cv && setInfoOpen(true)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {cv && <ConversationAvatar c={cv} size={42} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '700', fontSize: 16, flexShrink: 1 }}>{name}</Text>
                  {other?.isVerified && <Verified size={14} />}
                </View>
                {!!status && <Text numberOfLines={1} style={{ fontSize: 13, color: typingNames.length || status === 'online' ? c.primary : c.mutedFg }}>{status}</Text>}
              </View>
            </Pressable>
            {canCall && (
              <>
                <HdrBtn icon={<Phone size={21} color={ico} />} onPress={() => call('audio')} label='Voice call' disabled={inCall} />
                <HdrBtn icon={<Video size={23} color={ico} />} onPress={() => call('video')} label='Video call' disabled={inCall} />
              </>
            )}
            {canGroupCall && !groupCallHere && (
              <>
                <HdrBtn icon={<Phone size={21} color={ico} />} onPress={() => calls.startGroup(id, name, 'audio')} label='Group voice call' disabled={inCall} />
                <HdrBtn icon={<Video size={23} color={ico} />} onPress={() => calls.startGroup(id, name, 'video')} label='Group video call' disabled={inCall} />
              </>
            )}
            <HdrBtn icon={<Search size={21} color={ico} />} onPress={() => setSearchOpen(true)} label='Search in chat' />
            <HdrBtn icon={<MoreVertical size={21} color={ico} />} onPress={() => setChatMenu(true)} label='Chat menu' disabled={!cv} />
          </>
        )}
      </View>

      {/* Group call running in this chat → join banner */}
      {groupCallHere && !inCall && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#22c55e1a', borderBottomWidth: 1, borderColor: c.border }}>
          <Pulse />
          <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontSize: 14 }}>
            <Text style={{ fontWeight: '700' }}>{groupCallHere.kind === 'video' ? 'Video' : 'Voice'} call in progress</Text>
            <Text style={{ color: c.mutedFg }}> · {groupCallHere.participants.map((p) => p.displayName.split(' ')[0]).join(', ')}</Text>
          </Text>
          <Pressable onPress={() => calls.joinGroup(groupCallHere.callId, id, name, groupCallHere.kind)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#16a34a', borderRadius: 16, paddingHorizontal: 12, height: 32 }}>
            {groupCallHere.kind === 'video' ? <Video size={16} color="#fff" /> : <Phone size={16} color="#fff" />}
            <Text style={{ color: '#fff', fontWeight: '700' }}>Join</Text>
          </Pressable>
        </View>
      )}

      {/* ── Pinned message bar ── */}
      {cv?.pinnedMessage && !searchOpen && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: c.card, borderBottomWidth: 1, borderColor: c.border }}>
          <Pressable onPress={() => void jumpTo(cv.pinnedMessage!.id)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 3, height: 32, borderRadius: 2, backgroundColor: c.primary }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: c.primary }}>Pinned message</Text>
              <Text numberOfLines={1} style={{ fontSize: 13, color: c.mutedFg }}>{cv.pinnedMessage.preview}</Text>
            </View>
          </Pressable>
          <HdrBtn icon={<X size={16} color={ico} />} onPress={() => void togglePinMessage(null)} label='Unpin message' />
        </View>
      )}

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {/* ── Messages ── */}
        <View style={{ flex: 1 }}>
          {msgsQ.isLoading || !cv ? <Center><Spinner size="large" /></Center> : (
            <FlatList
              ref={list}
              data={messages}
              inverted
              keyExtractor={(m) => m.clientId ?? m.id}
              onEndReachedThreshold={0.4}
              onEndReached={() => msgsQ.hasNextPage && !msgsQ.isFetchingNextPage && void msgsQ.fetchNextPage()}
              onScrollToIndexFailed={(info) => {
                list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
                setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 250);
              }}
              onScroll={(e) => {
                const bottom = e.nativeEvent.contentOffset.y < 120;
                atBottomRef.current = bottom;
                if (bottom !== atBottom) setAtBottom(bottom);
                if (bottom && newWhileUp) setNewWhileUp(0);
              }}
              scrollEventThrottle={64}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 6, paddingTop: 8, paddingBottom: 12 }}
              ListHeaderComponent={typingNames.length > 0 ? <TypingDots dot={c.mutedFg} bubble={bubble} /> : undefined}
              ListFooterComponent={
                <>
                  {msgsQ.isFetchingNextPage && <Spinner style={{ marginBottom: 12 }} />}
                  {!msgsQ.hasNextPage && (
                    <View style={{ alignSelf: 'center', alignItems: 'center', marginBottom: 20, marginTop: 4, paddingHorizontal: 24, paddingVertical: 18, borderRadius: 18, backgroundColor: bubble, maxWidth: 300 }}>
                      <ConversationAvatar c={cv} size={72} />
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 }}>
                        <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 16 }}>{name}</Text>
                        {other?.isVerified && <Verified />}
                      </View>
                      {other && <Text style={{ color: c.mutedFg, fontSize: 14 }}>@{other.username}</Text>}
                      {cv.isGroup && <Text style={{ color: c.mutedFg, fontSize: 14 }}>{cv.memberCount} members</Text>}
                      {messages.length === 0 && <Text style={{ color: c.mutedFg, fontSize: 14, marginTop: 8 }}>No messages here yet. Say hi! 👋</Text>}
                    </View>
                  )}
                </>
              }
              renderItem={({ item: m, index: i }) => {
                const prev = messages[i + 1]; // older
                const next = messages[i - 1]; // newer
                const newDay = !prev || !sameDay(prev.createdAt, m.createdAt);
                const chipEl = newDay ? <View style={{ alignItems: 'center', marginVertical: 8 }}><Text style={chipStyle}>{dayLabel(m.createdAt)}</Text></View> : null;
                if (m.kind === 'system') {
                  return (
                    <View>
                      {chipEl}
                      <View style={{ alignItems: 'center', marginVertical: 8, paddingHorizontal: 20 }}><Text style={chipStyle}>{m.content}</Text></View>
                    </View>
                  );
                }
                const withPrev = same(prev, m) && !newDay;
                const withNext = same(m, next);
                const pos: GroupPos = withPrev && withNext ? 'middle' : withPrev ? 'last' : withNext ? 'first' : 'single';
                const mine = m.sender?.id === myId;
                return (
                  <View>
                    {chipEl}
                    <MessageBubble
                      m={m}
                      mine={mine}
                      pos={pos}
                      myId={myId}
                      receipt={receiptFor(m)}
                      highlight={highlight === m.id}
                      showAvatar={!mine && cv.isGroup && !withNext}
                      showName={cv.isGroup && !mine && !withPrev}
                      onMenu={() => setMenuFor(m)}
                      onReact={(e) => react(m, e)}
                      onRetry={() => retry(m)}
                      onJumpTo={(mid) => void jumpTo(mid)}
                      onCallBack={callBack}
                      onOpenMedia={(images, index) => setViewer({ images, index })}
                    />
                  </View>
                );
              }}
            />
          )}

          {/* Scroll-to-bottom with unread counter */}
          {!atBottom && (
            <Pressable onPress={scrollToBottom} accessibilityLabel="Scroll to latest" style={{ position: 'absolute', right: 14, bottom: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: c.card, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
              <ArrowDown size={20} color={c.mutedFg} />
              {newWhileUp > 0 && (
                <View style={{ position: 'absolute', top: -8, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{newWhileUp}</Text>
                </View>
              )}
            </Pressable>
          )}
        </View>

        {/* ── Footer: request / blocked / composer ── */}
        {!cv ? null : cv.status === 'pending' ? (
          <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 20, paddingVertical: 18, alignItems: 'center' }}>
            <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15 }}>{name} wants to message you</Text>
            <Text style={{ color: c.mutedFg, fontSize: 13, textAlign: 'center', marginTop: 4 }}>You&apos;re not friends yet. If you accept, they&apos;ll be able to see when you&apos;ve read their messages.</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              {other && (
                <Button title="Block" variant="ghost" textStyle={{ color: c.destructive }} onPress={() =>
                  void post(`/blocks/${other.id}`).then(() => del(`/conversations/${id}`)).then(() => { toast(`Blocked ${other.displayName}`, 'success'); void qc.invalidateQueries({ queryKey: ['dm'] }); router.replace('/messages'); }).catch((e) => toast(errorMessage(e), 'error'))
                } />
              )}
              <Button title="Delete" variant="ghost" textStyle={{ color: c.destructive }} onPress={() =>
                void del(`/conversations/${id}`).then(() => { void qc.invalidateQueries({ queryKey: ['dm'] }); router.replace('/messages'); }).catch((e) => toast(errorMessage(e), 'error'))
              } />
              <Button title="Accept" onPress={() =>
                void post<{ conversation: Conversation }>(`/conversations/${id}/accept`).then(({ conversation }) => {
                  qc.setQueryData(dmKeys.conv(id), conversation);
                  void qc.invalidateQueries({ queryKey: ['dm', 'list'] });
                  void qc.invalidateQueries({ queryKey: dmKeys.unread });
                }).catch((e) => toast(errorMessage(e), 'error'))
              } />
            </View>
          </View>
        ) : cv.blockedByMe ? (
          <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 18, flexDirection: 'row', justifyContent: 'center' }}>
            <Text style={{ color: c.foreground }}>You blocked {name}. </Text>
            <Text style={{ color: c.primary, fontWeight: '700' }} onPress={() => other && void del(`/blocks/${other.id}`).then(() => qc.invalidateQueries({ queryKey: dmKeys.conv(id) })).catch((e) => toast(errorMessage(e), 'error'))}>Unblock</Text>
          </View>
        ) : cv.blockedMe || other?.deactivated ? (
          <Text style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 18, textAlign: 'center', color: c.mutedFg }}>You can&apos;t reply to this conversation.</Text>
        ) : cv.isGroup && cv.participants.length === 0 ? (
          <Text style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 18, textAlign: 'center', color: c.mutedFg }}>Everyone else has left this chat.</Text>
        ) : (
          <Composer
            conversationId={id}
            isGroup={cv.isGroup}
            anonymous={cv.isGroup && anonMode}
            onToggleAnonymous={cv.isGroup ? () => setAnonMode((v) => !v) : undefined}
            replyTo={replyTo}
            editing={editing}
            onCancel={() => { setReplyTo(null); setEditing(null); }}
            onSend={(p) => send({ ...p, anonymous: cv.isGroup && anonMode })}
            onSaveEdit={saveEdit}
            myId={myId}
          />
        )}
      </KeyboardAvoidingView>

      {/* ── Sheets ── */}
      <MessageMenu
        m={menuFor}
        myId={myId}
        pinned={!!menuFor && cv?.pinnedMessage?.id === menuFor.id}
        canEdit={!!menuFor && menuFor.sender?.id === myId && !menuFor.unsent && !menuFor.removed && !menuFor.pending && (menuFor.kind === 'text' || menuFor.kind === 'media')}
        onClose={() => setMenuFor(null)}
        onReact={(e) => menuFor && react(menuFor, e)}
        onReply={() => { setEditing(null); setReplyTo(menuFor); }}
        onEdit={() => { setReplyTo(null); setEditing(menuFor); }}
        onForward={() => setForwarding(menuFor)}
        onPin={() => menuFor && void togglePinMessage(cv?.pinnedMessage?.id === menuFor.id ? null : menuFor)}
        onDelete={() => setDeleting(menuFor)}
        onReport={() => menuFor && setReporting(menuFor.id)}
      />
      {cv && (
        <>
          <DeleteMessageSheet key={deleting?.id ?? 'none'} m={deleting} mine={deleting?.sender?.id === myId} conv={cv} onClose={() => setDeleting(null)} onConfirm={(scope) => deleting && doDelete(deleting, scope)} />
          <ConversationInfo key={cv.id + (cv.title ?? '')} conv={cv} open={infoOpen} onClose={() => setInfoOpen(false)} />
          <Sheet open={chatMenu} onClose={() => setChatMenu(false)}>
            {other && <SheetItem icon={<User size={20} color={c.foreground} />} label="View profile" onPress={() => { setChatMenu(false); router.push(`/profile/${other.username}`); }} />}
            <SheetItem icon={<Info size={20} color={c.foreground} />} label="Chat info" onPress={() => { setChatMenu(false); setInfoOpen(true); }} />
            <SheetItem icon={cv.pinned ? <PinOff size={20} color={c.foreground} /> : <Pin size={20} color={c.foreground} />} label={cv.pinned ? 'Unpin chat' : 'Pin chat'} onPress={() => { setChatMenu(false); void togglePinChat(); }} />
            <SheetItem icon={cv.muted ? <BellRing size={20} color={c.foreground} /> : <BellOff size={20} color={c.foreground} />} label={cv.muted ? 'Unmute' : 'Mute notifications'} onPress={() => { setChatMenu(false); void toggleMute(); }} />
            <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Delete chat…" danger onPress={() => { setChatMenu(false); setInfoOpen(true); }} />
          </Sheet>
        </>
      )}
      <ForwardSheet m={forwarding} onClose={() => setForwarding(null)} />
      {reporting && <ReportSheet target={{ type: 'message', id: reporting }} onClose={() => setReporting(null)} />}
      <ImageViewer images={viewer?.images ?? []} index={viewer ? viewer.index : null} onClose={() => setViewer(null)} />
    </View>
  );
}

function HdrBtn({ icon, onPress, label, disabled = false }: { icon: ReactNode; onPress: () => void; label: string; disabled?: boolean }) {
  const { c } = useChatColors();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityLabel={label} hitSlop={4} style={({ pressed }) => ({ padding: 8, borderRadius: 20, opacity: disabled ? 0.4 : 1, backgroundColor: pressed ? c.accent : 'transparent' })}>{icon}</Pressable>
  );
}

function Pulse() {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1200, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <View style={{ width: 10, height: 10, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#22c55e', opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) }] }} />
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#22c55e' }} />
    </View>
  );
}

/** Three bouncing dots in a bubble ("typing…"). */
function TypingDots({ dot, bubble }: { dot: string; bubble: string }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [v]);
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 4, marginBottom: 8 }}>
      <View accessibilityLabel="typing" style={{ flexDirection: 'row', gap: 4, borderRadius: 16, borderBottomLeftRadius: 4, backgroundColor: bubble, paddingHorizontal: 16, paddingVertical: 12 }}>
        {[0, 1, 2].map((d) => {
          const s = d * 0.15;
          return (
            <Animated.View
              key={d}
              style={{
                width: 8, height: 8, borderRadius: 4, backgroundColor: dot, opacity: 0.6,
                transform: [{ translateY: v.interpolate({ inputRange: [0, s + 0.001, s + 0.25, s + 0.5, 1], outputRange: [0, 0, -4, 0, 0] }) }],
              }}
            />
          );
        })}
      </View>
    </View>
  );
}
