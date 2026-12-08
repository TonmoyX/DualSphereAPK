import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { post } from '@/lib/api';
import { callServiceRunning } from '@/lib/call-service';
import { getChatPrefs } from '@/lib/chat-prefs';
import { notifyMessage } from '@/lib/message-notify';
import { playMessageAlert } from '@/lib/sounds';
import { appendMessage, dmKeys, patchConversation, patchMessage, patchPresence, removeMessage, typingKey, type TypingMap } from '@/lib/dm';
import { getSocket } from '@/lib/socket';
import type { ChatMessage, Conversation, MessagePage } from '@/lib/types';
import { useToast } from '@/providers/toast';

/** User ids currently typing in a conversation. */
export function useTyping(conversationId: string): string[] {
  const { data } = useQuery<TypingMap>({ queryKey: typingKey, queryFn: () => ({}), staleTime: Infinity, gcTime: Infinity, initialData: {} });
  return Object.keys(data?.[conversationId] ?? {});
}

/**
 * Global DM socket wiring (mounted once, same as the web's useDmRealtime): keeps lists, threads,
 * unread badges, receipts, reactions, typing and presence in sync, and toasts new messages elsewhere.
 */
export function useDmRealtime(myId: string | undefined) {
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => { pathRef.current = pathname; }, [pathname]);

  useEffect(() => {
    if (!myId) return;
    const s = getSocket();
    const refreshLists = () => {
      void qc.invalidateQueries({ queryKey: ['dm', 'list'] });
      void qc.invalidateQueries({ queryKey: dmKeys.unread });
    };
    const setTyping = (conversationId: string, userId: string, at: number | null) =>
      qc.setQueryData<TypingMap>(typingKey, (m = {}) => {
        const conv = { ...(m[conversationId] ?? {}) };
        if (at) conv[userId] = at;
        else delete conv[userId];
        return { ...m, [conversationId]: conv };
      });

    const onMessage = ({ conversationId, message, clientId }: { conversationId: string; message: ChatMessage; clientId: string | null }) => {
      appendMessage(qc, conversationId, message, message.sender?.id === myId ? clientId : null);
      if (message.sender) setTyping(conversationId, message.sender.id, null);
      refreshLists();
      const viewing = pathRef.current === `/messages/${conversationId}`;
      if (viewing && message.sender?.id !== myId) void post(`/conversations/${conversationId}/read`).catch(() => {});
      // In the background without the service (it posts these itself when running) → phone notification
      if (AppState.currentState !== 'active') { if (!callServiceRunning()) void notifyMessage({ conversationId, message }); return; }
      if (!viewing && message.sender && message.sender.id !== myId && message.kind !== 'system' && message.kind !== 'call') {
        const conv = qc.getQueryData<Conversation>(dmKeys.conv(conversationId));
        if (conv?.muted) return;
        const prefs = getChatPrefs();
        if (conv ? (conv.isGroup ? prefs.notifyGroups : prefs.notifyPrivate) : true) playMessageAlert(prefs.msgSound, prefs.msgVibrate);
        if (!prefs.inApp) return;
        const body = message.kind === 'heart' ? '❤️' : message.content || (message.media.length ? 'Sent an attachment' : '');
        toast({ text: `${message.sender.displayName}: ${body.length > 60 ? `${body.slice(0, 60)}…` : body}`, kind: 'info', action: { label: 'Reply', onPress: () => router.push(`/messages/${conversationId}`) } });
      }
    };
    const onRead = ({ conversationId, userId, lastReadAt }: { conversationId: string; userId: string; lastReadAt: string }) =>
      patchConversation(qc, conversationId, (c) => ({ ...c, participants: c.participants.map((p) => (p.id === userId ? { ...p, lastReadAt } : p)) }));
    const onDelivered = ({ conversationId, userId, at }: { conversationId: string; userId: string; at: string }) =>
      patchConversation(qc, conversationId, (c) => ({ ...c, participants: c.participants.map((p) => (p.id === userId ? { ...p, lastDeliveredAt: at } : p)) }));
    const onReaction = ({ conversationId, messageId, reactions }: { conversationId: string; messageId: string; reactions: ChatMessage['reactions'] }) =>
      patchMessage(qc, conversationId, messageId, (m) => ({ ...m, reactions }));
    const onUnsend = ({ conversationId, messageId, removed }: { conversationId: string; messageId: string; removed?: boolean }) => {
      patchMessage(qc, conversationId, messageId, (m) => ({ ...m, unsent: !removed, removed: !!removed, content: '', media: [], reactions: [] }));
      refreshLists();
    };
    const onConversation = ({ conversationId }: { conversationId: string }) => {
      void qc.invalidateQueries({ queryKey: dmKeys.conv(conversationId) });
      void qc.invalidateQueries({ queryKey: dmKeys.msgs(conversationId) });
      refreshLists();
    };
    const onPresence = ({ userId, online, lastActiveAt }: { userId: string; online: boolean; lastActiveAt: string | null }) => patchPresence(qc, userId, online, lastActiveAt);
    const onEdit = ({ conversationId, message }: { conversationId: string; message: ChatMessage }) => { patchMessage(qc, conversationId, message.id, () => message); refreshLists(); };
    const onDeleted = ({ conversationId, messageId }: { conversationId: string; messageId: string }) => {
      removeMessage(qc, conversationId, messageId);
      qc.setQueryData<InfiniteData<MessagePage>>(dmKeys.msgs(conversationId), (d) =>
        d ? { ...d, pages: d.pages.map((p) => ({ ...p, messages: p.messages.map((m) => (m.replyTo?.id === messageId ? { ...m, replyTo: null } : m)) })) } : d,
      );
      void qc.invalidateQueries({ queryKey: dmKeys.conv(conversationId) });
      refreshLists();
    };
    const onHidden = ({ conversationId, messageId }: { conversationId: string; messageId: string }) => { removeMessage(qc, conversationId, messageId); refreshLists(); };
    const onTyping = ({ conversationId, userId, typing }: { conversationId: string; userId: string; typing: boolean }) => {
      if (userId === myId) return;
      if (!typing) return setTyping(conversationId, userId, null);
      const at = Date.now();
      setTyping(conversationId, userId, at);
      setTimeout(() => {
        if (qc.getQueryData<TypingMap>(typingKey)?.[conversationId]?.[userId] === at) setTyping(conversationId, userId, null);
      }, 6000);
    };
    const onBlock = () => { void qc.invalidateQueries({ queryKey: ['dm'] }); void qc.invalidateQueries({ queryKey: ['profile'] }); };

    const handlers: [string, (...a: never[]) => void][] = [
      ['dm:message', onMessage], ['dm:read', onRead], ['dm:delivered', onDelivered], ['dm:reaction', onReaction], ['dm:unsend', onUnsend], ['dm:conversation', onConversation],
      ['dm:unread', refreshLists], ['dm:block', onBlock], ['dm:edit', onEdit], ['dm:hidden', onHidden], ['dm:deleted', onDeleted],
      ['dm:typing', onTyping], ['user:presence', onPresence],
    ];
    handlers.forEach(([e, fn]) => s.on(e, fn as never));
    return () => handlers.forEach(([e, fn]) => s.off(e, fn as never));
  }, [myId, qc, toast, router]);
}
