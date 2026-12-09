import * as IntentLauncher from 'expo-intent-launcher';
import * as Notifications from 'expo-notifications';
import { AndroidNotificationPriority } from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Alert, AppState, Platform } from 'react-native';
import BackgroundService from 'react-native-background-actions';
import { clearMessageNotification, forgetConversation, notifyMessage, setNotifyUser } from './message-notify';
import { getChatPrefs } from './chat-prefs';
import { notifyActivity } from './activity-notify';
import { CALL_CATEGORY, dismissCallNotifications, notificationChannel, registerForPush } from './push';
import { getSocket } from './socket';
import CallNotify from '../../modules/call-notify';

/**
 * "Ready for calls and messages" — Android only, no Firebase needed.
 *
 * While signed in, a foreground service (with a quiet persistent notification) keeps the app process and its
 * socket alive in the background, after the app is swiped away and with the screen off. When the server rings a
 * call over the socket and the app isn't on screen, we ring like a phone call (native CallNotify module): a heads-up
 * call notification with Decline / Answer while the screen is on, or — screen off / locked — the full-screen call
 * screen over the lock screen. Answer / the notification open the app, which picks the call up (providers/calls);
 * Decline rejects it right here without opening the app. Older builds without the module use expo-notifications.
 * New messages likewise become a notification with the sender's name and text (message-notify).
 *
 * Android only lets a foreground service start while the app is on screen, so it's started at sign-in / app open.
 */
const BATTERY_ASKED_KEY = 'ds_battery_asked';
const FULL_SCREEN_ASKED_KEY = 'ds_fullscreen_asked';

interface IncomingCall {
  callId: string;
  conversationId: string;
  kind: 'audio' | 'video';
  from: { displayName?: string; avatarUrl?: string | null };
}

const ringing = new Map<string, { title: string; kind: 'audio' | 'video'; notificationId: string }>();

async function onIncoming(p: IncomingCall) {
  if (AppState.currentState === 'active' || ringing.has(p.callId)) return; // on screen: the in-app banner rings
  const title = p.from?.displayName || 'DualSphere';
  const { callSound, callVibrate } = getChatPrefs(); // Chat settings → Calls
  if (CallNotify) {
    try {
      CallNotify.showIncomingCall(p.callId, p.conversationId, p.kind, title, p.from?.avatarUrl ?? '', callSound, callVibrate);
      ringing.set(p.callId, { title, kind: p.kind, notificationId: '' });
    } catch {
      // notifications blocked
    }
    return;
  }
  try {
    const channelId = await notificationChannel('call', callSound, callVibrate);
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: p.kind === 'video' ? 'Incoming video call' : 'Incoming voice call',
        data: { type: 'call', callId: p.callId, conversationId: p.conversationId, kind: p.kind },
        categoryIdentifier: CALL_CATEGORY,
        sound: callSound ? 'default' : false,
        priority: AndroidNotificationPriority.MAX,
        vibrate: callVibrate ? [0, 1000, 800, 1000, 800, 1000] : undefined,
        autoDismiss: true,
      },
      trigger: { channelId },
    });
    ringing.set(p.callId, { title, kind: p.kind, notificationId });
  } catch {
    // notifications blocked — nothing more we can do in the background
  }
}

async function onEnded(p: { callId: string; reason?: string }) {
  const r = ringing.get(p.callId);
  if (!r) return;
  ringing.delete(p.callId);
  CallNotify?.cancelIncomingCall(p.callId);
  if (r.notificationId) await Notifications.dismissNotificationAsync(r.notificationId).catch(() => {});
  if (p.reason === 'missed' && AppState.currentState !== 'active') {
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Missed call', body: `${r.title} tried to ${r.kind === 'video' ? 'video ' : ''}call you`, data: { type: 'missed_call', callId: p.callId } },
      trigger: { channelId: 'default' },
    }).catch(() => {});
  }
}
const onHandled = (p: { callId: string }) => void onEnded({ callId: p.callId });

// Decline on the call notification: reject it from here — the app stays closed
CallNotify?.addListener('onCallAction', (a) => {
  if (a.action !== 'decline') return;
  ringing.delete(a.callId);
  const s = getSocket();
  if (!s.connected) s.connect();
  s.emit('call:reject', { callId: a.callId });
});

// New messages → phone notification (sender + text); read elsewhere → clear it
const onMessage = (p: Parameters<typeof notifyMessage>[0]) => void notifyMessage(p);
let me: string | null = null;
const onRead = (p: { conversationId: string; userId: string }) => { if (p.userId === me) void clearMessageNotification(p.conversationId); };
const onConversation = (p: { conversationId: string }) => forgetConversation(p.conversationId);
// Likes, comments, friend requests… → phone notification (activity-notify)
const onActivity = (p: { id: string; type: string }) => void notifyActivity(p);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The service's task: listen for calls and keep the socket connected until the service is stopped. */
async function task() {
  const s = getSocket();
  s.on('call:incoming', onIncoming);
  s.on('call:ended', onEnded);
  s.on('call:handled', onHandled);
  s.on('dm:message', onMessage);
  s.on('dm:read', onRead);
  s.on('dm:conversation', onConversation);
  s.on('notification', onActivity);
  try {
    while (BackgroundService.isRunning()) {
      if (!s.connected) s.connect(); // also covers a server-side disconnect, which socket.io doesn't retry by itself
      await sleep(10_000);
    }
  } finally {
    s.off('call:incoming', onIncoming);
    s.off('call:ended', onEnded);
    s.off('call:handled', onHandled);
    s.off('dm:message', onMessage);
    s.off('dm:read', onRead);
    s.off('dm:conversation', onConversation);
    s.off('notification', onActivity);
  }
}

/** Ask once to be exempt from battery optimisation — otherwise Doze cuts the connection when the screen is off. */
async function askBatteryExemption() {
  try {
    if (await SecureStore.getItemAsync(BATTERY_ASKED_KEY)) return;
    await SecureStore.setItemAsync(BATTERY_ASKED_KEY, '1');
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, { data: 'package:com.dualsphere.app' });
  } catch {
    // some phones don't offer this screen
  }
}

/**
 * Android 14+: the full-screen call screen (ringing over the lock screen) needs "Full screen notifications", which a
 * phone may have off. Ask once; without it a locked phone only shows the call notification.
 */
async function askFullScreenCalls() {
  try {
    if (!CallNotify || CallNotify.canUseFullScreenIntent()) return;
    if (await SecureStore.getItemAsync(FULL_SCREEN_ASKED_KEY)) return;
    await SecureStore.setItemAsync(FULL_SCREEN_ASKED_KEY, '1');
    Alert.alert(
      'Show calls on the lock screen',
      'Allow full-screen notifications so incoming calls appear on your screen even when the phone is locked.',
      [{ text: 'Not now', style: 'cancel' }, { text: 'Allow', onPress: () => CallNotify?.openFullScreenIntentSettings() }],
    );
  } catch {
    // not available on this phone
  }
}

/** True while the background service (and its message / call listeners) is running. */
export const callServiceRunning = () => Platform.OS === 'android' && BackgroundService.isRunning();

let starting = false;
export async function startCallService(userId?: string) {
  if (userId) { me = userId; setNotifyUser(userId); }
  if (Platform.OS !== 'android' || BackgroundService.isRunning() || starting) return;
  if (AppState.currentState !== 'active') return; // Android 12+ refuses to start it from the background
  starting = true;
  try {
    await registerForPush(); // creates the call channel + asks for notification permission (needed for the ring)
    await BackgroundService.start(task, {
      taskName: 'DualSphereCalls',
      taskTitle: 'DualSphere',
      taskDesc: 'Ready for calls and messages',
      taskIcon: { name: 'ic_launcher', type: 'mipmap' },
      color: '#7c6cf0',
      linkingURI: 'dualsphere://',
      foregroundServiceType: ['specialUse'],
    });
    await askBatteryExemption();
    void askFullScreenCalls();
  } catch {
    // refused (background start, missing permission) — calls still ring while the app is open
  } finally {
    starting = false;
  }
}

export async function stopCallService() {
  ringing.clear();
  CallNotify?.cancelAll();
  me = null;
  setNotifyUser(null);
  void dismissCallNotifications();
  if (Platform.OS === 'android' && BackgroundService.isRunning()) await BackgroundService.stop().catch(() => {});
}
