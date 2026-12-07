import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ArrowLeft, Search, Send } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { useSettings } from '@/providers/settings';
import { goHomeTop } from '@/lib/home-events';
import { CountBadge } from './ui';

export function useDmUnread() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ['dm', 'unread'],
    queryFn: () => get<{ primary: number; requests: number }>('/conversations/unread-count'),
    enabled: !!user,
    refetchInterval: 60_000,
  });
  return (data?.primary ?? 0) + (data?.requests ?? 0);
}

/** Phone top bar from the web app: logo (→ Home) · search · messages. `collapsible`: slides away on scroll down. */
export function TopBar({ active, collapsible }: { active?: 'messages' | 'search'; collapsible?: boolean } = {}) {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dm = useDmUnread();
  const { anim } = useChrome();
  const { site } = useSettings();
  const split = /^(.+?)([A-Z][a-z]+)$/.exec(site.name); // "DualSphere" → "Dual" + "Sphere"
  const row = (
    <View style={styles.row}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {/* Logo + name (web Logo: "Dual" + orange "Sphere"). Tapping it goes Home, scrolls to the top and refreshes the feed */}
        <Pressable onPress={() => { router.navigate('/'); goHomeTop(); }} accessibilityRole="link" accessibilityLabel={`${site.name} home`} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 }}>
          <Image source={require('../../assets/logo.png')} style={{ width: 38, height: 38 }} />
          <Text style={{ fontSize: 19, fontWeight: '700', color: c.foreground }}>
            {split ? split[1] : site.name}
            {!!split && <Text style={{ color: '#f97316' }}>{split[2]}</Text>}
          </Text>
        </Pressable>
      </View>
      <IconBtn onPress={() => router.push('/search')} label="Search" active={active === 'search'}><Search size={24} color={active === 'search' ? c.primary : c.mutedFg} /></IconBtn>
      <IconBtn onPress={() => (active === 'messages' ? router.navigate('/messages') : router.push('/messages'))} label="Messages" active={active === 'messages'}>
        <Send size={23} color={active === 'messages' ? c.primary : c.mutedFg} />
        <CountBadge n={dm} />
      </IconBtn>
    </View>
  );
  return (
    <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: c.glass, borderColor: c.border }]}>
      {collapsible ? (
        <Animated.View style={{ overflow: 'hidden', height: anim.interpolate({ inputRange: [0, 1], outputRange: [56, 0] }), opacity: anim.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: 'clamp' }) }}>
          {row}
        </Animated.View>
      ) : row}
    </View>
  );
}

/** Screen header with a back button (pushed screens). */
export function BackBar({ title, right }: { title?: string; right?: ReactNode }) {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: c.glass, borderColor: c.border }]}>
      <View style={styles.row}>
        <IconBtn onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} label="Back"><ArrowLeft size={24} color={c.foreground} /></IconBtn>
        <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontWeight: '700', fontSize: 17, marginLeft: 4 }}>{title}</Text>
        {right}
      </View>
    </View>
  );
}

export function IconBtn({ children, onPress, label, active }: { children: ReactNode; onPress: () => void; label: string; active?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [styles.icon, active && { backgroundColor: c.primary + '26' }, pressed && { backgroundColor: c.accent }]}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth, zIndex: 10 },
  row: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 2 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
