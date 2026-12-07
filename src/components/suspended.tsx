import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';
import { Button } from './ui';

interface Status {
  suspended: boolean;
  reason?: string | null;
  until?: string | null;
  appeal?: { status: 'pending' | 'approved' | 'rejected'; response?: string | null } | null;
  canAppeal?: boolean;
  nextAppealAt?: string | null;
}

/** Shown instead of the app when the account is suspended, with the appeal form. */
export function SuspendedScreen() {
  const { c } = useTheme();
  const { logout, refetch } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [msg, setMsg] = useState('');
  const { data: s } = useQuery({ queryKey: ['suspension'], queryFn: () => get<Status>('/account/suspension'), retry: false });
  const appeal = useMutation({
    mutationFn: () => post('/account/suspension/appeal', { message: msg }),
    onSuccess: () => { setMsg(''); toast('Request sent — we will review it', 'success'); void qc.invalidateQueries({ queryKey: ['suspension'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (s && !s.suspended) void refetch();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 28, gap: 14 }}>
        <ShieldAlert size={52} color={c.destructive} style={{ alignSelf: 'center' }} />
        <Text style={{ color: c.foreground, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>Your account is suspended</Text>
        {!!s?.reason && <Text style={{ color: c.mutedFg, textAlign: 'center' }}>Reason: {s.reason}</Text>}
        {s && <Text style={{ color: c.mutedFg, textAlign: 'center' }}>{s.until ? `Until ${new Date(s.until).toLocaleString()}` : 'This suspension has no end date.'}</Text>}
        {s?.appeal?.status === 'pending' ? (
          <Text style={{ color: c.foreground, textAlign: 'center', fontWeight: '600' }}>Your review request is being looked at.</Text>
        ) : s?.canAppeal ? (
          <>
            <TextInput
              value={msg}
              onChangeText={setMsg}
              multiline
              placeholder="Tell us why we should review this (at least 10 characters)"
              placeholderTextColor={c.mutedFg}
              style={{ minHeight: 110, color: c.foreground, backgroundColor: c.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: c.border, textAlignVertical: 'top' }}
            />
            <Button title="Request a review" onPress={() => appeal.mutate()} loading={appeal.isPending} disabled={msg.trim().length < 10} />
          </>
        ) : s?.nextAppealAt ? (
          <Text style={{ color: c.mutedFg, textAlign: 'center' }}>You can ask again after {new Date(s.nextAppealAt).toLocaleDateString()}.</Text>
        ) : null}
        <Button title="Log out" variant="secondary" onPress={() => void logout()} />
      </ScrollView>
    </SafeAreaView>
  );
}
