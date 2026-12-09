import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MaintenanceScreen } from '@/components/maintenance';
import { OfflineBar } from '@/components/offline-bar';
import { ForcedUpdateScreen, UpdatePrompt, useForcedUpdate } from '@/components/update-prompt';
import { SuspendedScreen } from '@/components/suspended';
import { ApiError } from '@/lib/api';
import { startNetworkWatch } from '@/lib/network';
import { diskPersister, PERSIST_BUSTER, PERSIST_MAX_AGE, shouldPersistQuery } from '@/lib/query-persist';
import { useTheme } from '@/lib/theme';
import { AuthProvider, useAuth } from '@/providers/auth';
import { CallProvider } from '@/providers/calls';
import { ChromeProvider } from '@/providers/chrome';
import { useSettings, useSettingsSync } from '@/providers/settings';
import { useDmRealtime } from '@/hooks/use-dm';
import { ToastProvider } from '@/providers/toast';

void SplashScreen.preventAutoHideAsync().catch(() => {});
startNetworkWatch();

export default function RootLayout() {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Kept in memory a while after leaving a screen: going back shows it at once instead of reloading
            gcTime: 30 * 60_000,
            // Try even when the phone *thinks* it's offline (that guess is often wrong on weak signal), then pause
            // and refetch by itself once the connection is back
            networkMode: 'offlineFirst',
            retry: (n, e) => !(e instanceof ApiError && ((e.status >= 400 && e.status < 500) || e.code === 'OFFLINE')) && n < 2,
            retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
          },
          // A post / like / message fails with a clear "you're offline" right away instead of spinning forever
          mutations: { networkMode: 'always' },
        },
      }),
  );
  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider
        client={qc}
        persistOptions={{ persister: diskPersister, maxAge: PERSIST_MAX_AGE, buster: PERSIST_BUSTER, dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery } }}
      >
        <AuthProvider>
          <ToastProvider>
            <CallProvider>
              <ChromeProvider>
                <Root />
              </ChromeProvider>
            </CallProvider>
          </ToastProvider>
        </AuthProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const { user, loading, suspended } = useAuth();
  const { c, isDark } = useTheme();
  const { features } = useSettings();
  const [staffLogin, setStaffLogin] = useState(false);
  const forcedUpdate = useForcedUpdate();
  useDmRealtime(user?.id);
  useSettingsSync();

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.background).catch(() => {});
  }, [c.background]);
  useEffect(() => {
    if (!loading) void SplashScreen.hideAsync().catch(() => {});
  }, [loading]);

  if (loading) return null;
  if (suspended) return <SuspendedScreen />;
  // Maintenance: everyone but staff gets the maintenance screen (logged-out visitors may still open the sign-in for staff)
  const isStaff = !!user && user.role !== 'user';
  if (features.maintenanceMode && !isStaff && (user || !staffLogin)) {
    return <MaintenanceScreen message={features.maintenanceMessage} onStaffLogin={() => setStaffLogin(true)} />;
  }
  // This build is older than the minimum the admin requires → update first
  if (forcedUpdate) return <ForcedUpdateScreen update={forcedUpdate} />;

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background }, animation: 'slide_from_right' }}>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="compose" options={{ animation: 'slide_from_bottom', presentation: 'modal' }} />
          <Stack.Screen name="post/[id]" />
          <Stack.Screen name="profile/[username]" />
          <Stack.Screen name="search" options={{ animation: 'fade' }} />
          <Stack.Screen name="messages/index" />
          <Stack.Screen name="messages/[id]" />
          <Stack.Screen name="c/[slug]" />
          <Stack.Screen name="saved" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="chat-settings" />
          <Stack.Screen name="checkout" />
          <Stack.Screen name="wallet" />
          <Stack.Screen name="creator/index" />
          <Stack.Screen name="creator/dashboard" />
          <Stack.Screen name="ads/index" />
          <Stack.Screen name="ads/new" />
          <Stack.Screen name="ads/studio" />
          <Stack.Screen name="ads/[campaignId]" />
          <Stack.Screen name="business/[slug]" />
        </Stack.Protected>
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
        </Stack.Protected>
      </Stack>
      <UpdatePrompt />
      <OfflineBar />
    </>
  );
}
