import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronUp, Eye, Plus, Send, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Dimensions, Easing, KeyboardAvoidingView, Modal, PanResponder, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage, get, post } from '@/lib/api';
import { markViewersChecked, useViewersCheckedAt, viewersCheckedAt } from '@/lib/story-viewers-seen';
import { useTheme } from '@/lib/theme';
import type { StoryGroup } from '@/lib/types';
import { uploadAsset } from '@/lib/upload';
import { timeAgo } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';
import { AnimatedEmoji } from './animated-emoji';
import { Avatar, Spinner } from './ui';
import { FeedVideo } from './video';
import { useKeyboardVisible } from '@/hooks/use-keyboard';

/** CSS backgrounds from the web ("linear-gradient(135deg,#a,#b)" or "#hex") → gradient colors. */
export function bgColors(bg: string | null | undefined): [string, string, ...string[]] {
  const found = bg?.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g) ?? [];
  if (found.length >= 2) return found as [string, string, ...string[]];
  if (found.length === 1) return [found[0], found[0]];
  return ['#5b52f0', '#0b9a72'];
}

const W = Dimensions.get('window').width;
const CARD_W = 108;

export function StoriesBar() {
  const { c } = useTheme();
  const { user } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [viewing, setViewing] = useState<number | null>(null);
  const { data: groups = [] } = useQuery({
    queryKey: ['stories'],
    queryFn: async () => (await get<{ groups: StoryGroup[] }>('/stories/feed')).groups,
    enabled: !!user,
    refetchInterval: 120_000,
  });
  const add = useMutation({
    mutationFn: async () => {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.9, videoMaxDuration: 60 });
      if (r.canceled) return false;
      const m = await uploadAsset(r.assets[0], 'story');
      await post('/stories', { mediaId: m.id, audience: 'friends' });
      return true;
    },
    onSuccess: (ok) => { if (ok) { toast('Story shared', 'success'); void qc.invalidateQueries({ queryKey: ['stories'] }); } },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (!user) return null;
  const ordered = [...groups].sort((a, b) => Number(b.isMe) - Number(a.isMe));

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }}>
        <Pressable onPress={() => add.mutate()} style={{ width: CARD_W, height: 180, borderRadius: 14, overflow: 'hidden', backgroundColor: c.card, borderWidth: 1, borderColor: c.border }}>
          {user.avatarUrl ? <Image source={{ uri: user.avatarUrl }} style={{ width: '100%', height: 124 }} contentFit="cover" /> : (
            <LinearGradient colors={[c.identity + '55', c.anon + '33']} style={{ height: 124, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 34, fontWeight: '800', color: c.identity }}>{user.displayName[0]}</Text>
            </LinearGradient>
          )}
          <View style={{ position: 'absolute', top: 108, alignSelf: 'center', width: 32, height: 32, borderRadius: 16, backgroundColor: c.primary, borderWidth: 3, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
            {add.isPending ? <Spinner /> : <Plus size={18} color="#fff" strokeWidth={3} />}
          </View>
          <Text style={{ color: c.foreground, fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 22 }}>Create story</Text>
        </Pressable>
        {ordered.map((g, i) => {
          const latest = g.stories[g.stories.length - 1];
          return (
            <Pressable key={g.author.id} onPress={() => setViewing(i)} style={{ width: CARD_W, height: 180, borderRadius: 14, overflow: 'hidden', backgroundColor: '#111' }}>
              {latest.kind === 'text' ? (
                <LinearGradient colors={bgColors(latest.background)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
                  <Text numberOfLines={5} style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>{latest.text}</Text>
                </LinearGradient>
              ) : (
                <Image source={{ uri: (latest.kind === 'video' && latest.posterUrl) || (latest.mediaUrl ?? undefined) }} style={{ flex: 1 }} contentFit="cover" />
              )}
              <LinearGradient colors={['rgba(0,0,0,0.35)', 'transparent', 'rgba(0,0,0,0.6)']} style={{ position: 'absolute', inset: 0 }} />
              <View style={{ position: 'absolute', top: 8, left: 8, borderRadius: 20, borderWidth: 3, borderColor: g.hasUnseen ? c.primary : 'rgba(255,255,255,0.5)' }}>
                <Avatar uri={g.author.avatarUrl} name={g.author.displayName} size={32} />
              </View>
              <Text numberOfLines={2} style={{ position: 'absolute', bottom: 8, left: 8, right: 8, color: '#fff', fontWeight: '700', fontSize: 12 }}>{g.isMe ? 'Your story' : g.author.displayName}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {viewing !== null && <StoryViewer groups={ordered} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

const DURATION = 5000;
/** Same quick reactions as the website (only the author sees them, in the viewers list). */
const STORY_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏'];

export function StoryViewer({ groups, start, onClose }: { groups: StoryGroup[]; start: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const kb = useKeyboardVisible();
  const qc = useQueryClient();
  const toast = useToast();
  const [gi, setGi] = useState(start);
  const [si, setSi] = useState(() => Math.max(0, groups[start].stories.findIndex((s) => !s.seen)));
  const [reply, setReply] = useState('');
  const [paused, setPaused] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const halted = paused || viewersOpen; // the story waits while the viewers list is open
  const [progress] = useState(() => new Animated.Value(0));
  const g = groups[gi];
  const story = g?.stories[si];

  const next = () => {
    if (!g) return onClose();
    if (si < g.stories.length - 1) setSi(si + 1);
    else if (gi < groups.length - 1) { setGi(gi + 1); setSi(0); }
    else onClose();
  };
  const prev = () => {
    if (si > 0) setSi(si - 1);
    else if (gi > 0) { setGi(gi - 1); setSi(0); }
  };

  useEffect(() => {
    if (!story) return;
    if (!g.isMe && !story.seen) post(`/stories/${story.id}/view`).then(() => qc.invalidateQueries({ queryKey: ['stories'] })).catch(() => {});
  }, [story, g, qc]);

  useEffect(() => {
    if (!story || halted) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, { toValue: 1, duration: story.kind === 'video' ? 15000 : DURATION, easing: Easing.linear, useNativeDriver: false });
    anim.start(({ finished }) => finished && next());
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id, halted]);

  // Your own story: who has seen it (and their reactions) — same as the website
  const viewers = useQuery({
    queryKey: ['stories', 'viewers', story?.id],
    queryFn: async () => (await get<{ viewers: StoryViewerRow[] }>(`/stories/${story!.id}/viewers`)).viewers,
    enabled: !!story && !!g?.isMe,
    refetchInterval: viewersOpen ? 15_000 : false,
  });
  const viewCount = Math.max(story?.viewCount ?? 0, viewers.data?.length ?? 0);
  // Viewers you haven't seen in the list yet → a dot on the "N viewers" button
  const checkedAt = useViewersCheckedAt(g?.isMe ? story?.id : undefined);
  const hasNewViewers = !!viewers.data?.some((v) => Date.parse(v.viewedAt) > checkedAt);

  // Someone else's story: quick emoji reactions above the message box (tap → it floats up). Stays on the story,
  // only the author sees it in their viewers list — nothing goes to messages.
  const [myReactions, setMyReactions] = useState<Record<string, string>>({});
  const [bursts, setBursts] = useState<{ key: number; emoji: string; x: number }[]>([]);
  const [rowW, setRowW] = useState(0);
  const react = useMutation({
    mutationFn: ({ id, emoji }: { id: string; emoji: string }) => post(`/stories/${id}/react`, { emoji }),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const sendReaction = (emoji: string, index: number) => {
    if (!story) return;
    const slot = rowW / STORY_REACTIONS.length;
    setBursts((cur) => [...cur, { key: (cur.at(-1)?.key ?? 0) + 1, emoji, x: slot * index + slot / 2 }]);
    setMyReactions((m) => ({ ...m, [story.id]: emoji }));
    react.mutate({ id: story.id, emoji });
  };
  const myReaction = story ? (myReactions[story.id] ?? story.myReaction ?? null) : null;

  const sendReply = useMutation({
    mutationFn: () => post(`/stories/${story!.id}/reply`, { content: reply }),
    onSuccess: () => { setReply(''); toast('Reply sent', 'success'); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (!story) return null;

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ flex: 1 }}>
          {story.kind === 'text' ? (
            <LinearGradient colors={bgColors(story.background)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
              <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800', textAlign: 'center' }}>{story.text}</Text>
            </LinearGradient>
          ) : story.kind === 'video' ? (
            <FeedVideo key={story.id} uri={story.mediaUrl!} sd={story.sdUrl} poster={story.posterUrl} autoPlay controls={false} style={{ flex: 1 }} />
          ) : (
            <Image source={{ uri: story.mediaUrl ?? undefined }} style={{ flex: 1 }} contentFit="contain" />
          )}
          <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' }}>
            <Pressable style={{ flex: 1 }} onPress={prev} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} />
            <Pressable style={{ flex: 2 }} onPress={next} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} />
          </View>
          <View style={{ position: 'absolute', top: insets.top + 8, left: 10, right: 10 }}>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {g.stories.map((s, i) => (
                <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
                  <Animated.View style={{ height: 3, backgroundColor: '#fff', width: i < si ? '100%' : i > si ? '0%' : progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <Avatar uri={g.author.avatarUrl} name={g.author.displayName} size={36} />
              <Text style={{ color: '#fff', fontWeight: '700' }}>{g.isMe ? 'Your story' : g.author.displayName}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>{timeAgo(story.createdAt)}</Text>
              <View style={{ flex: 1 }} />
              <Pressable onPress={onClose} hitSlop={12}><X size={28} color="#fff" /></Pressable>
            </View>
          </View>
        </View>
        {g.isMe && (
          <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12) }}>
            <Pressable onPress={() => setViewersOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${viewCount} viewers`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', paddingVertical: 4 }}>
              {!!viewers.data?.length && (
                <View style={{ flexDirection: 'row' }}>
                  {/* newest viewer first, in front */}
                  {viewers.data.slice(0, 3).map((v, i) => (
                    <View key={v.id} style={{ marginLeft: i ? -9 : 0, zIndex: 3 - i, borderRadius: 16, borderWidth: 2, borderColor: '#000' }}>
                      <Avatar uri={v.avatarUrl} name={v.displayName} size={28} />
                    </View>
                  ))}
                </View>
              )}
              <Eye size={18} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>{viewCount} viewer{viewCount === 1 ? '' : 's'}</Text>
              <ChevronUp size={18} color="rgba(255,255,255,0.7)" />
              {hasNewViewers && <View accessibilityLabel="New viewers" style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: NEW_DOT }} />}
            </Pressable>
          </View>
        )}
        {!g.isMe && (
          <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
            <View onLayout={(e) => setRowW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
              {STORY_REACTIONS.map((e, i) => (
                <Pressable
                  key={e}
                  onPress={() => sendReaction(e, i)}
                  accessibilityLabel={`React ${e}`}
                  style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: myReaction === e ? 'rgba(255,255,255,0.18)' : undefined, transform: [{ scale: pressed ? 0.82 : 1 }] })}
                >
                  <AnimatedEmoji emoji={e} size={34} still />
                </Pressable>
              ))}
              {bursts.map((b) => (
                <ReactionBurst key={b.key} emoji={b.emoji} x={b.x} onDone={() => setBursts((cur) => cur.filter((k) => k.key !== b.key))} />
              ))}
            </View>
          </View>
        )}
        {!g.isMe && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, paddingBottom: kb ? 12 : Math.max(insets.bottom, 12) }}>
            <TextInput
              value={reply}
              onChangeText={setReply}
              onFocus={() => setPaused(true)}
              onBlur={() => setPaused(false)}
              placeholder={`Reply to ${g.author.displayName}…`}
              placeholderTextColor="rgba(255,255,255,0.6)"
              style={{ flex: 1, height: 44, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', paddingHorizontal: 16, color: '#fff' }}
            />
            <Pressable onPress={() => reply.trim() && sendReply.mutate()} hitSlop={8} style={{ width: 40, alignItems: 'center' }}>
              <Send size={24} color="#fff" />
            </Pressable>
          </View>
        )}
        {g.isMe && viewersOpen && (
          <ViewersPanel storyId={story.id} viewers={viewers.data} loading={viewers.isLoading} count={viewCount} onClose={() => setViewersOpen(false)} onOpenProfile={onClose} />
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A tapped reaction floats up from its button, grows a little and fades away. */
function ReactionBurst({ emoji, x, onDone }: { emoji: string; x: number; onDone: () => void }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => onDone());
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', top: 7, left: x - 17,
        opacity: t.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
        transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -110] }) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
      }}
    >
      <AnimatedEmoji emoji={emoji} size={34} />
    </Animated.View>
  );
}

/** Dot for viewers you haven't seen in the list yet */
const NEW_DOT = '#4f8cff';

type StoryViewerRow = { id: string; username: string; displayName: string; avatarUrl: string | null; reaction: string | null; viewedAt: string };

/** "Story details": slides up over the story, drag the top down (or tap outside / ✕) to close — like the website. */
function ViewersPanel({ storyId, viewers, loading, count, onClose, onOpenProfile }: {
  storyId: string; viewers?: StoryViewerRow[]; loading: boolean; count: number; onClose: () => void; onOpenProfile: () => void;
}) {
  // Who's new: viewed after the newest view you'd already seen here. The dots stay while the list is open;
  // next time these people count as seen.
  const [seenUpTo] = useState(() => viewersCheckedAt(storyId));
  useEffect(() => {
    if (!viewers?.length) return;
    markViewersChecked(storyId, Math.max(...viewers.map((v) => Date.parse(v.viewedAt))));
  }, [storyId, viewers]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const H = Dimensions.get('window').height;
  const [y] = useState(() => new Animated.Value(H));
  const [fade] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.parallel([
      Animated.spring(y, { toValue: 0, stiffness: 420, damping: 40, mass: 1, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
  }, [y, fade]);
  const [close] = useState(() => () => {
    Animated.parallel([
      Animated.timing(y, { toValue: H, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => onClose());
  });
  // Drag the handle / header down to close
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
      onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 80 || g.vy > 0.8) close();
        else Animated.spring(y, { toValue: 0, stiffness: 420, damping: 40, mass: 1, useNativeDriver: true }).start();
      },
    }),
  );
  const open = (username: string) => {
    onOpenProfile();
    router.push(`/profile/${username}`);
  };

  return (
    <View style={{ position: 'absolute', inset: 0, justifyContent: 'flex-end' }}>
      <Animated.View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', opacity: fade }}>
        <Pressable style={{ flex: 1 }} onPress={close} accessibilityLabel="Close viewers" />
      </Animated.View>
      <Animated.View accessibilityLabel="Story viewers" style={{ maxHeight: '62%', minHeight: 220, backgroundColor: '#242526', borderTopLeftRadius: 18, borderTopRightRadius: 18, transform: [{ translateY: y }] }}>
        <View {...pan.panHandlers}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginTop: 8 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderColor: 'rgba(255,255,255,0.1)' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>Story details</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <Eye size={15} color="rgba(255,255,255,0.6)" />
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14 }}>{count} viewer{count === 1 ? '' : 's'}</Text>
              </View>
            </View>
            <Pressable onPress={close} hitSlop={8} accessibilityLabel="Close viewers" style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
              <X size={20} color="#fff" />
            </Pressable>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ padding: 8, paddingBottom: Math.max(insets.bottom, 12) }}>
          {loading && <Spinner style={{ margin: 24 }} />}
          {!loading && !viewers?.length && (
            <View style={{ alignItems: 'center', paddingVertical: 32, paddingHorizontal: 16 }}>
              <Eye size={32} color="rgba(255,255,255,0.4)" />
              <Text style={{ color: '#fff', fontWeight: '700', marginTop: 8 }}>No viewers yet</Text>
              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, textAlign: 'center', marginTop: 2 }}>{"When people view your story, you'll see them here."}</Text>
            </View>
          )}
          {viewers?.map((v) => (
            <Pressable key={v.id} onPress={() => open(v.username)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: 10, backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : undefined })}>
              <View>
                <Avatar uri={v.avatarUrl} name={v.displayName} size={44} />
                {!!v.reaction && (
                  <View style={{ position: 'absolute', right: -6, bottom: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: '#242526', alignItems: 'center', justifyContent: 'center' }}>
                    <AnimatedEmoji emoji={v.reaction} size={18} />
                  </View>
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '600' }}>{v.displayName}</Text>
                  {Date.parse(v.viewedAt) > seenUpTo && <View accessibilityLabel="New" style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: NEW_DOT }} />}
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{timeAgo(v.viewedAt) === 'now' ? 'Just now' : `${timeAgo(v.viewedAt)} ago`}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

export const STORY_W = W;
