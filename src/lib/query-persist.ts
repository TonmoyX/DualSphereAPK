import type { Query } from '@tanstack/react-query';
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { readJson, removeJson, writeJson } from './disk';

/**
 * Keeps the last loaded feed, chats, notifications… on the phone, so the app opens with content at once — even with
 * a weak or no connection — and then refreshes in the background. Only lists people come back to are kept, each
 * trimmed to its first page, so the file stays small. Cleared on sign-out (the cache is emptied then).
 */
const KEEP = new Set(['feed', 'dm', 'notifications', 'stories', 'profile', 'profile-posts', 'friends', 'communities', 'saved', 'photos', 'my-anonymous']);
const MAX_QUERIES = 80;
const FILE = 'query-cache';

export const PERSIST_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
export const PERSIST_BUSTER = 'v1'; // bump when the shape of cached data changes

export const shouldPersistQuery = (q: Query) => q.state.status === 'success' && KEEP.has(String(q.queryKey[0]));

/** Infinite lists keep only their first page (that's what's on screen when the app opens). */
function trim(data: unknown): unknown {
  if (data && typeof data === 'object' && 'pages' in data && 'pageParams' in data) {
    const d = data as { pages: unknown[]; pageParams: unknown[] };
    return { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) };
  }
  return data;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let pending: PersistedClient | null = null;

export const diskPersister: Persister = {
  // Writes are batched: a burst of updates (a feed page, live likes…) becomes one write a couple of seconds later
  persistClient: (client) => {
    pending = client;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const c = pending;
      pending = null;
      if (!c) return;
      const queries = [...c.clientState.queries]
        .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
        .slice(0, MAX_QUERIES)
        .map((q) => ({ ...q, state: { ...q.state, data: trim(q.state.data) } }));
      void writeJson(FILE, { ...c, clientState: { mutations: [], queries } });
    }, 2000);
  },
  restoreClient: async () => (await readJson<PersistedClient>(FILE)) ?? undefined,
  removeClient: () => removeJson(FILE),
};
