import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/** Same palette as the FrontDS web app (globals.css). */
const light = {
  background: '#f0f2f5',
  foreground: '#14141f',
  card: '#ffffff',
  primary: '#5b52f0',
  primaryFg: '#ffffff',
  muted: '#eceef3',
  mutedFg: '#5f6178',
  accent: '#e9ebf1',
  border: '#e2e4ea',
  destructive: '#dc2626',
  identity: '#5b52f0',
  anon: '#0b9a72',
  warning: '#b45309',
  pink: '#f472b6',
  overlay: 'rgba(0,0,0,0.45)',
  glass: 'rgba(255,255,255,0.92)',
};
const dark: typeof light = {
  background: '#0a0a0f',
  foreground: '#e8e8f0',
  card: '#111118',
  primary: '#6c63ff',
  primaryFg: '#ffffff',
  muted: '#16161f',
  mutedFg: '#8888a8',
  accent: '#1c1c28',
  border: '#22222e',
  destructive: '#f87171',
  identity: '#8b84ff',
  anon: '#22d3a0',
  warning: '#fbbf24',
  pink: '#f472b6',
  overlay: 'rgba(0,0,0,0.6)',
  glass: 'rgba(10,10,15,0.92)',
};
export type Colors = typeof light;

/** Dark mode (Menu → Display & accessibility → On/Off). Light is the default, same as the website. */
export type ThemePref = 'light' | 'dark';
const PREF_KEY = 'ds_theme';
let pref: ThemePref = 'light';
const listeners = new Set<() => void>();
const readStored = (): string | null => {
  try {
    return Platform.OS === 'web' ? globalThis.localStorage?.getItem(PREF_KEY) ?? null : SecureStore.getItem(PREF_KEY);
  } catch {
    return null;
  }
};
const stored = readStored();
if (stored === 'dark') pref = 'dark';

export function setThemePref(next: ThemePref) {
  pref = next;
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(PREF_KEY, next);
    else void SecureStore.setItemAsync(PREF_KEY, next);
  } catch { /* ignore */ }
  listeners.forEach((l) => l());
}
export function useThemePref(): ThemePref {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => pref, () => pref);
}

export function useTheme() {
  const isDark = useThemePref() === 'dark';
  return { c: isDark ? dark : light, isDark };
}

export const radius = 12;
