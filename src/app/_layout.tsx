import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MaintenanceScreen } from '@/components/maintenance';
import { ForcedUpdateScreen, UpdatePrompt, useForcedUpdate } from '@/components/update-prompt';
import { SuspendedScreen } from '@/components/suspended';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { AuthProvider, useAuth } from '@/providers/auth';
import { CallProvider } from '@/providers/calls';
import { ChromeProvider } from '@/providers/chrome';
import { useSettings, useSettingsSync } from '@/providers/settings';
import { useDmRealtime } from '@/hooks/use-dm';
import { ToastProvider } from '@/providers/toast';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
          },
        },
      }),
  );
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <ToastProvider>
            <CallProvider>
              <ChromeProvider>
                <Root />
              </ChromeProvider>
            </CallProvider>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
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
        </Stack.Protected>
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" />
          <Stack.Screen name="signup" />
        </Stack.Protected>
      </Stack>
      <UpdatePrompt />
    </>
  );
}
