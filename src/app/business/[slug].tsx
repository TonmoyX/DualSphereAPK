import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ExternalLink, Megaphone } from 'lucide-react-native';
import { Linking, ScrollView, Text, View } from 'react-native';
import { type Business, BusinessLogo, categoryLabel, PageBadgeIcon, VerificationBadge } from '@/components/ads/ads-bits';
import { BackBar } from '@/components/top-bar';
import { Button, Card, Center, Empty, Spinner } from '@/components/ui';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';

/** Public business page — the identity every Sponsored post runs under (FrontDS /business/[slug]). */
export default function BusinessPage() {
  const { c } = useTheme();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { data, isLoading, error } = useQuery({ queryKey: ['business', slug], queryFn: () => get<{ business: Business }>(`/business/${slug}`) });
  const b = data?.business;
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title={b?.name ?? 'Business'} />
      {isLoading ? <Center><Spinner size="large" /></Center> : error || !b ? <Empty title="Business not found" /> : (
        <ScrollView contentContainerStyle={{ padding: 12 }}>
          <Card style={{ padding: 18, gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <BusinessLogo b={b} size={64} />
              <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: c.foreground, fontSize: 21, fontWeight: '800' }}>{b.name}</Text>
                  <PageBadgeIcon badge={b.badge} withLabel />
                </View>
                <Text style={{ color: c.mutedFg }}>{categoryLabel(b.category)}</Text>
                {!!b.role && <VerificationBadge v={b.verification} />}
              </View>
            </View>
            {!!b.description && <Text style={{ color: c.foreground, fontSize: 15, lineHeight: 21 }}>{b.description}</Text>}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {!!b.website && b.website.startsWith('https://') && <Button size="sm" variant="secondary" icon={<ExternalLink size={16} color={c.foreground} />} title="Website" onPress={() => void Linking.openURL(b.website!)} />}
              {!!b.role && b.role !== 'analyst' && <Button size="sm" icon={<Megaphone size={16} color="#fff" />} title="Ads Manager" onPress={() => router.push(`/ads?b=${b.id}`)} />}
            </View>
            <Text style={{ color: c.mutedFg, fontSize: 12 }}>Ads from this business are labelled “Sponsored”. Only business pages approved by DualSphere can run ads.</Text>
          </Card>
        </ScrollView>
      )}
    </View>
  );
}
