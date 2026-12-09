import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Heart, TrendingDown, Users, Wallet } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Section } from '@/components/money/section';
import { BackBar } from '@/components/top-bar';
import { Avatar, Button, Card, Center, Empty, Spinner } from '@/components/ui';
import { get } from '@/lib/api';
import { formatMoney, type Currency } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';

interface Dashboard {
  balances: { currency: Currency; pending: number; available: number; payoutHold: number }[];
  daily: { date: string; tips: number; memberships: number; unlocks: number }[];
  totals: { members: number; canceling: number; churned30d: number; tips: number; lifetimeNet: number };
  topTippers: { username: string; displayName: string; avatarUrl: string | null; total: number; currency: Currency }[];
  topPosts: { postId: string; snippet: string; earned: number; payments: number; currency: Currency }[];
  currency: Currency;
}

const COLORS = { memberships: '#10b981', tips: '#ec4899', unlocks: '#f59e0b' };

/** Creator dashboard (FrontDS /creator/dashboard): balances, 30-day earnings, top tippers and posts. */
export default function CreatorDashboard() {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const { data, isLoading, error } = useQuery({ queryKey: ['creator-dashboard', user?.id], queryFn: () => get<Dashboard>('/creators/me/dashboard'), enabled: !!user });
  const max = useMemo(() => Math.max(1, ...(data?.daily ?? []).map((d) => d.tips + d.memberships + d.unlocks)), [data]);

  const body = () => {
    if (isLoading) return <Center><Spinner size="large" /></Center>;
    if (error || !data) return <Empty title="Turn on creator tools first"><Button title="Open Creator studio" onPress={() => router.replace('/creator')} /></Empty>;
    const b = data.balances.find((x) => x.currency === data.currency) ?? { pending: 0, available: 0, payoutHold: 0, currency: data.currency };
    const cur = data.currency;
    const stat = (label: string, value: string, Icon: typeof Users) => (
      <Card style={{ flexBasis: '47%', flexGrow: 1, padding: 14, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon size={14} color={c.mutedFg} /><Text style={{ color: c.mutedFg, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>{label}</Text></View>
        <Text style={{ color: c.foreground, fontSize: 20, fontWeight: '800' }}>{value}</Text>
      </Card>
    );
    return (
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {stat('Available', formatMoney(b.available, cur), Wallet)}
          {stat('In refund window', formatMoney(b.pending, cur), Wallet)}
          {stat('Members', `${data.totals.members}${data.totals.canceling ? ` (${data.totals.canceling} ending)` : ''}`, Users)}
          {stat('Churned (30 days)', String(data.totals.churned30d), TrendingDown)}
        </View>

        <Section title="Earnings · last 30 days" hint={`Lifetime (after fees): ${formatMoney(data.totals.lifetimeNet, cur)}`}>
          <View style={{ height: 150, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }} accessibilityLabel="Daily earnings chart">
            {data.daily.map((d) => (
              <View key={d.date} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                <View style={{ height: `${(d.memberships / max) * 100}%`, backgroundColor: COLORS.memberships, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />
                <View style={{ height: `${(d.tips / max) * 100}%`, backgroundColor: COLORS.tips }} />
                <View style={{ height: `${(d.unlocks / max) * 100}%`, backgroundColor: COLORS.unlocks }} />
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
            {([['Memberships', COLORS.memberships], ['Tips', COLORS.tips], ['Paid posts', COLORS.unlocks]] as const).map(([l, col]) => (
              <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: col }} /><Text style={{ color: c.mutedFg, fontSize: 12 }}>{l}</Text></View>
            ))}
          </View>
        </Section>

        <Section title="Top tippers" right={<Heart size={18} color={c.pink} />}>
          {data.topTippers.length === 0 && <Text style={{ color: c.mutedFg }}>No tips yet.</Text>}
          {data.topTippers.map((t, i) => (
            <Pressable key={t.username} onPress={() => router.push(`/profile/${t.username}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ width: 18, color: c.mutedFg, fontWeight: '700' }}>{i + 1}</Text>
              <Avatar uri={t.avatarUrl} name={t.displayName} size={32} />
              <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontWeight: '600' }}>{t.displayName}</Text>
              <Text style={{ color: c.foreground, fontWeight: '700' }}>{formatMoney(t.total, t.currency)}</Text>
            </Pressable>
          ))}
        </Section>

        <Section title="Top earning posts">
          {data.topPosts.length === 0 && <Text style={{ color: c.mutedFg }}>Post paid content or get tips on posts to see them here.</Text>}
          {data.topPosts.map((p) => (
            <Pressable key={p.postId} onPress={() => router.push(`/post/${p.postId}`)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, padding: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
              <Text numberOfLines={1} style={{ flex: 1, color: c.foreground }}>{p.snippet || '(media post)'}</Text>
              <Text style={{ color: c.foreground, fontWeight: '700' }}>{formatMoney(p.earned, p.currency)}</Text>
            </Pressable>
          ))}
        </Section>
      </ScrollView>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Creator dashboard" />
      {body()}
    </View>
  );
}
