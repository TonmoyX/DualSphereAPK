import { Image } from 'expo-image';
import { useState } from 'react';
import { Text } from 'react-native';

/**
 * Animated emoji using Google's open-source Noto Animated Emoji (same as the website).
 * Tries the full codepoint sequence, then without VS16, then falls back to the text emoji.
 * `still`: the same Noto artwork, not moving — for the emoji picker / reaction choices (only sent emoji animate).
 */
const BASE = 'https://fonts.gstatic.com/s/e/notoemoji/latest';

/**
 * Noto animations in which the whole emoji (or its whole face) turns right over — 🤣 rolls a full circle, 🙃 flips,
 * ⚽ / 🎲 / 👻 spin… Found by scanning every Noto animation for ≥300° rotations (wheels turning on a vehicle don't
 * count). These are always shown still. Keys: codepoints without the VS16 selector or a skin tone.
 */
const SPINS = new Set(['1f3cf','1f30c','1fa83','1f3a3','1f6d8','1f483','1f32a','26f3','1f4a3','1f3c6','1f3da','1faa8','1f3c0','1f369','1f3b3','1f41d','1facf','1f988','1f338','1f33c','1facd','1f9ad','1f923','1f643','1fae5','1f635_200d_1f4ab','1f47b','1faef','1f9a0','1f300','1f30a','1f412','1f3a1','26bd','1f3b1','1f3b2','2699','1f957','1f973','1f366','1f95e','1f968','1f942','1f994','1f6f8']);
const baseKey = (emoji: string) =>
  Array.from(emoji)
    .map((c) => c.codePointAt(0)!)
    .filter((cp) => cp !== 0xfe0f && (cp < 0x1f3fb || cp > 0x1f3ff))
    .map((cp) => cp.toString(16))
    .join('_');

function codepoints(emoji: string, keepVs16: boolean) {
  return Array.from(emoji)
    .map((ch) => ch.codePointAt(0)!.toString(16))
    .filter((cp) => keepVs16 || cp !== 'fe0f')
    .join('_');
}

export function AnimatedEmoji({ emoji, size = 32, still = false }: { emoji: string; size?: number; still?: boolean }) {
  const [attempt, setAttempt] = useState(0); // 0: with fe0f · 1: without · 2: text
  const hasVs16 = emoji.includes('️');
  const moving = !still && !SPINS.has(baseKey(emoji));
  if (attempt >= 2 || (attempt === 1 && !hasVs16)) {
    return <Text style={{ fontSize: size * 0.8, lineHeight: size, width: size, textAlign: 'center' }} accessibilityLabel={emoji}>{emoji}</Text>;
  }
  return (
    <Image
      source={{ uri: `${BASE}/${codepoints(emoji, attempt === 0)}/${moving ? '512.webp' : 'emoji.svg'}` }}
      style={{ width: size, height: size }}
      contentFit="contain"
      autoplay={moving}
      cachePolicy="memory-disk"
      accessibilityLabel={emoji}
      onError={() => setAttempt((a) => (a === 0 && hasVs16 ? 1 : 2))}
    />
  );
}

const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;

/** If the text is only 1–3 emoji, return them (shown big & animated). */
export function emojiOnly(text: string): string[] | null {
  const t = text.trim();
  if (!t || t.length > 32) return null;
  const found = t.match(EMOJI_RE);
  if (!found || found.length > 3) return null;
  return found.join('') === t.replace(/\s+/g, '') ? found : null;
}

export const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥', '🎉', '🙏'];

export const EMOJI_PICKER = [
  '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '😉', '😊', '😇',
  '🥰', '😍', '🤩', '😘', '😋', '😜', '🤪', '😎', '🤓', '🥳', '😏', '😒',
  '😔', '😢', '😭', '😤', '😡', '🤯', '😳', '🥺', '😱', '🤗', '🤔', '🤫',
  '😴', '🤤', '😷', '🤒', '👍', '👎', '👏', '🙌', '🙏', '🤝', '💪', '👀',
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '💔', '💯', '🔥', '✨', '🎉',
  '🎂', '🎁', '🌹', '☕', '🍕', '⚽', '🚀', '⭐', '🌙', '☀️', '🌈', '💤',
];
