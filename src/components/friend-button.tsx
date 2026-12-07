import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, UserCheck, UserPlus, UserX } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { del, errorMessage, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { FriendStatus } from '@/lib/types';
import { useToast } from '@/providers/toast';
import { Button } from './ui';

/** Add / Cancel / Confirm+Delete / Friends — same states as the web button. */
export function FriendButton({ userId, name, status: initial, size = 'sm', onChange }: { userId: string; name: string; status: FriendStatus; size?: 'sm' | 'md'; onChange?: (s: FriendStatus) => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState(initial);
  const m = useMutation({
    mutationFn: (a: 'add' | 'cancel' | 'accept' | 'decline' | 'unfriend') =>
      ({
        add: () => post<{ status: FriendStatus }>(`/friends/requests/${userId}`),
        cancel: () => del<{ status: FriendStatus }>(`/friends/requests/${userId}`),
        accept: () => post<{ status: FriendStatus }>(`/friends/requests/${userId}/accept`),
        decline: () => post<{ status: FriendStatus }>(`/friends/requests/${userId}/decline`),
        unfriend: () => del<{ status: FriendStatus }>(`/friends/${userId}`),
      })[a](),
    onSuccess: (r) => {
      const s = r?.status ?? 'none';
      setStatus(s);
      onChange?.(s);
      void qc.invalidateQueries({ queryKey: ['friends'] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (status === 'self') return null;
  if (status === 'incoming')
    return (
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Button size={size} title="Confirm" onPress={() => m.mutate('accept')} loading={m.isPending} />
        <Button size={size} title="Delete" variant="secondary" onPress={() => m.mutate('decline')} />
      </View>
    );
  if (status === 'outgoing') return <Button size={size} variant="secondary" title="Cancel request" icon={<UserX size={16} color={c.foreground} />} onPress={() => m.mutate('cancel')} loading={m.isPending} />;
  if (status === 'friends')
    return (
      <Button
        size={size}
        variant="secondary"
        title="Friends"
        icon={<UserCheck size={16} color={c.foreground} />}
        onPress={() => Alert.alert(`Unfriend ${name}?`, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Unfriend', style: 'destructive', onPress: () => m.mutate('unfriend') }])}
      />
    );
  return <Button size={size} title="Add friend" icon={m.isSuccess ? <Check size={16} color="#fff" /> : <UserPlus size={16} color="#fff" />} onPress={() => m.mutate('add')} loading={m.isPending} />;
}
