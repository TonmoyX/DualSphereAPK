import type { BottomTabBarProps, BottomTabNavigationOptions } from 'expo-router/tabs';
import { Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { Dimensions, Easing, PanResponder, View, type PanResponderGestureState } from 'react-native';
import { BottomNav, useVisibleTabs, type TabName } from '@/components/bottom-nav';
import { FloatingNavArea, useFrontBlurTarget } from '@/components/glass';
import { goHomeTop } from '@/lib/home-events';
import { useChrome } from '@/providers/chrome';

type TabNav = Pick<BottomTabBarProps, 'state' | 'emitter' | 'navigateToTab'> & { visible?: readonly string[] };
/** Latest navigation state of the tabs, for the swipe handler (which sits outside the tab bar). */
let tabNav: TabNav | null = null;

/** Go to a tab the same way a tap on the bar does (tabPress event first, so listeners can still prevent it). */
function goTo({ state, emitter, navigateToTab }: TabNav, name: string) {
  const current = state.routes[state.index];
  const route = state.routes.find((r) => r.name === name);
  if (!route) return;
  const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
  if (route.key !== current?.key && !e.defaultPrevented) navigateToTab(route.key);
  else if (name === 'index') goHomeTop(); // already on Home → back to the top + refresh
}

function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { show } = useChrome();
  // Switching tabs always brings the bars back (same as the web)
  useEffect(() => { show(); }, [state.index, show]);
  const visible = useVisibleTabs();
  useEffect(() => {
    tabNav = { state, emitter, navigateToTab, visible };
  }, [state, emitter, navigateToTab, visible]);
  useEffect(() => () => { tabNav = null; }, []);
  const current = state.routes[state.index];
  const blurTarget = useFrontBlurTarget(); // the tab screen in front (blurred under the glass bar)
  return <BottomNav blurTarget={blurTarget} active={current?.name as TabName} onTab={(name) => goTo({ state, emitter, navigateToTab }, name)} />;
}

// A horizontal swipe (clearly more sideways than up/down) that went far enough, or was a quick flick
const isSideways = (g: PanResponderGestureState) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8;
const isSwipe = (g: PanResponderGestureState) =>
  Math.abs(g.dx) > Math.abs(g.dy) * 1.5 && (Math.abs(g.dx) > 70 || (Math.abs(g.dx) > 30 && Math.abs(g.vx) > 0.45));

/**
 * Tabs slide sideways like pages: the new tab comes in from the side it sits on in the bar (to the right of the current
 * one → from the right), the old one moves out the other way. Same for taps on the bar and for swipes.
 */
const W = Dimensions.get('window').width;
const slide: BottomTabNavigationOptions = {
  animation: 'shift',
  transitionSpec: { animation: 'timing', config: { duration: 230, easing: Easing.out(Easing.cubic) } },
  sceneStyleInterpolator: ({ current }) => ({
    sceneStyle: { transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-W, 0, W] }) }] },
  }),
};

export default function TabsLayout() {
  // Swipe left / right anywhere on a tab screen → the next / previous tab. No wrap-around: on the first tab a swipe
  // towards the left edge does nothing, and on the last tab a swipe towards the right does nothing.
  // Only claims the touch once it's clearly sideways — vertical scrolling, horizontal lists (stories, pills) and
  // controls that hold on to their own drag (the reel scrubber) keep working as before.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => isSideways(g),
      onPanResponderTerminationRequest: () => true,
      onPanResponderRelease: (_, g) => {
        const nav = tabNav;
        if (!nav || !isSwipe(g)) return;
        // Only the tabs in the bar: the ones taken out are skipped (e.g. without Communities, Friends ↔ Notifications)
        const routes = nav.state.routes.filter((r) => !nav.visible || nav.visible.includes(r.name));
        const current = nav.state.routes[nav.state.index];
        const index = routes.findIndex((r) => r.key === current?.key);
        if (index < 0) return; // on a page whose tab was taken out (opened from the menu) — no place in the bar to swipe from
        const next = index + (g.dx < 0 ? 1 : -1); // finger moved right→left → the tab on the right
        if (next < 0 || next >= routes.length) return; // already at that end
        goTo(nav, routes[next].name);
      },
    }),
  );

  // The tab bar floats over the screens (position: absolute), so they run to the bottom edge under the glass
  return (
    <FloatingNavArea>
      <View style={{ flex: 1 }} {...pan.panHandlers}>
        <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, freezeOnBlur: true, ...slide }}>
          <Tabs.Screen name="index" />
          <Tabs.Screen name="reels" />
          <Tabs.Screen name="ai" />
          <Tabs.Screen name="friends" />
          <Tabs.Screen name="communities" />
          <Tabs.Screen name="notifications" />
          <Tabs.Screen name="menu" />
        </Tabs>
      </View>
    </FloatingNavArea>
  );
}
