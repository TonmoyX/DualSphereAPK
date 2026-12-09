import { requireOptionalNativeModule, type NativeModule } from 'expo';

/** A tap on the incoming-call notification: Answer, Decline, or the notification / full-screen call screen itself. */
export interface CallAction {
  action: 'accept' | 'decline' | 'open';
  callId: string;
  conversationId: string | null;
  kind: 'audio' | 'video' | null;
}

declare class CallNotifyModule extends NativeModule<{ onCallAction: (a: CallAction) => void }> {
  /**
   * Ring: heads-up call notification with Decline / Answer (screen on), or the incoming call screen over the lock
   * screen (screen off / locked) — a small native screen, not the app; only Accept opens the app.
   */
  showIncomingCall(callId: string, conversationId: string, kind: string, name: string, avatarUrl: string, sound: boolean, vibrate: boolean): void;
  cancelIncomingCall(callId: string): void;
  cancelAll(): void;
  /** The tap that launched the app (cold start), once. */
  takePendingAction(): CallAction | null;
  isLocked(): boolean;
  /** Lets react-native-webrtc start its screen-capture foreground service. False when that isn't possible. Older builds lack it. */
  enableScreenShare?(): boolean;
  setShowOverLockScreen(on: boolean): Promise<void>;
  canUseFullScreenIntent(): boolean;
  openFullScreenIntentSettings(): void;
}

/** Android build with the native module; null on web, iOS and older app builds (they fall back to expo-notifications). */
export default requireOptionalNativeModule<CallNotifyModule>('CallNotify');
