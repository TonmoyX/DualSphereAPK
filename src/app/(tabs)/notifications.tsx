import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { AtSign, Bell, CheckCheck, Heart, MessageCircle, Repeat2, Shield, UserPlus, Users, VenetianMask } from 'lucide-react-native';
import { useEffect } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { GlassScreen, useNavSpace } from '@/components/glass';
import { TopBar } from '@/components/top-bar';
import { AnonAvatar, Avatar, Empty, Spinner } from '@/components/ui';
import { get, post } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { Notification } from '@/lib/types';
import { timeAgo } from '@/lib/utils';

type Page = { items: Notification[]; cursor: string | null; hasMore: boolean };

const ICON: Record<Notification['type'], { Icon: typeof Bell; color: string }> = {
  like: { Icon: Heart, color: '#ec4899' },
  comment: { Icon: MessageCircle, color: '#3b82f6' },
  reply: { Icon: MessageCircle, color: '#3b82f6' },
  share: { Icon: Repeat2, color: '#10b981' },
  tag: { Icon: AtSign, color: '#8b5cf6' },
  friend_request: { Icon: UserPlus, color: '#5b52f0' },
  friend_accept: { Icon: Users, color: '#5b52f0' },
  security: { Icon: Shield, color: '#f59e0b' },
  moderation: { Icon: Shield, color: '#ef4444' },
  system: { Icon: Bell, color: '#64748b' },
};

function text(n: Notification) {
  const who = n.actorAnon ? 'Anonymous' : n.actor?.displayName ?? 'Someone';
  switch (n.type) {
    case 'like': return `${who} liked your post`;
    case 'comment': return `${who} commented on your post`;
    case 'reply': return `${who} replied to your comment`;
    case 'share': return `${who} shared your post`;
    case 'tag': return `${who} tagged you in a post`;
    case 'friend_request': return `${who} sent you a friend request`;
    case 'friend_accept': return `${who} accepted your friend request`;
    default: return n.message ?? 'Notification';
  }
}

export default function Notifications() {
  const { c } = useTheme();
  const navSpace = useNavSpace();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['notifications', 'list'],
    queryFn: ({ pageParam }) => get<Page>(`/notifications?limit=30${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => (l.hasMore && l.cursor ? l.cursor : undefined),
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const markAll = useMutation({
    mutationFn: () => post('/notifications/read'),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });

  useEffect(() => {
    const s = getSocket();
    const on = () => void qc.invalidateQueries({ queryKey: ['notifications'] });
    s.on('notification', on);
    return () => { s.off('notification', on); };
  }, [qc]);

  const open = (n: Notification) => {
    if (!n.read) {
      qc.setQueryData<InfiniteData<Page>>(['notifications', 'list'], (d) => d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) })) });
      post('/notifications/read', { ids: [n.id] }).then(() => qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })).catch(() => {});
    }
    if (n.postId) router.push(`/post/${n.postId}${n.commentId ? '?comments=1' : ''}`);
    else if ((n.type === 'friend_request' || n.type === 'friend_accept') && n.actor) router.push(`/profile/${n.actor.username}`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar />
      <GlassScreen>
      <FlatList
        contentContainerStyle={{ paddingBottom: navSpace }}
        data={items}
        keyExtractor={(n) => n.id}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.primary} />}
        ListHeaderComponent={
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 }}>
            <Text style={{ flex: 1, color: c.foreground, fontSize: 24, fontWeight: '800' }}>Notifications</Text>
            {items.some((n) => !n.read) && (
              <Pressable onPress={() => markAll.mutate()} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} hitSlop={8}>
                <CheckCheck size={18} color={c.primary} />
                <Text style={{ color: c.primary, fontWeight: '600' }}>Mark all read</Text>
              </Pressable>
            )}
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Spinner style={{ marginTop: 30 }} /> : <Empty icon={<Bell size={32} color={c.mutedFg} />} title="No notifications yet" />}
        ListFooterComponent={q.isFetchingNextPage ? <Spinner style={{ margin: 16 }} /> : undefined}
        renderItem={({ item: n }) => {
          const meta = ICON[n.type] ?? ICON.system;
          return (
            <Pressable onPress={() => open(n)} style={({ pressed }) => ({ flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: pressed ? c.accent : n.read ? 'transparent' : c.primary + '10' })}>
              <View>
                {n.actorAnon || !n.actor ? <AnonAvatar size={52} /> : <Avatar uri={n.actor.avatarUrl} name={n.actor.displayName} size={52} />}
                <View style={{ position: 'absolute', right: -3, bottom: -3, width: 24, height: 24, borderRadius: 12, backgroundColor: meta.color, borderWidth: 2, borderColor: c.background, alignItems: 'center', justifyContent: 'center' }}>
                  <meta.Icon size={12} color="#fff" fill={n.type === 'like' ? '#fff' : 'transparent'} />
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.foreground, fontSize: 15, fontWeight: n.read ? '400' : '600' }}>{text(n)}</Text>
                {!!n.postExcerpt && <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 13, marginTop: 2 }}>&ldquo;{n.postExcerpt}&rdquo;</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                  <Text style={{ color: n.read ? c.mutedFg : c.primary, fontSize: 12, fontWeight: '600' }}>{timeAgo(n.createdAt)}</Text>
                  {n.onAnonymousPost && <><VenetianMask size={12} color={c.anon} /><Text style={{ color: c.anon, fontSize: 12 }}>your anonymous post</Text></>}
                </View>
              </View>
              {!n.read && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary, alignSelf: 'center' }} />}
            </Pressable>
          );
        }}
      />
      </GlassScreen>
    </View>
  );
}
