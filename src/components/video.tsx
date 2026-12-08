import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Play } from 'lucide-react-native';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Feed video: tap to play, native controls once playing.
 * `fit="auto"` (reels): landscape videos are shown full width (letterboxed, nothing cut off), portrait videos fill the screen.
 * `autoWidth` (feed): the box takes the video's own shape at that width — no black bars above/below (portrait capped at 4:5).
 */
export function FeedVideo({ uri, style, autoPlay = false, active = true, loop = false, controls = true, fit, autoWidth }: {
  uri: string; style?: StyleProp<ViewStyle>; autoPlay?: boolean; active?: boolean; loop?: boolean; controls?: boolean; fit?: 'cover' | 'contain' | 'auto'; autoWidth?: number;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = loop;
    if (autoPlay && active) p.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { videoTrack } = useEvent(player, 'videoTrackChange', { videoTrack: player.videoTrack });
  const webSize = useWebVideoSize(fit === 'auto' || autoWidth ? uri : null);
  const size = videoTrack?.size?.width ? videoTrack.size : webSize;
  const landscape = !!size && size.width > size.height;
  const box = autoWidth ? mediaBox(autoWidth, size) : null;
  const contentFit = box ? (box.clamped ? 'cover' : 'contain') : fit === 'auto' ? (landscape ? 'contain' : 'cover') : fit ?? (controls ? 'contain' : 'cover');

  useEffect(() => {
    if (!active) player.pause();
    else if (autoPlay) player.play();
  }, [active, autoPlay, player]);

  // Left this screen (another tab such as Reels, a post, a profile…) → pause right where it is. Tabs stay mounted,
  // so without this a video started on Home kept playing over the next page. It stays paused on return
  // (auto-playing ones like Reels resume through `active`).
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) player.pause();
  }, [focused, player]);

  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style, box && { width: autoWidth, height: box.height }]}>
      <VideoView player={player} style={{ flex: 1 }} contentFit={contentFit} nativeControls={controls && isPlaying} fullscreenOptions={{ enable: true }} surfaceType="textureView" />
      {!isPlaying && (
        <Pressable onPress={() => player.play()} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Play video">
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
            <Play size={28} color="#fff" fill="#fff" />
          </View>
        </Pressable>
      )}
    </View>
  );
}

/** expo-video doesn't report the video size on web → read it from the file's metadata. */
function useWebVideoSize(uri: string | null) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !uri || typeof document === 'undefined') return;
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const onMeta = () => setSize({ width: v.videoWidth, height: v.videoHeight });
    v.addEventListener('loadedmetadata', onMeta);
    v.src = uri;
    return () => { v.removeEventListener('loadedmetadata', onMeta); v.removeAttribute('src'); v.load(); };
  }, [uri]);
  return size;
}

/** Height for media shown at `width`: its own aspect ratio, between 2:1 (wide) and 4:5 (tall) like the Facebook feed. 16:9 until known. */
export function mediaBox(width: number, size: { width: number; height: number } | null | undefined) {
  const ratio = size && size.width > 0 && size.height > 0 ? size.height / size.width : 9 / 16;
  const clampedRatio = Math.min(1.25, Math.max(0.5, ratio));
  return { height: Math.round(width * clampedRatio), clamped: clampedRatio !== ratio };
}
