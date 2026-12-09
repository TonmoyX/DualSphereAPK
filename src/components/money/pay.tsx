import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Check, CreditCard, FlaskConical, Heart, Landmark, Lock, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, Text, TextInput, View } from 'react-native';
import { Button, Sheet, Spinner } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { formatMoney, toMinor, type CreatorPublic, type PayRequest, type Provider } from '@/lib/money';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

/**
 * Payments from the app (same flow as FrontDS components/money/pay.tsx): the server prices everything, the app shows
 * its checkout screen and opens the provider's page in the phone's browser. The provider sends the buyer back to
 * `dualsphere://checkout` (the web result page does that for checkouts started with client: 'app'); the checkout
 * screen also re-checks whenever the app comes back to the front, so returning by hand works too. Test payments
 * (local development only) are confirmed in the app itself. No native browser module is used, so this ships by OTA.
 */
const PROVIDER_LABEL: Record<Provider, { label: string; hint: string; Icon: typeof CreditCard }> = {
  stripe: { label: 'Card (Stripe)', hint: 'Visa, Mastercard, Amex — charged in US dollars', Icon: CreditCard },
  sslcommerz: { label: 'SSLCommerz', hint: 'Cards, mobile banking, net banking', Icon: Landmark },
  test: { label: 'Test payment', hint: 'Local development only — no real money', Icon: FlaskConical },
};
const PHONE = /^\+?[0-9]{8,15}$/;

/** Payment the checkout screen is showing right now (so a returning browser doesn't open it twice). */
let shownPayment: string | null = null;
export const markCheckoutShown = (id: string | null) => { shownPayment = id; };
export const isCheckoutShown = (id: string) => shownPayment === id;
/** Provider page of the payment being made, to reopen it from the checkout screen. */
let lastCheckout: { paymentId: string; url: string } | null = null;
export const reopenCheckout = (paymentId: string) => {
  if (lastCheckout?.paymentId === paymentId) void Linking.openURL(lastCheckout.url);
};
export const canReopenCheckout = (paymentId: string) => lastCheckout?.paymentId === paymentId;

const trustedHost = (url: string) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (/(^|\.)stripe\.com$/.test(u.hostname) || /(^|\.)sslcommerz\.com$/.test(u.hostname));
  } catch {
    return false;
  }
};

export function usePay() {
  const router = useRouter();
  const toast = useToast();
  return useMutation({
    mutationFn: (r: PayRequest & { provider: Provider; phone?: string }) =>
      post<{ paymentId: string; redirectUrl: string }>('/payments', { ...r, client: 'app' }).then((res) => ({ ...res, provider: r.provider })),
    onSuccess: ({ paymentId, redirectUrl, provider }) => {
      if (provider === 'test') return router.push(`/checkout?payment=${paymentId}&test=1`);
      // Only ever open Stripe / SSLCommerz
      if (!trustedHost(redirectUrl)) return toast('Unexpected payment page — payment cancelled', 'error');
      lastCheckout = { paymentId, url: redirectUrl };
      router.push(`/checkout?payment=${paymentId}&wait=1`);
      Linking.openURL(redirectUrl).catch(() => toast("Couldn't open the payment page", 'error'));
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
}

/** Payment method + (for SSLCommerz) the buyer's phone. One hook used by every pay sheet. */
export function useCheckout() {
  const { data, isLoading } = useQuery({ queryKey: ['payment-providers'], queryFn: () => get<{ providers: Provider[] }>('/payments/providers') });
  const providers = data?.providers ?? [];
  const [picked, setPicked] = useState<Provider | null>(null);
  const [phone, setPhone] = useState('');
  const provider = picked && providers.includes(picked) ? picked : (providers[0] ?? null);
  const clean = phone.replace(/[\s-]/g, '');
  const phoneOk = provider !== 'sslcommerz' || PHONE.test(clean);
  const pay = usePay();
  return {
    providers, isLoading, provider, setProvider: setPicked, phone, setPhone, pay,
    ready: !!provider && phoneOk && !pay.isPending,
    start: (r: PayRequest, after?: () => void) => {
      if (!provider) return;
      pay.mutate({ ...r, provider, ...(provider === 'sslcommerz' ? { phone: clean } : {}) }, { onSuccess: () => after?.() });
    },
  };
}

export function CheckoutChoice({ c: co }: { c: ReturnType<typeof useCheckout> }) {
  const { c } = useTheme();
  if (co.isLoading) return <Spinner />;
  if (!co.providers.length) return <Text style={{ borderRadius: 10, backgroundColor: c.muted, padding: 10, color: c.mutedFg, fontSize: 13 }}>Payments aren&apos;t available right now.</Text>;
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel="Payment method">
      {co.providers.map((p) => {
        const meta = PROVIDER_LABEL[p];
        const on = co.provider === p;
        return (
          <Pressable
            key={p}
            onPress={() => co.setProvider(p)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 2, borderColor: on ? c.primary : 'transparent', backgroundColor: on ? c.primary + '0d' : c.muted, paddingHorizontal: 12, paddingVertical: 10 }}
          >
            <meta.Icon size={20} color={c.mutedFg} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 14 }}>{meta.label}</Text>
              <Text style={{ color: c.mutedFg, fontSize: 12 }}>{meta.hint}</Text>
            </View>
            {on && <Check size={18} color={c.primary} />}
          </Pressable>
        );
      })}
      {co.provider === 'sslcommerz' && (
        <View style={{ gap: 4 }}>
          <Field value={co.phone} onChangeText={co.setPhone} keyboardType="phone-pad" placeholder="Phone number (required by SSLCommerz)" />
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>Sent to SSLCommerz for this payment only. DualSphere doesn&apos;t store it.</Text>
        </View>
      )}
    </View>
  );
}

/** Compact text field used across the money / ads screens. */
export function Field({ style, multiline, ...props }: React.ComponentProps<typeof TextInput>) {
  const { c } = useTheme();
  return (
    <TextInput
      placeholderTextColor={c.mutedFg}
      multiline={multiline}
      {...props}
      style={[{ minHeight: multiline ? 84 : 44, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 12, paddingVertical: multiline ? 10 : 0, fontSize: 15, color: c.foreground, textAlignVertical: multiline ? 'top' : 'center' }, style]}
    />
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  return <Text style={{ color: c.foreground, fontSize: 13, fontWeight: '600', marginBottom: 4 }}>{children}</Text>;
}

/** Row of choice chips. */
export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} style={{ borderRadius: 999, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primary + '1a' : 'transparent', paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text style={{ color: on ? c.primary : c.foreground, fontSize: 14, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SheetBody({ children }: { children: React.ReactNode }) {
  return <View style={{ padding: 16, gap: 14 }}>{children}</View>;
}

function Hint({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  return <Text style={{ color: c.mutedFg, fontSize: 13, lineHeight: 18 }}>{children}</Text>;
}

/** Tip a creator (optionally for a specific post). */
export function TipSheet({ open, onClose, creatorId, creatorName, postId }: { open: boolean; onClose: () => void; creatorId: string; creatorName: string; postId?: string }) {
  const { c } = useTheme();
  const [amount, setAmount] = useState('5');
  const [note, setNote] = useState('');
  const co = useCheckout();
  const minor = toMinor(amount);
  const valid = Number.isFinite(minor) && minor >= 100 && minor <= 1_000_000;
  return (
    <Sheet open={open} onClose={() => !co.pay.isPending && onClose()} title={`Tip ${creatorName}`} scroll>
      <SheetBody>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Heart size={18} color={c.pink} /><Hint>Tips go to the creator after a short refund window. DualSphere keeps a small fee.</Hint></View>
        <Chips value={amount} onChange={setAmount} options={['1', '3', '5', '10', '25'].map((v) => ({ v, label: `$${v}` }))} />
        <Field value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Tip amount in dollars" placeholder="Amount ($)" />
        {!valid && !!amount && <Text style={{ color: c.destructive, fontSize: 12 }}>Tips are between $1 and $10,000.</Text>}
        <Field value={note} onChangeText={setNote} maxLength={200} placeholder="Add a message (optional)" />
        <CheckoutChoice c={co} />
        <Button
          title={`Send ${valid ? formatMoney(minor) : 'tip'}`}
          loading={co.pay.isPending}
          disabled={!valid || !co.ready}
          onPress={() => co.start({ purpose: 'tip', creatorId, postId, amountMinor: minor, note: note.trim() || undefined }, onClose)}
        />
      </SheetBody>
    </Sheet>
  );
}

/** Pick a membership tier and pay for a month. */
export function SubscribeSheet({ open, onClose, creatorName, info }: { open: boolean; onClose: () => void; creatorName: string; info: CreatorPublic }) {
  const { c } = useTheme();
  const [tierId, setTierId] = useState<string | null>(info.membership?.tierId ?? info.tiers[0]?.id ?? null);
  const co = useCheckout();
  const tier = info.tiers.find((t) => t.id === tierId);
  return (
    <Sheet open={open} onClose={() => !co.pay.isPending && onClose()} title={`Become a member of ${creatorName}`} scroll>
      <SheetBody>
        <Hint>
          {info.membership
            ? `You're a member until ${new Date(info.membership.currentPeriodEnd).toLocaleDateString()}. Paying again adds another month.`
            : 'One month of access. Renew whenever you like — nothing is charged automatically.'}
        </Hint>
        {info.tiers.map((t) => {
          const on = t.id === tierId;
          return (
            <Pressable key={t.id} onPress={() => setTierId(t.id)} style={{ borderRadius: 14, borderWidth: 2, borderColor: on ? c.primary : 'transparent', backgroundColor: on ? c.primary + '0d' : c.muted, padding: 12, gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15 }}>{t.name}</Text>
                <Text style={{ color: c.foreground, fontWeight: '700' }}>{formatMoney(t.priceMinor)}<Text style={{ color: c.mutedFg, fontWeight: '400', fontSize: 12 }}>/month</Text></Text>
              </View>
              {!!t.description && <Text style={{ color: c.mutedFg, fontSize: 13 }}>{t.description}</Text>}
              {t.benefits.map((b) => (
                <View key={b} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Check size={14} color={c.primary} /><Text style={{ color: c.foreground, fontSize: 13 }}>{b}</Text></View>
              ))}
            </Pressable>
          );
        })}
        <CheckoutChoice c={co} />
        <Button title={`Pay ${tier ? formatMoney(tier.priceMinor) : ''}`} loading={co.pay.isPending} disabled={!tier || !co.ready} onPress={() => tier && co.start({ purpose: 'membership', tierId: tier.id }, onClose)} />
      </SheetBody>
    </Sheet>
  );
}

/** Locked paid / members-only post: unlock or see memberships. */
export function LockedPostPanel({ postId, access, priceMinor, mediaCount, authorUsername, authorName }: {
  postId: string; access: 'subscribers' | 'paid'; priceMinor: number | null; mediaCount: number; authorUsername: string; authorName: string;
}) {
  const { c } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const co = useCheckout();
  return (
    <View style={{ marginTop: 10, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: c.border, backgroundColor: c.muted + '99', padding: 16, alignItems: 'center', gap: 6 }}>
      <Lock size={24} color={c.mutedFg} />
      <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 14 }}>{access === 'paid' ? 'Paid post' : 'Members only'}</Text>
      <Text style={{ color: c.mutedFg, fontSize: 12, textAlign: 'center' }}>
        {mediaCount > 0 ? `${mediaCount} photo${mediaCount > 1 ? 's/videos' : '/video'} and the full text ` : 'The full post '}
        {access === 'paid' ? 'unlock after a one-time payment, or with a membership.' : `are for ${authorName}'s members.`}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
        {access === 'paid' && priceMinor != null && (
          <Button size="sm" icon={<Lock size={14} color="#fff" />} title={`Unlock for ${formatMoney(priceMinor)}`} onPress={() => (user ? setOpen(true) : router.push('/login'))} />
        )}
        <Button size="sm" variant="secondary" icon={<Sparkles size={14} color={c.foreground} />} title="See memberships" onPress={() => router.push(`/profile/${authorUsername}?join=1`)} />
      </View>
      <Sheet open={open} onClose={() => !co.pay.isPending && setOpen(false)} title="Unlock this post" scroll>
        <SheetBody>
          <Hint>One-time payment of {priceMinor != null ? formatMoney(priceMinor) : ''}. You keep access to this post.</Hint>
          <CheckoutChoice c={co} />
          <Button title={`Pay ${priceMinor != null ? formatMoney(priceMinor) : ''}`} loading={co.pay.isPending} disabled={!co.ready} onPress={() => co.start({ purpose: 'unlock', postId }, () => setOpen(false))} />
        </SheetBody>
      </Sheet>
    </View>
  );
}

/** Advertiser top-up (Ads Manager + Wallet). */
export function TopUpSheet({ business, onClose }: { business: { id: string; name: string } | null; onClose: () => void }) {
  const { c } = useTheme();
  const [amount, setAmount] = useState('50');
  const co = useCheckout();
  const minor = toMinor(amount);
  const valid = Number.isFinite(minor) && minor >= 500;
  return (
    <Sheet open={!!business} onClose={() => !co.pay.isPending && onClose()} title={`Add ad funds${business ? ` · ${business.name}` : ''}`} scroll>
      <SheetBody>
        <Hint>Prepaid balance in US dollars. Ads stop when it runs out — you&apos;re never charged more than you add.</Hint>
        <Chips value={amount} onChange={setAmount} options={['10', '25', '50', '100', '250'].map((v) => ({ v, label: `$${v}` }))} />
        <Field value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount in dollars" placeholder="Amount ($)" />
        {!valid && !!amount && <Text style={{ color: c.destructive, fontSize: 12 }}>Add at least $5.</Text>}
        <CheckoutChoice c={co} />
        <Button title={`Add ${valid ? formatMoney(minor) : ''}`} loading={co.pay.isPending} disabled={!business || !valid || !co.ready} onPress={() => business && co.start({ purpose: 'ad_topup', businessId: business.id, amountMinor: minor }, onClose)} />
      </SheetBody>
    </Sheet>
  );
}
