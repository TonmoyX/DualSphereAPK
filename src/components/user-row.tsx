import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import { Avatar, Verified } from './ui';

export function UserRow({ u, sub, right, size = 48 }: { u: { username: string; displayName: string; avatarUrl: string | null; isVerified?: boolean }; sub?: string; right?: ReactNode; size?: number }) {
  const { c } = useTheme();
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push(`/profile/${u.username}`)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: pressed ? c.accent : 'transparent' })}>
      <Avatar uri={u.avatarUrl} name={u.displayName} size={size} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '600', fontSize: 15, flexShrink: 1 }}>{u.displayName}</Text>
          {u.isVerified && <Verified size={14} />}
        </View>
        <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 13 }}>{sub ?? `@${u.username}`}</Text>
      </View>
      {right}
    </Pressable>
  );
}
