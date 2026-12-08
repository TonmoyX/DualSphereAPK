import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Input } from '@/components/ui';
import { errorMessage, post, SITE_URL } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { SelfUser } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { BrandName } from '@/components/brand-name';
import { useSettings } from '@/providers/settings';

type LoginRes = { mfaRequired: true; challenge: string } | { mfaRequired: false; user: SelfUser | null; suspended?: boolean };

export default function Login() {
  const { c } = useTheme();
  const { site } = useSettings();
  const { setUser, setSuspended } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const done = (u: SelfUser | null) => (u ? setUser(u) : setSuspended(true));
  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (challenge) {
        const r = await post<{ user: SelfUser | null }>('/auth/login/mfa', { challenge, code });
        done(r.user);
      } else {
        const r = await post<LoginRes>('/auth/login', { identifier: identifier.trim(), password });
        if (r.mfaRequired) setChallenge(r.challenge);
        else done(r.user);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <Image source={require('../../assets/logo.png')} style={{ width: 84, height: 84 }} />
            <View style={{ marginTop: 6 }}><BrandName name={site.name} style={{ fontSize: 30, fontWeight: '800', letterSpacing: -0.6 }} /></View>
            <Text style={{ color: c.mutedFg, marginTop: 4, textAlign: 'center' }}>Be yourself — or be anonymous.</Text>
          </View>
          {challenge ? (
            <>
              <View style={{ alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={36} color={c.primary} />
                <Text style={{ color: c.mutedFg, textAlign: 'center' }}>Enter the 6-digit code from your authenticator app.</Text>
              </View>
              <Input
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                placeholder="000000"
                autoFocus
                style={{ textAlign: 'center', fontSize: 26, letterSpacing: 10, height: 60 }}
              />
              {!!error && <Text style={{ color: c.destructive }}>{error}</Text>}
              <Button title="Verify" size="lg" onPress={submit} loading={busy} disabled={code.length !== 6} />
              <Button title="← Back" variant="ghost" onPress={() => { setChallenge(null); setCode(''); setError(null); }} />
            </>
          ) : (
            <>
              <Input value={identifier} onChangeText={setIdentifier} placeholder="Email or username" autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" />
              <Input value={password} onChangeText={setPassword} placeholder="Password" secureTextEntry autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} />
              {!!error && <Text style={{ color: c.destructive }}>{error}</Text>}
              <Button title="Log in" size="lg" onPress={submit} loading={busy} disabled={!identifier.trim() || !password} />
              <Text onPress={() => void Linking.openURL(`${SITE_URL}/forgot-password`)} style={{ color: c.primary, textAlign: 'center', fontWeight: '600' }}>Forgot password?</Text>
              <View style={{ height: 1, backgroundColor: c.border, marginVertical: 8 }} />
              <Link href="/signup" asChild>
                <Button title="Create new account" variant="secondary" size="lg" />
              </Link>
            </>
          )}
          <Text style={{ color: c.mutedFg, textAlign: 'center', fontSize: 12, marginTop: 16 }}>
            By continuing you agree to our <Text onPress={() => void Linking.openURL(`${SITE_URL}/terms`)} style={{ color: c.primary }}>Terms</Text> and{' '}
            <Text onPress={() => void Linking.openURL(`${SITE_URL}/privacy`)} style={{ color: c.primary }}>Privacy Policy</Text>.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
