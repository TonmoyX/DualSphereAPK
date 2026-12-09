import { useMutation } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, ArrowRight, Check, ImagePlus, Play, Plus, Trash2, Users, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AdPreview, CTA_LABEL, type Objective, OBJECTIVES, type Placement, PLACEMENT_LABEL, Pills, useAudienceEstimate, useMyBusinesses } from '@/components/ads/ads-bits';
import { DateField } from '@/components/ads/date-field';
import { pickAdMedia } from '@/components/ads/pick-media';
import { Chips, Field, Label } from '@/components/money/pay';
import { Section } from '@/components/money/section';
import { BackBar } from '@/components/top-bar';
import { Button, Spinner } from '@/components/ui';
import { errorMessage, post } from '@/lib/api';
import { toMinor } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { uploadAsset } from '@/lib/upload';
import { useToast } from '@/providers/toast';

interface AdDraft { headline: string; body: string; cta: string; linkUrl: string; media: { id: string; preview: string; type: string }[]; claimsConfirmed: boolean; uploading: boolean }
const blank = (): AdDraft => ({ headline: '', body: '', cta: 'learn_more', linkUrl: '', media: [], claimsConfirmed: false, uploading: false });
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const STEPS = ['Campaign', 'Ad set', 'Ads'] as const;

/** One option card (objective, billing, bid strategy). */
function Choice({ on, onPress, title, hint, icon }: { on: boolean; onPress: () => void; title: string; hint?: string; icon?: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityState={{ selected: on }} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 12, borderWidth: 2, borderColor: on ? c.primary : 'transparent', backgroundColor: on ? c.primary + '0f' : c.muted, padding: 12 }}>
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.foreground, fontWeight: '700' }}>{title}</Text>
        {!!hint && <Text style={{ color: c.mutedFg, fontSize: 12 }}>{hint}</Text>}
      </View>
    </Pressable>
  );
}

/** Create campaign (FrontDS /ads/new): campaign → ad set → ads, with audience estimate and preview. */
export default function NewCampaign() {
  const { c: t } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ b?: string }>();
  const { data } = useMyBusinesses();
  const businessId = params.b ?? data?.businesses[0]?.id ?? '';
  const business = data?.businesses.find((b) => b.id === businessId);
  const [step, setStep] = useState(0);
  const [openedAt] = useState(() => Date.now()); // lifetime budget without a start date counts from now
  const [c, setC] = useState({ name: '', objective: 'traffic' as Objective, budgetType: 'daily' as 'daily' | 'lifetime', daily: '10', total: '', startsAt: null as Date | null, endsAt: null as Date | null });
  const [s, setS] = useState({
    name: 'Ad set 1', geo: '', ageMin: '18', ageMax: '65', gender: 'all' as 'all' | 'male' | 'female', interests: '',
    placements: ['feed', 'sidebar', 'reels'] as Placement[], billingEvent: 'click' as 'impression' | 'click',
    bidStrategy: 'lowest_cost' as 'lowest_cost' | 'bid_cap', bid: '', frequencyCap: '3',
  });
  const [creatives, setCreatives] = useState<AdDraft[]>([blank()]);
  const [active, setActive] = useState(0);
  const setCr = (i: number, patch: Partial<AdDraft>) => setCreatives((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const targeting = { geo: list(s.geo), ageMin: Number(s.ageMin) || 18, ageMax: Number(s.ageMax) || 65, interests: list(s.interests), genders: s.gender === 'all' ? [] : [s.gender] };
  const estimate = useAudienceEstimate(targeting);

  const pickObjective = (o: Objective) => {
    setC((x) => ({ ...x, objective: o }));
    setS((x) => ({ ...x, billingEvent: OBJECTIVES.find((y) => y.v === o)!.billing }));
  };

  const upload = async (i: number) => {
    const assets = await pickAdMedia(5 - creatives[i].media.length, toast);
    if (!assets?.length) return;
    setCr(i, { uploading: true });
    try {
      const done = await Promise.all(assets.map(async (a) => {
        const m = await uploadAsset(a, 'ad');
        return { id: m.id, preview: a.uri, type: a.type === 'video' ? 'video' : 'image' };
      }));
      setCreatives((cur) => cur.map((x, j) => (j === i ? { ...x, media: [...x.media, ...done], uploading: false } : x)));
    } catch (e) {
      toast(errorMessage(e), 'error');
      setCr(i, { uploading: false });
    }
  };

  // Budget: daily, or lifetime spread over the schedule (daily cap = lifetime / days)
  const days = c.startsAt && c.endsAt ? Math.max(1, Math.ceil((c.endsAt.getTime() - c.startsAt.getTime()) / 86_400_000))
    : c.endsAt ? Math.max(1, Math.ceil((c.endsAt.getTime() - openedAt) / 86_400_000)) : null;
  const dailyMinor = c.budgetType === 'daily' ? toMinor(c.daily) : days ? Math.ceil(toMinor(c.total) / days) : Number.NaN;
  const totalMinor = c.budgetType === 'lifetime' ? toMinor(c.total) : c.total ? toMinor(c.total) : null;

  const create = useMutation({
    mutationFn: (submit: boolean) => post<{ campaign: { id: string; status: string } }>('/ads/campaigns', {
      businessId, name: c.name.trim(), objective: c.objective, dailyBudgetMinor: dailyMinor,
      ...(totalMinor ? { totalBudgetMinor: totalMinor } : {}),
      ...(c.startsAt ? { startsAt: c.startsAt.toISOString() } : {}),
      ...(c.endsAt ? { endsAt: c.endsAt.toISOString() } : {}),
      adSet: {
        name: s.name, targeting, placements: s.placements, billingEvent: s.billingEvent, bidStrategy: s.bidStrategy,
        ...(s.bidStrategy === 'bid_cap' && s.bid ? (s.billingEvent === 'click' ? { bidCpcMinor: toMinor(s.bid) } : { bidCpmMinor: toMinor(s.bid) }) : {}),
        frequencyCap: Number(s.frequencyCap) || 3,
      },
      creatives: creatives.map((x) => ({ headline: x.headline, body: x.body, cta: x.cta, linkUrl: x.linkUrl || null, mediaIds: x.media.map((m) => m.id), claimsConfirmed: x.claimsConfirmed })),
      submit,
    }),
    onSuccess: ({ campaign }) => {
      toast(campaign.status === 'active' ? 'Your campaign is live' : campaign.status === 'draft' ? 'Saved as draft' : 'Published — it starts as soon as your business page is approved', 'success');
      router.replace(`/ads/${campaign.id}`);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const stepValid = [
    !!businessId && c.name.trim().length >= 2 && Number.isFinite(dailyMinor) && dailyMinor >= 500 && (c.budgetType === 'daily' || (!!days && Number.isFinite(totalMinor ?? Number.NaN))) && (!c.startsAt || !c.endsAt || c.endsAt > c.startsAt),
    s.placements.length > 0 && Number(s.ageMin) >= 13 && Number(s.ageMax) >= Number(s.ageMin) && (s.bidStrategy === 'lowest_cost' || Number.isFinite(toMinor(s.bid))),
    creatives.every((x) => x.headline.trim() && !x.uploading && (!x.linkUrl || x.linkUrl.startsWith('https://'))),
  ];
  const cur = creatives[Math.min(active, creatives.length - 1)];
  const muted = { color: t.mutedFg, fontSize: 12 } as const;

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <BackBar title={`New campaign${business ? ` · ${business.name}` : ''}`} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}>
        {STEPS.map((label, i) => {
          const done = i < step;
          const can = i <= step || stepValid.slice(0, i).every(Boolean);
          return (
            <Pressable key={label} disabled={!can} onPress={() => setStep(i)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: i === step ? t.primary : t.border, backgroundColor: i === step ? t.primary + '1a' : 'transparent', paddingVertical: 6, opacity: can ? 1 : 0.5 }}>
              <View style={{ width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? t.primary : t.muted }}>
                {done ? <Check size={12} color={t.primaryFg} /> : <Text style={{ color: t.foreground, fontSize: 11 }}>{i + 1}</Text>}
              </View>
              <Text style={{ color: i === step ? t.primary : t.foreground, fontWeight: i === step ? '700' : '500', fontSize: 13 }}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
        {step === 0 && (
          <>
            <Section title="Campaign objective" hint="What do you want people to do? This sets how DualSphere delivers and charges for your ads.">
              {OBJECTIVES.map((o) => <Choice key={o.v} on={c.objective === o.v} onPress={() => pickObjective(o.v)} title={o.label} hint={o.desc} icon={<o.Icon size={20} color={t.primary} />} />)}
            </Section>
            <Section title="Campaign details">
              <View><Label>Campaign name</Label><Field value={c.name} maxLength={80} placeholder="e.g. Winter sale" onChangeText={(v) => setC((x) => ({ ...x, name: v }))} /></View>
            </Section>
            <Section title="Budget & schedule" hint="You're never charged more than your budget. Ads stop when your prepaid balance runs out.">
              <Pills value={c.budgetType} onChange={(v) => setC((x) => ({ ...x, budgetType: v }))} options={[{ v: 'daily', label: 'Daily budget' }, { v: 'lifetime', label: 'Lifetime budget' }]} />
              {c.budgetType === 'daily' ? (
                <>
                  <View><Label>Daily budget ($)</Label><Field keyboardType="decimal-pad" value={c.daily} onChangeText={(v) => setC((x) => ({ ...x, daily: v }))} /><Text style={muted}>Minimum $5.00 a day</Text></View>
                  <View><Label>Total spending limit (optional)</Label><Field keyboardType="decimal-pad" value={c.total} onChangeText={(v) => setC((x) => ({ ...x, total: v }))} /></View>
                </>
              ) : (
                <View>
                  <Label>Lifetime budget ($)</Label><Field keyboardType="decimal-pad" value={c.total} onChangeText={(v) => setC((x) => ({ ...x, total: v }))} />
                  <Text style={muted}>{days ? `Spread over ${days} day${days > 1 ? 's' : ''} — up to $${Number.isFinite(dailyMinor) ? (dailyMinor / 100).toFixed(2) : '0.00'} a day` : 'Set an end date below'}</Text>
                </View>
              )}
              <View><Label>Start</Label><DateField value={c.startsAt} onChange={(d) => setC((x) => ({ ...x, startsAt: d }))} placeholder="Start now" /></View>
              <View><Label>End {c.budgetType === 'lifetime' ? '' : '(optional)'}</Label><DateField value={c.endsAt} min={c.startsAt} onChange={(d) => setC((x) => ({ ...x, endsAt: d }))} placeholder={c.budgetType === 'lifetime' ? 'Pick an end date' : 'Run continuously'} /></View>
              {!!c.startsAt && !!c.endsAt && c.endsAt <= c.startsAt && <Text style={{ color: t.destructive, fontSize: 12 }}>The end must be after the start.</Text>}
            </Section>
          </>
        )}

        {step === 1 && (
          <>
            <Section title="Audience" hint="Targeting uses only what people put on their own profile. Signed-out visitors only see ads with no targeting.">
              <View><Label>Ad set name</Label><Field value={s.name} maxLength={80} onChangeText={(v) => setS((x) => ({ ...x, name: v }))} /></View>
              <View><Label>Locations (comma separated, empty = everywhere)</Label><Field value={s.geo} placeholder="Dhaka, Chattogram" onChangeText={(v) => setS((x) => ({ ...x, geo: v }))} /></View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Label>Age from</Label><Field keyboardType="number-pad" value={s.ageMin} onChangeText={(v) => setS((x) => ({ ...x, ageMin: v }))} /></View>
                <View style={{ flex: 1 }}><Label>Age to</Label><Field keyboardType="number-pad" value={s.ageMax} onChangeText={(v) => setS((x) => ({ ...x, ageMax: v }))} /></View>
              </View>
              <View><Label>Gender</Label><Chips value={s.gender} onChange={(v) => setS((x) => ({ ...x, gender: v }))} options={[{ v: 'all', label: 'All' }, { v: 'male', label: 'Men' }, { v: 'female', label: 'Women' }]} /></View>
              <View><Label>Interests (people&apos;s hobbies)</Label><Field value={s.interests} placeholder="football, music, gaming" onChangeText={(v) => setS((x) => ({ ...x, interests: v }))} /></View>
            </Section>
            <Section title="Placements" hint="Where your ads appear. Leaving all on gives the best results for the price.">
              {(Object.keys(PLACEMENT_LABEL) as Placement[]).map((p) => {
                const on = s.placements.includes(p);
                return (
                  <Pressable key={p} onPress={() => setS((x) => ({ ...x, placements: on ? x.placements.filter((y) => y !== p) : [...x.placements, p] }))} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, borderWidth: 2, borderColor: on ? t.primary : 'transparent', backgroundColor: on ? t.primary + '0f' : t.muted, padding: 12 }}>
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: on ? t.primary : t.mutedFg, backgroundColor: on ? t.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{on && <Check size={14} color={t.primaryFg} />}</View>
                    <Text style={{ color: t.foreground, fontWeight: '600' }}>{PLACEMENT_LABEL[p]}</Text>
                  </Pressable>
                );
              })}
            </Section>
            <Section title="Optimisation & delivery">
              <Label>When you get charged</Label>
              <Choice on={s.billingEvent === 'impression'} onPress={() => setS((x) => ({ ...x, billingEvent: 'impression' }))} title="Impressions (per 1,000 views)" hint="Good for awareness" />
              <Choice on={s.billingEvent === 'click'} onPress={() => setS((x) => ({ ...x, billingEvent: 'click' }))} title="Link clicks" hint="Pay only when someone clicks" />
              <Label>Bid strategy</Label>
              <Choice on={s.bidStrategy === 'lowest_cost'} onPress={() => setS((x) => ({ ...x, bidStrategy: 'lowest_cost' }))} title="Lowest cost" hint={`Standard price: ${s.billingEvent === 'click' ? '$0.20 per click' : '$2.00 per 1,000 views'}`} />
              <Choice on={s.bidStrategy === 'bid_cap'} onPress={() => setS((x) => ({ ...x, bidStrategy: 'bid_cap' }))} title="Bid cap" hint="Bid higher to win more often" />
              {s.bidStrategy === 'bid_cap' && <View><Label>{s.billingEvent === 'click' ? 'Price per click ($, min 0.05)' : 'Price per 1,000 views ($, min 0.50)'}</Label><Field keyboardType="decimal-pad" value={s.bid} onChangeText={(v) => setS((x) => ({ ...x, bid: v }))} /></View>}
              <View><Label>Frequency cap (views per person per day)</Label><Field keyboardType="number-pad" value={s.frequencyCap} onChangeText={(v) => setS((x) => ({ ...x, frequencyCap: v }))} /></View>
            </Section>
          </>
        )}

        {step === 2 && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
              {creatives.map((x, i) => (
                <Pressable key={i} onPress={() => setActive(i)} style={{ borderRadius: 999, borderWidth: 1, borderColor: i === active ? t.primary : t.border, backgroundColor: i === active ? t.primary + '1a' : 'transparent', paddingHorizontal: 12, paddingVertical: 5 }}>
                  <Text style={{ color: i === active ? t.primary : t.foreground, fontWeight: '600' }}>Ad {String.fromCharCode(65 + i)}{!x.headline.trim() ? ' •' : ''}</Text>
                </Pressable>
              ))}
              {creatives.length < 5 && <Button size="sm" variant="ghost" icon={<Plus size={16} color={t.foreground} />} title="Add variation (A/B)" onPress={() => { setCreatives((cr) => [...cr, blank()]); setActive(creatives.length); }} />}
            </ScrollView>
            <Section title={`Ad ${String.fromCharCode(65 + active)}`} hint="DualSphere automatically shows more of the variation that gets more clicks.">
              <View><Label>Primary text</Label><Field value={cur.body} maxLength={600} multiline placeholder="Tell people what your ad is about" onChangeText={(v) => setCr(active, { body: v })} /></View>
              <View>
                <Label>Photo or video</Label>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {cur.media.map((m) => (
                    <View key={m.id} style={{ width: 76, height: 76, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: t.border, backgroundColor: t.muted, alignItems: 'center', justifyContent: 'center' }}>
                      {m.type === 'video' ? <Play size={24} color={t.mutedFg} /> : <Image source={{ uri: m.preview }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
                      <Pressable onPress={() => setCr(active, { media: cur.media.filter((x) => x.id !== m.id) })} accessibilityLabel="Remove file" style={{ position: 'absolute', top: 3, right: 3, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', padding: 2 }}><X size={12} color="#fff" /></Pressable>
                    </View>
                  ))}
                  {cur.media.length < 5 && (
                    <Pressable onPress={() => void upload(active)} disabled={cur.uploading} accessibilityLabel="Add photo or video" style={{ width: 76, height: 76, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: t.mutedFg, alignItems: 'center', justifyContent: 'center' }}>
                      {cur.uploading ? <Spinner /> : <ImagePlus size={24} color={t.mutedFg} />}
                    </Pressable>
                  )}
                </View>
              </View>
              <View><Label>Headline</Label><Field value={cur.headline} maxLength={90} placeholder="A short, clear headline" onChangeText={(v) => setCr(active, { headline: v })} /></View>
              <View><Label>Website URL</Label><Field value={cur.linkUrl} placeholder="https://your-site.com" autoCapitalize="none" keyboardType="url" onChangeText={(v) => setCr(active, { linkUrl: v.trim() })} />
                {!!cur.linkUrl && !cur.linkUrl.startsWith('https://') && <Text style={{ color: t.destructive, fontSize: 12 }}>Must start with https://</Text>}</View>
              <View><Label>Call to action</Label><Chips value={cur.cta} onChange={(v) => setCr(active, { cta: v })} options={Object.entries(CTA_LABEL).map(([v, label]) => ({ v, label }))} /></View>
              {creatives.length > 1 && <Button size="sm" variant="ghost" icon={<Trash2 size={16} color={t.destructive} />} textStyle={{ color: t.destructive }} title="Remove this variation" onPress={() => { setCreatives((cr) => cr.filter((_, j) => j !== active)); setActive(0); }} />}
            </Section>
            <Text style={{ color: t.foreground, fontWeight: '700' }}>Ad preview · Feed</Text>
            <AdPreview business={{ name: business?.name ?? '', logoUrl: business?.logoUrl ?? null }} ad={cur} />
          </>
        )}

        <Section title="Summary" right={<Users size={18} color={t.mutedFg} />}>
          <Text style={{ color: t.mutedFg, fontSize: 12 }}>Estimated audience size</Text>
          <Text style={{ color: t.foreground, fontSize: 18, fontWeight: '800' }}>
            {estimate.isLoading ? '…' : estimate.data?.label ?? (estimate.data ? `${estimate.data.lower?.toLocaleString() ?? '0'} – ${estimate.data.upper.toLocaleString()} people` : '—')}
          </Text>
          {estimate.data?.narrow && <Text style={muted}>Your audience is small. Widen locations, ages or interests to reach more people.</Text>}
          <Text style={muted}>Objective: {OBJECTIVES.find((o) => o.v === c.objective)?.label} · Budget: {Number.isFinite(dailyMinor) ? `$${(dailyMinor / 100).toFixed(2)} a day` : '—'}{totalMinor ? ` · $${(totalMinor / 100).toFixed(2)} total` : ''}</Text>
          <Text style={muted}>Placements: {s.placements.map((p) => PLACEMENT_LABEL[p]).join(', ') || '—'} · Charged per {s.billingEvent === 'click' ? 'link click' : '1,000 impressions'}</Text>
        </Section>
      </ScrollView>

      <View style={{ flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: t.border, backgroundColor: t.card }}>
        <Button variant="ghost" icon={<ArrowLeft size={18} color={t.foreground} />} title="Back" disabled={step === 0} onPress={() => setStep((x) => Math.max(0, x - 1))} />
        <View style={{ flex: 1 }} />
        {step < 2 ? (
          <Button title="Next" icon={<ArrowRight size={18} color="#fff" />} disabled={!stepValid[step]} onPress={() => setStep((x) => x + 1)} />
        ) : (
          <>
            <Button variant="secondary" title="Save draft" disabled={!stepValid.every(Boolean) || create.isPending} onPress={() => create.mutate(false)} />
            <Button title="Publish" loading={create.isPending} disabled={!stepValid.every(Boolean)} onPress={() => create.mutate(true)} />
          </>
        )}
      </View>
    </View>
  );
}
