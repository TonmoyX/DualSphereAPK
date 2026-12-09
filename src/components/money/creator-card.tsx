import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Heart, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui';
import { get } from '@/lib/api';
import { formatMoney, type CreatorPublic } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { SubscribeSheet, TipSheet } from './pay';

/**
 * Creator box on someone's profile: tagline, Tip and Become a member. `openJoin` opens the membership sheet straight
 * away (links to /profile/x?join=1 from locked posts).
 */
export function CreatorCard({ userId, username, name, openJoin }: { userId: string; username: string; name: string; openJoin?: boolean }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const { data } = useQuery({ queryKey: ['creator-public', username, user?.id], queryFn: () => get<CreatorPublic>(`/creators/${encodeURIComponent(username)}`) });
  const [tip, setTip] = useState(false);
  const [join, setJoin] = useState(!!openJoin);
  if (!data?.isCreator || (!data.tipsEnabled && data.tiers.length === 0)) return null;
  const cheapest = data.tiers.length ? Math.min(...data.tiers.map((t) => t.priceMinor)) : null;
  const member = data.membership?.status === 'active' || (data.membership && new Date(data.membership.currentPeriodEnd) > new Date());
  const needLogin = () => router.push('/login');

  return (
    <View style={{ marginTop: 12, borderRadius: 14, borderWidth: 1, borderColor: c.primary + '40', backgroundColor: c.primary + '0d', padding: 12, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Sparkles size={16} color={c.primary} />
        <Text style={{ color: c.primary, fontWeight: '700' }}>Creator</Text>
        {member && <Text style={{ color: '#10b981', fontSize: 12, fontWeight: '700', marginLeft: 'auto' }}>You&apos;re a member</Text>}
      </View>
      {!!data.tagline && <Text style={{ color: c.foreground, fontSize: 14 }}>{data.tagline}</Text>}
      {member && data.membership && <Text style={{ color: c.mutedFg, fontSize: 12 }}>Access until {new Date(data.membership.currentPeriodEnd).toLocaleDateString()}</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {data.tiers.length > 0 && (
          <Button size="sm" icon={<Sparkles size={14} color="#fff" />} title={member ? 'Extend membership' : `Become a member${cheapest != null ? ` · ${formatMoney(cheapest)}/mo` : ''}`} onPress={() => (user ? setJoin(true) : needLogin())} />
        )}
        {data.tipsEnabled && <Button size="sm" variant="secondary" icon={<Heart size={14} color={c.pink} />} title="Tip" onPress={() => (user ? setTip(true) : needLogin())} />}
      </View>
      {user && data.tiers.length > 0 && <SubscribeSheet open={join} onClose={() => setJoin(false)} creatorName={name} info={data} />}
      {user && data.tipsEnabled && <TipSheet open={tip} onClose={() => setTip(false)} creatorId={userId} creatorName={name} />}
    </View>
  );
}
