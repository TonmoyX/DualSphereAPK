import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { FileText } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { FlatList, RefreshControl, Text, View, type ListViewToken } from 'react-native';
import { errorMessage, get, post as apiPost } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { FeedPage, Post } from '@/lib/types';
import { FeedItem, FeedPlayback, FeedPlaybackProvider } from '@/lib/feed-autoplay';
import { useAuth } from '@/providers/auth';
import { useNavSpace } from './glass';
import { PostCard } from './post-card';
import { Button, Empty, Spinner } from './ui';

/** Infinite list of posts (feed, profile, saved, community). `path` may already contain a query string. */
export function PostList({ queryKey, path, header, empty, trackSeen, live, onScroll, listRef }: {
  queryKey: unknown[]; path: string; header?: ReactElement; empty?: ReactElement; trackSeen?: boolean; live?: boolean;
  onScroll?: (y: number, contentH?: number, viewH?: number) => void; listRef?: RefObject<FlatList<Post> | null>;
}) {
  const navSpace = useNavSpace();
  const { c } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => get<FeedPage>(`${path}${path.includes('?') ? '&' : '?'}limit=10${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => (last.hasMore && last.cursor ? last.cursor : undefined),
  });
  const pinned = q.data?.pages[0]?.pinned ?? [];
  const posts = [...pinned, ...(q.data?.pages.flatMap((p) => p.posts) ?? []).filter((p) => !pinned.some((x) => x.id === p.id))];

  // Views: posts that were on screen, sent in small batches (the server counts each person once, never the author)
  const seen = useRef(new Set<string>());
  const pending = useRef<string[]>([]);
  const flush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    if (!trackSeen) return;
    for (const v of viewableItems) {
      const p = v.item as Post | undefined;
      if (!p || p.isOwner || seen.current.has(p.id)) continue;
      seen.current.add(p.id);
      pending.current.push(p.id);
    }
    if (pending.current.length && !flush.current) {
      flush.current = setTimeout(() => {
        const ids = pending.current.splice(0);
        flush.current = null;
        if (ids.length) void apiPost('/feed/seen', { postIds: ids }).catch(() => {});
      }, 1500);
    }
  });

  // Live edits/removals from other people
  useEffect(() => {
    if (!live || !user) return;
    const s = getSocket();
    const onUpdate = (p: Partial<Post> & { id: string }) =>
      qc.setQueryData<InfiniteData<FeedPage>>(queryKey, (d) => d && { ...d, pages: d.pages.map((pg) => ({ ...pg, posts: pg.posts.map((x) => (x.id === p.id ? { ...x, ...p, likedByMe: x.likedByMe, isOwner: x.isOwner, savedByMe: x.savedByMe } : x)) })) });
    const onRemoved = ({ id }: { id: string }) =>
      qc.setQueryData<InfiniteData<FeedPage>>(queryKey, (d) => d && { ...d, pages: d.pages.map((pg) => ({ ...pg, posts: pg.posts.filter((x) => x.id !== id) })) });
    s.on('post:update', onUpdate);
    s.on('post:removed', onRemoved);
    return () => { s.off('post:update', onUpdate); s.off('post:removed', onRemoved); };
  }, [live, user, qc, queryKey]);

  // Autoplay: the top-most post with a video that is at least 60% on screen plays (see feed-autoplay)
  const [playback] = useState(() => new FeedPlayback());
  const [viewPairs] = useState(() => [
    { viewabilityConfig: { itemVisiblePercentThreshold: 50, minimumViewTime: 800 }, onViewableItemsChanged: onViewable },
    {
      viewabilityConfig: { itemVisiblePercentThreshold: 60, minimumViewTime: 150 },
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: ListViewToken[] }) =>
        playback.setVisible(viewableItems.filter((v) => v.isViewable && v.item).map((v) => (v.item as Post).id)),
    },
  ]);

  const renderItem = useCallback(({ item }: { item: Post }) => <FeedItem id={item.id}><View style={{ paddingHorizontal: 10, paddingBottom: 10 }}><PostCard post={item} /></View></FeedItem>, []);

  return (
    <FeedPlaybackProvider store={playback}>
    <FlatList
      ref={listRef}
      data={posts}
      keyExtractor={(p) => p.id}
      renderItem={renderItem}
      ListHeaderComponent={header}
      onEndReachedThreshold={0.6}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} tintColor={c.primary} colors={[c.primary]} />}
      viewabilityConfigCallbackPairs={viewPairs}
      onScroll={onScroll ? (e) => onScroll(e.nativeEvent.contentOffset.y, e.nativeEvent.contentSize.height, e.nativeEvent.layoutMeasurement.height) : undefined}
      scrollEventThrottle={16}
      initialNumToRender={4}
      windowSize={7}
      removeClippedSubviews
      contentContainerStyle={{ paddingBottom: Math.max(24, navSpace) }}
      ListFooterComponent={q.isFetchingNextPage ? <Spinner style={{ marginVertical: 20 }} /> : undefined}
      ListEmptyComponent={
        q.isLoading ? <Spinner style={{ marginTop: 40 }} size="large" />
        : q.error ? (
          <Empty title="Couldn't load posts">
            <Text style={{ color: c.mutedFg, textAlign: 'center', marginBottom: 8 }}>{errorMessage(q.error)}</Text>
            <Button title="Try again" size="sm" onPress={() => void q.refetch()} />
          </Empty>
        )
        : q.data?.pages[0]?.locked ? <Empty title="This community is private">Join it to see its posts.</Empty>
        : empty ?? <Empty icon={<FileText size={32} color={c.mutedFg} />} title="No posts yet">When people post, you&apos;ll see it here.</Empty>
      }
    />
    </FeedPlaybackProvider>
  );
}
