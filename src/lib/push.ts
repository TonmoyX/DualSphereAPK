import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidAudioUsage, AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { del, post } from './api';

/**
 * Notifications — ring incoming calls and show new messages when the app is in the background, closed, or the screen
 * is off (posted locally by the background service, see call-service / message-notify).
 * The backend sends the push (via Expo's push service) at the same moment it rings over the socket; while the app is
 * open the socket rings in-app and the push banner is suppressed.
 *
 * Android delivery needs Firebase (FCM) credentials on the EAS project + google-services.json in the build. Without
 * them getExpoPushTokenAsync rejects — we just skip registration, everything else keeps working.
 */
export const CALL_CATEGORY = 'incoming_call';
export const ACCEPT_ACTION = 'accept';
export const DECLINE_ACTION = 'decline';
/**
 * Android fixes a channel's sound and vibration once it exists, so each sound × vibration choice in Chat settings
 * gets its own channel (created when first used): e.g. msg_s1v0 = message, sound on, vibration off.
 */
const channelIds = new Set<string>();
export async function notificationChannel(kind: 'msg' | 'call', sound: boolean, vibrate: boolean): Promise<string> {
  const id = `${kind}_s${sound ? 1 : 0}v${vibrate ? 1 : 0}`;
  if (Platform.OS !== 'android' || channelIds.has(id)) return id;
  const call = kind === 'call';
  const style = sound && vibrate ? '' : sound ? ' (no vibration)' : vibrate ? ' (vibrate only)' : ' (silent)';
  await Notifications.setNotificationChannelAsync(id, {
    name: (call ? 'Incoming calls' : 'Messages') + style,
    description: call ? 'Rings when someone calls you on DualSphere' : 'New messages in your chats',
    importance: call ? AndroidImportance.MAX : AndroidImportance.HIGH,
    lockscreenVisibility: call ? AndroidNotificationVisibility.PUBLIC : AndroidNotificationVisibility.PRIVATE,
    bypassDnd: call,
    sound: sound ? 'default' : null,
    audioAttributes: sound ? { usage: call ? AndroidAudioUsage.NOTIFICATION_RINGTONE : AndroidAudioUsage.NOTIFICATION } : undefined,
    enableVibrate: vibrate,
    vibrationPattern: vibrate ? (call ? [0, 1000, 800, 1000, 800, 1000] : [0, 250, 150, 250]) : null,
    showBadge: !call,
  }).catch(() => {});
  channelIds.add(id);
  return id;
}
export const msgNotificationId = (conversationId: string) => `msg-${conversationId}`;

export interface MessagePushData {
  type: 'message';
  conversationId: string;
}
export const isMessagePush = (d: unknown): d is MessagePushData =>
  !!d && typeof d === 'object' && (d as { type?: unknown }).type === 'message' && typeof (d as { conversationId?: unknown }).conversationId === 'string';

export interface CallPushData {
  type: 'call';
  callId: string;
  conversationId: string;
  kind: 'audio' | 'video';
}

export const isCallPush = (d: unknown): d is CallPushData =>
  !!d && typeof d === 'object' && (d as { type?: unknown }).type === 'call' && typeof (d as { callId?: unknown }).callId === 'string';

// While the app is in the foreground the socket already shows the in-app ringing banner — don't double up.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const foreground = AppState.currentState === 'active';
    const d = n.request.content.data;
    const silent = foreground && (isCallPush(d) || isMessagePush(d) || (d as { type?: unknown } | undefined)?.type === 'notification'); // in-app banner / badge instead
    return { shouldShowBanner: !silent, shouldShowList: !silent, shouldPlaySound: !silent, shouldSetBadge: false };
  },
});

let setupDone: Promise<void> | null = null;
function setup() {
  if (!setupDone) {
    setupDone = (async () => {
      if (Platform.OS === 'android') {
        await Notifications.deleteNotificationChannelAsync('calls_v1').catch(() => {}); // old channel (always vibrated)
        await notificationChannel('call', true, false); // default (sound, no vibration) — also used by server pushes
        await Notifications.setNotificationChannelAsync('default', {
          name: 'General',
          importance: AndroidImportance.HIGH,
        });
      }
      await Notifications.setNotificationCategoryAsync(CALL_CATEGORY, [
        { identifier: ACCEPT_ACTION, buttonTitle: 'Answer', options: { opensAppToForeground: true } },
        { identifier: DECLINE_ACTION, buttonTitle: 'Decline', options: { opensAppToForeground: true, isDestructive: true } },
      ]);
    })().catch(() => {
      setupDone = null;
    });
  }
  return setupDone;
}

let registered: string | null = null;

/** Ask for permission, get this device's Expo push token and hand it to the backend. Safe to call repeatedly. */
export async function registerForPush() {
  if (Platform.OS === 'web') return;
  try {
    await setup(); // channel first: on Android 13+ the permission prompt only appears once a channel exists
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    if (token === registered) return;
    await post('/account/push-tokens', { token, platform: Platform.OS });
    registered = token;
  } catch {
    // No FCM credentials in this build, offline, or permission denied — calls still ring while the app is open
  }
}

/** Stop pushes to this device (on sign-out). */
export async function unregisterPush() {
  const token = registered;
  registered = null;
  if (token) await del('/account/push-tokens', { token }).catch(() => {});
}

/** Clear ringing-call notifications from the tray (all, or all but the call still ringing). */
export async function dismissCallNotifications(keepCallId?: string) {
  if (Platform.OS === 'web') return;
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown
        .filter((n) => isCallPush(n.request.content.data) && (n.request.content.data as unknown as CallPushData).callId !== keepCallId)
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
    );
  } catch {
    // nothing to clear
  }
}
