import { Image } from 'expo-image';
import { useState } from 'react';
import { Text } from 'react-native';

/**
 * Animated emoji using Google's open-source Noto Animated Emoji (same as the website).
 * Tries the full codepoint sequence, then without VS16, then falls back to the text emoji.
 */
const BASE = 'https://fonts.gstatic.com/s/e/notoemoji/latest';

function codepoints(emoji: string, keepVs16: boolean) {
  return Array.from(emoji)
    .map((ch) => ch.codePointAt(0)!.toString(16))
    .filter((cp) => keepVs16 || cp !== 'fe0f')
    .join('_');
}

export function AnimatedEmoji({ emoji, size = 32 }: { emoji: string; size?: number }) {
  const [attempt, setAttempt] = useState(0); // 0: with fe0f · 1: without · 2: text
  const hasVs16 = emoji.includes('️');
  if (attempt >= 2 || (attempt === 1 && !hasVs16)) {
    return <Text style={{ fontSize: size * 0.8, lineHeight: size, width: size, textAlign: 'center' }} accessibilityLabel={emoji}>{emoji}</Text>;
  }
  return (
    <Image
      source={{ uri: `${BASE}/${codepoints(emoji, attempt === 0)}/512.webp` }}
      style={{ width: size, height: size }}
      contentFit="contain"
      autoplay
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
