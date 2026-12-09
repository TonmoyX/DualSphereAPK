import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Input } from '@/components/ui';
import { ApiError, errorMessage, post, SITE_URL } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { SelfUser } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';

const GENDERS = [
  { v: 'female', label: 'Female' },
  { v: 'male', label: 'Male' },
  { v: 'custom', label: 'Custom' },
  { v: 'prefer_not_say', label: 'Prefer not to say' },
];

export default function Signup() {
  const { features } = useSettings();
  const { c } = useTheme();
  const router = useRouter();
  const { setUser } = useAuth();
  const [f, setF] = useState({ first: '', last: '', day: '', month: '', year: '', gender: '', email: '', username: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    const local: Record<string, string> = {};
    if (!f.first.trim()) local.displayName = 'Enter your first name';
    const d = Number(f.day), m = Number(f.month), y = Number(f.year);
    if (!d || !m || !y || d > 31 || m > 12 || y < 1900) local.birthDate = 'Enter your date of birth (DD MM YYYY)';
    if (!f.gender) local.gender = 'Select your gender';
    if (Object.keys(local).length) return setErrors(local);
    setErrors({});
    setError(null);
    setBusy(true);
    try {
      const r = await post<{ user: SelfUser }>('/auth/signup', {
        displayName: `${f.first.trim()} ${f.last.trim()}`.trim(),
        birthDate: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        gender: f.gender,
        email: f.email.trim(),
        username: f.username.trim(),
        password: f.password,
        website: '',
      });
      setUser(r.user);
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details)) setErrors(Object.fromEntries((e.details as { path: string; message: string }[]).map((x) => [x.path, x.message])));
      if (e instanceof ApiError && e.code === 'USERNAME_TAKEN') setErrors({ username: e.message });
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const label = (t: string) => <Text style={{ color: c.foreground, fontWeight: '700', marginTop: 6 }}>{t}</Text>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} hitSlop={10}><ArrowLeft size={26} color={c.foreground} /></Pressable>
          <Text style={{ color: c.foreground, fontSize: 28, fontWeight: '800', marginTop: 6 }}>Create an account</Text>
          <Text style={{ color: c.mutedFg }}>It&apos;s quick and easy.</Text>
          {label('Name')}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Input placeholder="First name" value={f.first} onChangeText={set('first')} error={errors.displayName} maxLength={32} /></View>
            <View style={{ flex: 1 }}><Input placeholder="Surname" value={f.last} onChangeText={set('last')} maxLength={31} /></View>
          </View>
          {label('Date of birth')}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Input placeholder="DD" keyboardType="number-pad" maxLength={2} value={f.day} onChangeText={set('day')} /></View>
            <View style={{ flex: 1 }}><Input placeholder="MM" keyboardType="number-pad" maxLength={2} value={f.month} onChangeText={set('month')} /></View>
            <View style={{ flex: 1.4 }}><Input placeholder="YYYY" keyboardType="number-pad" maxLength={4} value={f.year} onChangeText={set('year')} /></View>
          </View>
          {!!errors.birthDate && <Text style={{ color: c.destructive, fontSize: 12 }}>{errors.birthDate}</Text>}
          {label('Gender')}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {GENDERS.map((g) => (
              <Pressable key={g.v} onPress={() => set('gender')(g.v)} style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: f.gender === g.v ? c.primary : c.border, backgroundColor: f.gender === g.v ? c.primary + '14' : c.card }}>
                <Text style={{ color: c.foreground, fontWeight: '600' }}>{g.label}</Text>
              </Pressable>
            ))}
          </View>
          {!!errors.gender && <Text style={{ color: c.destructive, fontSize: 12 }}>{errors.gender}</Text>}
          {label('Account')}
          <Input placeholder="Email address" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={f.email} onChangeText={set('email')} error={errors.email} />
          <Input placeholder="Username" autoCapitalize="none" autoCorrect={false} value={f.username} onChangeText={set('username')} error={errors.username} />
          <Input placeholder="New password" secureTextEntry autoComplete="new-password" textContentType="newPassword" value={f.password} onChangeText={set('password')} error={errors.password} />
          {!!error && <Text style={{ color: c.destructive }}>{error}</Text>}
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>
            By tapping Sign up you agree to our <Text onPress={() => void Linking.openURL(`${SITE_URL}/terms`)} style={{ color: c.primary }}>Terms</Text> and{' '}
            <Text onPress={() => void Linking.openURL(`${SITE_URL}/privacy`)} style={{ color: c.primary }}>Privacy Policy</Text>.{features.requireEmailVerification ? " We'll email you a link to verify your address." : ''}
          </Text>
          <Button title="Sign up" size="lg" onPress={submit} loading={busy} disabled={!f.email || !f.username || !f.password} />
          <Text onPress={() => router.back()} style={{ color: c.primary, textAlign: 'center', fontWeight: '600', marginTop: 6 }}>Already have an account? Log in</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
