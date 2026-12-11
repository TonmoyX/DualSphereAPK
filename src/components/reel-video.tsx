import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { Pause, Play } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { isSlowNetwork } from '@/lib/network';
import { notePlaying } from '@/lib/video-handoff';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

type Geo = { w: number; dur: number; lastSeek: number };
const ratioAt = (g: Geo, x: number) => (g.w > 0 ? Math.min(1, Math.max(0, x / g.w)) : 0);
/** Jump the video to a fraction of its length (at most every 120 ms while dragging; `force` = always). */
function seekTo(p: VideoPlayer, g: Geo, r: number, force: boolean) {
  const now = Date.now();
  if (!g.dur || (!force && now - g.lastSeek < 120)) return;
  g.lastSeek = now;
  p.currentTime = r * g.dur;
}

const playNow = (p: VideoPlayer) => { p.play(); };
const setGeo = (g: Geo, w: number, dur: number) => { g.w = w; g.dur = dur; };

const fmtTime = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * One reel's video, full width and centred (never cropped): loops while it's the reel on screen. Tap anywhere on the video to pause / play (a big icon in the
 * centre), and a progress line along the bottom (`barBottom` from the screen's bottom edge) that can be dragged to
 * scrub through the video. Overlays rendered after this (buttons, caption) stay on top and keep their own taps.
 */
/** uri = main file (key for continuing on the post page); sd = 360p copy for slow connections; poster = still frame. */
export function ReelVideo({ uri, sd, poster, active, barBottom }: { uri: string; sd?: string; poster?: string; active: boolean; barBottom: number }) {
  const [source] = useState(() => (sd && isSlowNetwork() ? sd : uri));
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { currentTime } = useEvent(player, 'timeUpdate', { currentTime: player.currentTime, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  const duration = status === 'readyToPlay' || player.duration > 0 ? player.duration : 0;

  // Paused by the person → stays paused until this reel leaves the screen (then it plays again next time it's shown)
  const [userPaused, setUserPaused] = useState(false);
  const focused = useIsFocused();
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setUserPaused(false);
  }
  // Opening this reel's comments → the post page carries on from this second (see video-handoff)
  useEventListener(player, 'playingChange', ({ isPlaying }) => notePlaying(uri, player, isPlaying));
  useEffect(() => () => notePlaying(uri, player, false), [uri, player]);
  useEffect(() => {
    if (active && focused && !userPaused) player.play();
    else player.pause();
  }, [active, focused, userPaused, player, status]); // status: a player that wasn't ready yet

  // Centre icon: ▶ stays while paused; ❚❚ flashes briefly when it starts playing again
  const [flash] = useState(() => new Animated.Value(0));
  const toggle = () => {
    // Follows what's really happening: a video the browser wouldn't auto-play (web: sound needs a tap) starts on the first tap
    const pause = player.playing;
    setUserPaused(pause);
    if (!pause) playNow(player);
    flash.stopAnimation();
    flash.setValue(1);
    if (!pause) Animated.timing(flash, { toValue: 0, duration: 650, delay: 150, useNativeDriver: Platform.OS !== 'web' }).start();
  };

  // ── Scrubbing: drag along the line; the video follows (throttled) and lands exactly where it's let go ──
  const [barW, setBarW] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null); // 0..1 while dragging
  // drag state lives outside React (read by the gesture handlers, never during render)
  const [{ geo, pan }] = useState(() => {
    const g: Geo = { w: 0, dur: 0, lastSeek: 0 };
    const at = (x: number) => ratioAt(g, x);
    const responder = PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false, // the reel pager mustn't steal the drag
      onPanResponderGrant: (e) => { const r = at(e.nativeEvent.locationX); setScrub(r); seekTo(player, g, r, true); },
      onPanResponderMove: (e) => { const r = at(e.nativeEvent.locationX); setScrub(r); seekTo(player, g, r, false); },
      onPanResponderRelease: (e) => { const r = at(e.nativeEvent.locationX); seekTo(player, g, r, true); setScrub(null); },
      onPanResponderTerminate: () => setScrub(null),
    });
    return { geo: g, pan: responder };
  });
  useEffect(() => setGeo(geo, barW, duration), [geo, barW, duration]);
  const progress = scrub ?? (duration > 0 ? Math.min(1, currentTime / duration) : 0);
  const dragging = scrub !== null;

  return (
    <>
      {/* the whole video, full width and centred — never cropped */}
      <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} surfaceType="textureView" />
      {!!poster && status !== 'readyToPlay' && (
        <Image source={{ uri: poster }} style={styles.video} contentFit="contain" cachePolicy="memory-disk" recyclingKey={poster} pointerEvents="none" />
      )}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.7)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 240 }} pointerEvents="none" />
      <Pressable onPress={toggle} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={userPaused ? 'Play' : 'Pause'} />
      <View pointerEvents="none" style={styles.center}>
        {userPaused ? (
          <View style={styles.bigIcon}><Play size={38} color="#fff" fill="#fff" style={{ marginLeft: 4 }} /></View>
        ) : (
          <Animated.View style={[styles.bigIcon, { opacity: flash }]}><Pause size={36} color="#fff" fill="#fff" /></Animated.View>
        )}
      </View>
      {/* while dragging: where you are, big and centred under the play / pause spot */}
      {dragging && duration > 0 && (
        <View pointerEvents="none" style={[styles.center, { paddingTop: 150 }]}>
          <View style={styles.timeTip}><Text style={styles.timeText}>{fmtTime(progress * duration)} / {fmtTime(duration)}</Text></View>
        </View>
      )}
      {/* tall invisible touch strip; the visible line is thin and thickens while dragging */}
      <View
        {...pan.panHandlers}
        onLayout={(e: LayoutChangeEvent) => setBarW(e.nativeEvent.layout.width)}
        accessibilityRole="adjustable"
        accessibilityLabel="Video progress"
        style={[styles.strip, { bottom: barBottom }]}
      >
        <View pointerEvents="none" style={[styles.track, dragging && styles.trackOn]}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  // explicit size: on the web a <video> keeps its own pixel size with only top/left/right/bottom set
  video: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  bigIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  strip: { position: 'absolute', left: 14, right: 14, height: 28, justifyContent: 'center' },
  track: { height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  trackOn: { height: 4, borderRadius: 2 },
  fill: { height: '100%', backgroundColor: '#fff' },
  timeTip: { backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
  timeText: { color: '#fff', fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] },
});
