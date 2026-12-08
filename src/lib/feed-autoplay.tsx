import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';

/**
 * Feed video autoplay (like Facebook): the post list reports which posts are on screen; of those, the top-most post
 * with a video is "active" and its video plays by itself (muted until the person turns sound on). Scrolling it off
 * screen pauses it. Only one feed video plays at a time.
 */
export class FeedPlayback {
  private visible: string[] = [];
  private videos = new Set<string>();
  private listeners = new Set<() => void>();
  active: string | null = null;

  setVisible(ids: string[]) { this.visible = ids; this.update(); }
  register(id: string) { this.videos.add(id); this.update(); return () => { this.videos.delete(id); this.update(); }; }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };

  private update() {
    const next = this.visible.find((id) => this.videos.has(id)) ?? null;
    if (next === this.active) return;
    this.active = next;
    this.listeners.forEach((l) => l());
  }
}

const StoreCtx = createContext<FeedPlayback | null>(null);
const ItemCtx = createContext<string | null>(null);

export const FeedPlaybackProvider = ({ store, children }: { store: FeedPlayback; children: ReactNode }) => <StoreCtx.Provider value={store}>{children}</StoreCtx.Provider>;
/** Wraps one post row of the list, so videos inside know which post they belong to. */
export const FeedItem = ({ id, children }: { id: string; children: ReactNode }) => <ItemCtx.Provider value={id}>{children}</ItemCtx.Provider>;

/** For a feed video: `inFeed` false outside a post list (post page, chat…); `active` = this post's video should play. */
export function useFeedAutoplay(enabled: boolean) {
  const store = useContext(StoreCtx);
  const id = useContext(ItemCtx);
  const on = enabled && !!store && !!id;
  useEffect(() => (on ? store!.register(id!) : undefined), [on, store, id]);
  const active = useSyncExternalStore(
    (l) => (store ? store.subscribe(l) : () => {}),
    () => !!store && !!id && store.active === id,
    () => false,
  );
  return { inFeed: on, active: on && active };
}

/** Sound for auto-playing feed videos: off until the person unmutes one, then on for the rest of the session. */
let soundOn = false;
export const feedSoundOn = () => soundOn;
export const setFeedSound = (on: boolean) => { soundOn = on; };
