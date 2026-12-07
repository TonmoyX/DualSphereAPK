import { useQuery } from '@tanstack/react-query';
import { Bell, Clapperboard, Home, Users, UsersRound } from 'lucide-react-native';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { Avatar, CountBadge } from './ui';

export const TAB_NAMES = ['index', 'reels', 'friends', 'communities', 'notifications', 'menu'] as const;
export type TabName = (typeof TAB_NAMES)[number];
const ICONS = { index: Home, reels: Clapperboard, friends: Users, communities: UsersRound, notifications: Bell } as const;
const LABELS: Record<TabName, string> = { index: 'Home', reels: 'Reels', friends: 'Friends', communities: 'Communities', notifications: 'Notifications', menu: 'Your account' };

/**
 * Facebook-style bottom bar, same order as the web's phone view: Home · Reels · Friends · Communities · Notifications · You.
 * Used by the tab navigator and by stack pages that show it too (profile), like every page on the website.
 * "You" opens the account menu page. With `collapsible` it slides away while scrolling down.
 */
export function BottomNav({ active, onTab, collapsible = true }: { active?: TabName; onTab: (name: TabName) => void; collapsible?: boolean }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { anim } = useChrome();
  const { data: unread } = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => get<{ count: number }>('/notifications/unread-count'), enabled: !!user, refetchInterval: 60_000 });
  const { data: fc } = useQuery({ queryKey: ['friends', 'counts'], queryFn: () => get<{ incoming: number }>('/friends/counts'), enabled: !!user, refetchInterval: 120_000 });
  const badges: Partial<Record<TabName, number>> = { notifications: unread?.count, friends: fc?.incoming };
  const full = 56 + insets.bottom;

  return (
    <Animated.View style={{ height: collapsible ? anim.interpolate({ inputRange: [0, 1], outputRange: [full, 0] }) : full, overflow: 'hidden' }}>
      <View style={[styles.bar, { backgroundColor: c.glass, borderColor: c.border, paddingBottom: insets.bottom }]}>
        {TAB_NAMES.map((name) => {
          const isMenu = name === 'menu';
          const on = active === name;
          const Icon = isMenu ? null : ICONS[name];
          return (
            <Pressable
              key={name}
              onPress={() => onTab(name)}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={LABELS[name]}
            >
              <View style={[styles.pill, on && { backgroundColor: c.primary + '1a' }]}>
                {Icon ? (
                  <Icon size={25} color={on ? c.primary : c.mutedFg} strokeWidth={on ? 2.4 : 2} />
                ) : (
                  <View style={{ borderRadius: 16, borderWidth: 2, borderColor: on ? c.primary : 'transparent' }}>
                    <Avatar uri={user?.avatarUrl} name={user?.displayName ?? '?'} size={28} />
                  </View>
                )}
                <CountBadge n={badges[name]} />
              </View>
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
});
