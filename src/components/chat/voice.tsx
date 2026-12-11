import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type AudioPlayer } from 'expo-audio';
import { Pause, Play } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { useTheme } from '@/lib/theme';

const MAX_SECONDS = 300; // 5 minutes per voice message (same as web)
export const formatDuration = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Only one voice note plays at a time
let current: AudioPlayer | null = null;

/** Stable pseudo-random waveform per message (the server doesn't store peaks) — same as web. */
function bars(seed: string, n = 32) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: n }, (_, i) => {
    h = (h * 1103515245 + 12345 + i) >>> 0;
    return 0.25 + ((h >>> 8) % 1000) / 1333;
  });
}

/** ▶ + waveform + time + speed (Telegram-style), like the website. */
export function VoicePlayer({ url, duration, seed, mine }: { url: string; duration?: number; seed: string; mine: boolean }) {
  const { c } = useTheme();
  const player = useAudioPlayer(url, { updateInterval: 200 });
  const st = useAudioPlayerStatus(player);
  const [rate, setRate] = useState(1);
  const [w, setW] = useState(0);
  const [wave] = useState(() => bars(seed));
  const len = st.duration && Number.isFinite(st.duration) ? st.duration : duration ?? 0;
  const pos = st.currentTime ?? 0;
  const progress = len ? Math.min(1, pos / len) : 0;

  useEffect(() => {
    if (st.didJustFinish) { player.pause(); void player.seekTo(0); }
  }, [st.didJustFinish, player]);

  const toggle = () => {
    if (st.playing) return player.pause();
    if (current && current !== player) { try { current.pause(); } catch { /* released */ } }
    current = player;
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
    if (len && pos >= len - 0.2) void player.seekTo(0);
    player.play();
  };
  const fg = mine ? '#fff' : c.primary;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, width: 230, paddingVertical: 2 }}>
      <Pressable onPress={toggle} accessibilityLabel={st.playing ? 'Pause voice message' : 'Play voice message'} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: mine ? '#fff' : c.primary, alignItems: 'center', justifyContent: 'center' }}>
        {st.playing ? <Pause size={20} color={mine ? c.primary : '#fff'} fill={mine ? c.primary : '#fff'} /> : <Play size={20} color={mine ? c.primary : '#fff'} fill={mine ? c.primary : '#fff'} style={{ marginLeft: 2 }} />}
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Pressable
          onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
          onPress={(e) => { if (len && w) void player.seekTo((e.nativeEvent.locationX / w) * len); }}
          style={{ height: 28, flexDirection: 'row', alignItems: 'center', gap: 2 }}
          accessibilityRole="adjustable"
          accessibilityLabel="Seek"
        >
          {wave.map((h, i) => (
            <View key={i} style={{ width: 3, borderRadius: 2, height: `${Math.round(h * 100)}%`, backgroundColor: i / wave.length < progress ? fg : mine ? 'rgba(255,255,255,0.4)' : c.primary + '4d' }} />
          ))}
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <Text style={{ fontSize: 11, color: mine ? 'rgba(255,255,255,0.8)' : c.mutedFg, fontVariant: ['tabular-nums'] }}>{formatDuration(st.playing || pos ? pos : len)}</Text>
          <Pressable
            onPress={() => { const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(next); player.setPlaybackRate(next); }}
            accessibilityLabel="Playback speed"
            style={{ borderRadius: 10, paddingHorizontal: 6, backgroundColor: mine ? 'rgba(255,255,255,0.2)' : c.primary + '1a' }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: mine ? '#fff' : c.primary }}>{rate}×</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** Voice notes: AAC in .m4a, mono at 32 kbps — clear speech at ~240 KB a minute (the music preset was 128 kbps stereo). */
const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 32000,
  web: { mimeType: 'audio/webm', bitsPerSecond: 32000 },
  isMeteringEnabled: true,
};

export type VoiceResult = { uri: string; duration: number; mime: string; ext: string };

/** Records a voice note with live levels for the waveform. */
export function useVoiceRecorder() {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const state = useAudioRecorderState(recorder, 100);
  const [recording, setRecording] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const cancelled = useRef(false);
  const seconds = (state.durationMillis ?? 0) / 1000;

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => {
      const db = recorder.getStatus().metering;
      // dBFS (-60…0) → 0…1. Web doesn't report metering → gentle random motion
      const level = typeof db === 'number' ? Math.max(0, Math.min(1, (db + 60) / 60)) : 0.25 + Math.random() * 0.5;
      setLevels((l) => [...l.slice(-39), level]);
    }, 100);
    return () => clearInterval(t);
  }, [recording, recorder]);

  const start = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) throw new Error('Allow microphone access to record voice messages');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record({ forDuration: MAX_SECONDS });
    cancelled.current = false;
    setLevels([]);
    setRecording(true);
  };

  const finish = async (): Promise<VoiceResult | null> => {
    const duration = (recorder.getStatus().durationMillis ?? 0) / 1000;
    await recorder.stop();
    setRecording(false);
    void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    const uri = recorder.uri;
    if (cancelled.current || !uri || duration < 0.5) return null;
    if (Platform.OS === 'web') return { uri, duration, mime: 'audio/webm', ext: 'webm' };
    return { uri, duration, mime: 'audio/mp4', ext: 'm4a' }; // VOICE_PRESET = AAC in .m4a on Android & iOS
  };

  const cancel = () => {
    cancelled.current = true;
    void finish();
  };

  return { recording, seconds, levels, start, stop: finish, cancel, max: MAX_SECONDS };
}

/** Live recording bar shown in the composer. */
export function RecordingBar({ seconds, levels, max }: { seconds: number; levels: number[]; max: number }) {
  const { c } = useTheme();
  const [blink] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([
      Animated.timing(blink, { toValue: 0.2, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(blink, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
    ]));
    a.start();
    return () => a.stop();
  }, [blink]);
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
      <Animated.View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#ef4444', opacity: blink }} />
      <Text style={{ width: 44, color: c.foreground, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{formatDuration(seconds)}</Text>
      <View style={{ flex: 1, height: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2, overflow: 'hidden' }}>
        {levels.map((l, i) => <View key={i} style={{ width: 3, borderRadius: 2, backgroundColor: c.primary, height: `${Math.max(10, l * 100)}%` }} />)}
      </View>
      {seconds > max - 15 && <Text style={{ color: c.destructive, fontSize: 12 }}>{Math.ceil(max - seconds)}s left</Text>}
    </View>
  );
}
