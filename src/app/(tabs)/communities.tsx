import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Lock, Search, UsersRound } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { Segments } from '@/components/segments';
import { GlassScreen, useNavSpace } from '@/components/glass';
import { TopBar } from '@/components/top-bar';
import { Empty, Spinner } from '@/components/ui';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { CommunityListItem } from '@/lib/types';
import { compact } from '@/lib/utils';

export default function Communities() {
  const { c } = useTheme();
  const navSpace = useNavSpace();
  const [tab, setTab] = useState<'discover' | 'mine'>('discover');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const mine = useQuery({ queryKey: ['communities', 'mine'], queryFn: async () => (await get<{ communities: CommunityListItem[] }>('/communities/mine')).communities, enabled: tab === 'mine' });
  const all = useInfiniteQuery({
    queryKey: ['communities', 'list', term],
    queryFn: ({ pageParam }) => get<{ communities: CommunityListItem[]; hasMore: boolean }>(`/communities?page=${pageParam}&limit=24${term ? `&q=${encodeURIComponent(term)}` : ''}`),
    initialPageParam: 1,
    getNextPageParam: (l, pages) => (l.hasMore ? pages.length + 1 : undefined),
    enabled: tab === 'discover',
  });
  const data = tab === 'mine' ? (mine.data ?? []) : (all.data?.pages.flatMap((p) => p.communities) ?? []);
  const loading = tab === 'mine' ? mine.isLoading : all.isLoading;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar />
      <GlassScreen>
      <FlatList
        data={data}
        keyExtractor={(x) => x.id}
        onEndReached={() => tab === 'discover' && all.hasNextPage && !all.isFetchingNextPage && void all.fetchNextPage()}
        refreshControl={<RefreshControl refreshing={tab === 'mine' ? mine.isRefetching : all.isRefetching} onRefresh={() => void (tab === 'mine' ? mine.refetch() : all.refetch())} tintColor={c.primary} />}
        ListHeaderComponent={
          <View>
            <Text style={{ color: c.foreground, fontSize: 24, fontWeight: '800', paddingHorizontal: 14, paddingTop: 12 }}>Communities</Text>
            <Segments value={tab} onChange={setTab} options={[{ v: 'discover', label: 'Discover' }, { v: 'mine', label: 'Your communities' }]} />
            {tab === 'discover' && (
              <View style={{ marginHorizontal: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 999, paddingHorizontal: 14 }}>
                <Search size={18} color={c.mutedFg} />
                <TextInput value={q} onChangeText={setQ} placeholder="Search communities" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 42, marginLeft: 8, color: c.foreground }} />
              </View>
            )}
          </View>
        }
        ListEmptyComponent={loading ? <Spinner style={{ marginTop: 30 }} /> : <Empty icon={<UsersRound size={32} color={c.mutedFg} />} title={tab === 'mine' ? "You haven't joined any communities" : 'No communities found'} />}
        renderItem={({ item }) => <CommunityRow item={item} />}
        contentContainerStyle={{ paddingBottom: Math.max(20, navSpace) }}
      />
      </GlassScreen>
    </View>
  );
}

function CommunityRow({ item }: { item: CommunityListItem }) {
  const { c } = useTheme();
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push(`/c/${item.slug}`)} style={{ marginHorizontal: 12, marginBottom: 10, backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
      {item.bannerUrl ? <Image source={{ uri: item.bannerUrl }} style={{ height: 80 }} contentFit="cover" /> : <View style={{ height: 50, backgroundColor: c.primary + '22' }} />}
      <View style={{ flexDirection: 'row', gap: 12, padding: 12, alignItems: 'center' }}>
        {item.iconUrl ? <Image source={{ uri: item.iconUrl }} style={{ width: 48, height: 48, borderRadius: 12 }} /> : (
          <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 20 }}>{item.name[0]}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '700', fontSize: 16, flexShrink: 1 }}>{item.name}</Text>
            {item.visibility !== 'public' && <Lock size={13} color={c.mutedFg} />}
          </View>
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>{compact(item.memberCount)} members · {compact(item.postCount)} posts{item.role ? ` · ${item.role}` : ''}</Text>
          {!!item.description && <Text numberOfLines={2} style={{ color: c.mutedFg, fontSize: 13, marginTop: 3 }}>{item.description}</Text>}
        </View>
      </View>
    </Pressable>
  );
}
