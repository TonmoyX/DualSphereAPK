import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Which tabs the bottom bar shows, kept on this phone. Home and "You" always stay (Home is the app's main page and
 * "You" holds the menu these settings live in); the rest can be taken out. A tab that's taken out moves into the
 * account menu (above Saved) — its page stays the same.
 */
export const HIDEABLE_TABS = ['reels', 'ai', 'friends', 'communities', 'notifications'] as const;
export type HideableTab = (typeof HIDEABLE_TABS)[number];

const KEY = 'tabs_hidden';
const NONE: readonly HideableTab[] = [];

let hidden: readonly HideableTab[] | null = null;
const listeners = new Set<() => void>();

function load(): readonly HideableTab[] {
  if (hidden) return hidden;
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) : SecureStore.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    // keep the bar order, drop anything unknown
    hidden = Array.isArray(list) ? HIDEABLE_TABS.filter((t) => list.includes(t)) : NONE;
  } catch {
    hidden = NONE;
  }
  return hidden;
}

/** Tabs taken out of the bar, in bar order. */
export function hiddenTabs() {
  return load();
}

export function isTabHidden(name: string) {
  return (load() as readonly string[]).includes(name);
}

export function useHiddenTabs() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    hiddenTabs,
    () => NONE,
  );
}

export function setTabHidden(name: HideableTab, off: boolean) {
  const cur = load();
  if (cur.includes(name) === off) return;
  hidden = HIDEABLE_TABS.filter((t) => (t === name ? off : cur.includes(t)));
  const raw = JSON.stringify(hidden);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw);
    else void SecureStore.setItemAsync(KEY, raw);
  } catch {
    // not saved — back to the full bar next launch
  }
  listeners.forEach((l) => l());
}
