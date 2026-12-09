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
import { BrandName } from './brand-name';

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

export const TOP_BAR_H = 56;
/**
 * Room a page needs above its content for a collapsible top bar (it floats over the page): status bar + bar.
 * Give it to the list's first item / content padding so nothing starts hidden underneath.
 */
export function useTopBarSpace() {
  const insets = useSafeAreaInsets();
  return insets.top + TOP_BAR_H + StyleSheet.hairlineWidth;
}

/**
 * Phone top bar from the web app: logo (→ Home) · search · messages. `collapsible`: floats over the page (which
 * leaves room with useTopBarSpace) and slides up out of the way on scroll down — moved on the native driver, so the
 * page never re-lays out while scrolling.
 */
export function TopBar({ active, collapsible, right }: { active?: 'messages' | 'search'; collapsible?: boolean; right?: ReactNode } = {}) {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dm = useDmUnread();
  const { anim } = useChrome();
  const { site } = useSettings();
  const row = (
    <View style={styles.row}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {/* Logo + name (web Logo: "Dual" + gradient "Sphere"). Tapping it goes Home, scrolls to the top and refreshes the feed */}
        <Pressable onPress={() => { router.navigate('/'); goHomeTop(); }} accessibilityRole="link" accessibilityLabel={`${site.name} home`} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 }}>
          <Image source={require('../../assets/logo.png')} style={{ width: 38, height: 38 }} />
          <BrandName name={site.name} style={{ fontSize: 19, fontWeight: '700' }} />
        </Pressable>
      </View>
      <IconBtn onPress={() => router.push('/search')} label="Search" active={active === 'search'}><Search size={24} color={active === 'search' ? c.primary : c.mutedFg} /></IconBtn>
      <IconBtn onPress={() => (active === 'messages' ? router.navigate('/messages') : router.push('/messages'))} label="Messages" active={active === 'messages'}>
        <Send size={23} color={active === 'messages' ? c.primary : c.mutedFg} />
        <CountBadge n={dm} />
      </IconBtn>
      {right}
    </View>
  );
  if (collapsible) {
    return (
      <View pointerEvents="box-none" style={styles.float}>
        <Animated.View
          style={[styles.bar, {
            paddingTop: insets.top, backgroundColor: c.glass, borderColor: c.border,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -(TOP_BAR_H + 1)] }) }],
          }]}
        >
          <Animated.View style={{ opacity: anim.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: 'clamp' }) }}>{row}</Animated.View>
        </Animated.View>
        {/* the status bar strip stays put; the bar slides up underneath it */}
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: c.glass }} />
      </View>
    );
  }
  return (
    <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: c.glass, borderColor: c.border }]}>
      {row}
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
  float: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, elevation: 20 },
  row: { height: TOP_BAR_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 2 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
