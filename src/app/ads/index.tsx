import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Copy, Megaphone, MoreHorizontal, Pencil, Plus, Send, Sparkles, Trash2, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import {
  type Business, BusinessLogo, type Campaign, CATEGORIES, categoryLabel, fmtCost, fmtNum, fmtPct, type Metrics, MetricsChart, MetricTiles,
  OBJECTIVE_LABEL, PageBadgeIcon, Pills, type Range, RangePicker, StatusBadge, usd, useMyBusinesses, VerificationBadge,
} from '@/components/ads/ads-bits';
import { Chips, Field, Label, TopUpSheet } from '@/components/money/pay';
import { BackBar } from '@/components/top-bar';
import { Button, Card, Center, Empty, Sheet, SheetItem, Spinner, Toggle } from '@/components/ui';
import { del, errorMessage, get, post } from '@/lib/api';
import { formatMoney } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

type Row = Campaign & { adSets: number; ads: number; metrics: Metrics };
interface Insights { range: Range; totals: Metrics; series: (Metrics & { at: string })[]; balanceMinor: number; campaigns: Row[] }
interface Billing { balanceMinor: number; payments: { id: string; amountMinor: number; status: string; provider: string; createdAt: string }[]; dailySpend: { day: string; spendMinor: number }[] }

/** Results: clicks for click objectives, reach for awareness, impressions otherwise. */
function result(c: Row) {
  if (['traffic', 'messages', 'leads', 'sales'].includes(c.objective)) return { n: c.metrics.clicks, label: 'Link clicks' };
  if (c.objective === 'awareness') return { n: c.metrics.reach, label: 'Reach' };
  return { n: c.metrics.impressions, label: 'Impressions' };
}

/** Ads Manager (FrontDS /ads): business pages, campaigns with results, billing. */
export default function AdsManager() {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const params = useLocalSearchParams<{ b?: string }>();
  const [createOpen, setCreateOpen] = useState(false);
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');

  const { data, isLoading, refetch, isRefetching } = useMyBusinesses(!!user);
  const list = data?.businesses ?? [];
  const selected = list.find((b) => b.id === params.b) ?? list[0];
  const verify = useMutation({
    mutationFn: () => post(`/business/${selected!.id}/verification`),
    onSuccess: () => { toast('Application sent — DualSphere will review your page', 'success'); void qc.invalidateQueries({ queryKey: ['my-businesses'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => del(`/business/${selected!.id}`, { confirmName }),
    onSuccess: () => { toast('Business page deleted', 'success'); setDeleteOpen(false); setConfirmName(''); router.setParams({ b: undefined }); void qc.invalidateQueries({ queryKey: ['my-businesses'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const canEdit = !!selected && selected.role !== 'analyst';
  const cur = selected?.currency ?? 'USD';
  const muted = { color: c.mutedFg, fontSize: 13, lineHeight: 18 } as const;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Ads Manager" right={<Pressable onPress={() => setCreateOpen(true)} hitSlop={8} accessibilityLabel="New business page" style={{ padding: 6 }}><Plus size={22} color={c.foreground} /></Pressable>} />
      {isLoading ? <Center><Spinner size="large" /></Center> : list.length === 0 ? (
        <Empty icon={<Megaphone size={36} color={c.mutedFg} />} title="Start advertising">
          <Text style={[muted, { textAlign: 'center' }]}>Create a business page first — every ad runs under it.</Text>
          <Button title="Create business page" onPress={() => setCreateOpen(true)} />
        </Empty>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); void qc.invalidateQueries({ queryKey: ['ads-insights'] }); }} tintColor={c.primary} />}>
          {list.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
              {list.map((b) => {
                const on = b.id === selected?.id;
                return (
                  <Pressable key={b.id} onPress={() => router.setParams({ b: b.id })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primary + '1a' : c.card, paddingLeft: 4, paddingRight: 12, paddingVertical: 4 }}>
                    <BusinessLogo b={b} size={22} round />
                    <Text style={{ color: on ? c.primary : c.foreground, fontWeight: '600' }}>{b.name}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {selected && (
            <Card style={{ padding: 14, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <BusinessLogo b={selected} size={52} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Pressable onPress={() => router.push(`/business/${selected.slug}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 17, fontWeight: '800', flexShrink: 1 }}>{selected.name}</Text>
                    <PageBadgeIcon badge={selected.badge} />
                  </Pressable>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}><VerificationBadge v={selected.verification} />{selected.isSuspended && <StatusBadge status="rejected" />}</View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: c.mutedFg, fontSize: 11, textTransform: 'uppercase' }}>Ad balance</Text>
                  <Text style={{ color: c.foreground, fontSize: 18, fontWeight: '800' }}>{formatMoney(selected.adBalanceMinor ?? 0, cur)}</Text>
                </View>
              </View>
              {selected.verification === 'rejected' && !!selected.verificationNote && <Text style={{ color: c.destructive, fontSize: 12 }}>{selected.verificationNote}</Text>}
              {selected.isSuspended && <Text style={{ color: c.destructive, fontSize: 12 }}>Suspended: {selected.suspendedReason}</Text>}
              {canEdit && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button size="sm" variant="secondary" icon={<Wallet size={16} color={c.foreground} />} title="Add funds" onPress={() => setTopUpOpen(true)} />
                  {(selected.verification === 'unverified' || selected.verification === 'rejected') && selected.role === 'owner' && (
                    <Button size="sm" icon={<Send size={16} color="#fff" />} title="Apply to run ads" loading={verify.isPending} onPress={() => verify.mutate()} />
                  )}
                  {selected.role === 'owner' && <Button size="sm" variant="ghost" icon={<Trash2 size={16} color={c.destructive} />} title="Delete page" textStyle={{ color: c.destructive }} onPress={() => setDeleteOpen(true)} />}
                </View>
              )}
            </Card>
          )}

          {selected && selected.verification !== 'verified' && (
            <View style={{ borderRadius: 12, borderWidth: 1, borderColor: c.warning + '55', backgroundColor: c.warning + '1a', padding: 12 }}>
              <Text style={{ color: c.warning, fontSize: 13, lineHeight: 18 }}>
                {selected.verification === 'pending'
                  ? "Your page's application is being reviewed. You can create campaigns and add funds now — they start automatically once the page is approved."
                  : 'To run ads, apply with your business page. After DualSphere approves the page, every funded campaign runs right away — no approval per ad.'}
              </Text>
            </View>
          )}

          {selected && <Manager key={selected.id} business={selected} canEdit={canEdit} onTopUp={() => setTopUpOpen(true)} />}
        </ScrollView>
      )}

      <CreateBusiness open={createOpen} onClose={() => setCreateOpen(false)} onCreated={(id) => router.setParams({ b: id })} />
      <Sheet open={deleteOpen} onClose={() => !remove.isPending && setDeleteOpen(false)} title={`Delete ${selected?.name ?? ''}?`}>
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={muted}>
            The page disappears and all its campaigns stop. {selected && (selected.adBalanceMinor ?? 0) > 0 ? `Its remaining ad balance (${formatMoney(selected.adBalanceMinor ?? 0)}) stays on record — contact support to get it refunded.` : ''} Type the business name to confirm.
          </Text>
          <Field value={confirmName} onChangeText={setConfirmName} placeholder={selected?.name} autoCorrect={false} />
          <Button variant="destructive" title="Delete page" loading={remove.isPending} disabled={confirmName.trim() !== selected?.name} onPress={() => remove.mutate()} />
        </View>
      </Sheet>
      <TopUpSheet business={topUpOpen && selected ? { id: selected.id, name: selected.name } : null} onClose={() => setTopUpOpen(false)} />
    </View>
  );
}

function CreateBusiness({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: '', slug: '', category: 'retail', website: '', description: '' });
  const create = useMutation({
    mutationFn: () => post<{ business: Business }>('/business', { name: f.name.trim(), slug: f.slug, category: f.category, description: f.description, ...(f.website.trim() ? { website: f.website.trim() } : {}) }),
    onSuccess: ({ business }) => {
      toast('Business page created', 'success'); void qc.invalidateQueries({ queryKey: ['my-businesses'] });
      setF({ name: '', slug: '', category: 'retail', website: '', description: '' }); onClose(); onCreated(business.id);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={open} onClose={() => !create.isPending && onClose()} title="Create a business page" scroll>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: c.mutedFg, fontSize: 13 }}>Ads always run from a business page and show its name. DualSphere staff verify it before ads go live.</Text>
        <View><Label>Business name</Label><Field value={f.name} maxLength={60} onChangeText={(v) => setF((x) => ({ ...x, name: v }))} /></View>
        <View><Label>Link</Label><Field value={f.slug} maxLength={32} placeholder="my-shop" autoCapitalize="none" autoCorrect={false} onChangeText={(v) => setF((x) => ({ ...x, slug: v.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} /></View>
        <View><Label>Category</Label><Chips value={f.category} onChange={(v) => setF((x) => ({ ...x, category: v }))} options={CATEGORIES.map((k) => ({ v: k, label: categoryLabel(k) }))} /></View>
        <View><Label>Website (https)</Label><Field value={f.website} placeholder="https://" autoCapitalize="none" keyboardType="url" onChangeText={(v) => setF((x) => ({ ...x, website: v }))} /></View>
        <View><Label>About</Label><Field value={f.description} maxLength={1000} multiline onChangeText={(v) => setF((x) => ({ ...x, description: v }))} /></View>
        <Button title="Create" loading={create.isPending} disabled={f.name.trim().length < 2 || f.slug.length < 3} onPress={() => create.mutate()} />
      </View>
    </Sheet>
  );
}

function Manager({ business, canEdit, onTopUp }: { business: Business; canEdit: boolean; onTopUp: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<'campaigns' | 'billing'>('campaigns');
  const [range, setRange] = useState<Range>('7d');
  const [menu, setMenu] = useState<Row | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const insights = useQuery({ queryKey: ['ads-insights', business.id, range], queryFn: () => get<Insights>(`/ads/insights?businessId=${business.id}&range=${range}`), refetchInterval: 60_000 });
  const billing = useQuery({ queryKey: ['ads-billing', business.id], queryFn: () => get<Billing>(`/ads/billing?businessId=${business.id}`), enabled: tab === 'billing' && business.role !== 'analyst' });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['ads-insights', business.id] }); void qc.invalidateQueries({ queryKey: ['my-businesses'] }); };
  const toggle = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'submit' }) => post(`/ads/campaigns/${id}/status`, { action }),
    onSuccess: (_r, v) => { toast(v.action === 'pause' ? 'Campaign turned off' : 'Campaign turned on', 'success'); refresh(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => post<{ campaign: { id: string } }>(`/ads/campaigns/${id}/duplicate`),
    onSuccess: ({ campaign }) => { toast('Copied as a draft', 'success'); refresh(); router.push(`/ads/${campaign.id}`); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del<{ deleted: boolean; archived: boolean }>(`/ads/campaigns/${id}`),
    onSuccess: (r) => { toast(r.deleted ? 'Campaign deleted' : 'Campaign ended and archived — its results stay in your reports', 'success'); setDeleting(null); refresh(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const rows = insights.data?.campaigns ?? [];
  const muted = { color: c.mutedFg, fontSize: 12 } as const;

  return (
    <View style={{ gap: 12 }}>
      <Pills value={tab} onChange={setTab} options={[{ v: 'campaigns', label: 'Campaigns' }, { v: 'billing', label: 'Billing' }]} />
      {tab === 'campaigns' && (
        <>
          {canEdit && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button style={{ flex: 1 }} icon={<Plus size={18} color="#fff" />} title="Create campaign" onPress={() => router.push(`/ads/new?b=${business.id}`)} />
              <Button style={{ flex: 1 }} variant="secondary" icon={<Sparkles size={18} color={c.foreground} />} title="AI Ad Studio" onPress={() => router.push(`/ads/studio?b=${business.id}`)} />
            </View>
          )}
          <RangePicker value={range} onChange={setRange} />
          {insights.data && <MetricTiles m={insights.data.totals} />}
          {insights.data && <MetricsChart series={insights.data.series} hourly={range === 'today'} />}
          {insights.isLoading && <Spinner />}
          {insights.data && rows.length === 0 && <Text style={{ color: c.mutedFg, textAlign: 'center', padding: 16 }}>No campaigns yet.{canEdit ? ' Tap “Create campaign” to make your first one.' : ''}</Text>}
          {rows.map((r) => {
            const res = result(r);
            const on = r.status === 'active';
            const canToggle = canEdit && !r.staffPaused && (r.status === 'active' || r.status === 'paused' || r.status === 'pending_review');
            return (
              <Pressable key={r.id} onPress={() => router.push(`/ads/${r.id}`)} style={({ pressed }) => ({ borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: pressed ? c.accent : c.card, padding: 12, gap: 8 })}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text numberOfLines={1} style={{ color: c.primary, fontWeight: '700', fontSize: 15 }}>{r.name}</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      <StatusBadge status={r.status} />
                      <Text style={muted}>{OBJECTIVE_LABEL[r.objective] ?? r.objective} · {r.adSets} ad set{r.adSets === 1 ? '' : 's'} · {r.ads} ad{r.ads === 1 ? '' : 's'}</Text>
                    </View>
                  </View>
                  {r.status === 'draft' ? (canEdit && <Button size="sm" title="Publish" onPress={() => toggle.mutate({ id: r.id, action: 'submit' })} />)
                    : <Toggle value={on || r.status === 'pending_review'} disabled={!canToggle || toggle.isPending} onValueChange={(v) => toggle.mutate({ id: r.id, action: v ? 'resume' : 'pause' })} />}
                  {canEdit && <Pressable onPress={() => setMenu(r)} hitSlop={8} accessibilityLabel="Campaign options"><MoreHorizontal size={20} color={c.mutedFg} /></Pressable>}
                </View>
                {!!r.pauseReason && r.status !== 'active' && <Text numberOfLines={2} style={{ fontSize: 12, color: r.staffPaused ? c.destructive : c.mutedFg }}>{r.pauseReason}</Text>}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 }}>
                  {[
                    [res.label, fmtNum(res.n)], ['Spent', usd(r.metrics.spendMinor)], ['Budget', `${formatMoney(r.dailyBudgetMinor, r.currency)}/day`],
                    ['Reach', fmtNum(r.metrics.reach)], ['CTR', fmtPct(r.metrics.ctr)], ['CPC', fmtCost(r.metrics.cpcMinor)],
                  ].map(([k, v]) => (
                    <View key={k} style={{ width: '33.3%' }}>
                      <Text style={{ color: c.mutedFg, fontSize: 11 }}>{k}</Text>
                      <Text style={{ color: c.foreground, fontWeight: '700' }}>{v}</Text>
                    </View>
                  ))}
                </View>
              </Pressable>
            );
          })}
          <Text style={muted}>Reach is estimated (people are counted per day, never identified). Numbers update every few minutes.</Text>
        </>
      )}

      {tab === 'billing' && (business.role === 'analyst' ? <Text style={{ color: c.mutedFg }}>Only page owners and admins can see billing.</Text> : (
        <>
          <Card style={{ padding: 14, gap: 8 }}>
            <Text style={{ color: c.mutedFg, fontSize: 11, textTransform: 'uppercase' }}>Prepaid ad balance</Text>
            <Text style={{ color: c.foreground, fontSize: 28, fontWeight: '800' }}>{formatMoney(billing.data?.balanceMinor ?? business.adBalanceMinor ?? 0)}</Text>
            <Text style={muted}>Ads stop automatically when the balance runs out. You&apos;re charged only for real views or clicks, never more than your budgets.</Text>
            {canEdit && <Button icon={<Wallet size={18} color="#fff" />} title="Add funds" onPress={onTopUp} />}
          </Card>
          <Card style={{ padding: 14, gap: 6 }}>
            <Text style={{ color: c.foreground, fontWeight: '700' }}>Payments</Text>
            {billing.isLoading && <Spinner />}
            {billing.data?.payments.length === 0 && <Text style={muted}>No payments yet.</Text>}
            {billing.data?.payments.map((p) => (
              <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderColor: c.border }}>
                <Text style={{ flex: 1, color: c.foreground, fontSize: 13 }}>{new Date(p.createdAt).toLocaleDateString()} · <Text style={{ textTransform: 'capitalize' }}>{p.provider}</Text></Text>
                <StatusBadge status={p.status === 'succeeded' ? 'approved' : p.status === 'refunded' ? 'completed' : 'draft'} />
                <Text style={{ color: c.foreground, fontWeight: '700' }}>{formatMoney(p.amountMinor)}</Text>
              </View>
            ))}
          </Card>
          <Card style={{ padding: 14, gap: 4 }}>
            <Text style={{ color: c.foreground, fontWeight: '700' }}>Daily spend (last 30 days)</Text>
            {billing.data?.dailySpend.length === 0 && <Text style={muted}>No spend yet.</Text>}
            {billing.data?.dailySpend.map((d) => (
              <View key={d.day} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}><Text style={{ color: c.foreground }}>{d.day}</Text><Text style={{ color: c.foreground }}>{usd(d.spendMinor)}</Text></View>
            ))}
          </Card>
        </>
      ))}

      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.name}>
        <SheetItem icon={<Pencil size={20} color={c.foreground} />} label="Edit & results" onPress={() => { const id = menu!.id; setMenu(null); router.push(`/ads/${id}`); }} />
        <SheetItem icon={<Copy size={20} color={c.foreground} />} label="Duplicate" onPress={() => { const id = menu!.id; setMenu(null); duplicate.mutate(id); }} />
        <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Delete" danger onPress={() => { setDeleting(menu); setMenu(null); }} />
      </Sheet>
      <Sheet open={!!deleting} onClose={() => !remove.isPending && setDeleting(null)} title={`Delete “${deleting?.name ?? ''}”?`}>
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ color: c.mutedFg, fontSize: 13, lineHeight: 18 }}>
            {deleting && (deleting.spentMinor > 0 || deleting.metrics.impressions > 0)
              ? 'This campaign has already run, so it will be ended and archived — its results stay in your reports and billing.'
              : 'The campaign, its ad sets and ads will be deleted.'}
          </Text>
          <Button variant="destructive" title="Delete" loading={remove.isPending} onPress={() => deleting && remove.mutate(deleting.id)} />
        </View>
      </Sheet>
    </View>
  );
}
