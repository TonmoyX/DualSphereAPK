import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { format, isToday, isYesterday } from 'date-fns';
import type { ChatMessage, Conversation, MessagePage } from './types';

export const dmKeys = {
  list: (folder: string) => ['dm', 'list', folder] as const,
  conv: (id: string) => ['dm', 'conv', id] as const,
  msgs: (id: string) => ['dm', 'msgs', id] as const,
  unread: ['dm', 'unread'] as const,
};

export function convTitle(c: Conversation) {
  if (c.title) return c.title;
  if (!c.participants.length) return 'Just you';
  if (!c.isGroup) return c.participants[0].displayName;
  const names = c.participants.map((p) => p.displayName.split(' ')[0]);
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
}

export function presenceText(c: Conversation): string | null {
  const ps = c.participants;
  if (c.isGroup) {
    const on = ps.filter((p) => p.online).length;
    return `${c.memberCount} members${on ? `, ${on} online` : ''}`;
  }
  const p = ps[0];
  if (!p) return null;
  if (p.online) return 'online';
  if (p.online === null || !p.lastActiveAt) return 'last seen recently';
  const d = new Date(p.lastActiveAt);
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'last seen just now';
  if (mins < 60) return `last seen ${mins} minute${mins > 1 ? 's' : ''} ago`;
  if (isToday(d)) return `last seen at ${format(d, 'HH:mm')}`;
  if (isYesterday(d)) return `last seen yesterday at ${format(d, 'HH:mm')}`;
  return `last seen ${format(d, 'd MMM')}`;
}

export function listTime(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return format(d, 'HH:mm');
  if (Date.now() - d.getTime() < 6 * 86_400_000) return format(d, 'EEE');
  return format(d, 'd MMM');
}

/** Add a message to the newest page (pages are newest-first, messages inside a page oldest-first). */
export function appendMessage(qc: QueryClient, conversationId: string, message: ChatMessage, clientId?: string | null) {
  qc.setQueryData<InfiniteData<MessagePage>>(dmKeys.msgs(conversationId), (d) => {
    if (!d?.pages.length) return d;
    const exists = d.pages.some((p) => p.messages.some((m) => m.id === message.id || (!!clientId && m.clientId === clientId)));
    if (exists) {
      return { ...d, pages: d.pages.map((p) => ({ ...p, messages: p.messages.map((m) => (m.id === message.id || (!!clientId && m.clientId === clientId) ? message : m)) })) };
    }
    const [first, ...rest] = d.pages;
    return { ...d, pages: [{ ...first, messages: [...first.messages, message] }, ...rest] };
  });
}

export function patchMessage(qc: QueryClient, conversationId: string, id: string, fn: (m: ChatMessage) => ChatMessage) {
  qc.setQueryData<InfiniteData<MessagePage>>(dmKeys.msgs(conversationId), (d) =>
    d ? { ...d, pages: d.pages.map((p) => ({ ...p, messages: p.messages.map((m) => (m.id === id || m.clientId === id ? fn(m) : m)) })) } : d,
  );
}

export function removeMessage(qc: QueryClient, conversationId: string, id: string) {
  qc.setQueryData<InfiniteData<MessagePage>>(dmKeys.msgs(conversationId), (d) =>
    d ? { ...d, pages: d.pages.map((p) => ({ ...p, messages: p.messages.filter((m) => m.id !== id) })) } : d,
  );
}

export function patchConversation(qc: QueryClient, id: string, fn: (c: Conversation) => Conversation) {
  qc.setQueryData<Conversation>(dmKeys.conv(id), (c) => (c ? fn(c) : c));
  qc.setQueriesData<Conversation[]>({ queryKey: ['dm', 'list'] }, (l) => l?.map((c) => (c.id === id ? fn(c) : c)));
}

export function patchPresence(qc: QueryClient, userId: string, online: boolean, lastActiveAt: string | null) {
  const fix = (c: Conversation): Conversation => ({
    ...c,
    participants: c.participants.map((p) => (p.id === userId ? { ...p, online, lastActiveAt: lastActiveAt ?? p.lastActiveAt } : p)),
  });
  qc.setQueriesData<Conversation>({ queryKey: ['dm', 'conv'] }, (c) => (c ? fix(c) : c));
  qc.setQueriesData<Conversation[]>({ queryKey: ['dm', 'list'] }, (l) => l?.map(fix));
}

/** conversationId → userId → time they last sent "typing" (kept in the query cache, like the web). */
export type TypingMap = Record<string, Record<string, number>>;
export const typingKey = ['dm', 'typing'] as const;
