import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { StoryViewer } from '@/components/stories';
import { Avatar } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { dmKeys } from '@/lib/dm';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { Conversation, FriendCard, StoryGroup } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

const AV = 54;
const RING = 3;

/**
 * Messenger-style row of friends between the search box and the folder tabs (same as FrontDS).
 * Circle → their story (when they have one, ringed) or their chat; name → their chat.
 * Order: unseen stories, seen stories, online, recently chatted, everyone else.
 */
export function FriendsStrip({ filter }: { filter: string }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  // Snapshot of the story list when opened: the strip re-sorts as stories become "seen"
  const [viewing, setViewing] = useState<{ groups: StoryGroup[]; start: number } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const { data: friends = [] } = useQuery({
    queryKey: ['friends', 'strip'],
    queryFn: async () => (await get<{ friends: FriendCard[] }>('/friends')).friends,
    enabled: !!user,
    staleTime: 60_000,
  });
  const { data: groups = [] } = useQuery({
    queryKey: ['stories'],
    queryFn: async () => (await get<{ groups: StoryGroup[] }>('/stories/feed')).groups,
    enabled: !!user,
    refetchInterval: 120_000,
  });
  // Same cache entry as the "All chats" list when the search box is empty
  const { data: convs = [] } = useQuery({
    queryKey: [...dmKeys.list('primary'), ''],
    queryFn: async () => (await get<{ conversations: Conversation[] }>('/conversations?folder=primary')).conversations,
    enabled: !!user,
  });

  useEffect(() => {
    const s = getSocket();
    const onStory = () => void qc.invalidateQueries({ queryKey: ['stories'] });
    s.on('story:update', onStory);
    return () => void s.off('story:update', onStory);
  }, [qc]);

  const { list, storyGroups, dmOf } = useMemo(() => {
    const storyOf = new Map(groups.filter((g) => !g.isMe).map((g) => [g.author.id, g]));
    const dmOf = new Map<string, { id: string; online: boolean; rank: number }>();
    convs.forEach((cv, i) => {
      if (cv.isGroup) return;
      const other = cv.participants.find((p) => p.id !== user?.id);
      if (other) dmOf.set(other.id, { id: cv.id, online: !!other.online, rank: i });
    });
    const score = (f: FriendCard) => {
      const g = storyOf.get(f.id);
      const dm = dmOf.get(f.id);
      return [g ? (g.hasUnseen ? 0 : 1) : 2, dm?.online ? 0 : 1, dm ? dm.rank : 1e6] as const;
    };
    const term = filter.trim().toLowerCase();
    const list = friends
      .filter((f) => !term || f.displayName.toLowerCase().includes(term) || f.username.toLowerCase().includes(term))
      .map((f, i) => ({ f, s: score(f), i }))
      .sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1] || a.s[2] - b.s[2] || a.i - b.i)
      .map(({ f }) => ({ f, story: storyOf.get(f.id), online: !!dmOf.get(f.id)?.online }));
    return { list, storyGroups: list.flatMap((x) => (x.story ? [x.story] : [])), dmOf };
  }, [friends, groups, convs, filter, user?.id]);

  const openChat = async (f: FriendCard) => {
    const known = dmOf.get(f.id);
    if (known) return router.push(`/messages/${known.id}`);
    setOpening(f.id);
    try {
      const r = await post<{ conversation: Conversation }>('/conversations', { userIds: [f.id] });
      void qc.invalidateQueries({ queryKey: ['dm'] });
      router.push(`/messages/${r.conversation.id}`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setOpening(null);
    }
  };

  if (!user || list.length === 0) return null;

  return (
    <>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 4, paddingHorizontal: 8, paddingBottom: 8 }}>
        {list.map(({ f, story, online }) => {
          const size = AV + RING * 2;
          return (
            <View key={f.id} style={{ width: 70, alignItems: 'center', gap: 4, paddingVertical: 2, opacity: opening === f.id ? 0.6 : 1 }}>
              <Pressable
                onPress={() => (story ? setViewing({ groups: storyGroups, start: storyGroups.indexOf(story) }) : void openChat(f))}
                accessibilityLabel={story ? `View ${f.displayName}'s story` : `Message ${f.displayName}`}
                style={({ pressed }) => ({ width: size, height: size, transform: [{ scale: pressed ? 0.94 : 1 }] })}
              >
                {story ? (
                  story.hasUnseen ? (
                    <LinearGradient colors={[c.primary, '#d946ef', c.anon]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ position: 'absolute', inset: 0, borderRadius: size / 2 }} />
                  ) : (
                    <View style={{ position: 'absolute', inset: 0, borderRadius: size / 2, backgroundColor: c.mutedFg + '59' }} />
                  )
                ) : null}
                <View style={{ position: 'absolute', top: RING, left: RING, borderRadius: AV / 2, borderWidth: story ? 2.5 : 0, borderColor: c.card, backgroundColor: c.card, overflow: 'hidden' }}>
                  <Avatar uri={f.avatarUrl} name={f.displayName} size={story ? AV - 5 : AV} />
                </View>
                {online && <View style={{ position: 'absolute', right: 3, bottom: 3, width: 15, height: 15, borderRadius: 8, backgroundColor: '#22c55e', borderWidth: 2.5, borderColor: c.card }} />}
              </Pressable>
              <Pressable onPress={() => void openChat(f)} hitSlop={{ top: 4, bottom: 6, left: 2, right: 2 }} accessibilityLabel={`Message ${f.displayName}`}>
                <Text numberOfLines={1} style={{ maxWidth: 68, color: c.mutedFg, fontSize: 12, textAlign: 'center' }}>{f.displayName.split(' ')[0]}</Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
      {viewing && <StoryViewer key={viewing.start} groups={viewing.groups} start={viewing.start} onClose={() => setViewing(null)} />}
    </>
  );
}
