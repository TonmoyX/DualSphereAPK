import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Award, BadgeCheck, Clock, Eye, Handshake, Heart, MessageCircle, MousePointerClick, Play, ShieldAlert, ShieldCheck, ShoppingBag, UserPlus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { get, post } from '@/lib/api';
import type { Currency } from '@/lib/money';
import { useTheme } from '@/lib/theme';

/** Ads Manager building blocks, ported from FrontDS components/ads/ads-bits.tsx. */
export type PageBadge = 'none' | 'verified' | 'official' | 'partner' | 'trusted';
export interface Business {
  id: string; slug: string; name: string; description: string; category: string; website: string | null; logoUrl: string | null;
  verification: 'unverified' | 'pending' | 'verified' | 'rejected'; badge?: PageBadge; verificationNote?: string | null; isSuspended: boolean; suspendedReason?: string | null;
  role: 'owner' | 'admin' | 'analyst' | null; adBalanceMinor?: number; currency?: Currency | null;
  members?: { id: string; username: string; displayName: string; avatarUrl: string | null; role: string }[];
}
export type Objective = 'awareness' | 'traffic' | 'engagement' | 'messages' | 'leads' | 'sales';
export type Placement = 'feed' | 'sidebar' | 'reels';
export interface Campaign {
  id: string; businessId: string; name: string; objective: Objective; archivedAt?: string | null; staffPaused?: boolean;
  status: 'draft' | 'pending_review' | 'active' | 'paused' | 'rejected' | 'completed'; currency: Currency;
  dailyBudgetMinor: number; totalBudgetMinor: number | null; spentMinor: number; todaySpentMinor: number;
  startsAt: string; endsAt: string | null; pauseReason: string | null; createdAt: string; impressions?: number; clicks?: number; ctr?: number; cpcMinor?: number | null;
}
export interface Creative {
  id: string; adSetId?: string; label: string; headline: string; body: string; cta: string; linkUrl: string | null; media: { id: string; url: string; type: string }[]; hashtags: string[];
  source: 'manual' | 'ai'; status: 'pending_review' | 'approved' | 'rejected' | 'paused'; reviewReason: string | null; policyFlags: string[];
  claimsToVerify: string[]; claimsConfirmed: boolean; impressions: number; clicks: number; ctr: number;
}
export interface Targeting { geo?: string[]; ageMin?: number; ageMax?: number; interests?: string[]; genders?: ('male' | 'female')[] }
export interface AdSet {
  id: string; name: string; status: 'active' | 'paused'; targeting: Targeting; placements: Placement[];
  billingEvent: 'impression' | 'click'; bidStrategy: 'lowest_cost' | 'bid_cap'; bidCpmMinor: number; bidCpcMinor: number | null; frequencyCap: number;
}
export interface Metrics { impressions: number; reach: number; clicks: number; spendMinor: number; ctr: number; cpcMinor: number | null; cpmMinor: number | null; frequency: number }
export type Range = 'today' | '7d' | '30d' | 'lifetime';

export const CTA_LABEL: Record<string, string> = { learn_more: 'Learn more', shop_now: 'Shop now', message: 'Send message', sign_up: 'Sign up', book_now: 'Book now' };
export const OBJECTIVE_LABEL: Record<string, string> = { awareness: 'Awareness', traffic: 'Traffic', engagement: 'Engagement', messages: 'Messages', leads: 'Leads', sales: 'Sales' };
export const CATEGORIES = ['retail', 'food', 'fashion', 'electronics', 'education', 'services', 'health_beauty', 'travel', 'real_estate', 'entertainment', 'nonprofit', 'other'] as const;
export const OBJECTIVES: { v: Objective; label: string; desc: string; Icon: typeof Eye; billing: 'impression' | 'click' }[] = [
  { v: 'awareness', label: 'Awareness', desc: 'Show your ad to as many people as possible', Icon: Eye, billing: 'impression' },
  { v: 'traffic', label: 'Traffic', desc: 'Send people to your website', Icon: MousePointerClick, billing: 'click' },
  { v: 'engagement', label: 'Engagement', desc: 'Get more reactions, comments and page visits', Icon: Heart, billing: 'impression' },
  { v: 'messages', label: 'Messages', desc: 'Get people to message your business', Icon: MessageCircle, billing: 'click' },
  { v: 'leads', label: 'Leads', desc: 'Collect sign-ups from interested people', Icon: UserPlus, billing: 'click' },
  { v: 'sales', label: 'Sales', desc: 'Find people likely to buy from you', Icon: ShoppingBag, billing: 'click' },
];
export const PLACEMENT_LABEL: Record<Placement, string> = { feed: 'Feed', sidebar: 'Right column (web)', reels: 'Reels' };
export const RANGE_LABEL: Record<Range, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', lifetime: 'Lifetime' };
export const categoryLabel = (s: string) => s.replace('_', ' & ').replace(/^./, (x) => x.toUpperCase());

export const fmtNum = (n: number) => n.toLocaleString('en-US');
export const fmtPct = (n: number) => `${(n * 100).toFixed(2)}%`;
export const fmtCost = (minor: number | null) => (minor == null ? '—' : `$${(minor / 100).toFixed(minor < 100 ? 3 : 2)}`);
export const usd = (minor: number) => `$${(minor / 100).toFixed(2)}`;

export function useMyBusinesses(enabled = true) {
  return useQuery({ queryKey: ['my-businesses'], queryFn: () => get<{ businesses: (Business & { adBalanceMinor: number })[] }>('/business'), enabled });
}

const BADGES = {
  verified: { Icon: BadgeCheck, color: '#0ea5e9', label: 'Verified' },
  official: { Icon: Award, color: '#f59e0b', label: 'Official' },
  partner: { Icon: Handshake, color: '#8b5cf6', label: 'Partner' },
  trusted: { Icon: ShieldCheck, color: '#10b981', label: 'Trusted' },
};
/** Badge set by DualSphere staff on a business page. */
export function PageBadgeIcon({ badge, withLabel = false, size = 16 }: { badge?: PageBadge | null; withLabel?: boolean; size?: number }) {
  if (!badge || badge === 'none') return null;
  const m = BADGES[badge];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={`${m.label} business`}>
      <m.Icon size={size} color={m.color} />
      {withLabel && <Text style={{ color: m.color, fontSize: 12, fontWeight: '700' }}>{m.label}</Text>}
    </View>
  );
}

const STATUS_COLOR: Record<string, string> = { active: '#10b981', approved: '#10b981', pending_review: '#f59e0b', rejected: '#ef4444', completed: '#0ea5e9' };
export function StatusBadge({ status }: { status: string }) {
  const { c } = useTheme();
  const col = STATUS_COLOR[status] ?? c.mutedFg;
  const label = status === 'pending_review' ? 'In review' : status.replace('_', ' ');
  return <Text style={{ color: col, backgroundColor: col + '22', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, fontSize: 11, fontWeight: '700', textTransform: 'capitalize', overflow: 'hidden' }}>{label}</Text>;
}

export function VerificationBadge({ v }: { v: Business['verification'] }) {
  const { c } = useTheme();
  const row = (Icon: typeof Clock | null, color: string, text: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{Icon && <Icon size={13} color={color} />}<Text style={{ color, fontSize: 12, fontWeight: Icon ? '700' : '400' }}>{text}</Text></View>
  );
  if (v === 'verified') return row(BadgeCheck, '#10b981', 'Approved to run ads');
  if (v === 'pending') return row(Clock, '#f59e0b', 'Application under review');
  if (v === 'rejected') return row(ShieldAlert, c.destructive, 'Application not approved');
  return row(null, c.mutedFg, 'Not approved to run ads yet');
}

export function BusinessLogo({ b, size = 40, round = false }: { b: { name: string; logoUrl: string | null }; size?: number; round?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: round ? size / 2 : 10, overflow: 'hidden', backgroundColor: c.muted, alignItems: 'center', justifyContent: 'center' }}>
      {b.logoUrl ? <Image source={{ uri: b.logoUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        : <Text style={{ color: c.foreground, fontWeight: '700', fontSize: size * 0.4 }}>{b.name.charAt(0).toUpperCase() || '?'}</Text>}
    </View>
  );
}

/** Small pill buttons in a horizontal row (range picker, metric picker). */
export function Pills<T extends string>({ value, onChange, options, style }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[]; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0 }, style]} contentContainerStyle={{ gap: 6 }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} accessibilityState={{ selected: on }} style={{ borderRadius: 999, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primary + '1a' : 'transparent', paddingHorizontal: 12, paddingVertical: 5 }}>
            <Text style={{ color: on ? c.primary : c.mutedFg, fontSize: 12, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return <Pills value={value} onChange={onChange} options={(Object.keys(RANGE_LABEL) as Range[]).map((r) => ({ v: r, label: RANGE_LABEL[r] }))} />;
}

/** KPI tiles: results at a glance. */
export function MetricTiles({ m }: { m: Metrics }) {
  const { c } = useTheme();
  const tiles = [
    ['Amount spent', usd(m.spendMinor)], ['Reach', fmtNum(m.reach)], ['Impressions', fmtNum(m.impressions)], ['Frequency', m.frequency ? m.frequency.toFixed(2) : '—'],
    ['Link clicks', fmtNum(m.clicks)], ['CTR', fmtPct(m.ctr)], ['CPC', fmtCost(m.cpcMinor)], ['CPM', fmtCost(m.cpmMinor)],
  ];
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {tiles.map(([label, value]) => (
        <View key={label} style={{ flexBasis: '47%', flexGrow: 1, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 12, paddingVertical: 10 }}>
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>{label}</Text>
          <Text style={{ color: c.foreground, fontSize: 18, fontWeight: '800' }}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

type SeriesPoint = Metrics & { at: string };
const CHART_METRICS = { impressions: 'Impressions', reach: 'Reach', clicks: 'Clicks', spendMinor: 'Spend' } as const;

/** Bar chart of one metric over time (hourly for Today, daily otherwise). Tap a bar to read its value. */
export function MetricsChart({ series, hourly }: { series: SeriesPoint[]; hourly?: boolean }) {
  const { c } = useTheme();
  const [key, setKey] = useState<keyof typeof CHART_METRICS>('impressions');
  const [picked, setPicked] = useState<number | null>(null);
  const values = series.map((p) => Number(p[key]) || 0);
  const max = Math.max(1, ...values);
  const label = (at: string) => { const d = new Date(at); return hourly ? `${d.getHours()}:00` : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  const show = (v: number) => (key === 'spendMinor' ? usd(v) : fmtNum(v));
  const sel = picked != null && picked < series.length ? picked : null;
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 14, gap: 10 }}>
      <Text style={{ color: c.foreground, fontWeight: '700' }}>Performance</Text>
      <Pills value={key} onChange={(k) => { setKey(k); setPicked(null); }} options={(Object.keys(CHART_METRICS) as (keyof typeof CHART_METRICS)[]).map((k) => ({ v: k, label: CHART_METRICS[k] }))} />
      {series.length === 0 ? <Text style={{ color: c.mutedFg, textAlign: 'center', paddingVertical: 36 }}>No data yet.</Text> : (
        <>
          <Text style={{ color: c.mutedFg, fontSize: 12, minHeight: 16 }}>{sel != null ? `${label(series[sel].at)} · ${show(values[sel])}` : 'Tap a bar to see its value'}</Text>
          <View style={{ height: 150, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }} accessibilityLabel={`${CHART_METRICS[key]} over time`}>
            {series.map((p, i) => (
              <Pressable key={p.at} onPress={() => setPicked(i)} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                <View style={{ height: `${Math.max(values[i] > 0 ? 3 : 0, (values[i] / max) * 100)}%`, backgroundColor: sel === i ? c.primary : c.primary + 'b3', borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: c.mutedFg, fontSize: 10 }}>{label(series[0].at)}</Text>
            <Text style={{ color: c.mutedFg, fontSize: 10 }}>{label(series[series.length - 1].at)}</Text>
          </View>
        </>
      )}
    </View>
  );
}

/** Breakdown list (age, gender, placement). */
export function Breakdown({ title, rows, labels }: { title: string; rows: (Metrics & { key: string })[]; labels?: Record<string, string> }) {
  const { c } = useTheme();
  const total = rows.reduce((a, r) => a + r.impressions, 0) || 1;
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 14, gap: 8 }}>
      <Text style={{ color: c.foreground, fontWeight: '700' }}>{title}</Text>
      {rows.length === 0 ? <Text style={{ color: c.mutedFg, fontSize: 12 }}>No data yet.</Text> : rows.map((r) => (
        <View key={r.key} style={{ gap: 3 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ color: c.foreground, fontSize: 12, textTransform: 'capitalize' }}>{labels?.[r.key] ?? r.key}</Text>
            <Text style={{ color: c.mutedFg, fontSize: 12 }}>{fmtNum(r.impressions)} · {fmtNum(r.clicks)} clicks · {usd(r.spendMinor)}</Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.muted, overflow: 'hidden' }}><View style={{ height: '100%', width: `${(r.impressions / total) * 100}%`, backgroundColor: c.primary, borderRadius: 3 }} /></View>
        </View>
      ))}
    </View>
  );
}

export function targetingSummary(t: Targeting) {
  const parts = [`Age ${t.ageMin ?? 18}–${t.ageMax ?? 65}`];
  parts.push(t.genders?.length === 1 ? (t.genders[0] === 'male' ? 'Men' : 'Women') : 'All genders');
  parts.push(t.geo?.length ? t.geo.join(', ') : 'All locations');
  if (t.interests?.length) parts.push(`Interests: ${t.interests.join(', ')}`);
  return parts.join(' · ');
}

/** Estimated audience size for a targeting (debounced). */
export function useAudienceEstimate(t: Targeting) {
  const key = JSON.stringify(t);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => { const id = setTimeout(() => setDebounced(key), 500); return () => clearTimeout(id); }, [key]);
  return useQuery({
    queryKey: ['audience-estimate', debounced],
    queryFn: () => post<{ lower: number | null; upper: number; label: string | null; narrow: boolean }>('/ads/audience-estimate', { targeting: JSON.parse(debounced) }),
    staleTime: 60_000,
  });
}

export const linkHost = (url: string | null | undefined) => { try { return url ? new URL(url).hostname : ''; } catch { return ''; } };

/** How the ad will look in the feed. */
export function AdPreview({ business, ad }: { business: { name: string; logoUrl: string | null }; ad: { headline: string; body: string; cta: string; linkUrl: string; media: { preview?: string; url?: string; type: string }[] } }) {
  const { c } = useTheme();
  const host = linkHost(ad.linkUrl);
  const m = ad.media[0];
  const src = m?.preview ?? m?.url;
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 }}>
        <BusinessLogo b={business} size={36} round />
        <View><Text style={{ color: c.foreground, fontWeight: '700' }}>{business.name || 'Your business'}</Text><Text style={{ color: c.mutedFg, fontSize: 12 }}>Sponsored</Text></View>
      </View>
      {!!ad.body && <Text style={{ color: c.foreground, paddingHorizontal: 12, paddingBottom: 8 }}>{ad.body}</Text>}
      <View style={{ aspectRatio: 16 / 9, width: '100%', backgroundColor: c.muted, alignItems: 'center', justifyContent: 'center' }}>
        {src && m.type !== 'video' ? <Image source={{ uri: src }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
          : src ? <Play size={36} color={c.mutedFg} /> : <Text style={{ color: c.mutedFg, fontSize: 12 }}>Add a photo or video</Text>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.muted, paddingHorizontal: 12, paddingVertical: 10 }}>
        <View style={{ flex: 1 }}>
          {!!host && <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 11, textTransform: 'uppercase' }}>{host}</Text>}
          <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '700' }}>{ad.headline || 'Your headline'}</Text>
        </View>
        <Text style={{ color: c.foreground, backgroundColor: c.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, fontSize: 12, fontWeight: '700', overflow: 'hidden' }}>{CTA_LABEL[ad.cta] ?? 'Learn more'}</Text>
      </View>
    </View>
  );
}
