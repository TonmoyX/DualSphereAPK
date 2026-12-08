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
export const CALL_CHANNEL = 'calls_v1';
export const CALL_CATEGORY = 'incoming_call';
export const ACCEPT_ACTION = 'accept';
export const DECLINE_ACTION = 'decline';
/** New-message notifications (with sound / silent — Chat settings → Sound). */
export const MSG_CHANNEL = 'messages_v1';
export const MSG_SILENT_CHANNEL = 'messages_silent_v1';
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
    const silent = foreground && (isCallPush(d) || isMessagePush(d)); // in-app banner / toast instead
    return { shouldShowBanner: !silent, shouldShowList: !silent, shouldPlaySound: !silent, shouldSetBadge: false };
  },
});

let setupDone: Promise<void> | null = null;
function setup() {
  if (!setupDone) {
    setupDone = (async () => {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CALL_CHANNEL, {
          name: 'Incoming calls',
          description: 'Rings when someone calls you on DualSphere',
          importance: AndroidImportance.MAX,
          lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
          bypassDnd: true,
          sound: 'default',
          audioAttributes: { usage: AndroidAudioUsage.NOTIFICATION_RINGTONE },
          vibrationPattern: [0, 1000, 800, 1000, 800, 1000, 800, 1000],
          enableVibrate: true,
          showBadge: false,
        });
        await Notifications.setNotificationChannelAsync(MSG_CHANNEL, {
          name: 'Messages',
          description: 'New messages in your chats',
          importance: AndroidImportance.HIGH,
          lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
          sound: 'default',
          enableVibrate: true,
          vibrationPattern: [0, 250, 150, 250],
          showBadge: true,
        });
        await Notifications.setNotificationChannelAsync(MSG_SILENT_CHANNEL, {
          name: 'Messages (silent)',
          description: 'New messages when chat sounds are off',
          importance: AndroidImportance.DEFAULT,
          lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
          sound: null,
          enableVibrate: false,
          showBadge: true,
        });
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
