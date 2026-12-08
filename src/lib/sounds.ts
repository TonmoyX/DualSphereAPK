import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Vibration } from 'react-native';

/**
 * In-app sounds (Chat settings → Messages / Calls): the incoming-call ringtone and the new-message chime, with
 * vibration as its own switch. Both sounds are DualSphere's own (synthesized, assets/sounds).
 * While the app is closed the notification channel plays the sound / vibration instead (see push.ts).
 */
const RINGTONE = require('../../assets/sounds/ringtone.wav') as number;
const MESSAGE = require('../../assets/sounds/message.wav') as number;

let ring: { player: AudioPlayer | null; timer: ReturnType<typeof setTimeout> } | null = null;

/** Ring for an incoming call until the returned stop() (or 60 s). */
export function startRingtone(sound: boolean, vibrate: boolean): () => void {
  stopRingtone();
  let player: AudioPlayer | null = null;
  if (sound) {
    try {
      player = createAudioPlayer(RINGTONE);
      player.loop = true;
      player.play();
    } catch {
      player = null;
    }
  }
  if (vibrate) Vibration.vibrate([0, 700, 900], true);
  const current = { player, timer: setTimeout(() => stopRingtone(), 60_000) };
  ring = current;
  return () => { if (ring === current) stopRingtone(); };
}

export function stopRingtone() {
  if (!ring) return;
  clearTimeout(ring.timer);
  try { ring.player?.pause(); ring.player?.remove(); } catch { /* already released */ }
  ring = null;
  Vibration.cancel();
}

let chime: AudioPlayer | null = null;
let lastChime = 0;
/** Short chime / buzz for a new message (at most one per second when several arrive together). */
export function playMessageAlert(sound: boolean, vibrate: boolean) {
  if (Date.now() - lastChime < 1000) return;
  lastChime = Date.now();
  if (sound) {
    try {
      chime ??= createAudioPlayer(MESSAGE);
      void chime.seekTo(0).then(() => chime?.play()).catch(() => chime?.play());
    } catch { /* audio unavailable */ }
  }
  if (vibrate) Vibration.vibrate([0, 180, 100, 180]);
}
