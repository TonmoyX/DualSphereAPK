import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ExternalLink, EyeOff, Flag, Info, MoreHorizontal, Store } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { BusinessLogo, CTA_LABEL, linkHost, type PageBadge, PageBadgeIcon, type Placement } from '@/components/ads/ads-bits';
import { MediaGrid } from '@/components/media-grid';
import { Chips, Field } from '@/components/money/pay';
import { Button, Sheet, SheetItem, Spinner } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

interface Ad {
  creativeId: string; token: string; sponsored: true; placement: Placement;
  business: { name: string; slug: string; logoUrl: string | null; isVerified: boolean; badge?: PageBadge };
  headline: string; body: string; cta: string; linkUrl: string | null; media: { id: string; url: string; type: 'image' | 'video'; mime?: string }[]; hashtags: string[];
}

const REPORT_REASONS = [
  { v: 'misleading', label: 'Misleading or false' }, { v: 'scam', label: 'Scam or fraud' }, { v: 'offensive', label: 'Offensive or hateful' },
  { v: 'sexual', label: 'Sexual content' }, { v: 'violence', label: 'Violence' }, { v: 'prohibited', label: 'Sells something prohibited' }, { v: 'other', label: 'Something else' },
];

/**
 * Impressions: the feed list tells us when an ad row has been at least half on screen for a second (FlatList
 * viewability — see PostList), like the web's IntersectionObserver rule.
 */
const viewers = new Map<number, () => void>();
export const adRowViewable = (slot: number) => viewers.get(slot)?.();

const safeLink = (ad: Ad) => (ad.linkUrl && ad.linkUrl.startsWith('https://') ? ad.linkUrl : null);

/** One Sponsored post in the feed (FrontDS components/ads/sponsored-card). Always labelled, never anonymous. */
export function SponsoredCard({ slot }: { slot: number }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ['ad-slot', 'feed', String(slot)], queryFn: () => get<{ ad: Ad | null }>('/ads/slot?placement=feed'), staleTime: 10 * 60_000, retry: false });
  const [hidden, setHidden] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState('misleading');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const ad = data?.ad ?? null;
  const why = useQuery({ queryKey: ['ad-why', ad?.creativeId], queryFn: () => post<{ business: { name: string }; reasons: string[] }>('/ads/why', { token: ad!.token }), enabled: whyOpen && !!ad, staleTime: Infinity });

  // Count one view per ad shown
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!ad || hidden) return;
    viewers.set(slot, () => {
      if (seen.current === ad.creativeId) return;
      seen.current = ad.creativeId;
      void post('/ads/events', { token: ad.token, kind: 'impression' }).catch(() => {});
    });
    return () => { viewers.delete(slot); };
  }, [ad, hidden, slot]);

  if (!ad) return null;
  if (hidden) return <View style={{ marginHorizontal: 10, marginBottom: 10, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 14 }}><Text style={{ color: c.mutedFg }}>{hidden}</Text></View>;

  const link = safeLink(ad);
  const open = () => {
    void post('/ads/events', { token: ad.token, kind: 'click' }).catch(() => {});
    if (link) void Linking.openURL(link).catch(() => {});
  };
  const hide = (scope: 'ad' | 'business') => post('/ads/hide', { token: ad.token, scope })
    .then(() => setHidden(scope === 'ad' ? "Ad hidden. You won't see this ad again." : `You won't see ads from ${ad.business.name} any more.`))
    .catch((e) => toast(errorMessage(e), 'error'));
  const report = async () => {
    setBusy(true);
    try {
      await post('/ads/report', { token: ad.token, reason, ...(details.trim() ? { details: details.trim() } : {}) });
      setReportOpen(false);
      setHidden("Thanks — DualSphere will review this ad. It's hidden for you.");
    } catch (e) { toast(errorMessage(e), 'error'); } finally { setBusy(false); }
  };
  const toBusiness = () => router.push(`/business/${ad.business.slug}`);

  return (
    <View accessibilityLabel={`Sponsored by ${ad.business.name}`} style={{ marginHorizontal: 10, marginBottom: 10, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}>
        <Pressable onPress={toBusiness}><BusinessLogo b={ad.business} size={40} /></Pressable>
        <Pressable onPress={toBusiness} style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '700', flexShrink: 1 }}>{ad.business.name}</Text>
            <PageBadgeIcon badge={ad.business.badge} />
          </View>
          <Text style={{ color: c.mutedFg, fontSize: 12, fontWeight: '600' }}>Sponsored</Text>
        </Pressable>
        <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="Ad options" style={{ padding: 4 }}><MoreHorizontal size={20} color={c.mutedFg} /></Pressable>
      </View>
      {!!ad.body && <Text style={{ color: c.foreground, fontSize: 15, lineHeight: 21, paddingHorizontal: 12, paddingBottom: 8 }}>{ad.body}</Text>}
      {ad.hashtags.length > 0 && <Text style={{ color: c.primary, paddingHorizontal: 12, paddingBottom: 8 }}>{ad.hashtags.join(' ')}</Text>}
      {ad.media.length > 0 && <MediaGrid media={ad.media} />}
      <Pressable onPress={open} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: pressed ? c.accent : c.muted, paddingHorizontal: 12, paddingVertical: 10 })}>
        <View style={{ flex: 1 }}>
          {!!link && <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 11, textTransform: 'uppercase' }}>{linkHost(link)}</Text>}
          <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '700' }}>{ad.headline}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.card, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
          <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 13 }}>{CTA_LABEL[ad.cta] ?? 'Learn more'}</Text>
          {!!link && <ExternalLink size={14} color={c.foreground} />}
        </View>
      </Pressable>

      <Sheet open={menu} onClose={() => setMenu(false)}>
        <SheetItem icon={<Info size={20} color={c.foreground} />} label="Why am I seeing this ad?" onPress={() => { setMenu(false); setWhyOpen(true); }} />
        {user && (
          <>
            <SheetItem icon={<EyeOff size={20} color={c.foreground} />} label="Hide ad" onPress={() => { setMenu(false); void hide('ad'); }} />
            <SheetItem icon={<Store size={20} color={c.foreground} />} label={`Hide all ads from ${ad.business.name}`} onPress={() => { setMenu(false); void hide('business'); }} />
            <SheetItem icon={<Flag size={20} color={c.destructive} />} label="Report ad" danger onPress={() => { setMenu(false); setReportOpen(true); }} />
          </>
        )}
      </Sheet>
      <Sheet open={whyOpen} onClose={() => setWhyOpen(false)} title="Why you're seeing this ad">
        <View style={{ padding: 16, gap: 10 }}>
          <Text style={{ color: c.mutedFg }}>From {ad.business.name}</Text>
          {why.isLoading ? <Spinner /> : (why.data?.reasons ?? []).map((r) => (
            <View key={r} style={{ flexDirection: 'row', gap: 8 }}><Info size={16} color={c.mutedFg} style={{ marginTop: 2 }} /><Text style={{ flex: 1, color: c.foreground }}>{r}</Text></View>
          ))}
          {user && <Button variant="secondary" title={`Hide all ads from ${ad.business.name}`} onPress={() => { setWhyOpen(false); void hide('business'); }} />}
          <Button title="OK" onPress={() => setWhyOpen(false)} />
        </View>
      </Sheet>
      <Sheet open={reportOpen} onClose={() => !busy && setReportOpen(false)} title="Report ad" scroll>
        <View style={{ padding: 16, gap: 10 }}>
          <Text style={{ color: c.mutedFg, fontSize: 13 }}>DualSphere reviews reported ads. The advertiser won&apos;t know who reported it.</Text>
          <Chips value={reason} onChange={setReason} options={REPORT_REASONS} />
          <Field value={details} onChangeText={setDetails} maxLength={500} multiline placeholder="Anything else? (optional)" />
          <Button variant="destructive" title="Report" loading={busy} onPress={() => void report()} />
        </View>
      </Sheet>
    </View>
  );
}
