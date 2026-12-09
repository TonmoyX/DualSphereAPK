import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { BellOff, BellRing, Check, CheckCheck, Pin, PinOff, Plus, Search, Settings2, Trash2, Users } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { ConversationAvatar, NewChatSheet } from '@/components/chat/dialogs';
import { FriendsStrip } from '@/components/chat/friends-strip';
import { TopBar } from '@/components/top-bar';
import { Sheet, SheetItem } from '@/components/ui';
import { useTyping } from '@/hooks/use-dm';
import { del, errorMessage, get, patch, put } from '@/lib/api';
import { convTitle, dmKeys, listTime } from '@/lib/dm';
import { useTheme } from '@/lib/theme';
import type { Conversation } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

export default function Inbox() {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [folder, setFolder] = useState<'primary' | 'requests'>('primary');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [composing, setComposing] = useState(false);
  const [menuFor, setMenuFor] = useState<Conversation | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  // keep relative times fresh
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const list = useQuery({
    queryKey: [...dmKeys.list(folder), term],
    queryFn: async () => (await get<{ conversations: Conversation[] }>(`/conversations?folder=${folder}${term ? `&q=${encodeURIComponent(term)}` : ''}`)).conversations,
    enabled: !!user,
  });
  const unread = useQuery({ queryKey: dmKeys.unread, queryFn: () => get<{ primary: number; requests: number }>('/conversations/unread-count'), enabled: !!user });

  const act = (fn: () => Promise<unknown>) => fn().then(() => qc.invalidateQueries({ queryKey: ['dm'] })).catch((e) => toast(errorMessage(e), 'error'));

  return (
    <View style={{ flex: 1, backgroundColor: c.card }}>
      <TopBar active="messages" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 999, paddingHorizontal: 12 }}>
          <Search size={16} color={c.mutedFg} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 40, marginLeft: 8, color: c.foreground, fontSize: 14 }} />
        </View>
        <Pressable onPress={() => router.push('/chat-settings')} accessibilityLabel="Chat settings" hitSlop={6} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.muted, alignItems: 'center', justifyContent: 'center' }}>
          <Settings2 size={19} color={c.foreground} />
        </Pressable>
      </View>
      <FriendsStrip filter={q} />
      <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 12, borderBottomWidth: 1, borderColor: c.border }}>
        {(['primary', 'requests'] as const).map((f) => {
          const on = folder === f;
          const n = f === 'primary' ? unread.data?.primary : unread.data?.requests;
          return (
            <Pressable key={f} onPress={() => setFolder(f)} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: on ? c.primary : c.mutedFg }}>{f === 'primary' ? 'All chats' : 'Requests'}</Text>
              {!!n && (
                <View style={{ marginLeft: 6, borderRadius: 10, paddingHorizontal: 6, backgroundColor: f === 'primary' ? c.primary : c.mutedFg + '4d' }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: f === 'primary' ? '#fff' : c.foreground }}>{n}</Text>
                </View>
              )}
              {on && <View style={{ position: 'absolute', left: 8, right: 8, bottom: -1, height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: c.primary }} />}
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={list.data ?? []}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingVertical: 6, paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={c.primary} />}
        ListEmptyComponent={
          list.isLoading ? (
            <View>
              {Array.from({ length: 7 }, (_, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
                  <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: c.muted }} />
                  <View style={{ flex: 1, gap: 8 }}><View style={{ height: 13, width: 130, borderRadius: 6, backgroundColor: c.muted }} /><View style={{ height: 11, width: 190, borderRadius: 6, backgroundColor: c.muted }} /></View>
                </View>
              ))}
            </View>
          ) : (
            <Text style={{ color: c.mutedFg, textAlign: 'center', paddingHorizontal: 32, paddingVertical: 48, fontSize: 14 }}>
              {folder === 'requests' ? "No message requests. Messages from people who aren't your friends show up here." : term ? 'No chats match.' : 'No chats yet. Tap the button below to start one.'}
            </Text>
          )
        }
        renderItem={({ item }) => <Row conv={item} myId={user?.id} onPress={() => router.push(`/messages/${item.id}`)} onLongPress={() => setMenuFor(item)} />}
      />

      {/* Floating "new chat / new group" — group icon with a + (same as web) */}
      <Pressable
        onPress={() => setComposing(true)}
        accessibilityLabel="New group or chat"
        style={({ pressed }) => ({ position: 'absolute', right: 16, bottom: 24, width: 56, height: 56, borderRadius: 28, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.95 : 1 }], elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } })}
      >
        <Users size={24} color="#fff" />
        <View style={{ position: 'absolute', right: 9, bottom: 10, width: 20, height: 20, borderRadius: 10, backgroundColor: '#34d399', borderWidth: 2, borderColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Plus size={13} color="#fff" strokeWidth={3.5} />
        </View>
      </Pressable>

      <NewChatSheet open={composing} onClose={() => setComposing(false)} />
      <Sheet open={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor ? convTitle(menuFor) : undefined}>
        {menuFor && (
          <>
            <SheetItem icon={menuFor.pinned ? <PinOff size={20} color={c.foreground} /> : <Pin size={20} color={c.foreground} />} label={menuFor.pinned ? 'Unpin' : 'Pin to top'} onPress={() => { const m = menuFor; setMenuFor(null); void act(() => put(`/conversations/${m.id}/pin`, { pinned: !m.pinned })); }} />
            <SheetItem icon={menuFor.muted ? <BellRing size={20} color={c.foreground} /> : <BellOff size={20} color={c.foreground} />} label={menuFor.muted ? 'Unmute' : 'Mute'} onPress={() => { const m = menuFor; setMenuFor(null); void act(() => patch(`/conversations/${m.id}`, { muted: !m.muted })); }} />
            <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Delete chat (for me)" danger onPress={() => { const m = menuFor; setMenuFor(null); void act(() => del(`/conversations/${m.id}`)); }} />
          </>
        )}
      </Sheet>
    </View>
  );
}

/** Telegram-style chat row: name + time · preview + unread pill / ticks (FrontDS conversation-list). */
function Row({ conv, myId, onPress, onLongPress }: { conv: Conversation; myId?: string; onPress: () => void; onLongPress: () => void }) {
  const { c } = useTheme();
  const typers = useTyping(conv.id);
  const lm = conv.lastMessage;
  const mine = lm?.senderId === myId && lm?.kind !== 'system';
  const read = mine && conv.participants.some((p) => p.lastReadAt && lm && new Date(p.lastReadAt) >= new Date(lm.createdAt));
  const typing = conv.participants.filter((p) => typers.includes(p.id));
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} style={({ pressed }) => ({ marginHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
      <ConversationAvatar c={conv} size={54} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 15, fontWeight: '700' }}>{convTitle(conv)}</Text>
          {conv.muted && <BellOff size={14} color={c.mutedFg} />}
          <View style={{ flex: 1 }} />
          {mine && (read ? <CheckCheck size={16} color={c.primary} /> : <Check size={16} color={c.primary} />)}
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>{lm ? listTime(lm.createdAt) : ''}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: c.mutedFg, fontSize: 14 }}>
            {typing.length ? (
              <Text style={{ color: c.primary }}>{conv.isGroup ? `${typing[0].displayName.split(' ')[0]} is typing…` : 'typing…'}</Text>
            ) : lm ? (
              <>
                {mine && <Text style={{ color: c.foreground + 'cc' }}>{lm.anonymous ? 'You (anonymous): ' : 'You: '}</Text>}
                {!mine && lm.anonymous && <Text style={{ color: c.anon }}>Anonymous: </Text>}
                {lm.preview}
              </>
            ) : 'No messages yet'}
          </Text>
          {conv.unreadCount > 0 ? (
            <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: conv.muted ? c.mutedFg + '66' : c.primary }}>
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{conv.unreadCount > 99 ? '99+' : conv.unreadCount}</Text>
            </View>
          ) : conv.pinned ? <Pin size={14} color={c.mutedFg} style={{ transform: [{ rotate: '45deg' }] }} /> : null}
        </View>
      </View>
    </Pressable>
  );
}
