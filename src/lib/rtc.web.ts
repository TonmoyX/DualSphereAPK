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

// Browsers can't pick the earpiece, so "earpiece" = quiet and "speaker" = loud (same as the call audio above)
let ringback: { stop: () => void; setLoud: (on: boolean) => void } | null = null;
function startRingback() {
  const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!AC) return null;
  const ctx = new AC();
  const out = ctx.createGain();
  const level = (on: boolean) => (on ? 0.07 : 0.018);
  out.gain.value = level(speakerOn);
  out.connect(ctx.destination);
  let stopped = false;
  const cycle = () => {
    if (stopped) return;
    const oscs = [440, 480].map((f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(out); o.start(); return o; });
    setTimeout(() => oscs.forEach((o) => o.stop()), 1500);
  };
  cycle();
  const t = setInterval(cycle, 4000);
  const max = setTimeout(() => self.stop(), 60_000);
  const self = {
    stop: () => { if (stopped) return; stopped = true; clearInterval(t); clearTimeout(max); void ctx.close().catch(() => {}); if (ringback === self) ringback = null; },
    setLoud: (on: boolean) => { out.gain.value = level(on); },
  };
  return self;
}

export const rtc: RtcApi = {
  available: ok,
  unavailableReason: "This browser can't make calls.",
  PeerConnection: (ok ? window.RTCPeerConnection : null) as RtcApi['PeerConnection'],
  MediaStream: (ok ? window.MediaStream : null) as RtcApi['MediaStream'],
  getUserMedia: (c) => navigator.mediaDevices.getUserMedia(c),
  // Desktop browsers only — mobile browsers have no screen capture
  canShareScreen: ok && typeof navigator.mediaDevices?.getDisplayMedia === 'function',
  getDisplayMedia: () => navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }),
  Video,
  RemoteAudio,
  audioStart: (kind) => rtc.setSpeaker(kind === 'video'),
  setSpeaker: (on) => { speakerOn = on; audios.forEach((a) => (a.volume = on ? 1 : 0.35)); ringback?.setLoud(on); },
  audioStop: () => ringback?.stop(),
  ringbackStart: () => { ringback?.stop(); ringback = startRingback(); },
  ringbackStop: () => ringback?.stop(),
  canSwitchCamera: false,
  switchCamera: () => {},
  speakerControl: true,
};
