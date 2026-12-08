import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, ExternalLink, MessageCircle } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Linking, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { BackBar } from '@/components/top-bar';
import { VerificationCard } from '@/components/verification-card';
import { Button, Card, Divider, Input, Sheet } from '@/components/ui';
import { clearTokens, del, errorMessage, put, SITE_URL } from '@/lib/api';
import { closeSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { FriendsVisibility, SelfUser } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

const VIS: { v: FriendsVisibility; label: string }[] = [
  { v: 'public', label: 'Everyone' },
  { v: 'friends', label: 'Friends' },
  { v: 'only_me', label: 'Only me' },
];

export default function Settings() {
  const { c } = useTheme();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const remove = useMutation({
    mutationFn: () => del<{ deleted: boolean }>('/account', { password }),
    onSuccess: async () => {
      setDeleting(false);
      await clearTokens();
      closeSocket();
      qc.clear();
      setUser(null);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const save = useMutation({
    mutationFn: (body: Partial<SelfUser>) => put<{ user: SelfUser }>('/users/me', body),
    onSuccess: (r) => r.user && setUser(r.user),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (!user) return null;
  const toggle = (label: string, hint: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>{label}</Text>
        <Text style={{ color: c.mutedFg, fontSize: 12, marginTop: 2 }}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.primary }} />
    </View>
  );
  const link = (label: string, path: string): ReactNode => (
    <Pressable onPress={() => void Linking.openURL(`${SITE_URL}${path}`)} style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
      <Text style={{ flex: 1, color: c.foreground, fontWeight: '600', fontSize: 15 }}>{label}</Text>
      <ExternalLink size={16} color={c.mutedFg} />
    </Pressable>
  );
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Settings & privacy" />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 40 }}>
        <Text style={{ color: c.mutedFg, fontWeight: '700', fontSize: 12, marginLeft: 6 }}>PRIVACY</Text>
        <Card style={{ overflow: 'hidden' }}>
          {toggle('Lock profile', 'Only friends can see your posts and photos', user.profileLocked, (v) => save.mutate({ profileLocked: v }))}
          <Divider />
          {toggle('Show when you are active', 'Friends see when you are online', user.showActivity, (v) => save.mutate({ showActivity: v }))}
          <Divider />
          <View style={{ padding: 16, gap: 8 }}>
            <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>Who can see your friends list</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {VIS.map((o) => (
                <Pressable key={o.v} onPress={() => save.mutate({ friendsVisibility: o.v })} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: user.friendsVisibility === o.v ? c.primary : c.muted }}>
                  <Text style={{ color: user.friendsVisibility === o.v ? '#fff' : c.foreground, fontWeight: '600' }}>{o.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </Card>
        <Text style={{ color: c.mutedFg, fontWeight: '700', fontSize: 12, marginLeft: 6 }}>CHATS</Text>
        <Card style={{ overflow: 'hidden' }}>
          <Pressable onPress={() => router.push('/chat-settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
            <MessageCircle size={20} color={c.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>Chat settings</Text>
              <Text style={{ color: c.mutedFg, fontSize: 12, marginTop: 2 }}>Notifications, read receipts, who can message you, text size</Text>
            </View>
            <ChevronRight size={16} color={c.mutedFg} />
          </Pressable>
        </Card>
        <VerificationCard displayName={user.displayName} />
        <Text style={{ color: c.mutedFg, fontWeight: '700', fontSize: 12, marginLeft: 6 }}>ACCOUNT</Text>
        <Card style={{ overflow: 'hidden' }}>
          <View style={{ padding: 16 }}>
            <Text style={{ color: c.mutedFg, fontSize: 12 }}>Email</Text>
            <Text style={{ color: c.foreground, fontSize: 15, marginTop: 2 }}>{user.email}{(user.emailVerified ?? user.isVerified) ? '' : ' (not verified)'}</Text>
          </View>
          <Divider />
          {link('Password, two-factor & sessions', '/settings')}
          <Divider />
          {link('Download your data', '/settings')}
          <Divider />
          <Pressable onPress={() => setDeleting(true)} style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
            <Text style={{ flex: 1, color: c.destructive, fontWeight: '600', fontSize: 15 }}>Delete account</Text>
            <ChevronRight size={16} color={c.mutedFg} />
          </Pressable>
        </Card>
      </ScrollView>
      <Sheet open={deleting} onClose={() => { setDeleting(false); setPassword(''); }} title="Delete account">
        <View style={{ padding: 16, gap: 12 }}>
          <Text style={{ color: c.foreground }}>This permanently deletes your account, profile, posts (including anonymous ones), comments and messages. It can&apos;t be undone.</Text>
          <Input value={password} onChangeText={setPassword} placeholder="Enter your password to confirm" secureTextEntry autoComplete="current-password" />
          <Button
            title="Delete my account"
            variant="destructive"
            disabled={!password}
            loading={remove.isPending}
            onPress={() => Alert.alert('Delete your account?', 'This cannot be undone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove.mutate() }])}
          />
        </View>
      </Sheet>
    </View>
  );
}
