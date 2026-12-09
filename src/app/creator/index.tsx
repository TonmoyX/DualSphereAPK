import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { BarChart3, Check, Heart, Pencil, Plus, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Field, Label } from '@/components/money/pay';
import { Section } from '@/components/money/section';
import { BackBar } from '@/components/top-bar';
import { Avatar, Button, Center, Divider, Sheet, Spinner, Toggle } from '@/components/ui';
import { errorMessage, get, patch, post } from '@/lib/api';
import { formatMoney, toMinor, type Currency, type Tier } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

interface Me { creator: { isActive: boolean; tagline: string; tipsEnabled: boolean; kycStatus: string; currency: Currency } | null; tiers: Tier[] }
interface MyMembership { id: string; status: 'active' | 'canceled'; currentPeriodEnd: string; tierName: string; priceMinor: number; currency: Currency; creator: { id: string; username: string; displayName: string; avatarUrl: string | null } }

function TierSheet({ tier, onClose }: { tier: Tier | null; onClose: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(tier?.name ?? '');
  const [price, setPrice] = useState(tier ? String(tier.priceMinor / 100) : '5');
  const [description, setDescription] = useState(tier?.description ?? '');
  const [benefits, setBenefits] = useState((tier?.benefits ?? []).join('\n'));
  const minor = toMinor(price);
  const save = useMutation({
    mutationFn: () => {
      const body = { name, description, priceMinor: minor, benefits: benefits.split('\n').map((b) => b.trim()).filter(Boolean).slice(0, 8) };
      return tier ? patch(`/creators/me/tiers/${tier.id}`, body) : post('/creators/me/tiers', body);
    },
    onSuccess: () => { toast(tier ? 'Tier updated' : 'Tier created', 'success'); void qc.invalidateQueries({ queryKey: ['creator-me'] }); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open onClose={() => !save.isPending && onClose()} title={tier ? 'Edit tier' : 'New membership tier'} scroll>
      <View style={{ padding: 16, gap: 12 }}>
        <Text style={{ color: c.mutedFg, fontSize: 13 }}>Members pay monthly. A new price applies to new payments and renewals.</Text>
        <View><Label>Name</Label><Field value={name} onChangeText={setName} maxLength={40} placeholder="Supporter" /></View>
        <View><Label>Price per month ($)</Label><Field value={price} onChangeText={setPrice} keyboardType="decimal-pad" /></View>
        <View><Label>Description</Label><Field value={description} onChangeText={setDescription} maxLength={500} multiline /></View>
        <View><Label>Benefits (one per line)</Label><Field value={benefits} onChangeText={setBenefits} multiline placeholder={'Members-only posts\nEarly access'} /></View>
        <Button title="Save" loading={save.isPending} disabled={name.trim().length < 2 || !Number.isFinite(minor) || minor < 100} onPress={() => save.mutate()} />
      </View>
    </Sheet>
  );
}

/** Creator studio (FrontDS /creator): turn on creator tools, tiers, tips, memberships you pay for. */
export default function CreatorStudio() {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [tierSheet, setTierSheet] = useState<{ tier: Tier | null } | null>(null);
  const [tagline, setTagline] = useState('');
  const [editTagline, setEditTagline] = useState<string | null>(null);

  const me = useQuery({ queryKey: ['creator-me', user?.id], queryFn: () => get<Me>('/creators/me'), enabled: !!user });
  const memberships = useQuery({ queryKey: ['my-memberships', user?.id], queryFn: () => get<{ memberships: MyMembership[] }>('/creators/memberships'), enabled: !!user });
  const become = useMutation({
    mutationFn: () => post<Me>('/creators/me', { tagline }),
    onSuccess: () => { toast('Creator tools are on 🎉', 'success'); void qc.invalidateQueries({ queryKey: ['creator-me'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const update = useMutation({
    mutationFn: (body: Record<string, unknown>) => patch<Me>('/creators/me', body),
    onSuccess: () => { toast('Saved', 'success'); void qc.invalidateQueries({ queryKey: ['creator-me'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const toggleTier = useMutation({
    mutationFn: (t: Tier) => patch(`/creators/me/tiers/${t.id}`, { isActive: !t.isActive }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['creator-me'] }),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const cancel = useMutation({
    mutationFn: (creatorId: string) => post(`/creators/memberships/${creatorId}/cancel`),
    onSuccess: () => { toast("Membership won't renew. You keep access until the end of the month.", 'success'); void qc.invalidateQueries({ queryKey: ['my-memberships'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const cr = me.data?.creator;
  const muted = { color: c.mutedFg, fontSize: 13, lineHeight: 19 } as const;
  const point = (Icon: typeof Check, t: string) => (
    <View key={t} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Icon size={16} color={c.primary} /><Text style={[muted, { flex: 1 }]}>{t}</Text></View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Creator studio" />
      {me.isLoading ? <Center><Spinner size="large" /></Center> : (
        <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {cr && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button style={{ flex: 1 }} variant="secondary" icon={<BarChart3 size={18} color={c.foreground} />} title="Dashboard" onPress={() => router.push('/creator/dashboard')} />
              <Button style={{ flex: 1 }} variant="secondary" icon={<Wallet size={18} color={c.foreground} />} title="Wallet" onPress={() => router.push('/wallet')} />
            </View>
          )}

          {!cr ? (
            <Section title="Earn from your fans">
              {point(Check, 'Monthly memberships with up to 5 tiers')}
              {point(Check, 'Tips on your posts and profile')}
              {point(Check, 'Paid and members-only posts')}
              {point(ShieldCheck, 'Payouts by bank transfer (US dollars) after an identity check')}
              <Text style={[muted, { fontSize: 12 }]}>Only posts with your name can earn — anonymous posts are never paid or tipped. DualSphere keeps a small platform fee; earnings unlock after a short refund window.</Text>
              <Field value={tagline} onChangeText={setTagline} maxLength={140} placeholder="One line about what you make (optional)" />
              <Button icon={<Sparkles size={18} color="#fff" />} title="Turn on creator tools" loading={become.isPending} onPress={() => become.mutate()} />
            </Section>
          ) : (
            <>
              <Section title="Profile">
                <View>
                  <Label>Tagline</Label>
                  <Field
                    value={editTagline ?? cr.tagline}
                    onChangeText={setEditTagline}
                    onEndEditing={() => { if (editTagline != null && editTagline !== cr.tagline) update.mutate({ tagline: editTagline }); setEditTagline(null); }}
                    maxLength={140}
                    placeholder="Tagline"
                  />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Heart size={18} color={c.pink} />
                  <Text style={{ flex: 1, color: c.foreground, fontSize: 15 }}>Accept tips</Text>
                  <Toggle value={cr.tipsEnabled} onValueChange={(v) => update.mutate({ tipsEnabled: v })} />
                </View>
                <Divider />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.foreground, fontSize: 15 }}>Creator tools on</Text>
                    <Text style={[muted, { fontSize: 12 }]}>Turning off hides your memberships and tips (current members keep access until their month ends)</Text>
                  </View>
                  <Toggle value={cr.isActive} onValueChange={(v) => update.mutate({ isActive: v })} />
                </View>
                <Divider />
                <Text style={{ color: c.foreground, fontSize: 14 }}>
                  Identity check: <Text style={{ fontWeight: '700' }}>{cr.kycStatus === 'none' ? 'not started' : cr.kycStatus.replace('_', ' ')}</Text>
                  {cr.kycStatus !== 'verified' && <Text onPress={() => router.push('/wallet')} style={{ color: c.primary }}> — needed before your first payout</Text>}
                </Text>
              </Section>

              <Section title="Membership tiers" right={<Button size="sm" icon={<Plus size={16} color="#fff" />} title="New tier" onPress={() => setTierSheet({ tier: null })} />}>
                {me.data!.tiers.length === 0 && <Text style={muted}>No tiers yet. Create one so fans can become members.</Text>}
                {me.data!.tiers.map((t) => (
                  <View key={t.id} style={{ borderRadius: 14, borderWidth: 1, borderColor: c.border, padding: 12, gap: 4, opacity: t.isActive ? 1 : 0.6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15 }}>{t.name}</Text>
                        <Text style={{ color: c.foreground, fontSize: 13 }}>{formatMoney(t.priceMinor, t.currency)}/month · {t.memberCount ?? 0} member{t.memberCount === 1 ? '' : 's'}</Text>
                      </View>
                      <Pressable onPress={() => setTierSheet({ tier: t })} accessibilityLabel={`Edit ${t.name}`} hitSlop={8} style={{ padding: 6 }}><Pencil size={18} color={c.mutedFg} /></Pressable>
                    </View>
                    {t.benefits.map((b) => <Text key={b} style={muted}>• {b}</Text>)}
                    <Text onPress={() => toggleTier.mutate(t)} style={{ color: c.primary, fontWeight: '600', fontSize: 13, marginTop: 4 }}>{t.isActive ? 'Hide tier' : 'Show tier'}</Text>
                  </View>
                ))}
                <Text style={[muted, { fontSize: 12 }]}>Post members-only or paid content from the post composer (choose who can see it).</Text>
              </Section>
            </>
          )}

          <Section title="Memberships you pay for">
            {memberships.isLoading && <Spinner />}
            {memberships.data?.memberships.length === 0 && <Text style={muted}>No memberships. Support creators from their profile.</Text>}
            {memberships.data?.memberships.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Pressable onPress={() => router.push(`/profile/${m.creator.username}`)}><Avatar uri={m.creator.avatarUrl} name={m.creator.displayName} size={40} /></Pressable>
                <View style={{ flex: 1 }}>
                  <Text onPress={() => router.push(`/profile/${m.creator.username}`)} style={{ color: c.foreground, fontWeight: '700' }}>{m.creator.displayName}</Text>
                  <Text style={[muted, { fontSize: 12 }]}>{m.tierName} · {formatMoney(m.priceMinor, m.currency)}/month · {m.status === 'canceled' ? 'ends' : 'paid until'} {new Date(m.currentPeriodEnd).toLocaleDateString()}</Text>
                </View>
                {m.status === 'active' && <Button size="sm" variant="ghost" icon={<X size={14} color={c.foreground} />} title="Cancel" disabled={cancel.isPending} onPress={() => cancel.mutate(m.creator.id)} />}
              </View>
            ))}
          </Section>
        </ScrollView>
      )}
      {tierSheet && <TierSheet key={tierSheet.tier?.id ?? 'new'} tier={tierSheet.tier} onClose={() => setTierSheet(null)} />}
    </View>
  );
}
