import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export type VideoProps = { stream: MediaStream | null; mirror?: boolean; fit?: 'cover' | 'contain' };

/** Same surface on native (react-native-webrtc) and web (browser WebRTC). Uses the DOM WebRTC types. */
export interface RtcApi {
  available: boolean;
  unavailableReason: string;
  PeerConnection: { new (config: RTCConfiguration): RTCPeerConnection };
  MediaStream: { new (tracks?: MediaStreamTrack[]): MediaStream };
  getUserMedia: (c: MediaStreamConstraints) => Promise<MediaStream>;
  /** Can this build share its screen in a call (Android app with screen capture support, desktop browsers). */
  canShareScreen: boolean;
  /** Ask to capture the screen (system prompt). Resolves with a stream holding one video track. */
  getDisplayMedia: () => Promise<MediaStream>;
  Video: ComponentType<VideoProps & { style?: StyleProp<ViewStyle> }>;
  RemoteAudio: ComponentType<{ stream: MediaStream | null; volume?: number }>;
  audioStart: (kind: 'audio' | 'video') => void;
  setSpeaker: (on: boolean) => void;
  audioStop: () => void;
  /** Outgoing "ringing…" tone — on the earpiece by default, loud when the speaker is on (follows setSpeaker). */
  ringbackStart: () => void;
  ringbackStop: () => void;
  canSwitchCamera: boolean;
  switchCamera: (track: MediaStreamTrack) => void;
  /** Can the app route audio between loudspeaker and earpiece. */
  speakerControl: boolean;
}
