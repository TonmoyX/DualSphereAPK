import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * This device's chat preferences (Chat settings → Notifications / Appearance), like Telegram's per-device
 * notification settings. Privacy options (read receipts, who can message me) live on the account instead.
 */
export interface ChatPrefs {
  /** Phone notifications for one-to-one chats */
  notifyPrivate: boolean;
  /** Phone notifications for group chats */
  notifyGroups: boolean;
  /** Show the sender and the text in the notification (off → "New message") */
  preview: boolean;
  /** New-message sound (notification + in-app) */
  msgSound: boolean;
  /** New-message vibration */
  msgVibrate: boolean;
  /** Incoming-call ringtone */
  callSound: boolean;
  /** Incoming-call vibration */
  callVibrate: boolean;
  /** Phone notifications for activity: likes, comments, replies, tags, friend requests */
  notifyActivity: boolean;
  /** Banner inside the app when a message arrives in another chat */
  inApp: boolean;
  /** Message text size in chats */
  textSize: 'small' | 'default' | 'large';
}

const KEY = 'ds_chat_prefs';
export const DEFAULT_CHAT_PREFS: ChatPrefs = {
  notifyPrivate: true, notifyGroups: true, notifyActivity: true, preview: true, inApp: true,
  msgSound: true, msgVibrate: false, callSound: true, callVibrate: false, // sound on, vibration off by default
  textSize: 'default',
};
const DEFAULTS = DEFAULT_CHAT_PREFS;

const read = (): ChatPrefs => {
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) : SecureStore.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<ChatPrefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
};

let prefs = read();
const listeners = new Set<() => void>();

export const getChatPrefs = () => prefs;

export function setChatPrefs(patch: Partial<ChatPrefs>) {
  prefs = { ...prefs, ...patch };
  const raw = JSON.stringify(prefs);
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw);
    else void SecureStore.setItemAsync(KEY, raw);
  } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function useChatPrefs(): ChatPrefs {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => prefs, () => prefs);
}

/** Bubble text size for the chosen setting. */
export const TEXT_SIZES = { small: { fontSize: 13, lineHeight: 18 }, default: { fontSize: 15, lineHeight: 20 }, large: { fontSize: 18, lineHeight: 24 } } as const;
