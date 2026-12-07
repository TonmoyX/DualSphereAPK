import { useQueryClient } from '@tanstack/react-query';
import { Wrench } from 'lucide-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { Button } from './ui';

/**
 * Shown instead of the app while the admin has maintenance mode on (staff skip it). The settings query polls
 * every 30s in this state, so the app reopens by itself; "Check again" re-asks right away.
 */
export function MaintenanceScreen({ message, onStaffLogin }: { message: string; onStaffLogin?: () => void }) {
  const { c } = useTheme();
  const { user, logout } = useAuth();
  const qc = useQueryClient();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    await qc.invalidateQueries({ queryKey: ['settings'] }).catch(() => {});
    setChecking(false);
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 28, gap: 14 }}>
        <View style={{ alignSelf: 'center', width: 88, height: 88, borderRadius: 44, backgroundColor: c.identity + '1f', alignItems: 'center', justifyContent: 'center' }}>
          <Wrench size={42} color={c.identity} />
        </View>
        <Text style={{ color: c.foreground, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>Under maintenance</Text>
        <Text style={{ color: c.mutedFg, fontSize: 15, lineHeight: 22, textAlign: 'center' }}>
          {message || 'We are performing scheduled maintenance. Back shortly!'}
        </Text>
        <Button title="Check again" onPress={() => void check()} loading={checking} />
        {user ? (
          <Button title="Log out" variant="secondary" onPress={() => void logout()} />
        ) : onStaffLogin ? (
          <Button title="Staff sign in" variant="secondary" onPress={onStaffLogin} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}
