import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationPriority } from 'expo-notifications';
import type { Href } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { get } from './api';
import { getChatPrefs } from './chat-prefs';
import { notificationText } from './notification-text';
import type { Notification } from './types';

/**
 * Phone notifications for activity — likes, comments, replies, shares, tags, friend requests — while the app is in
 * the background or swiped away (the "Ready for calls" service keeps the socket alive, see call-service). When the
 * app has no connection at all, the server sends the same thing as a push (BackendDS notification.service).
 */
export interface ActivityPushData {
  type: 'notification';
  id: string;
  kind: Notification['type'];
  postId: string | null;
  username: string | null;
}
export const isActivityPush = (d: unknown): d is ActivityPushData =>
  !!d && typeof d === 'object' && (d as { type?: unknown }).type === 'notification' && typeof (d as { id?: unknown }).id === 'string';

const CHANNEL = 'activity';
let channelReady = false;
async function channel() {
  if (Platform.OS !== 'android' || channelReady) return CHANNEL;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Activity',
    description: 'Likes, comments, replies, tags and friend requests',
    importance: AndroidImportance.HIGH,
    sound: 'default',
    showBadge: true,
  }).catch(() => {});
  channelReady = true;
  return CHANNEL;
}

const clip = (t: string, n = 100) => (t.length > n ? `${t.slice(0, n)}…` : t);

export async function notifyActivity(p: { id: string; type: string }) {
  if (Platform.OS === 'web' || AppState.currentState === 'active') return; // on screen: the tab badge updates instead
  if (!getChatPrefs().notifyActivity) return;
  try {
    // The socket only says "something happened" — fetch the item for its text (own notifications only)
    const page = await get<{ items: Notification[] }>('/notifications?limit=10');
    const n = page.items.find((x) => x.id === p.id);
    if (!n || n.read) return;
    const data: ActivityPushData = { type: 'notification', id: n.id, kind: n.type, postId: n.postId, username: n.actorAnon ? null : (n.actor?.username ?? null) };
    await Notifications.scheduleNotificationAsync({
      identifier: `act-${n.id}`,
      content: {
        title: notificationText(n),
        body: n.postExcerpt ? `“${clip(n.postExcerpt)}”` : '',
        data: data as unknown as Record<string, unknown>,
        sound: 'default',
        priority: AndroidNotificationPriority.HIGH,
        autoDismiss: true,
      },
      trigger: { channelId: await channel() },
    });
  } catch {
    // offline or notifications blocked
  }
}

/** Where tapping an activity notification goes. */
export function activityTarget(d: ActivityPushData): Href {
  if (d.postId && d.kind !== 'friend_request' && d.kind !== 'friend_accept') return `/post/${d.postId}`;
  if (d.kind === 'friend_request') return '/friends';
  if (d.kind === 'friend_accept' && d.username) return `/profile/${d.username}`;
  return '/notifications';
}
