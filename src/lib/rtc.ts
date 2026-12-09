/* eslint-disable @typescript-eslint/no-require-imports */
// Native (Android/iOS) WebRTC. react-native-webrtc throws on import when its native code isn't in the build
// (Expo Go), so it's loaded lazily: calls then show "use the installed app" instead of crashing.
import { createElement } from 'react';
import { NativeModules, Platform, type StyleProp, type ViewStyle } from 'react-native';
import CallNotify from '../../modules/call-notify';
import type { RtcApi, VideoProps } from './rtc-types';

let webrtc: typeof import('react-native-webrtc') | null = null;
try {
  webrtc = require('react-native-webrtc');
} catch {
  webrtc = null;
}

type InCall = { start: (o?: { media?: 'audio' | 'video' }) => void; stop: () => void; startRingback: (t?: string) => void; stopRingback: () => void; setForceSpeakerphoneOn: (on: boolean) => void; setKeepScreenOn: (on: boolean) => void };
let incall: InCall | null = null;
if (NativeModules.InCallManager) {
  try {
    incall = require('react-native-incall-manager').default as InCall;
  } catch {
    incall = null;
  }
}

function Video({ stream, mirror, fit = 'cover', style }: VideoProps & { style?: StyleProp<ViewStyle> }) {
  if (!webrtc || !stream) return null;
  return createElement(webrtc.RTCView, { streamURL: (stream as unknown as { toURL: () => string }).toURL(), mirror, objectFit: fit, zOrder: mirror ? 1 : 0, style });
}

export const rtc: RtcApi = {
  available: !!webrtc,
  unavailableReason: 'Calls work in the installed DualSphere app (APK / App Store build), not in Expo Go.',
  PeerConnection: (webrtc?.RTCPeerConnection ?? null) as unknown as RtcApi['PeerConnection'],
  MediaStream: (webrtc?.MediaStream ?? null) as unknown as RtcApi['MediaStream'],
  getUserMedia: (c) => webrtc!.mediaDevices.getUserMedia(c as never) as unknown as Promise<MediaStream>,
  // Android: needs the app's screen-capture service switch (CallNotify), only in builds that have it
  canShareScreen: !!webrtc && Platform.OS === 'android' && typeof CallNotify?.enableScreenShare === 'function',
  getDisplayMedia: async () => {
    if (!CallNotify?.enableScreenShare?.()) throw new Error("Screen sharing isn't available in this app version");
    return webrtc!.mediaDevices.getDisplayMedia({}) as unknown as Promise<MediaStream>;
  },
  Video,
  RemoteAudio: () => null, // native plays remote audio by itself
  audioStart: (kind) => { incall?.start({ media: kind }); incall?.setKeepScreenOn(true); incall?.setForceSpeakerphoneOn(kind === 'video'); },
  setSpeaker: (on) => incall?.setForceSpeakerphoneOn(on),
  audioStop: () => { incall?.stopRingback(); incall?.setKeepScreenOn(false); incall?.stop(); },
  // Standard ringback tone on the voice-call stream → earpiece, or the loudspeaker once the speaker is on
  ringbackStart: () => incall?.startRingback('_DTMF_'),
  ringbackStop: () => incall?.stopRingback(),
  canSwitchCamera: true,
  switchCamera: (track) => (track as unknown as { _switchCamera?: () => void })._switchCamera?.(),
  speakerControl: !!incall,
};
