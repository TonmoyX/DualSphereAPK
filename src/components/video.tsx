import { useEvent, useEventListener } from 'expo';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { Play, RotateCcw, Volume2, VolumeX } from 'lucide-react-native';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { feedSoundOn, setFeedSound, useFeedAutoplay } from '@/lib/feed-autoplay';
import { isSlowNetwork, useNetwork } from '@/lib/network';
import { notePlaying, takeVideo } from '@/lib/video-handoff';
import { Platform, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

const setMuted = (p: VideoPlayer, m: boolean) => { p.muted = m; };
/** Video sizes seen so far: a video whose player was let go keeps its box shape (no jump when it comes back). */
const knownSizes = new Map<string, { width: number; height: number }>();
/** At (or right at) the end? On Android `play()` there does nothing, so the video has to start over instead. */
const atEnd = (p: VideoPlayer) => p.duration > 0 && p.currentTime >= p.duration - 0.3;
/** Play — or, once the video has finished, play it again from the start. */
const start = (p: VideoPlayer, ended: boolean) => { if (ended || atEnd(p)) p.replay(); else p.play(); };
/** Carry on from where the same video was playing on the previous screen. */
const continueAt = (p: VideoPlayer, time: number, muted: boolean) => { p.currentTime = time; p.muted = muted; p.play(); };

/**
 * Feed video: tap to play, native controls (pause, seek, fullscreen) while playing, "Watch again" once it finishes.
 * `fit="auto"` (reels): landscape videos are shown full width (letterboxed, nothing cut off), portrait videos fill the screen.
 * `autoWidth` (feed): the box takes the video's own shape at that width — no black bars above/below (portrait capped at 4:5).
 */
export function FeedVideo({ uri, sd, poster, known, style, autoPlay = false, active = true, loop = false, controls = true, fit, autoWidth, maxHeight, resume = false, feedAutoplay = false }: {
  /** Main file — also the key for continuing playback between screens */
  uri: string;
  /** 360p copy (newer uploads): played instead on a slow connection */
  sd?: string | null;
  /** Still frame (newer uploads): shown until the video has a picture */
  poster?: string | null;
  /** Video size from the upload, so the box has its shape before loading */
  known?: { width: number; height: number };
  style?: StyleProp<ViewStyle>; autoPlay?: boolean; active?: boolean; loop?: boolean; controls?: boolean; fit?: 'cover' | 'contain' | 'auto'; autoWidth?: number;
  /** With `autoWidth`: never taller than this (the whole video still shows, with bars at the sides) */
  maxHeight?: number;
  /** Post page: if this video was just playing on the previous screen, keep playing from that second */
  resume?: boolean;
  /** In a post list: play by itself while on screen, pause when scrolled away (see feed-autoplay) */
  feedAutoplay?: boolean;
}) {
  // In a post list a video only gets a player (decoder + buffer) while its post is on screen — scrolled past ones
  // let theirs go, so long feeds stay light on phones with little memory
  const feed = useFeedAutoplay(feedAutoplay);
  // Data saver on a slow connection: feed videos neither start nor download by themselves — only after a tap
  const { slow } = useNetwork();
  // Quality is chosen once per player (switching mid-play would restart the video)
  const [source] = useState(() => (sd && isSlowNetwork() ? sd : uri));
  const [tapped, setTapped] = useState(false);
  const saver = feed.inFeed && slow && !tapped;
  // (Android / iOS — the web preview keeps every player, its <video> elements are cheap there)
  const load = !saver && (Platform.OS === 'web' || !feed.inFeed || feed.near || feed.active);
  const player = useVideoPlayer(load ? source : null, (p) => {
    p.loop = loop;
    if (autoPlay && active) p.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const { videoTrack } = useEvent(player, 'videoTrackChange', { videoTrack: player.videoTrack });
  const webSize = useWebVideoSize(fit === 'auto' || autoWidth ? uri : null);
  const trackSize = videoTrack?.size?.width ? videoTrack.size : null;
  if (trackSize) knownSizes.set(uri, trackSize);
  const size = trackSize ?? knownSizes.get(uri) ?? known ?? webSize;
  const landscape = !!size && size.width > size.height;
  const fullBox = autoWidth ? mediaBox(autoWidth, size) : null;
  const box = fullBox && maxHeight && fullBox.height > maxHeight ? { height: maxHeight, clamped: false } : fullBox;
  const contentFit = box ? (box.clamped ? 'cover' : 'contain') : fit === 'auto' ? (landscape ? 'contain' : 'cover') : fit ?? (controls ? 'contain' : 'cover');

  // Finished (and not looping) → the last frame stays with a "Watch again" button, like Facebook
  const [ended, setEnded] = useState(false);
  const endedRef = useRef(false);
  useEventListener(player, 'playToEnd', () => { if (!player.loop) { endedRef.current = true; setEnded(true); } });
  useEventListener(player, 'playingChange', ({ isPlaying: p }) => { if (p) { endedRef.current = false; setEnded(false); } });
  const play = () => {
    if (saver) { setTapped(true); return; } // the player gets its video now and starts once it's ready (below)
    start(player, endedRef.current);
  };

  useEffect(() => {
    if (!active) player.pause();
    else if (autoPlay) start(player, endedRef.current);
  }, [active, autoPlay, player]);

  // Left this screen (another tab such as Reels, a post, a profile…) → pause right where it is. Tabs stay mounted,
  // so without this a video started on Home kept playing over the next page. It stays paused on return
  // (auto-playing ones like Reels resume through `active`).
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) player.pause();
  }, [focused, player]);

  // Opening this post while the video plays → the post page carries on from the same second (see video-handoff)
  useEventListener(player, 'playingChange', ({ isPlaying: p }) => notePlaying(uri, player, p));
  useEffect(() => () => notePlaying(uri, player, false), [uri, player]);

  // Post page: pick up where the feed / reel left off (once the video is ready)
  const resumeChecked = useRef(false);
  useEffect(() => {
    if (!resume || resumeChecked.current || status !== 'readyToPlay') return;
    resumeChecked.current = true;
    const h = takeVideo(uri);
    if (h) continueAt(player, h.time, h.muted);
  }, [resume, status, uri, player]);

  // ── Feed autoplay: plays while this post is the top-most video on screen, pauses when scrolled away.
  // If the person pauses it themselves it stays paused until it leaves the screen and comes back.
  const { muted } = useEvent(player, 'mutedChange', { muted: player.muted });
  const shouldPlay = feed.inFeed && feed.active && focused && !saver;
  // Tapped in data-saver mode: start as soon as the freshly loaded video is ready
  const startAfterTap = useRef(true);
  useEffect(() => {
    if (!tapped || !startAfterTap.current || status !== 'readyToPlay') return;
    startAfterTap.current = false;
    setMuted(player, !feedSoundOn());
    start(player, false);
  }, [tapped, status, player]);
  const userPaused = useRef(false);
  const selfPaused = useRef(false);
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (!feed.inFeed) return;
    if (shouldPlay) {
      if (!userPaused.current && !player.playing) {
        setMuted(player, !feedSoundOn());
        start(player, endedRef.current); // seen again after it finished → plays from the start
      }
    } else {
      if (!feed.active) userPaused.current = false; // left the screen → autoplay again next time it's seen
      if (player.playing) { selfPaused.current = true; player.pause(); }
    }
  }, [feed.inFeed, feed.active, shouldPlay, player, status]); // status: a just-created player that wasn't ready yet
  useEffect(() => {
    if (!feed.inFeed) return;
    if (wasPlaying.current && !isPlaying) {
      if (selfPaused.current) selfPaused.current = false;
      else if (shouldPlay) userPaused.current = true; // paused (or finished) by the person while on screen
    }
    if (isPlaying) userPaused.current = false;
    wasPlaying.current = isPlaying;
  }, [isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSound = () => {
    setFeedSound(player.muted); // unmuting turns sound on for the next auto-played videos too
    setMuted(player, !player.muted);
  };

  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style, box && { width: autoWidth, height: box.height }]}>
      <VideoView player={player} style={{ flex: 1 }} contentFit={contentFit} nativeControls={controls && isPlaying} fullscreenOptions={{ enable: true }} surfaceType="textureView" />
      {!!poster && !isPlaying && (!load || status !== 'readyToPlay') && (
        <Image source={{ uri: poster }} style={{ position: 'absolute', inset: 0 }} contentFit={contentFit} cachePolicy="memory-disk" recyclingKey={poster} pointerEvents="none" />
      )}
      {(feed.inFeed || resume) && isPlaying && (
        <Pressable onPress={toggleSound} hitSlop={8} accessibilityLabel={muted ? 'Turn sound on' : 'Mute'} style={{ position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          {muted ? <VolumeX size={18} color="#fff" /> : <Volume2 size={18} color="#fff" />}
        </Pressable>
      )}
      {!isPlaying && (
        <Pressable onPress={play} style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: ended ? 'rgba(0,0,0,0.35)' : undefined }} accessibilityLabel={ended ? 'Watch again' : 'Play video'}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
            {ended ? <RotateCcw size={28} color="#fff" /> : <Play size={28} color="#fff" fill="#fff" />}
          </View>
          {ended && <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>Watch again</Text>}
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
