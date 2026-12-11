import { format } from 'date-fns';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { AlertCircle, Check, CheckCheck, Clock3, Forward, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Trash2, VenetianMask, Video } from 'lucide-react-native';
import { memo, useRef, useState } from 'react';
import { Animated, Linking, Platform, Pressable, Text, View, type LayoutChangeEvent, type TextLayoutEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import { AnimatedEmoji, emojiOnly } from '@/components/animated-emoji';
import { bgColors } from '@/components/stories';
import { AnonAvatar, Avatar } from '@/components/ui';
import { FeedVideo } from '@/components/video';
import { TEXT_SIZES, useChatPrefs } from '@/lib/chat-prefs';
import { useTheme } from '@/lib/theme';
import type { ChatMessage, Media } from '@/lib/types';
import { VoicePlayer, formatDuration } from './voice';

export type GroupPos = 'single' | 'first' | 'middle' | 'last';
export type Receipt = 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | null;

/** Chat wallpaper colours (FrontDS .chat-wallpaper) */
export function useChatColors() {
  const { c, isDark } = useTheme();
  return { c, isDark, wall: isDark ? '#0a0a0f' : '#ffffff', bubble: isDark ? '#22222b' : '#f0f2f5', bubbleFg: isDark ? '#f2f2f7' : '#050505', chip: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)', chipFg: isDark ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,31,0.7)' };
}

/** Telegram-like name colours for group chats (same order as web). */
const NAME_COLORS = ['#f43f5e', '#d97706', '#059669', '#0284c7', '#7c3aed', '#ec4899', '#0d9488'];
const nameColor = (id: string) => NAME_COLORS[[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % NAME_COLORS.length];

function Ticks({ r, onMedia }: { r: Receipt; onMedia?: boolean }) {
  if (!r) return null;
  if (r === 'pending') return <Clock3 size={12} color={onMedia ? '#fff' : 'rgba(255,255,255,0.7)'} />;
  if (r === 'failed') return <AlertCircle size={13} color="#f87171" />;
  // Sent = one white tick · delivered = two white ticks · seen = two blue ticks (WhatsApp)
  const color = r === 'read' ? '#38bdf8' : onMedia ? '#fff' : 'rgba(255,255,255,0.85)';
  return r === 'sent' ? <Check size={15} color={color} strokeWidth={2.4} /> : <CheckCheck size={15} color={color} strokeWidth={2.4} />;
}

/** Bubble tail drawn on the last bubble of a group (Telegram). */
function Tail({ mine, color }: { mine: boolean; color: string }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, [mine ? 'right' : 'left']: -6, transform: mine ? undefined : [{ scaleX: -1 }] }}>
      <Svg width={11} height={20} viewBox="0 0 11 20"><Path d="M0 0 C0 12 4 18 11 20 L0 20 Z" fill={color} /></Svg>
    </View>
  );
}

interface Props {
  m: ChatMessage;
  mine: boolean;
  pos: GroupPos;
  showAvatar: boolean;
  showName: boolean;
  myId: string;
  receipt: Receipt;
  highlight?: boolean;
  onMenu: () => void;
  onReact: (emoji: string | null) => void;
  onRetry?: () => void;
  onJumpTo?: (id: string) => void;
  onCallBack?: (kind: 'audio' | 'video') => void;
  onOpenMedia: (images: Media[], index: number) => void;
}

function BubbleInner(p: Props) {
  const { m, mine, pos, myId } = p;
  const { c, bubble, bubbleFg } = useChatColors();
  const [burst] = useState(() => new Animated.Value(0));
  const [burstEmoji, setBurstEmoji] = useState<string | null>(null);
  const lastTap = useRef(0);
  const myReaction = m.reactions.find((r) => r.userId === myId)?.emoji ?? null;
  const gone = m.unsent || m.removed;
  const isCall = m.kind === 'call' && !!m.call;
  const isVoice = m.media.length === 1 && m.media[0].type === 'audio';
  const bigEmoji = !gone && !isCall && !m.storyRef && m.media.length === 0 ? (m.kind === 'heart' ? ['❤️'] : emojiOnly(m.content)) : null;
  const last = pos === 'last' || pos === 'single';
  const time = format(new Date(m.createdAt), 'HH:mm');
  const fg = mine ? '#fff' : bubbleFg;
  const sub = mine ? 'rgba(255,255,255,0.75)' : c.mutedFg;
  const bg = mine ? c.primary : bubble;
  const textSize = useChatPrefs().textSize;
  const images = m.media.filter((x) => x.type === 'image');

  const react = (e: string | null) => {
    p.onReact(e);
    if (e && e !== myReaction) {
      setBurstEmoji(e);
      burst.setValue(0);
      Animated.timing(burst, { toValue: 1, duration: 800, useNativeDriver: Platform.OS !== 'web' }).start(() => setBurstEmoji(null));
    }
  };
  // Double-tap → ❤️ (same as web)
  const onPress = () => {
    if (gone || m.pending) return;
    const now = Date.now();
    if (now - lastTap.current < 280) { react(myReaction === '❤️' ? null : '❤️'); lastTap.current = 0; }
    else lastTap.current = now;
  };

  const grouped = Object.entries(m.reactions.reduce<Record<string, number>>((acc, r) => ((acc[r.emoji] = (acc[r.emoji] ?? 0) + 1), acc), {}));
  const chips = grouped.length > 0 && (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
      {grouped.map(([e, n]) => {
        const on = myReaction === e;
        return (
          <Pressable key={e} onPress={() => react(on ? null : e)} style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 12, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: on ? (mine ? 'rgba(255,255,255,0.9)' : c.primary) : mine ? 'rgba(255,255,255,0.2)' : c.primary + '1a' }}>
            <AnimatedEmoji emoji={e} size={16} />
            <Text style={{ fontSize: 12, fontWeight: '600', color: on ? (mine ? c.primary : '#fff') : mine ? '#fff' : c.primary }}>{n}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  const meta = (onMedia = false) => (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 3 }, onMedia && { backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 10, paddingHorizontal: 6, paddingVertical: 3 }]}>
      {!!m.editedAt && <Text style={{ fontSize: 11, color: onMedia ? '#fff' : sub }}>edited</Text>}
      <Text style={{ fontSize: 11, color: onMedia ? '#fff' : sub }}>{time}</Text>
      {mine && <Ticks r={p.receipt} onMedia={onMedia} />}
    </View>
  );

  let body;
  if (gone) {
    body = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: mine ? c.primary + 'b3' : bubble }}>
        <Trash2 size={14} color={mine ? 'rgba(255,255,255,0.9)' : c.mutedFg} />
        <Text style={{ fontStyle: 'italic', fontSize: 14, color: mine ? 'rgba(255,255,255,0.9)' : c.mutedFg }}>{m.removed ? 'Removed by moderators' : 'Message deleted'}</Text>
      </View>
    );
  } else if (bigEmoji) {
    body = (
      <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', opacity: m.pending ? 0.6 : 1 }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {bigEmoji.map((e, i) => <AnimatedEmoji key={e + i} emoji={e} size={bigEmoji.length === 1 ? 112 : 72} />)}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          {chips}
          {meta(true)}
        </View>
      </View>
    );
  } else {
    const mediaOnly = m.media.length > 0 && !m.content && !isVoice;
    body = (
      <View style={{
        borderRadius: 16, backgroundColor: bg, opacity: m.pending ? 0.8 : 1,
        ...(last ? (mine ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 }) : null),
        ...(mediaOnly ? { padding: 2 } : { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 6 }),
      }}>
        {last && <Tail mine={mine} color={bg} />}

        {p.showName && m.sender && <Text style={{ fontSize: 13, fontWeight: '700', color: nameColor(m.sender.id), marginBottom: 2, ...(mediaOnly ? { margin: 6 } : null) }}>{m.sender.displayName}</Text>}
        {p.showName && !mine && !m.sender && m.anonymous && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}><VenetianMask size={14} color={c.anon} /><Text style={{ fontSize: 13, fontWeight: '700', color: c.anon }}>Anonymous</Text></View>
        )}
        {mine && m.anonymous && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}><VenetianMask size={12} color="rgba(255,255,255,0.8)" /><Text style={{ fontSize: 11, fontWeight: '500', color: 'rgba(255,255,255,0.8)' }}>Sent anonymously</Text></View>
        )}

        {m.forwardedFrom && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 }}>
            <Forward size={14} color={mine ? 'rgba(255,255,255,0.85)' : c.primary} />
            <Text style={{ fontSize: 13, color: mine ? 'rgba(255,255,255,0.85)' : c.primary }}>Forwarded from <Text style={{ fontWeight: '700' }}>{m.forwardedFrom.name}</Text></Text>
          </View>
        )}

        {m.replyTo && (
          <Pressable onPress={() => p.onJumpTo?.(m.replyTo!.id)} style={{ marginBottom: 4, borderLeftWidth: 3, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, borderColor: mine ? 'rgba(255,255,255,0.8)' : c.primary, backgroundColor: mine ? 'rgba(255,255,255,0.15)' : c.primary + '1a' }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: mine ? '#fff' : c.primary }}>{m.replyTo.senderId === myId ? 'You' : m.replyTo.senderName ?? 'Message'}</Text>
            <Text numberOfLines={1} style={{ fontSize: 13, color: mine ? 'rgba(255,255,255,0.85)' : c.mutedFg }}>
              {m.replyTo.unsent ? 'Deleted message' : m.replyTo.content || (m.replyTo.hasMedia ? '📷 Photo' : m.replyTo.kind === 'heart' ? '❤️' : '')}
            </Text>
          </Pressable>
        )}

        {m.storyRef && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <View style={{ width: 44, height: 64, borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.3)' }}>
              {m.storyRef.kind === 'text' ? (
                <LinearGradient colors={bgColors(m.storyRef.background)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 2 }}>
                  <Text style={{ color: '#fff', fontSize: 6, fontWeight: '700', textAlign: 'center' }}>{m.storyRef.text?.slice(0, 40)}</Text>
                </LinearGradient>
              ) : m.storyRef.mediaUrl ? <Image source={{ uri: m.storyRef.mediaUrl }} style={{ flex: 1 }} contentFit="cover" /> : null}
            </View>
            <Text style={{ fontSize: 12, color: sub, flexShrink: 1 }}>
              {mine ? (m.storyRef.action === 'reaction' ? 'You reacted to their story' : 'You replied to their story') : m.storyRef.action === 'reaction' ? 'Reacted to your story' : 'Replied to your story'}
            </Text>
          </View>
        )}

        {isCall && m.call && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 200, paddingVertical: 2 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? 'rgba(255,255,255,0.2)' : m.call.status === 'ended' ? c.primary + '1a' : c.destructive + '1a' }}>
              {(() => {
                const col = mine ? '#fff' : m.call.status === 'ended' ? c.primary : c.destructive;
                if (m.call.status !== 'ended') return <PhoneMissed size={20} color={col} />;
                if (m.call.kind === 'video') return <Video size={20} color={col} />;
                return mine ? <PhoneOutgoing size={20} color={col} /> : <PhoneIncoming size={20} color={col} />;
              })()}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: fg }}>
                {m.call.status === 'ended'
                  ? m.call.group ? `Group ${m.call.kind === 'video' ? 'video call' : 'call'}${m.call.participants ? ` · ${m.call.participants} joined` : ''}` : `${mine ? 'Outgoing' : 'Incoming'} ${m.call.kind === 'video' ? 'video call' : 'call'}`
                  : mine
                    ? m.call.status === 'declined' ? 'Call declined' : m.call.status === 'busy' ? 'Busy' : 'No answer'
                    : m.call.group ? `Group ${m.call.kind === 'video' ? 'video call' : 'call'} · nobody joined` : `Missed ${m.call.kind === 'video' ? 'video call' : 'call'}`}
              </Text>
              <Text style={{ fontSize: 12, color: sub }}>{time}{m.call.status === 'ended' && m.call.duration ? ` · ${formatDuration(m.call.duration)}` : ''}</Text>
            </View>
            {p.onCallBack && (
              <Pressable onPress={() => p.onCallBack!(m.call!.kind)} hitSlop={6} style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Call back">
                {m.call.kind === 'video' ? <Video size={20} color={mine ? '#fff' : c.primary} /> : <Phone size={20} color={mine ? '#fff' : c.primary} />}
              </Pressable>
            )}
          </View>
        )}

        {isVoice && (
          <View>
            <VoicePlayer url={m.media[0].url} duration={m.media[0].duration} seed={m.id} mine={mine} />
            <View style={{ alignSelf: 'flex-end', marginTop: -14 }}>{meta()}</View>
          </View>
        )}

        {m.media.length > 0 && !isVoice && (
          <View style={{ borderRadius: 13, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', gap: 2, width: 244 }}>
            {m.media.map((md, i) =>
              md.type === 'video' ? (
                <FeedVideo key={md.url} uri={md.url} sd={md.sd} poster={md.poster} style={{ width: m.media.length > 1 ? 121 : 244, height: m.media.length > 1 ? 121 : 300 }} />
              ) : (
                <Pressable key={md.url + i} onPress={() => p.onOpenMedia(images, images.indexOf(md))} onLongPress={p.onMenu} delayLongPress={350}>
                  <Image source={{ uri: md.md ?? md.url }} style={{ width: m.media.length > 1 ? 121 : 244, height: m.media.length > 1 ? 121 : 280 }} contentFit="cover" />
                </Pressable>
              ),
            )}
            {!m.content && <View style={{ position: 'absolute', right: 6, bottom: 6 }}>{meta(true)}</View>}
          </View>
        )}

        {!!m.content && !isCall && m.kind !== 'heart' && (
          <View style={m.media.length > 0 ? { paddingHorizontal: 8, paddingTop: 6, paddingBottom: 2 } : undefined}>
            <BubbleText text={m.content} color={fg} size={textSize} meta={meta()} />
          </View>
        )}

        {chips}
      </View>
    );
  }

  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 4, justifyContent: mine ? 'flex-end' : 'flex-start', marginBottom: last ? 8 : 3 }}>
      {!mine && !p.showAvatar && <View style={{ width: 32 }} />}
      {!mine && p.showAvatar && m.sender && <Avatar uri={m.sender.avatarUrl} name={m.sender.displayName} size={32} />}
      {!mine && p.showAvatar && !m.sender && m.anonymous && <AnonAvatar size={32} />}
      {m.failed && mine && (
        <Pressable onPress={p.onRetry} hitSlop={8} accessibilityLabel="Retry sending" style={{ marginBottom: 4 }}><AlertCircle size={20} color={c.destructive} /></Pressable>
      )}
      <Pressable
        onPress={onPress}
        onLongPress={gone || m.pending ? undefined : p.onMenu}
        delayLongPress={350}
        style={{ maxWidth: '78%', minWidth: 0, opacity: p.highlight ? 0.55 : 1 }}
      >
        {body}
        {burstEmoji && (
          <Animated.View pointerEvents="none" style={{
            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center',
            opacity: burst.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
            transform: [{ scale: burst.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1.5] }) }, { translateY: burst.interpolate({ inputRange: [0, 1], outputRange: [0, -24] }) }],
          }}>
            <AnimatedEmoji emoji={burstEmoji} size={56} />
          </Animated.View>
        )}
      </Pressable>
    </View>
  );
}

export const MessageBubble = memo(BubbleInner);

/** Measured text layouts, so recycled rows don't re-measure (key: text · size · available width). */
const fits = new Map<string, { width: number; textWidth: number; inline: boolean } | 'natural'>();
const GAP = 6;

/**
 * Message text + time/ticks, sized to the text like Telegram: the time sits at the end of the last line when it
 * fits there, otherwise on its own line below — and the bubble is only as wide as the longest line, never
 * stretched to the full width with empty space on the right.
 *
 * First pass is a wrapping row (text, then the time). Once the native text layout reports its line widths we know
 * the real widths and pin them (cached per text). Web has no line metrics and keeps the wrapping-row layout.
 */
function BubbleText({ text, color, size, meta }: { text: string; color: string; size: keyof typeof TEXT_SIZES; meta: React.ReactNode }) {
  const [box, setBox] = useState(0);
  const [metaW, setMetaW] = useState(0);
  const [lines, setLines] = useState<{ w: number; last: number; n: number; for: string } | null>(null);
  const key = `${size}|${box}|${text}`;
  const fixed = box ? fits.get(key) : undefined;
  const ts = TEXT_SIZES[size];

  if (box && metaW && lines?.for === `${size}|${text}` && fixed === undefined) {
    const single = lines.n === 1;
    if (single && lines.w + GAP + metaW <= box + 1.5) fits.set(key, 'natural'); // already right: one line + time
    else {
      // The row wrapped, so it is at its maximum width (= box): pick inline vs. own line and shrink to the text
      const inline = lines.last + GAP + metaW <= box + 1.5;
      const textWidth = Math.min(box, Math.ceil(lines.w) + 1);
      fits.set(key, { inline, textWidth, width: Math.min(box, Math.max(textWidth, inline ? Math.ceil(lines.last + GAP + metaW) : metaW)) });
    }
  }
  const f = box ? fits.get(key) : undefined;

  const onTextLayout = (e: TextLayoutEvent) => {
    const ls = e.nativeEvent.lines;
    if (!ls.length || (f && f !== 'natural')) return;
    setLines({ w: Math.max(...ls.map((l) => l.width)), last: ls[ls.length - 1].width, n: ls.length, for: `${size}|${text}` });
  };
  const onBox = (e: LayoutChangeEvent) => { if (!f || f === 'natural') setBox(e.nativeEvent.layout.width); };
  const onMeta = (e: LayoutChangeEvent) => setMetaW(Math.ceil(e.nativeEvent.layout.width));

  const body = (
    <Text onTextLayout={Platform.OS === 'web' ? undefined : onTextLayout} style={[{ ...ts, color }, f && f !== 'natural' ? { width: f.textWidth } : { flexShrink: 1 }]}>
      <Linkified text={text} color={color} />
    </Text>
  );
  if (f && f !== 'natural') {
    return (
      <View style={{ width: f.width }}>
        {body}
        <View onLayout={onMeta} style={f.inline ? { position: 'absolute', right: 0, bottom: 0 } : { alignSelf: 'flex-end', marginTop: 1 }}>{meta}</View>
      </View>
    );
  }
  return (
    <View onLayout={onBox} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: GAP }}>
      {body}
      <View onLayout={onMeta} style={{ marginLeft: 'auto', paddingTop: 2 }}>{meta}</View>
    </View>
  );
}

const SITE = /^https?:\/\/(?:www\.)?dualsphere(?:-[a-z0-9]+)?\.onrender\.com/i;

/** http(s) links become tappable; DualSphere post/profile/community links open inside the app. */
function Linkified({ text, color }: { text: string; color: string }) {
  const router = useRouter();
  const parts = text.split(/(https?:\/\/[^\s<]+)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const path = SITE.test(part) ? part.replace(SITE, '') : null;
        const inApp = path && /^\/(post|profile|c)\//.test(path);
        return (
          <Text
            key={i}
            onPress={() => (inApp ? router.push(path as never) : void Linking.openURL(part))}
            style={{ color, textDecorationLine: 'underline' }}
          >
            {inApp ? `dualsphere${path!.length > 34 ? `${path!.slice(0, 33)}…` : path}` : part}
          </Text>
        );
      })}
    </>
  );
}
