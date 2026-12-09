import type { BottomTabBarProps } from 'expo-router/tabs';
import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { BottomNav, type TabName } from '@/components/bottom-nav';
import { FloatingNavArea, useFrontBlurTarget } from '@/components/glass';
import { goHomeTop } from '@/lib/home-events';
import { useChrome } from '@/providers/chrome';

function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const { show } = useChrome();
  // Switching tabs always brings the bars back (same as the web)
  useEffect(() => { show(); }, [state.index, show]);
  const current = state.routes[state.index];
  const blurTarget = useFrontBlurTarget(); // the tab screen in front (blurred under the glass bar)
  return (
    <BottomNav
      blurTarget={blurTarget}
      active={current?.name as TabName}
      onTab={(name) => {
        const route = state.routes.find((r) => r.name === name);
        if (!route) return;
        const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
        if (route.key !== current?.key && !e.defaultPrevented) navigateToTab(route.key);
        else if (name === 'index') goHomeTop(); // already on Home → back to the top + refresh
      }}
    />
  );
}

export default function TabsLayout() {
  // The tab bar floats over the screens (position: absolute), so they run to the bottom edge under the glass
  return (
    <FloatingNavArea>
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, freezeOnBlur: true }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="reels" />
      <Tabs.Screen name="friends" />
      <Tabs.Screen name="communities" />
      <Tabs.Screen name="notifications" />
      <Tabs.Screen name="menu" />
    </Tabs>
    </FloatingNavArea>
  );
}
