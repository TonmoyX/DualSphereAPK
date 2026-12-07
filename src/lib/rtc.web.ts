// Browser WebRTC (web preview). Same API as rtc.ts.
import { createElement, useEffect } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { RtcApi, VideoProps } from './rtc-types';

const ok = typeof window !== 'undefined' && typeof window.RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

function Video({ stream, mirror, fit = 'cover', style }: VideoProps & { style?: StyleProp<ViewStyle> }) {
  // Inline callback ref → runs on every render, keeping srcObject in sync
  const ref = (el: HTMLVideoElement | null) => { if (el && el.srcObject !== stream) el.srcObject = stream; };
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  return createElement('video', {
    ref, autoPlay: true, playsInline: true, muted: true,
    style: { ...flat, objectFit: fit, transform: mirror ? 'scaleX(-1)' : undefined, backgroundColor: '#000', display: 'block' },
  });
}

let speakerOn = true;
const audios = new Set<HTMLAudioElement>();
function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = (el: HTMLAudioElement | null) => {
    if (!el) return;
    audios.add(el);
    if (el.srcObject !== stream) el.srcObject = stream;
    el.volume = speakerOn ? 1 : 0.35;
  };
  useEffect(() => () => audios.forEach((a) => { if (!a.isConnected) audios.delete(a); }), []);
  return createElement('audio', { ref, autoPlay: true, playsInline: true, style: { display: 'none' } });
}

export const rtc: RtcApi = {
  available: ok,
  unavailableReason: "This browser can't make calls.",
  PeerConnection: (ok ? window.RTCPeerConnection : null) as RtcApi['PeerConnection'],
  MediaStream: (ok ? window.MediaStream : null) as RtcApi['MediaStream'],
  getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
  Video,
  RemoteAudio,
  audioStart: (kind) => rtc.setSpeaker(kind === 'video'),
  setSpeaker: (on) => { speakerOn = on; audios.forEach((a) => (a.volume = on ? 1 : 0.35)); },
  audioStop: () => {},
  canSwitchCamera: false,
  switchCamera: () => {},
  speakerControl: true,
};
