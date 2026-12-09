import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Clock, ExternalLink, FlaskConical, XCircle } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { canReopenCheckout, isCheckoutShown, markCheckoutShown, reopenCheckout } from '@/components/money/pay';
import { BackBar } from '@/components/top-bar';
import { Button, Card, Spinner } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { formatMoney, type PaymentStatus } from '@/lib/money';
import { useTheme } from '@/lib/theme';

/**
 * Checkout screen. Opened (wait=1) while the buyer pays in the phone's browser, by the provider's return link
 * (dualsphere://checkout?payment=…&outcome=…), or for a local test payment. Confirms with the server — which asks
 * Stripe directly — polling briefly while the provider finishes (FrontDS checkout/result), and again every time the
 * app comes back to the front.
 */
export default function Checkout() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ payment?: string; outcome?: string; test?: string; wait?: string }>();
  const paymentId = /^[0-9a-f-]{36}$/i.test(params.payment ?? '') ? params.payment! : '';
  const outcome = params.outcome ?? '';
  const [p, setP] = useState<PaymentStatus | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const isTest = params.test === '1';
  /** Bumped whenever the app returns to the front (back from the browser): check again. */
  const [tick, setTick] = useState(0);
  const waiting = params.wait === '1' && !outcome && tick === 0;

  useEffect(() => {
    // The provider's return link can open a second checkout screen over the one already waiting: drop it
    if (paymentId && isCheckoutShown(paymentId)) { router.back(); return; }
    markCheckoutShown(paymentId || null);
    return () => markCheckoutShown(null);
  }, [paymentId, router]);

  useEffect(() => {
    if (isTest) return;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { setGaveUp(false); setTick((t) => t + 1); } });
    return () => sub.remove();
  }, [isTest]);

  useEffect(() => {
    if (!paymentId) return;
    let stop = false;
    (async () => {
      if (waiting) { // still in the browser: just show the amount
        const s = await get<PaymentStatus>(`/payments/${paymentId}`).catch(() => null);
        if (!stop && s) setP(s);
        return;
      }
      for (let i = 0; i < 12 && !stop; i++) {
        try {
          if (!isTest && outcome !== 'canceled') await post(`/payments/${paymentId}/confirm`).catch(() => null);
          const s = await get<PaymentStatus>(`/payments/${paymentId}`);
          if (stop) return;
          setP(s);
          if (s.status !== 'created') {
            if (s.status === 'succeeded') void qc.invalidateQueries(); // balances, unlocked post, membership…
            return;
          }
          if (isTest || outcome === 'canceled' || outcome === 'failed') return;
        } catch { /* keep trying briefly */ }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!stop) setGaveUp(true);
    })();
    return () => { stop = true; };
  }, [paymentId, outcome, isTest, qc, waiting, tick]);

  const completeTest = async (result: 'succeeded' | 'failed') => {
    setTestBusy(true);
    setTestError(null);
    try {
      await post(`/payments/test/${paymentId}/complete`, { outcome: result });
      const s = await get<PaymentStatus>(`/payments/${paymentId}`);
      setP(s);
      if (s.status === 'succeeded') void qc.invalidateQueries();
    } catch (e) {
      setTestError(errorMessage(e));
    } finally {
      setTestBusy(false);
    }
  };

  const ok = p?.status === 'succeeded';
  const failed = (!!p && ['failed', 'expired'].includes(p.status)) || (p?.status === 'created' && !isTest && (outcome === 'canceled' || outcome === 'failed'));
  const next = p?.purpose === 'ad_topup' ? { href: '/ads' as const, label: 'Back to Ads Manager' }
    : p?.purpose === 'unlock' && p.postId ? { href: `/post/${p.postId}` as const, label: 'Open the post' }
    : { href: '/wallet' as const, label: 'Go to wallet' };
  const icon = (I: typeof CheckCircle2, color: string) => <I size={52} color={color} />;

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Payment" />
      <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
        <Card style={{ padding: 24, alignItems: 'center', gap: 8 }}>
          {!paymentId && <Text style={{ color: c.foreground }}>Payment not found.</Text>}
          {!!paymentId && !p && !gaveUp && <><Spinner size="large" /><Text style={{ color: c.foreground, fontWeight: '600' }}>Checking your payment…</Text></>}
          {isTest && p?.status === 'created' && (
            <>
              {icon(FlaskConical, c.warning)}
              <Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>Test payment</Text>
              <Text style={{ color: c.mutedFg, textAlign: 'center' }}>{formatMoney(p.amountMinor, p.currency)} · local development only, no real money.</Text>
              {!!testError && <Text style={{ color: c.destructive, fontSize: 13 }}>{testError}</Text>}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Button variant="secondary" title="Fail" disabled={testBusy} onPress={() => void completeTest('failed')} />
                <Button title="Pay" loading={testBusy} onPress={() => void completeTest('succeeded')} />
              </View>
            </>
          )}
          {ok && <>{icon(CheckCircle2, '#10b981')}<Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>Payment complete</Text><Text style={{ color: c.mutedFg }}>{formatMoney(p.amountMinor, p.currency)} · thank you!</Text></>}
          {failed && <>{icon(XCircle, c.destructive)}<Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>{outcome === 'canceled' ? 'Payment cancelled' : "Payment didn't go through"}</Text><Text style={{ color: c.mutedFg }}>You weren&apos;t charged.</Text></>}
          {waiting && p?.status === 'created' && (
            <>
              {icon(ExternalLink, c.primary)}
              <Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>Finish paying in your browser</Text>
              <Text style={{ color: c.mutedFg, textAlign: 'center' }}>{formatMoney(p.amountMinor, p.currency)} · come back to DualSphere when you&apos;re done — this page updates by itself.</Text>
              <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 12 }}>
                {canReopenCheckout(paymentId) && <Button title="Open payment page" onPress={() => reopenCheckout(paymentId)} />}
                <Button variant="secondary" title="I've paid — check now" onPress={() => setTick((t) => t + 1)} />
                <Button variant="ghost" title="Cancel" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
              </View>
            </>
          )}
          {!waiting && !isTest && p?.status === 'created' && !failed && (gaveUp ? (
            <>{icon(Clock, c.warning)}<Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>Still processing</Text><Text style={{ color: c.mutedFg, textAlign: 'center' }}>If you closed the payment page early, nothing was charged. Otherwise your wallet updates as soon as it&apos;s confirmed.</Text></>
          ) : <><Spinner size="large" /><Text style={{ color: c.foreground, fontWeight: '600' }}>Confirming with the payment provider…</Text></>)}
          {p?.status === 'refunded' && <Text style={{ color: c.foreground, fontSize: 19, fontWeight: '800' }}>This payment was refunded</Text>}
          {(ok || failed || gaveUp || p?.status === 'refunded') && (
            <View style={{ alignSelf: 'stretch', gap: 8, marginTop: 16 }}>
              <Button title={next.label} onPress={() => router.replace(next.href)} />
              <Button variant="ghost" title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            </View>
          )}
        </Card>
      </View>
    </View>
  );
}
