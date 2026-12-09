import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Copy, ImagePlus, MoreHorizontal, Pencil, Play, Plus, ShieldAlert, Sparkles, Square, Trash2, Users, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import {
  AdPreview, type AdSet, Breakdown, BusinessLogo, type Campaign, type Creative, CTA_LABEL, fmtCost, fmtNum, fmtPct, type Metrics, MetricsChart, MetricTiles,
  OBJECTIVE_LABEL, type Placement, PLACEMENT_LABEL, type Range, RangePicker, StatusBadge, targetingSummary, usd, useAudienceEstimate, VerificationBadge,
} from '@/components/ads/ads-bits';
import { pickAdMedia } from '@/components/ads/pick-media';
import { DateField } from '@/components/ads/date-field';
import { Chips, Field, Label } from '@/components/money/pay';
import { BackBar } from '@/components/top-bar';
import { Button, Card, Center, Empty, Sheet, SheetItem, Spinner, Toggle } from '@/components/ui';
import { del, errorMessage, get, patch, post } from '@/lib/api';
import { formatMoney, toMinor } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { uploadAsset } from '@/lib/upload';
import { useToast } from '@/providers/toast';

interface Detail {
  campaign: Campaign & { impressions: number; clicks: number; ctr: number; cpcMinor: number | null };
  business: { id: string; name: string; slug: string; logoUrl: string | null; verification: 'unverified' | 'pending' | 'verified' | 'rejected'; role: string };
  adSets: AdSet[];
  creatives: Creative[];
}
interface Insights {
  totals: Metrics; series: (Metrics & { at: string })[];
  breakdowns: { age: (Metrics & { key: string })[]; gender: (Metrics & { key: string })[]; placement: (Metrics & { key: string })[] };
  byCreative: Record<string, Metrics>; byAdSet: Record<string, Metrics>;
}
const EMPTY: Metrics = { impressions: 0, reach: 0, clicks: 0, spendMinor: 0, ctr: 0, cpcMinor: null, cpmMinor: null, frequency: 0 };
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

function MiniMetrics({ m }: { m: Metrics }) {
  const { c } = useTheme();
  return (
    <Text style={{ color: c.mutedFg, fontSize: 12 }}>
      {fmtNum(m.impressions)} impressions · {fmtNum(m.reach)} reach · {fmtNum(m.clicks)} clicks · {fmtPct(m.ctr)} CTR · {fmtCost(m.cpcMinor)} CPC · <Text style={{ color: c.foreground, fontWeight: '600' }}>{usd(m.spendMinor)} spent</Text>
    </Text>
  );
}

/** Campaign detail (FrontDS /ads/[campaignId]): controls, results, breakdowns, ad sets and ads. */
export default function CampaignScreen() {
  const { c: t } = useTheme();
  const { campaignId } = useLocalSearchParams<{ campaignId: string }>();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [range, setRange] = useState<Range>('7d');
  const [editCampaign, setEditCampaign] = useState(false);
  const [setDialog, setSetDialog] = useState<{ set: AdSet | null } | null>(null);
  const [adDialog, setAdDialog] = useState<{ adSetId: string; creative: Creative | null } | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { data, isLoading, error, refetch, isRefetching } = useQuery({ queryKey: ['campaign', campaignId], queryFn: () => get<Detail>(`/ads/campaigns/${campaignId}`), refetchInterval: 60_000 });
  const insights = useQuery({ queryKey: ['campaign-insights', campaignId, range], queryFn: () => get<Insights>(`/ads/campaigns/${campaignId}/insights?range=${range}`), refetchInterval: 60_000 });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['campaign', campaignId] }); void qc.invalidateQueries({ queryKey: ['campaign-insights', campaignId] }); void qc.invalidateQueries({ queryKey: ['ads-insights'] }); };
  const act = useMutation({
    mutationFn: ({ url, method = 'post', body }: { url: string; method?: 'post' | 'del'; body?: unknown }) => (method === 'del' ? del(url) : post(url, body)),
    onSuccess: () => { toast('Updated', 'success'); refresh(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const duplicate = useMutation({
    mutationFn: () => post<{ campaign: { id: string } }>(`/ads/campaigns/${campaignId}/duplicate`),
    onSuccess: ({ campaign }) => { toast('Copied as a draft', 'success'); void qc.invalidateQueries({ queryKey: ['ads-insights'] }); router.push(`/ads/${campaign.id}`); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => del<{ deleted: boolean }>(`/ads/campaigns/${campaignId}`),
    onSuccess: (r) => { toast(r.deleted ? 'Campaign deleted' : 'Campaign ended and archived', 'success'); setConfirmDelete(false); void qc.invalidateQueries({ queryKey: ['ads-insights'] }); router.back(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (isLoading) return <View style={{ flex: 1, backgroundColor: t.background }}><BackBar title="Campaign" /><Center><Spinner size="large" /></Center></View>;
  if (error || !data) return <View style={{ flex: 1, backgroundColor: t.background }}><BackBar title="Campaign" /><Empty title="Campaign not found" /></View>;
  const c = data.campaign;
  const canEdit = data.business.role !== 'analyst';
  const ended = c.status === 'completed' || !!c.archivedAt;
  const ins = insights.data;
  const status = (action: 'pause' | 'resume' | 'submit' | 'end') => act.mutate({ url: `/ads/campaigns/${campaignId}/status`, body: { action } });
  const muted = { color: t.mutedFg, fontSize: 12 } as const;

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <BackBar title={c.name} right={canEdit ? <Pressable onPress={() => setMenu(true)} hitSlop={8} accessibilityLabel="More" style={{ padding: 6 }}><MoreHorizontal size={22} color={t.foreground} /></Pressable> : undefined} />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); void insights.refetch(); }} tintColor={t.primary} />}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BusinessLogo b={data.business} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}><Text style={{ color: t.foreground, fontSize: 17, fontWeight: '800' }}>{c.name}</Text><StatusBadge status={c.status} /></View>
            <Text style={muted}>{data.business.name} · {OBJECTIVE_LABEL[c.objective] ?? c.objective}</Text>
            <VerificationBadge v={data.business.verification} />
          </View>
        </View>

        {!!c.pauseReason && c.status === 'paused' && <Text style={{ borderRadius: 10, padding: 10, fontSize: 13, overflow: 'hidden', color: c.staffPaused ? t.destructive : t.warning, backgroundColor: (c.staffPaused ? t.destructive : t.warning) + '1a' }}>{c.pauseReason}</Text>}
        {c.status === 'pending_review' && <Text style={{ borderRadius: 10, padding: 10, fontSize: 13, overflow: 'hidden', color: t.foreground, backgroundColor: t.muted }}>This campaign starts automatically as soon as your business page is approved to run ads. Apply from Ads Manager.</Text>}

        {canEdit && (
          <Card style={{ padding: 12, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {c.status === 'draft' || c.status === 'rejected' ? <Button size="sm" title="Publish" loading={act.isPending} onPress={() => status('submit')} /> : !ended && (
                <>
                  <Toggle value={c.status === 'active' || c.status === 'pending_review'} disabled={c.staffPaused || act.isPending} onValueChange={(v) => status(v ? 'resume' : 'pause')} />
                  <Text style={{ color: t.foreground, fontWeight: '600' }}>{c.status === 'active' ? 'On' : c.status === 'pending_review' ? 'On (waiting)' : 'Off'}</Text>
                </>
              )}
              <View style={{ flex: 1 }} />
              {!ended && <Button size="sm" variant="secondary" icon={<Pencil size={16} color={t.foreground} />} title="Edit" onPress={() => setEditCampaign(true)} />}
            </View>
            <Text style={muted}>
              {formatMoney(c.dailyBudgetMinor, c.currency)}/day · today {formatMoney(c.todaySpentMinor, c.currency)}{c.totalBudgetMinor != null ? ` · limit ${formatMoney(c.totalBudgetMinor, c.currency)}` : ''} · spent {formatMoney(c.spentMinor, c.currency)}
              {c.endsAt ? ` · ends ${new Date(c.endsAt).toLocaleDateString()}` : ''}
            </Text>
          </Card>
        )}

        <Text style={{ color: t.foreground, fontWeight: '800', fontSize: 16 }}>Results</Text>
        <RangePicker value={range} onChange={setRange} />
        {ins ? (
          <>
            <MetricTiles m={ins.totals} />
            <MetricsChart series={ins.series} hourly={range === 'today'} />
            <Breakdown title="By age" rows={ins.breakdowns.age} />
            <Breakdown title="By gender" rows={ins.breakdowns.gender} />
            <Breakdown title="By placement" rows={ins.breakdowns.placement} labels={PLACEMENT_LABEL} />
          </>
        ) : <Spinner />}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
          <Text style={{ color: t.foreground, fontWeight: '800', fontSize: 16 }}>Ad sets &amp; ads</Text>
          {canEdit && !ended && <Button size="sm" variant="secondary" icon={<Plus size={16} color={t.foreground} />} title="New ad set" onPress={() => setSetDialog({ set: null })} />}
        </View>
        {data.adSets.map((s) => {
          const ads = data.creatives.filter((cr) => cr.adSetId === s.id);
          return (
            <Card key={s.id} style={{ padding: 12, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                {canEdit && !ended && <Toggle value={s.status === 'active'} onValueChange={(v) => act.mutate({ url: `/ads/adsets/${s.id}/status`, body: { action: v ? 'resume' : 'pause' } })} />}
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: t.foreground, fontWeight: '700' }}>{s.name}</Text>{s.status === 'paused' && <StatusBadge status="paused" />}</View>
                  <Text style={muted}>{targetingSummary(s.targeting)}</Text>
                  <Text style={muted}>
                    {s.placements.map((p) => PLACEMENT_LABEL[p]).join(', ')} · {s.billingEvent === 'click' ? `per click ${formatMoney(s.bidCpcMinor ?? 20)}` : `${formatMoney(s.bidCpmMinor)} per 1,000 views`} ({s.bidStrategy === 'bid_cap' ? 'bid cap' : 'lowest cost'}) · max {s.frequencyCap}/person/day
                  </Text>
                  <MiniMetrics m={ins?.byAdSet[s.id] ?? EMPTY} />
                </View>
              </View>
              {canEdit && !ended && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button size="sm" variant="ghost" icon={<Pencil size={15} color={t.foreground} />} title="Edit ad set" onPress={() => setSetDialog({ set: s })} />
                  {data.adSets.length > 1 && <Button size="sm" variant="ghost" icon={<Trash2 size={15} color={t.destructive} />} title="Delete" textStyle={{ color: t.destructive }} onPress={() => act.mutate({ url: `/ads/adsets/${s.id}`, method: 'del' })} />}
                </View>
              )}
              <View style={{ borderRadius: 12, borderWidth: 1, borderColor: t.border }}>
                {ads.map((cr, i) => {
                  const m = cr.media[0];
                  return (
                    <View key={cr.id} style={{ padding: 10, gap: 6, borderTopWidth: i ? 1 : 0, borderColor: t.border }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View style={{ width: 52, height: 52, borderRadius: 10, overflow: 'hidden', backgroundColor: t.muted, alignItems: 'center', justifyContent: 'center' }}>
                          {m ? (m.type === 'video' ? <Play size={20} color={t.mutedFg} /> : <Image source={{ uri: m.url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />) : <Text style={muted}>{cr.label}</Text>}
                        </View>
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                            <Text style={{ color: t.foreground, backgroundColor: t.muted, borderRadius: 4, paddingHorizontal: 4, fontSize: 11, fontWeight: '700', overflow: 'hidden' }}>{cr.label}</Text>
                            <Text numberOfLines={1} style={{ color: t.foreground, fontWeight: '600', flexShrink: 1 }}>{cr.headline}</Text>
                            <StatusBadge status={cr.status} />
                            {cr.source === 'ai' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><Sparkles size={12} color={t.primary} /><Text style={{ color: t.primary, fontSize: 11 }}>AI</Text></View>}
                          </View>
                        </View>
                        {canEdit && !ended && (cr.status === 'approved' || cr.status === 'paused') && (
                          <Toggle value={cr.status === 'approved'} onValueChange={(v) => act.mutate({ url: `/ads/creatives/${cr.id}/status`, body: { action: v ? 'resume' : 'pause' } })} />
                        )}
                      </View>
                      <MiniMetrics m={ins?.byCreative[cr.id] ?? EMPTY} />
                      {!!cr.reviewReason && <Text style={muted}>{cr.reviewReason}</Text>}
                      {cr.status === 'rejected' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><ShieldAlert size={14} color={t.destructive} /><Text style={{ color: t.destructive, fontSize: 12 }}>Taken down by DualSphere staff</Text></View>}
                      {cr.claimsToVerify.length > 0 && (
                        <View style={{ gap: 4 }}>
                          <Text style={muted}>Claims: {cr.claimsToVerify.join(', ')}</Text>
                          {cr.claimsConfirmed ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><CheckCircle2 size={14} color="#10b981" /><Text style={{ color: '#10b981', fontSize: 12 }}>confirmed</Text></View>
                            : canEdit && <Button size="sm" variant="secondary" title="I confirm these are true" onPress={() => act.mutate({ url: `/ads/creatives/${cr.id}/confirm-claims` })} style={{ alignSelf: 'flex-start' }} />}
                        </View>
                      )}
                      {canEdit && !ended && cr.status !== 'rejected' && (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <Button size="sm" variant="ghost" icon={<Pencil size={15} color={t.foreground} />} title="Edit ad" onPress={() => setAdDialog({ adSetId: s.id, creative: cr })} />
                          {cr.impressions === 0 && data.creatives.length > 1 && <Button size="sm" variant="ghost" icon={<Trash2 size={15} color={t.destructive} />} title="Delete" textStyle={{ color: t.destructive }} onPress={() => act.mutate({ url: `/ads/creatives/${cr.id}`, method: 'del' })} />}
                        </View>
                      )}
                    </View>
                  );
                })}
                {ads.length === 0 && <Text style={[muted, { padding: 10 }]}>No ads in this ad set yet.</Text>}
              </View>
              {canEdit && !ended && <Button size="sm" variant="ghost" icon={<Plus size={16} color={t.foreground} />} title="Add ad" onPress={() => setAdDialog({ adSetId: s.id, creative: null })} style={{ alignSelf: 'flex-start' }} />}
            </Card>
          );
        })}
      </ScrollView>

      <Sheet open={menu} onClose={() => setMenu(false)} title={c.name}>
        <SheetItem icon={<Copy size={20} color={t.foreground} />} label="Duplicate" onPress={() => { setMenu(false); duplicate.mutate(); }} />
        {!ended && <SheetItem icon={<Square size={20} color={t.foreground} />} label="End campaign" onPress={() => { setMenu(false); status('end'); }} />}
        <SheetItem icon={<Trash2 size={20} color={t.destructive} />} label="Delete" danger onPress={() => { setMenu(false); setConfirmDelete(true); }} />
      </Sheet>
      {editCampaign && <CampaignSheet c={c} onClose={() => setEditCampaign(false)} onSaved={refresh} />}
      {setDialog && <AdSetSheet campaignId={campaignId} set={setDialog.set} onClose={() => setSetDialog(null)} onSaved={refresh} />}
      {adDialog && <CreativeSheet adSetId={adDialog.adSetId} creative={adDialog.creative} business={data.business} onClose={() => setAdDialog(null)} onSaved={refresh} />}
      <Sheet open={confirmDelete} onClose={() => !remove.isPending && setConfirmDelete(false)} title={`Delete “${c.name}”?`}>
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ color: t.mutedFg, fontSize: 13, lineHeight: 18 }}>{c.spentMinor > 0 || c.impressions > 0 ? 'It has already run, so it will be ended and archived — its results stay in your reports and billing.' : 'The campaign, its ad sets and ads will be deleted.'}</Text>
          <Button variant="destructive" title="Delete" loading={remove.isPending} onPress={() => remove.mutate()} />
        </View>
      </Sheet>
    </View>
  );
}

function CampaignSheet({ c, onClose, onSaved }: { c: Campaign; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ name: c.name, daily: String(c.dailyBudgetMinor / 100), total: c.totalBudgetMinor ? String(c.totalBudgetMinor / 100) : '', startsAt: new Date(c.startsAt) as Date | null, endsAt: c.endsAt ? new Date(c.endsAt) : null });
  const save = useMutation({
    mutationFn: () => patch(`/ads/campaigns/${c.id}`, {
      name: f.name.trim(), dailyBudgetMinor: toMinor(f.daily), totalBudgetMinor: f.total ? toMinor(f.total) : null,
      ...(f.startsAt ? { startsAt: f.startsAt.toISOString() } : {}), endsAt: f.endsAt ? f.endsAt.toISOString() : null,
    }),
    onSuccess: () => { toast('Campaign updated', 'success'); onSaved(); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const started = new Date(c.startsAt) <= new Date();
  return (
    <Sheet open onClose={() => !save.isPending && onClose()} title="Edit campaign" scroll>
      <View style={{ padding: 16, gap: 10 }}>
        <View><Label>Name</Label><Field value={f.name} maxLength={80} onChangeText={(v) => setF((x) => ({ ...x, name: v }))} /></View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Label>Daily budget ($)</Label><Field keyboardType="decimal-pad" value={f.daily} onChangeText={(v) => setF((x) => ({ ...x, daily: v }))} /></View>
          <View style={{ flex: 1 }}><Label>Total limit ($, optional)</Label><Field keyboardType="decimal-pad" value={f.total} onChangeText={(v) => setF((x) => ({ ...x, total: v }))} /></View>
        </View>
        {!started && <View><Label>Start</Label><DateField value={f.startsAt} onChange={(d) => setF((x) => ({ ...x, startsAt: d }))} placeholder="Start now" /></View>}
        <View><Label>End (optional)</Label><DateField value={f.endsAt} min={f.startsAt} onChange={(d) => setF((x) => ({ ...x, endsAt: d }))} placeholder="Run continuously" /></View>
        <Button title="Save" loading={save.isPending} disabled={f.name.trim().length < 2 || !Number.isFinite(toMinor(f.daily))} onPress={() => save.mutate()} />
      </View>
    </Sheet>
  );
}

function AdSetSheet({ campaignId, set, onClose, onSaved }: { campaignId: string; set: AdSet | null; onClose: () => void; onSaved: () => void }) {
  const { c: t } = useTheme();
  const toast = useToast();
  const tg = set?.targeting ?? {};
  const [s, setS] = useState({
    name: set?.name ?? 'New ad set', geo: (tg.geo ?? []).join(', '), ageMin: String(tg.ageMin ?? 18), ageMax: String(tg.ageMax ?? 65),
    gender: (tg.genders?.length === 1 ? tg.genders[0] : 'all') as 'all' | 'male' | 'female', interests: (tg.interests ?? []).join(', '),
    placements: set?.placements ?? (['feed', 'sidebar', 'reels'] as Placement[]), billingEvent: set?.billingEvent ?? 'impression',
    bidStrategy: set?.bidStrategy ?? 'lowest_cost', bid: set ? String(((set.billingEvent === 'click' ? set.bidCpcMinor : set.bidCpmMinor) ?? 0) / 100) : '', frequencyCap: String(set?.frequencyCap ?? 3),
  });
  const targeting = { geo: list(s.geo), ageMin: Number(s.ageMin) || 18, ageMax: Number(s.ageMax) || 65, interests: list(s.interests), genders: s.gender === 'all' ? [] : [s.gender] };
  const estimate = useAudienceEstimate(targeting);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: s.name, targeting, placements: s.placements, billingEvent: s.billingEvent, bidStrategy: s.bidStrategy, frequencyCap: Number(s.frequencyCap) || 3,
        ...(s.bidStrategy === 'bid_cap' ? (s.billingEvent === 'click' ? { bidCpcMinor: toMinor(s.bid) } : { bidCpmMinor: toMinor(s.bid) }) : {}),
      };
      return set ? patch(`/ads/adsets/${set.id}`, body) : post(`/ads/campaigns/${campaignId}/adsets`, body);
    },
    onSuccess: () => { toast(set ? 'Ad set updated' : 'Ad set added — now add ads to it', 'success'); onSaved(); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open onClose={() => !save.isPending && onClose()} title={set ? 'Edit ad set' : 'New ad set'} full scroll>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: t.mutedFg, fontSize: 13 }}>Who sees your ads, where, and how you pay.</Text>
        <View><Label>Name</Label><Field value={s.name} maxLength={80} onChangeText={(v) => setS((x) => ({ ...x, name: v }))} /></View>
        <View><Label>Locations (empty = everywhere)</Label><Field value={s.geo} placeholder="Dhaka, Sylhet" onChangeText={(v) => setS((x) => ({ ...x, geo: v }))} /></View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Label>Age from</Label><Field keyboardType="number-pad" value={s.ageMin} onChangeText={(v) => setS((x) => ({ ...x, ageMin: v }))} /></View>
          <View style={{ flex: 1 }}><Label>Age to</Label><Field keyboardType="number-pad" value={s.ageMax} onChangeText={(v) => setS((x) => ({ ...x, ageMax: v }))} /></View>
        </View>
        <Chips value={s.gender} onChange={(v) => setS((x) => ({ ...x, gender: v }))} options={[{ v: 'all', label: 'All genders' }, { v: 'male', label: 'Men' }, { v: 'female', label: 'Women' }]} />
        <View><Label>Interests</Label><Field value={s.interests} placeholder="football, music" onChangeText={(v) => setS((x) => ({ ...x, interests: v }))} /></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Users size={14} color={t.mutedFg} /><Text style={{ color: t.mutedFg, fontSize: 12 }}>{estimate.data?.label ?? (estimate.data ? `${estimate.data.lower?.toLocaleString() ?? '0'} – ${estimate.data.upper.toLocaleString()} people` : '…')}</Text></View>
        <View>
          <Label>Placements</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(Object.keys(PLACEMENT_LABEL) as Placement[]).map((p) => {
              const on = s.placements.includes(p);
              return (
                <Pressable key={p} onPress={() => setS((x) => ({ ...x, placements: on ? x.placements.filter((y) => y !== p) : [...x.placements, p] }))} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={{ borderRadius: 999, borderWidth: 1, borderColor: on ? t.primary : t.border, backgroundColor: on ? t.primary + '1a' : 'transparent', paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ color: on ? t.primary : t.foreground, fontWeight: '600', fontSize: 13 }}>{on ? '✓ ' : ''}{PLACEMENT_LABEL[p]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View><Label>Charged per</Label><Chips value={s.billingEvent} onChange={(v) => setS((x) => ({ ...x, billingEvent: v }))} options={[{ v: 'impression', label: '1,000 impressions' }, { v: 'click', label: 'Link click' }]} /></View>
        <View><Label>Bid strategy</Label><Chips value={s.bidStrategy} onChange={(v) => setS((x) => ({ ...x, bidStrategy: v }))} options={[{ v: 'lowest_cost', label: 'Lowest cost' }, { v: 'bid_cap', label: 'Bid cap' }]} /></View>
        {s.bidStrategy === 'bid_cap' && <View><Label>{s.billingEvent === 'click' ? 'Price per click ($)' : 'Price per 1,000 views ($)'}</Label><Field keyboardType="decimal-pad" value={s.bid} onChangeText={(v) => setS((x) => ({ ...x, bid: v }))} /></View>}
        <View><Label>Frequency cap / person / day</Label><Field keyboardType="number-pad" value={s.frequencyCap} onChangeText={(v) => setS((x) => ({ ...x, frequencyCap: v }))} /></View>
        <Button title="Save" loading={save.isPending} disabled={!s.placements.length} onPress={() => save.mutate()} />
      </View>
    </Sheet>
  );
}

type MediaItem = { id: string; url?: string; preview?: string; type: string };
function CreativeSheet({ adSetId, creative, business, onClose, onSaved }: { adSetId: string; creative: Creative | null; business: { name: string; logoUrl: string | null }; onClose: () => void; onSaved: () => void }) {
  const { c: t } = useTheme();
  const toast = useToast();
  const [f, setF] = useState({ headline: creative?.headline ?? '', body: creative?.body ?? '', cta: creative?.cta ?? 'learn_more', linkUrl: creative?.linkUrl ?? '', claimsConfirmed: creative?.claimsConfirmed ?? false });
  const [media, setMedia] = useState<MediaItem[]>(creative?.media ?? []);
  const [uploading, setUploading] = useState(false);
  const upload = async () => {
    const assets = await pickAdMedia(5 - media.length, toast);
    if (!assets?.length) return;
    setUploading(true);
    try {
      const done = await Promise.all(assets.map(async (a) => { const m = await uploadAsset(a, 'ad'); return { id: m.id, preview: a.uri, type: a.type === 'video' ? 'video' : 'image' }; }));
      setMedia((cur) => [...cur, ...done]);
    } catch (e) { toast(errorMessage(e), 'error'); } finally { setUploading(false); }
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { headline: f.headline, body: f.body, cta: f.cta, linkUrl: f.linkUrl || null, mediaIds: media.map((m) => m.id), claimsConfirmed: f.claimsConfirmed };
      return creative ? patch(`/ads/creatives/${creative.id}`, body) : post(`/ads/adsets/${adSetId}/creatives`, { creatives: [body] });
    },
    onSuccess: () => { toast(creative ? 'Ad updated' : 'Ad added', 'success'); onSaved(); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open onClose={() => !save.isPending && onClose()} title={creative ? 'Edit ad' : 'New ad'} full scroll>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: t.mutedFg, fontSize: 13 }}>Ads that break the advertising policy are refused automatically.</Text>
        <View><Label>Primary text</Label><Field value={f.body} maxLength={600} multiline onChangeText={(v) => setF((x) => ({ ...x, body: v }))} /></View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {media.map((m) => (
            <View key={m.id} style={{ width: 64, height: 64, borderRadius: 10, overflow: 'hidden', borderWidth: 1, borderColor: t.border, backgroundColor: t.muted, alignItems: 'center', justifyContent: 'center' }}>
              {m.type === 'video' ? <Play size={20} color={t.mutedFg} /> : <Image source={{ uri: m.preview ?? m.url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />}
              <Pressable onPress={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))} accessibilityLabel="Remove file" style={{ position: 'absolute', top: 2, right: 2, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.6)', padding: 2 }}><X size={12} color="#fff" /></Pressable>
            </View>
          ))}
          {media.length < 5 && (
            <Pressable onPress={() => void upload()} disabled={uploading} accessibilityLabel="Add photo or video" style={{ width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: t.mutedFg, alignItems: 'center', justifyContent: 'center' }}>
              {uploading ? <Spinner /> : <ImagePlus size={22} color={t.mutedFg} />}
            </Pressable>
          )}
        </View>
        <View><Label>Headline</Label><Field value={f.headline} maxLength={90} onChangeText={(v) => setF((x) => ({ ...x, headline: v }))} /></View>
        <View><Label>Website URL</Label><Field value={f.linkUrl} placeholder="https://" autoCapitalize="none" keyboardType="url" onChangeText={(v) => setF((x) => ({ ...x, linkUrl: v.trim() }))} /></View>
        <View><Label>Call to action</Label><Chips value={f.cta} onChange={(v) => setF((x) => ({ ...x, cta: v }))} options={Object.entries(CTA_LABEL).map(([v, label]) => ({ v, label }))} /></View>
        <AdPreview business={business} ad={{ ...f, media }} />
        <Button title="Save" loading={save.isPending} disabled={uploading || !f.headline.trim() || (!!f.linkUrl && !f.linkUrl.startsWith('https://'))} onPress={() => save.mutate()} />
      </View>
    </Sheet>
  );
}
