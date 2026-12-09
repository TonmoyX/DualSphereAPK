import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { FileText } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import { FlatList, RefreshControl, Text, View, type ListViewToken } from 'react-native';
import { errorMessage, get, post as apiPost } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { FeedPage, Post } from '@/lib/types';
import { FeedItem, FeedPlayback, FeedPlaybackProvider } from '@/lib/feed-autoplay';
import { useAuth } from '@/providers/auth';
import { liteDevice } from '@/lib/perf';
import { adRowViewable, SponsoredCard } from './ads/sponsored-card';
import { useNavSpace } from './glass';
import { PostCard } from './post-card';
import { Button, Empty, Spinner } from './ui';

/** A Sponsored slot between posts (home feed only). */
interface AdRow { id: string; adSlot: number }
export type FeedRow = Post | AdRow;
const isAd = (r: FeedRow | undefined): r is AdRow => !!r && 'adSlot' in r;

/** Infinite list of posts (feed, profile, saved, community). `path` may already contain a query string. */
export function PostList({ queryKey, path, header, empty, trackSeen, live, sponsored, onScroll, listRef, topInset = 0 }: {
  queryKey: unknown[]; path: string; header?: ReactElement; empty?: ReactElement; trackSeen?: boolean; live?: boolean;
  /** Show a Sponsored post after the 4th post of every 8 (like the web feed) */
  sponsored?: boolean;
  /** Height of bars floating over the top of the list — the pull-to-refresh spinner appears below them */
  topInset?: number;
  onScroll?: (y: number, contentH?: number, viewH?: number) => void; listRef?: RefObject<FlatList<FeedRow> | null>;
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
  // Same array between renders unless the data changed — the list doesn't re-check every row on unrelated updates
  const posts = useMemo(() => {
    const pinned = q.data?.pages[0]?.pinned ?? [];
    const pinnedIds = new Set(pinned.map((x) => x.id));
    return [...pinned, ...(q.data?.pages.flatMap((p) => p.posts) ?? []).filter((p) => !pinnedIds.has(p.id))];
  }, [q.data]);

  const rows = useMemo<FeedRow[]>(() => {
    if (!sponsored) return posts;
    const out: FeedRow[] = [];
    posts.forEach((p, i) => {
      out.push(p);
      if (i % 8 === 3) out.push({ id: `ad:${Math.floor(i / 8)}`, adSlot: Math.floor(i / 8) });
    });
    return out;
  }, [posts, sponsored]);

  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);

  // Views: posts that were on screen, sent in small batches (the server counts each person once, never the author)
  const seen = useRef(new Set<string>());
  const pending = useRef<string[]>([]);
  const flush = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    if (!trackSeen) return;
    for (const v of viewableItems) {
      const p = v.item as FeedRow | undefined;
      if (!p || isAd(p) || p.isOwner || seen.current.has(p.id)) continue;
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
        playback.setVisible(viewableItems.filter((v) => v.isViewable && v.item && !isAd(v.item as FeedRow)).map((v) => (v.item as Post).id)),
    },
    {
      // On screen, plus one post either side — a video's player is ready a moment before it scrolls in
      viewabilityConfig: { itemVisiblePercentThreshold: 1 },
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
        const idx = viewableItems.filter((v) => v.isViewable && v.index != null).map((v) => v.index!);
        if (!idx.length) return; // a momentary empty list mid-scroll — keep what's loaded
        playback.setNear(rowsRef.current.slice(Math.max(0, Math.min(...idx) - 1), Math.max(...idx) + 2).filter((r) => !isAd(r)).map((p) => p.id));
      },
    },
    {
      // Ad impressions: at least half of the ad on screen for a second
      viewabilityConfig: { itemVisiblePercentThreshold: 50, minimumViewTime: 1000 },
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
        for (const v of viewableItems) if (v.isViewable && isAd(v.item as FeedRow)) adRowViewable((v.item as AdRow).adSlot);
      },
    },
  ]);

  const renderItem = useCallback(({ item }: { item: FeedRow }) => (isAd(item) ? <SponsoredCard slot={item.adSlot} />
    : <FeedItem id={item.id}><View style={{ paddingHorizontal: 10, paddingBottom: 10 }}><PostCard post={item} /></View></FeedItem>), []);

  return (
    <FeedPlaybackProvider store={playback}>
    <FlatList
      ref={listRef}
      data={rows}
      keyExtractor={(p) => p.id}
      renderItem={renderItem}
      ListHeaderComponent={header}
      onEndReachedThreshold={0.6}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} tintColor={c.primary} colors={[c.primary]} progressViewOffset={topInset} />}
      viewabilityConfigCallbackPairs={viewPairs}
      onScroll={onScroll ? (e) => onScroll(e.nativeEvent.contentOffset.y, e.nativeEvent.contentSize.height, e.nativeEvent.layoutMeasurement.height) : undefined}
      scrollEventThrottle={16}
      initialNumToRender={liteDevice ? 3 : 4}
      maxToRenderPerBatch={liteDevice ? 2 : 4}
      updateCellsBatchingPeriod={liteDevice ? 80 : 50}
      windowSize={liteDevice ? 5 : 7}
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
