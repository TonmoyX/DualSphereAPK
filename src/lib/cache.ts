import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { FeedPage, Post } from './types';

const LIST_KEYS = ['feed', 'profile-posts', 'saved', 'reels', 'community-posts'];

/** Apply a change to one post in every list it may appear in (feeds, profile, saved, reels, detail). */
export function patchPost(qc: QueryClient, id: string, fn: (p: Post) => Post) {
  for (const key of LIST_KEYS) {
    qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: [key] }, (d) =>
      d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, posts: pg.posts.map((p) => (p.id === id ? fn(p) : p)) })) } : d,
    );
  }
  qc.setQueryData<{ post: Post }>(['post', id], (d) => (d ? { post: fn(d.post) } : d));
}

export function dropPosts(qc: QueryClient, match: (p: Post) => boolean) {
  for (const key of LIST_KEYS) {
    qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: [key] }, (d) =>
      d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, posts: pg.posts.filter((p) => !match(p)) })) } : d,
    );
  }
}

export function prependPost(qc: QueryClient, key: unknown[], post: Post) {
  qc.setQueryData<InfiniteData<FeedPage>>(key, (d) =>
    d?.pages?.length ? { ...d, pages: [{ ...d.pages[0], posts: [post, ...d.pages[0].posts.filter((p) => p.id !== post.id)] }, ...d.pages.slice(1)] } : d,
  );
}
