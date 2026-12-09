import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ArrowDownLeft, ArrowUpRight, Banknote, Megaphone, Plus, ShieldCheck, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Chips, Field, Label, TopUpSheet } from '@/components/money/pay';
import { Section } from '@/components/money/section';
import { BackBar } from '@/components/top-bar';
import { Button, Card, Center, Sheet, Spinner } from '@/components/ui';
import { del, errorMessage, get, post } from '@/lib/api';
import { formatMoney, toMinor, type Currency } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { timeAgo } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

interface WalletData {
  balances: { currency: Currency; pending: number; available: number; payoutHold: number }[];
  history: { id: number; account: string; amountMinor: number; currency: Currency; kind: string; createdAt: string; note: string | null }[];
  adAccounts: { businessId: string; name: string; slug: string; balanceMinor: number; currency: Currency | null }[];
  holdDays: number;
  feeBps: number;
}
interface Method { id: string; type: string; label: string; isDefault: boolean }
interface Payout { id: string; amountMinor: number; currency: Currency; status: string; createdAt: string; methodLabel: string; rejectReason: string | null; holdReason: string | null }
interface Kyc { legalName: string; idType: string; idLast4: string; status: string; notes: string | null }

const KIND: Record<string, string> = {
  tip: 'Tip received', unlock: 'Paid post unlocked', membership: 'Membership payment', release: 'Released from refund window',
  payout_request: 'Payout requested', payout_paid: 'Payout sent', payout_rejected: 'Payout returned', refund: 'Refund',
};
const BLANK_METHOD = { accountNumber: '', accountName: '', bankName: '', swift: '', routingNumber: '', country: '' };

/** Wallet (FrontDS /wallet): balances, payouts, bank accounts, identity check, ad balances, history. */
export default function WalletScreen() {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();

  const wallet = useQuery({ queryKey: ['wallet', user?.id], queryFn: () => get<WalletData>('/wallet'), enabled: !!user });
  const methods = useQuery({ queryKey: ['payout-methods', user?.id], queryFn: () => get<{ methods: Method[] }>('/wallet/methods'), enabled: !!user });
  const payouts = useQuery({ queryKey: ['payouts', user?.id], queryFn: () => get<{ payouts: Payout[]; minMinor: number }>('/wallet/payouts'), enabled: !!user });
  const kyc = useQuery({ queryKey: ['kyc', user?.id], queryFn: () => get<{ kyc: Kyc | null }>('/wallet/kyc'), enabled: !!user });

  const [topUp, setTopUp] = useState<WalletData['adAccounts'][number] | null>(null);
  const [methodOpen, setMethodOpen] = useState(false);
  const [m, setM] = useState(BLANK_METHOD);
  const [k, setK] = useState({ legalName: '', idType: 'nid', idNumber: '' });
  const [withdraw, setWithdraw] = useState({ amount: '', methodId: '' });
  const [removing, setRemoving] = useState<Method | null>(null);

  const refresh = () => { ['wallet', 'payout-methods', 'payouts', 'kyc'].forEach((key) => void qc.invalidateQueries({ queryKey: [key] })); };
  const addMethod = useMutation({
    mutationFn: () => post('/wallet/methods', {
      type: 'bank', accountNumber: m.accountNumber.trim(), accountName: m.accountName.trim(), bankName: m.bankName.trim(),
      ...(m.swift.trim() ? { swift: m.swift.trim() } : {}), ...(m.routingNumber.trim() ? { routingNumber: m.routingNumber.trim() } : {}), ...(m.country.trim() ? { country: m.country.trim() } : {}),
    }),
    onSuccess: () => { toast('Bank account saved', 'success'); setMethodOpen(false); setM(BLANK_METHOD); refresh(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const removeMethod = useMutation({ mutationFn: (id: string) => del(`/wallet/methods/${id}`), onSuccess: () => { toast('Removed', 'success'); setRemoving(null); refresh(); }, onError: (e) => toast(errorMessage(e), 'error') });
  const submitKyc = useMutation({ mutationFn: () => post('/wallet/kyc', k), onSuccess: () => { toast('Submitted — staff will review it', 'success'); setK({ legalName: '', idType: 'nid', idNumber: '' }); refresh(); }, onError: (e) => toast(errorMessage(e), 'error') });
  const requestPayout = useMutation({
    mutationFn: (currency: Currency) => post('/wallet/payouts', { methodId: withdraw.methodId || methods.data?.methods[0]?.id, amountMinor: toMinor(withdraw.amount), currency }),
    onSuccess: () => { toast('Payout requested', 'success'); setWithdraw({ amount: '', methodId: '' }); refresh(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const muted = { color: c.mutedFg, fontSize: 13, lineHeight: 18 } as const;
  if (wallet.isLoading || !wallet.data) {
    return <View style={{ flex: 1, backgroundColor: c.background }}><BackBar title="Wallet" /><Center>{wallet.error ? <Text style={muted}>{errorMessage(wallet.error)}</Text> : <Spinner size="large" />}</Center></View>;
  }
  const w = wallet.data;
  const main = w.balances.find((b) => b.currency === 'USD') ?? { currency: 'USD' as Currency, pending: 0, available: 0, payoutHold: 0 };
  const kycStatus = kyc.data?.kyc?.status ?? 'none';
  const tile = (label: string, value: string, hint?: string) => (
    <Card style={{ flexBasis: '30%', flexGrow: 1, padding: 12, gap: 2 }}>
      <Text style={{ color: c.mutedFg, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' }}>{label}</Text>
      <Text style={{ color: c.foreground, fontSize: 18, fontWeight: '800' }}>{value}</Text>
      {!!hint && <Text style={{ color: c.mutedFg, fontSize: 11 }}>{hint}</Text>}
    </Card>
  );
  const badge = (status: string) => {
    const col = status === 'paid' ? '#10b981' : status === 'rejected' ? c.destructive : c.mutedFg;
    return <Text style={{ color: col, backgroundColor: col + '22', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, fontSize: 11, fontWeight: '700', textTransform: 'capitalize', overflow: 'hidden' }}>{status.replace('_', ' ')}</Text>;
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Wallet" />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={wallet.isRefetching} onRefresh={refresh} tintColor={c.primary} />}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {tile('Available', formatMoney(main.available, main.currency))}
          {tile('Refund window', formatMoney(main.pending, main.currency), `Unlocks after ${w.holdDays} days`)}
          {tile('Payout in progress', formatMoney(main.payoutHold, main.currency))}
        </View>

        <Section title="Withdraw">
          {kycStatus !== 'verified' ? <Text style={muted}>Verify your identity below before your first payout.</Text>
            : !methods.data?.methods.length ? <Text style={muted}>Add a bank account first.</Text> : (
              <View style={{ gap: 10 }}>
                <View><Label>Amount ($)</Label><Field value={withdraw.amount} onChangeText={(v) => setWithdraw((x) => ({ ...x, amount: v }))} keyboardType="decimal-pad" placeholder={String(main.available / 100)} /></View>
                <View>
                  <Label>To</Label>
                  <Chips value={withdraw.methodId || methods.data.methods[0].id} onChange={(v) => setWithdraw((x) => ({ ...x, methodId: v }))} options={methods.data.methods.map((x) => ({ v: x.id, label: x.label }))} />
                </View>
                <Button title="Request payout" loading={requestPayout.isPending} disabled={!Number.isFinite(toMinor(withdraw.amount))} onPress={() => requestPayout.mutate(main.currency)} />
                <Text style={[muted, { fontSize: 12 }]}>Minimum {formatMoney(payouts.data?.minMinor ?? 50000, main.currency)}. Staff review every payout; you&apos;ll get a notification when it&apos;s sent.</Text>
              </View>
            )}
          {payouts.data?.payouts.map((p) => (
            <View key={p.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, borderTopWidth: 1, borderColor: c.border, paddingTop: 8 }}>
              <Banknote size={16} color={c.mutedFg} />
              <Text style={{ color: c.foreground, fontWeight: '700' }}>{formatMoney(p.amountMinor, p.currency)}</Text>
              <Text style={muted}>→ {p.methodLabel}</Text>
              {badge(p.status)}
              <Text style={[muted, { marginLeft: 'auto', fontSize: 12 }]}>{timeAgo(p.createdAt)}</Text>
              {!!p.rejectReason && <Text style={[muted, { width: '100%', fontSize: 12 }]}>{p.rejectReason}</Text>}
              {!!p.holdReason && <Text style={{ width: '100%', fontSize: 12, color: c.warning }}>On hold: {p.holdReason}</Text>}
            </View>
          ))}
        </Section>

        <Section title="Bank accounts" right={<Button size="sm" variant="secondary" icon={<Plus size={16} color={c.foreground} />} title="Add" onPress={() => setMethodOpen(true)} />}>
          {methods.data?.methods.length === 0 && <Text style={muted}>No bank account yet. Payouts are sent in US dollars by bank transfer.</Text>}
          {methods.data?.methods.map((x) => (
            <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 10 }}>
              <Text style={{ flex: 1, color: c.foreground }}>{x.label}</Text>
              <Pressable onPress={() => setRemoving(x)} accessibilityLabel={`Remove ${x.label}`} hitSlop={8}><Trash2 size={18} color={c.mutedFg} /></Pressable>
            </View>
          ))}
          <Text style={[muted, { fontSize: 12 }]}>Account numbers are encrypted. You only ever see the last 4 digits.</Text>
        </Section>

        <Section title="Identity check">
          {kycStatus === 'verified' && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ShieldCheck size={18} color="#10b981" /><Text style={{ color: '#10b981' }}>Verified · {kyc.data?.kyc?.legalName} (•••• {kyc.data?.kyc?.idLast4})</Text></View>}
          {kycStatus === 'pending' && <Text style={muted}>Submitted. Staff usually review within a few days.</Text>}
          {kycStatus === 'on_hold' && <Text style={{ color: c.warning, fontSize: 13 }}>On hold for extra review{kyc.data?.kyc?.notes ? `: ${kyc.data.kyc.notes}` : ''}. Payouts are paused until it&apos;s released.</Text>}
          {kycStatus === 'suspended' && <Text style={{ color: c.destructive, fontSize: 13 }}>Your verification is suspended{kyc.data?.kyc?.notes ? `: ${kyc.data.kyc.notes}` : ''}. Contact support.</Text>}
          {(kycStatus === 'none' || kycStatus === 'rejected') && (
            <View style={{ gap: 10 }}>
              {kycStatus === 'rejected' && <Text style={{ color: c.destructive, fontSize: 13 }}>Not approved: {kyc.data?.kyc?.notes}</Text>}
              <Field value={k.legalName} onChangeText={(v) => setK((x) => ({ ...x, legalName: v }))} placeholder="Full legal name (as on your ID)" maxLength={100} />
              <Chips value={k.idType} onChange={(v) => setK((x) => ({ ...x, idType: v }))} options={[{ v: 'nid', label: 'National ID' }, { v: 'passport', label: 'Passport' }, { v: 'driving_license', label: 'Driving licence' }]} />
              <Field value={k.idNumber} onChangeText={(v) => setK((x) => ({ ...x, idNumber: v }))} placeholder="ID number" maxLength={30} autoComplete="off" autoCorrect={false} />
              <Button title="Submit for review" loading={submitKyc.isPending} disabled={k.legalName.trim().length < 3 || k.idNumber.trim().length < 6} onPress={() => submitKyc.mutate()} />
              <Text style={[muted, { fontSize: 12 }]}>Your ID number is encrypted. Only finance staff can see it, and every view is logged.</Text>
            </View>
          )}
        </Section>

        {w.adAccounts.length > 0 && (
          <Section title="Ad balances" right={<Button size="sm" variant="secondary" icon={<Megaphone size={16} color={c.foreground} />} title="Ads Manager" onPress={() => router.push('/ads')} />}>
            {w.adAccounts.map((a) => (
              <View key={a.businessId} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 8 }}>
                <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontWeight: '600' }}>{a.name}</Text>
                <Text style={{ color: c.foreground }}>{formatMoney(a.balanceMinor)}</Text>
                <Button size="sm" icon={<Plus size={14} color="#fff" />} title="Add" onPress={() => setTopUp(a)} />
              </View>
            ))}
          </Section>
        )}

        <Section title="History">
          {w.history.length === 0 && <Text style={muted}>Nothing yet.</Text>}
          {w.history.map((h) => (
            <View key={h.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {h.amountMinor >= 0 ? <ArrowDownLeft size={16} color="#10b981" /> : <ArrowUpRight size={16} color={c.mutedFg} />}
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.foreground, fontSize: 14 }}>{KIND[h.kind] ?? h.kind} <Text style={{ color: c.mutedFg, fontSize: 12 }}>{h.account.endsWith(':pending') ? '· refund window' : h.account.endsWith(':available') ? '· available' : '· payout'}</Text></Text>
                {!!h.note && <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 12 }}>“{h.note}”</Text>}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: h.amountMinor >= 0 ? '#10b981' : c.foreground, fontWeight: '700' }}>{h.amountMinor >= 0 ? '+' : '−'}{formatMoney(Math.abs(h.amountMinor), h.currency)}</Text>
                <Text style={{ color: c.mutedFg, fontSize: 11 }}>{timeAgo(h.createdAt)}</Text>
              </View>
            </View>
          ))}
        </Section>
      </ScrollView>

      <Sheet open={methodOpen} onClose={() => !addMethod.isPending && setMethodOpen(false)} title="Add bank account" scroll>
        <View style={{ padding: 16, gap: 10 }}>
          <Text style={muted}>Payouts are sent in US dollars by bank transfer. Details are encrypted.</Text>
          <Field value={m.bankName} onChangeText={(v) => setM((x) => ({ ...x, bankName: v }))} placeholder="Bank name" />
          <Field value={m.accountName} onChangeText={(v) => setM((x) => ({ ...x, accountName: v }))} placeholder="Account holder name" />
          <Field value={m.accountNumber} onChangeText={(v) => setM((x) => ({ ...x, accountNumber: v }))} placeholder="Account number or IBAN" autoComplete="off" autoCorrect={false} />
          <Field value={m.swift} onChangeText={(v) => setM((x) => ({ ...x, swift: v }))} placeholder="SWIFT / BIC (international)" autoCapitalize="characters" autoCorrect={false} />
          <Field value={m.routingNumber} onChangeText={(v) => setM((x) => ({ ...x, routingNumber: v }))} placeholder="Routing number (US)" keyboardType="number-pad" />
          <Field value={m.country} onChangeText={(v) => setM((x) => ({ ...x, country: v }))} placeholder="Country" />
          <Button title="Save" loading={addMethod.isPending} disabled={!m.accountNumber.trim() || m.accountName.trim().length < 2 || m.bankName.trim().length < 2} onPress={() => addMethod.mutate()} />
        </View>
      </Sheet>
      <Sheet open={!!removing} onClose={() => setRemoving(null)} title="Remove bank account?">
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={muted}>{removing?.label} will no longer receive payouts.</Text>
          <Button variant="destructive" title="Remove" loading={removeMethod.isPending} onPress={() => removing && removeMethod.mutate(removing.id)} />
        </View>
      </Sheet>
      <TopUpSheet business={topUp ? { id: topUp.businessId, name: topUp.name } : null} onClose={() => setTopUp(null)} />
    </View>
  );
}
