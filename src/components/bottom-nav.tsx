import { useQuery } from '@tanstack/react-query';
import { Bell, CircleUserRound, Clapperboard, Home, Users, UsersRound } from 'lucide-react-native';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { Glass, NAV_H, navBottom, type BlurTarget } from './glass';
import { Avatar, CountBadge } from './ui';

export const TAB_NAMES = ['index', 'reels', 'friends', 'communities', 'notifications', 'menu'] as const;
export type TabName = (typeof TAB_NAMES)[number];
const ICONS = { index: Home, reels: Clapperboard, friends: Users, communities: UsersRound, notifications: Bell } as const;
const LABELS: Record<TabName, string> = { index: 'Home', reels: 'Reels', friends: 'Friends', communities: 'Communities', notifications: 'Notifications', menu: 'Your account' };

/**
 * Facebook-style bottom bar, same order as the web's phone view: Home · Reels · Friends · Communities · Notifications · You.
 * Used by the tab navigator and by stack pages that show it too (profile), like every page on the website.
 * "You" opens the account menu page. With `collapsible` it slides away while scrolling down.
 * A floating, rounded liquid-glass bar over the page (the page scrolls under it; lists leave room via useNavSpace).
 */
export function BottomNav({ active, onTab, collapsible = true, blurTarget }: {
  active?: TabName; onTab: (name: TabName) => void; collapsible?: boolean; blurTarget?: BlurTarget | null;
}) {
  const { c, isDark } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const { anim } = useChrome();
  const { data: unread } = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => get<{ count: number }>('/notifications/unread-count'), enabled: !!user, refetchInterval: 60_000 });
  const { data: fc } = useQuery({ queryKey: ['friends', 'counts'], queryFn: () => get<{ incoming: number }>('/friends/counts'), enabled: !!user, refetchInterval: 120_000 });
  const badges: Partial<Record<TabName, number>> = { notifications: unread?.count, friends: fc?.incoming };
  const bottom = navBottom(insets.bottom);
  const overVideo = active === 'reels'; // dark glass over the black reels page (icons and the circle keep the same colours)
  // Icons are pure white on the dark glass (dark theme / over Reels); on the light theme's pale glass white would vanish,
  // so they're the text colour there. The selected tab keeps its tinted circle.
  const iconColor = isDark || overVideo ? '#ffffff' : c.foreground;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: 'absolute', left: 12, right: 12, bottom,
        transform: [{ translateY: collapsible ? anim.interpolate({ inputRange: [0, 1], outputRange: [0, NAV_H + bottom + 24] }) : 0 }],
      }}
    >
      <Glass target={blurTarget} radius={NAV_H / 2} contentStyle={styles.bar} dark={overVideo || undefined}>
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
              <View style={[styles.pill, on && { backgroundColor: c.primary + '33', borderColor: c.primary + '66' }]}>
                {Icon ? (
                  <Icon size={25} color={iconColor} strokeWidth={on ? 2.5 : 2} />
                ) : user?.avatarUrl ? (
                  // their photo, the same size as the other icons (a thin ring in the icon colour)
                  <View style={{ borderRadius: 14, borderWidth: on ? 2 : 1.5, borderColor: iconColor }}>
                    <Avatar uri={user.avatarUrl} name={user.displayName ?? '?'} size={24} />
                  </View>
                ) : (
                  // no photo → an outline profile icon like the rest (not an initials bubble)
                  <CircleUserRound size={25} color={iconColor} strokeWidth={on ? 2.5 : 2} />
                )}
                <CountBadge n={badges[name]} />
              </View>
            </Pressable>
          );
        })}
      </Glass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingHorizontal: 4 },
  tab: { flex: 1, height: NAV_H, alignItems: 'center', justifyContent: 'center' },
  // A crisp circle behind the selected icon: tinted fill + a thin edge so it reads clearly on the glass
  pill: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
});
