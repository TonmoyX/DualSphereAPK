import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useIsFocused, useRouter } from 'expo-router';
import { Bookmark, Clapperboard, Heart, MessageCircle, Send } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View, type LayoutChangeEvent, type ListViewToken } from 'react-native';
import { GlassScreen, useNavSpace } from '@/components/glass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnonAvatar, Avatar, Center, Empty, Spinner } from '@/components/ui';
import { ReelVideo } from '@/components/reel-video';
import { ShareSheet } from '@/components/post-card';
import { del, errorMessage, get, post as apiPost } from '@/lib/api';
import { patchPost } from '@/lib/cache';
import type { FeedPage, Post } from '@/lib/types';
import { compact } from '@/lib/utils';
import { handOffVideos } from '@/lib/video-handoff';
import { useToast } from '@/providers/toast';

/** Full-screen vertical video pager (videos from the feed, like the web's Reels page). */
export default function Reels() {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [h, setH] = useState(0);
  const [active, setActive] = useState(0);
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['reels'],
    queryFn: ({ pageParam }) => get<FeedPage>(`/feed?media=video&limit=8${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (l) => (l.hasMore && l.cursor ? l.cursor : undefined),
  });
  const reels = (q.data?.pages.flatMap((p) => p.posts) ?? []).filter((p) => !p.community && p.media.some((m) => m.type === 'video'));
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    if (viewableItems[0]?.index != null) setActive(viewableItems[0].index);
  });
  const list = useRef<FlatList<Post>>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Watched for 2 s → tell the ranker (watched reels sink, unwatched ones come up next time — like Facebook Reels)
  const activeId = reels[active]?.id;
  useEffect(() => {
    if (!activeId || !focused) return;
    const t = setTimeout(() => void apiPost('/feed/seen', { postIds: [activeId] }).catch(() => {}), 2000);
    return () => clearTimeout(t);
  }, [activeId, focused]);

  // A fresh ranking (new order, watched ones pushed down) on pull-to-refresh, or when coming back after 5+ minutes
  const fresh = async () => {
    qc.removeQueries({ queryKey: ['reels'] });
    setActive(0);
    list.current?.scrollToOffset({ offset: 0, animated: false });
    await q.refetch();
  };
  const leftAt = useRef(0);
  useEffect(() => {
    if (!focused) { leftAt.current = Date.now(); return; }
    if (leftAt.current && Date.now() - leftAt.current > 5 * 60_000) void fresh();
  }, [focused]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <GlassScreen background="#000">
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={(e: LayoutChangeEvent) => setH(e.nativeEvent.layout.height)}>
      {q.isLoading || !h ? (
        <Center><Spinner size="large" /></Center>
      ) : !reels.length ? (
        <Center><Empty icon={<Clapperboard size={36} color="#aaa" />} title={q.error ? errorMessage(q.error) : 'No reels yet'} /></Center>
      ) : (
        <FlatList
          ref={list}
          data={reels}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" colors={['#7c6cf0']} onRefresh={async () => { setRefreshing(true); await fresh().catch(() => {}); setRefreshing(false); }} />}
          keyExtractor={(p) => p.id}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          getItemLayout={(_d, i) => ({ length: h, offset: h * i, index: i })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
          onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          renderItem={({ item, index }) => <Reel post={item} height={h} active={focused && index === active} />}
        />
      )}
      <Text style={{ position: 'absolute', top: insets.top + 10, left: 16, color: '#fff', fontSize: 22, fontWeight: '800' }}>Reels</Text>
    </View>
    </GlassScreen>
  );
}

function Reel({ post, height, active }: { post: Post; height: number; active: boolean }) {
  const navSpace = useNavSpace(); // the reel runs under the floating tab bar → keep its buttons and caption above it
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [shareOpen, setShareOpen] = useState(false);
  const video = post.media.find((m) => m.type === 'video')!;
  const anon = post.visibility === 'anonymous' || !post.author;
  const like = useMutation({
    mutationFn: () => apiPost<{ liked: boolean; likesCount: number }>(`/posts/${post.id}/like`),
    onMutate: () => patchPost(qc, post.id, (p) => ({ ...p, likedByMe: !p.likedByMe, likesCount: p.likesCount + (p.likedByMe ? -1 : 1) })),
    onSuccess: (r) => patchPost(qc, post.id, (p) => ({ ...p, likedByMe: r.liked, likesCount: r.likesCount })),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const save = useMutation({
    mutationFn: (on: boolean) => (on ? apiPost(`/posts/${post.id}/save`) : del(`/posts/${post.id}/save`)),
    onMutate: (on) => patchPost(qc, post.id, (p) => ({ ...p, savedByMe: on })),
    onSuccess: (_r, on) => { void qc.invalidateQueries({ queryKey: ['saved'] }); toast(on ? 'Saved' : 'Removed from saved', 'success'); },
    onError: (e, on) => { patchPost(qc, post.id, (p) => ({ ...p, savedByMe: !on })); toast(errorMessage(e), 'error'); },
  });
  const side = (icon: React.ReactNode, label: string | number | null, onPress: () => void, a11y: string) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={{ alignItems: 'center', gap: 4 }} hitSlop={6}>
      {icon}
      {label !== null && <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{label}</Text>}
    </Pressable>
  );
  return (
    <View style={{ height, backgroundColor: '#000' }}>
      {/* tap the video: pause / play (centre icon) · the line under the name: drag to scrub */}
      <ReelVideo uri={video.url} sd={video.sd} poster={video.poster} active={active} barBottom={2 + navSpace} />
      <View style={{ position: 'absolute', right: 12, bottom: 40 + navSpace, gap: 22, alignItems: 'center' }}>
        {side(<Heart size={32} color={post.likedByMe ? '#f472b6' : '#fff'} fill={post.likedByMe ? '#f472b6' : 'transparent'} />, post.likesHidden ? null : compact(post.likesCount), () => like.mutate(), post.likedByMe ? 'Unlike' : 'Like')}
        {side(<MessageCircle size={31} color="#fff" />, compact(post.commentsCount), () => { handOffVideos([video.url]); router.push(`/post/${post.id}?comments=1`); }, 'Comments')}
        {/* Same share button + menu as posts: Share now · Share to feed · Send in Messages · Copy link */}
        {side(<Send size={29} color="#fff" style={{ marginRight: 2 }} />, (post.sharesCount ?? 0) > 0 ? compact(post.sharesCount!) : null, () => setShareOpen(true), 'Share')}
        {side(<Bookmark size={30} color="#fff" fill={post.savedByMe ? '#fff' : 'transparent'} />, null, () => save.mutate(!post.savedByMe), post.savedByMe ? 'Unsave' : 'Save')}
      </View>
      <View style={{ position: 'absolute', left: 14, right: 80, bottom: 28 + navSpace, gap: 8 }}>
        <Pressable onPress={() => !anon && router.push(`/profile/${post.author!.username}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {anon ? <AnonAvatar size={34} /> : <Avatar uri={post.author!.avatarUrl} name={post.author!.displayName} size={34} />}
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>{anon ? 'Anonymous' : post.author!.displayName}</Text>
        </Pressable>
        {!!post.content && <Text numberOfLines={3} style={{ color: '#fff', fontSize: 14 }}>{post.content}</Text>}
      </View>
      {shareOpen && <ShareSheet post={post} onClose={() => setShareOpen(false)} />}
    </View>
  );
}
