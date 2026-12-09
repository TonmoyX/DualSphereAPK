import type { VideoPlayer } from 'expo-video';

/**
 * A playing video "moves" to the post page (like the website's post modal): when a feed video or reel is playing and
 * the person opens that post (e.g. to comment), the post page picks it up at the same second — same sound setting — and
 * keeps playing, instead of starting over or stopping.
 */
type Handoff = { time: number; muted: boolean; at: number };
const handoff = new Map<string, Handoff>();
/** The player currently playing each video (feed videos and reels report in). */
const live = new Map<string, VideoPlayer>();
const FRESH_MS = 60_000;

/** Feed video / reel: started or stopped playing (`false` also when it goes away). */
export function notePlaying(uri: string, player: VideoPlayer, playing: boolean) {
  if (playing) live.set(uri, player);
  else if (live.get(uri) === player) live.delete(uri);
}

/** About to open a post: remember where its playing video is right now. */
export function handOffVideos(uris: string[]) {
  for (const uri of uris) {
    const p = live.get(uri);
    if (!p) continue;
    try {
      handoff.set(uri, { time: p.currentTime, muted: p.muted, at: Date.now() });
    } catch {
      live.delete(uri); // a player that was already let go
    }
  }
}

/** Pick up a video that was just playing elsewhere (once) — null if there's nothing recent. */
export function takeVideo(uri: string): Omit<Handoff, 'at'> | null {
  const h = handoff.get(uri);
  handoff.delete(uri);
  if (!h || Date.now() - h.at > FRESH_MS) return null;
  return { time: h.time, muted: h.muted };
}
