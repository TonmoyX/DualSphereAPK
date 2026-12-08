import * as Notifications from 'expo-notifications';
import { AndroidNotificationPriority } from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { get } from './api';
import { getChatPrefs } from './chat-prefs';
import { msgNotificationId, notificationChannel } from './push';
import type { ChatMessage, Conversation } from './types';

/**
 * Phone notifications for new messages while the app is in the background, swiped away or the screen is off
 * (the "Ready for calls" service keeps the socket alive — see call-service). One notification per chat, like
 * Telegram: the sender's name as the title and the latest lines as the body, updated in place as more arrive.
 * Respects muted chats and Chat settings → Notifications.
 */
interface ConvInfo { isGroup: boolean; title: string | null; muted: boolean; pending: boolean; at: number }
const convCache = new Map<string, ConvInfo>();
const CONV_TTL = 2 * 60_000;

/** Unread lines per chat shown in its notification (cleared when the chat is opened). */
const stacks = new Map<string, string[]>();

let myId: string | null = null;
export const setNotifyUser = (id: string | null) => { myId = id; if (!id) { convCache.clear(); stacks.clear(); } };

async function convInfo(conversationId: string): Promise<ConvInfo | null> {
  const hit = convCache.get(conversationId);
  if (hit && Date.now() - hit.at < CONV_TTL) return hit;
  try {
    const { conversation: c } = await get<{ conversation: Conversation }>(`/conversations/${conversationId}`);
    const info = { isGroup: c.isGroup, title: c.title, muted: c.muted, pending: c.status === 'pending', at: Date.now() };
    convCache.set(conversationId, info);
    return info;
  } catch {
    return hit ?? null; // offline: use what we knew
  }
}
/** Mute / title changed — look it up again next time. */
export const forgetConversation = (conversationId: string) => convCache.delete(conversationId);

export function messagePreview(m: ChatMessage): string {
  if (m.kind === 'heart') return '❤️';
  const media = m.media[0];
  const label = !media ? '' : media.type === 'audio' ? '🎤 Voice message' : media.type === 'video' ? '🎬 Video' : m.media.length > 1 ? `🖼 ${m.media.length} photos` : '📷 Photo';
  if (m.storyRef) return m.storyRef.action === 'reaction' ? `Reacted to your story${m.content ? `: ${m.content}` : ''}` : `Replied to your story: ${m.content}`;
  if (m.content) return label && media?.type !== 'audio' ? `${label} · ${m.content}` : m.content;
  return label || 'Sent an attachment';
}

const clip = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n)}…` : t);

export async function notifyMessage({ conversationId, message: m }: { conversationId: string; message: ChatMessage }) {
  if (Platform.OS === 'web' || AppState.currentState === 'active') return; // on screen: in-app toast instead
  if (m.kind === 'system' || m.kind === 'call' || m.unsent || m.removed) return;
  if (m.sender && m.sender.id === myId) return; // my own (another device)
  const prefs = getChatPrefs();
  const info = await convInfo(conversationId);
  if (!info || info.muted) return;
  if (info.isGroup ? !prefs.notifyGroups : !prefs.notifyPrivate) return;

  const sender = m.sender?.displayName ?? 'Anonymous';
  const line = clip(messagePreview(m));
  const lines = [...(stacks.get(conversationId) ?? []), info.isGroup ? `${sender}: ${line}` : line].slice(-6);
  stacks.set(conversationId, lines);
  const count = lines.length;

  let title: string;
  let body: string;
  if (!prefs.preview) {
    title = 'DualSphere';
    body = count > 1 ? `${count} new messages` : 'New message';
  } else {
    title = info.isGroup ? info.title || 'Group chat' : info.pending ? `${sender} · Message request` : sender;
    body = lines.join('\n');
  }

  try {
    const channelId = await notificationChannel('msg', prefs.msgSound, prefs.msgVibrate);
    await Notifications.scheduleNotificationAsync({
      identifier: msgNotificationId(conversationId), // replaces this chat's previous notification
      content: {
        title,
        body,
        subtitle: count > 1 && prefs.preview ? `${count} new messages` : undefined,
        data: { type: 'message', conversationId },
        sound: prefs.msgSound ? 'default' : false,
        vibrate: prefs.msgVibrate ? [0, 250, 150, 250] : undefined,
        priority: AndroidNotificationPriority.HIGH,
        badge: count,
        autoDismiss: true,
      },
      trigger: { channelId },
    });
  } catch {
    // notifications blocked
  }
}

/** Someone read it on another device / I opened the chat → drop its notification. */
export async function clearMessageNotification(conversationId: string) {
  stacks.delete(conversationId);
  if (Platform.OS === 'web') return;
  await Notifications.dismissNotificationAsync(msgNotificationId(conversationId)).catch(() => {});
}
