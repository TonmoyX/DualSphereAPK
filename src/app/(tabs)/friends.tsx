import { useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { FriendButton } from '@/components/friend-button';
import { Segments } from '@/components/segments';
import { GlassScreen, useNavSpace } from '@/components/glass';
import { TopBar } from '@/components/top-bar';
import { Empty, Spinner } from '@/components/ui';
import { UserRow } from '@/components/user-row';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { FriendCard, FriendStatus } from '@/lib/types';

type Tab = 'requests' | 'suggestions' | 'all' | 'sent';

export default function Friends() {
  const { c } = useTheme();
  const navSpace = useNavSpace();
  const [tab, setTab] = useState<Tab>('requests');
  const counts = useQuery({ queryKey: ['friends', 'counts'], queryFn: () => get<{ friends: number; incoming: number; outgoing: number }>('/friends/counts') });
  const q = useQuery({
    queryKey: ['friends', tab],
    queryFn: async (): Promise<FriendCard[]> => {
      if (tab === 'requests') return (await get<{ requests: FriendCard[] }>('/friends/requests')).requests;
      if (tab === 'sent') return (await get<{ requests: FriendCard[] }>('/friends/requests/sent')).requests;
      if (tab === 'suggestions') return (await get<{ suggestions: FriendCard[] }>('/friends/suggestions?limit=30')).suggestions;
      return (await get<{ friends: FriendCard[] }>('/friends')).friends;
    },
  });
  const status: Record<Tab, FriendStatus> = { requests: 'incoming', sent: 'outgoing', suggestions: 'none', all: 'friends' };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar />
      <GlassScreen>
      <FlatList
        contentContainerStyle={{ paddingBottom: navSpace }}
        data={q.data ?? []}
        keyExtractor={(u) => u.id}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { void q.refetch(); void counts.refetch(); }} tintColor={c.primary} />}
        ListHeaderComponent={
          <View>
            <Text style={{ color: c.foreground, fontSize: 24, fontWeight: '800', paddingHorizontal: 14, paddingTop: 12 }}>Friends</Text>
            <Segments
              value={tab}
              onChange={setTab}
              options={[
                { v: 'requests', label: 'Requests', count: counts.data?.incoming },
                { v: 'suggestions', label: 'Suggestions' },
                { v: 'all', label: 'Your friends', count: counts.data?.friends },
                { v: 'sent', label: 'Sent', count: counts.data?.outgoing },
              ]}
            />
          </View>
        }
        ListEmptyComponent={q.isLoading ? <Spinner style={{ marginTop: 30 }} /> : (
          <Empty icon={<Users size={32} color={c.mutedFg} />} title={tab === 'requests' ? 'No friend requests' : tab === 'all' ? 'No friends yet' : tab === 'sent' ? 'No sent requests' : 'No suggestions right now'} />
        )}
        renderItem={({ item: u }) => (
          <UserRow
            u={u}
            sub={u.mutualCount ? `${u.mutualCount} mutual friend${u.mutualCount === 1 ? '' : 's'}` : `@${u.username}`}
            right={<FriendButton key={`${tab}-${u.id}`} userId={u.id} name={u.displayName} status={u.viewerStatus ?? status[tab]} />}
          />
        )}
      />
      </GlassScreen>
    </View>
  );
}
