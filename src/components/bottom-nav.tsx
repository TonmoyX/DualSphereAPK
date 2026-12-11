import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Bell, CircleUserRound, Clapperboard, Home, PanelBottomClose, Users, UsersRound } from 'lucide-react-native';
import { useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { get } from '@/lib/api';
import { HIDEABLE_TABS, setTabHidden, useHiddenTabs, type HideableTab } from '@/lib/tab-prefs';
import { useTheme } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { AiMark } from './ai-mark';
import { Glass, NAV_H, navBottom, type BlurTarget } from './glass';
import { Avatar, CountBadge, Sheet, SheetItem } from './ui';

export const TAB_NAMES = ['index', 'reels', 'ai', 'friends', 'communities', 'notifications', 'menu'] as const;
export type TabName = (typeof TAB_NAMES)[number];

/**
 * The tabs in the bar right now — all but Home and "You" can be taken out (Display & accessibility → they move into
 * the menu). AI only shows while the server has it switched on.
 */
export function useVisibleTabs(): readonly TabName[] {
  const hidden = useHiddenTabs() as readonly string[];
  const aiOn = !!useSettings().ai?.enabled;
  return TAB_NAMES.filter((n) => !hidden.includes(n) && (n !== 'ai' || aiOn));
}
const ICONS = { index: Home, reels: Clapperboard, friends: Users, communities: UsersRound, notifications: Bell } as const;
const LABELS: Record<TabName, string> = { index: 'Home', reels: 'Reels', ai: 'DualSphere AI', friends: 'Friends', communities: 'Communities', notifications: 'Notifications', menu: 'Your account' };
const isHideable = (n: TabName): n is HideableTab => (HIDEABLE_TABS as readonly string[]).includes(n);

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
  const tabs = useVisibleTabs();
  const toast = useToast();
  const [holding, setHolding] = useState<HideableTab | null>(null); // press-and-hold on a tab → "Remove from tab bar"
  // A page whose tab was taken out (opened from the menu) → the "You" tab stays lit (it came from there)
  const lit: TabName | undefined = active && !tabs.includes(active) ? 'menu' : active;
  const { data: unread } = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => get<{ count: number }>('/notifications/unread-count'), enabled: !!user, refetchInterval: 60_000 });
  const { data: fc } = useQuery({ queryKey: ['friends', 'counts'], queryFn: () => get<{ incoming: number }>('/friends/counts'), enabled: !!user, refetchInterval: 120_000 });
  const badges: Partial<Record<TabName, number>> = { notifications: unread?.count, friends: fc?.incoming };
  // Counts of tabs that were taken out show on "You" instead, so nothing new gets missed
  badges.menu = TAB_NAMES.reduce((n, t) => n + (tabs.includes(t) ? 0 : (badges[t] ?? 0)), 0);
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
        {tabs.map((name) => {
          const isMenu = name === 'menu';
          const on = lit === name;
          const Icon = isMenu || name === 'ai' ? null : ICONS[name];
          return (
            <Pressable
              key={name}
              onPress={() => onTab(name)}
              onLongPress={isHideable(name) ? () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); setHolding(name); } : undefined}
              delayLongPress={400}
              style={styles.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={LABELS[name]}
            >
              <View style={[styles.pill, on && { backgroundColor: c.primary + '33', borderColor: c.primary + '66' }]}>
                {name === 'ai' ? (
                  <AiMark size={30} active={on} />
                ) : Icon ? (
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
      <Sheet open={!!holding} onClose={() => setHolding(null)} title={holding ? LABELS[holding] : undefined}>
        <SheetItem
          icon={<PanelBottomClose size={22} color={c.foreground} />}
          label="Remove from tab bar"
          hint="Moves it into your menu, above Saved. Bring it back from the menu or Display & accessibility."
          onPress={() => {
            if (!holding) return;
            const name = holding;
            setHolding(null);
            setTabHidden(name, true);
            if (active === name) onTab('menu'); // was on it → go where it moved to
            toast(`${LABELS[name]} moved to your menu`, 'success');
          }}
        />
      </Sheet>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingHorizontal: 4 },
  tab: { flex: 1, height: NAV_H, alignItems: 'center', justifyContent: 'center' },
  // A crisp circle behind the selected icon: tinted fill + a thin edge so it reads clearly on the glass
  pill: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
});
