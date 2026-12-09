import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Plus, Send, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Dimensions, Easing, KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { StoryGroup } from '@/lib/types';
import { uploadAsset } from '@/lib/upload';
import { timeAgo } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';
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
                <Image source={{ uri: latest.mediaUrl ?? undefined }} style={{ flex: 1 }} contentFit="cover" />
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

export function StoryViewer({ groups, start, onClose }: { groups: StoryGroup[]; start: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const kb = useKeyboardVisible();
  const qc = useQueryClient();
  const toast = useToast();
  const [gi, setGi] = useState(start);
  const [si, setSi] = useState(() => Math.max(0, groups[start].stories.findIndex((s) => !s.seen)));
  const [reply, setReply] = useState('');
  const [paused, setPaused] = useState(false);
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
    if (!story || paused) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, { toValue: 1, duration: story.kind === 'video' ? 15000 : DURATION, easing: Easing.linear, useNativeDriver: false });
    anim.start(({ finished }) => finished && next());
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id, paused]);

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
            <FeedVideo key={story.id} uri={story.mediaUrl!} autoPlay controls={false} style={{ flex: 1 }} />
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
              {g.isMe && story.viewCount !== undefined && <Text style={{ color: '#fff', fontSize: 12 }}>{story.viewCount} views</Text>}
              <Pressable onPress={onClose} hitSlop={12}><X size={28} color="#fff" /></Pressable>
            </View>
          </View>
        </View>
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
      </KeyboardAvoidingView>
    </Modal>
  );
}

export const STORY_W = W;
