import * as SecureStore from 'expo-secure-store';
import { Download, RefreshCw, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { apkUpdate, applyOta, checkOta, currentVersionName, installApk, useUpdateState } from '@/lib/app-update';
import { useTheme } from '@/lib/theme';
import { useSettings } from '@/providers/settings';
import { Button } from './ui';

const LATER_KEY = 'ds_update_later';
const LATER_MS = 24 * 60 * 60_000; // "Later" hides an optional update for a day

const progressText = (apk: number | 'installing' | null) =>
  apk === 'installing' ? 'Opening installer…' : typeof apk === 'number' ? `Downloading… ${Math.round(apk * 100)}%` : null;

function Progress({ value }: { value: number }) {
  const { c } = useTheme();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.muted, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(4, Math.round(value * 100))}%`, height: '100%', backgroundColor: c.primary }} />
    </View>
  );
}

/** Required update (build below the admin's minimum): blocks the app until the new APK is installed. */
export function useForcedUpdate() {
  const { app } = useSettings();
  const u = apkUpdate(app);
  return u?.forced ? u : null;
}

export function ForcedUpdateScreen({ update }: { update: NonNullable<ReturnType<typeof useForcedUpdate>> }) {
  const { c } = useTheme();
  const st = useUpdateState();
  const busy = st.apk !== null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 28, gap: 14 }}>
        <View style={{ alignSelf: 'center', width: 88, height: 88, borderRadius: 44, backgroundColor: c.primary + '1f', alignItems: 'center', justifyContent: 'center' }}>
          <Download size={40} color={c.primary} />
        </View>
        <Text style={{ color: c.foreground, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>Update required</Text>
        <Text style={{ color: c.mutedFg, fontSize: 15, lineHeight: 22, textAlign: 'center' }}>
          A new version of DualSphere{update.latestVersionName ? ` (${update.latestVersionName})` : ''} is needed to keep using the app.
        </Text>
        {!!update.releaseNotes && (
          <ScrollView style={{ maxHeight: 180, backgroundColor: c.muted, borderRadius: 12 }} contentContainerStyle={{ padding: 12 }}>
            <Text style={{ color: c.foreground, fontSize: 14, lineHeight: 20 }}>{update.releaseNotes}</Text>
          </ScrollView>
        )}
        {typeof st.apk === 'number' && <Progress value={st.apk} />}
        <Button title={progressText(st.apk) ?? 'Update now'} loading={busy} onPress={() => void installApk(update.apkUrl, update.latestVersionCode)} />
        {!!st.apkError && <Text style={{ color: c.mutedFg, fontSize: 12, textAlign: 'center' }}>{st.apkError}</Text>}
        <Text style={{ color: c.mutedFg, fontSize: 12, textAlign: 'center' }}>Your account and chats stay as they are. Android will ask you to tap “Install”.</Text>
      </View>
    </SafeAreaView>
  );
}

/**
 * Optional updates, shown as a card at the bottom: a new APK ("Update" → download → installer) or an over-the-air
 * update that's already downloaded ("Restart"). Checks on start and whenever the app comes back to the foreground.
 */
export function UpdatePrompt() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { app } = useSettings();
  const st = useUpdateState();
  const apk = apkUpdate(app);
  // Build number the person said "Later" to within the last day (read once when the app starts)
  const [snoozed, setSnoozed] = useState<number | null>(() => {
    try {
      const v = JSON.parse(SecureStore.getItem(LATER_KEY) ?? 'null') as { code: number; at: number } | null;
      return v && Date.now() - v.at < LATER_MS ? v.code : null;
    } catch { return null; }
  });
  const [otaHidden, setOtaHidden] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void checkOta(true);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void checkOta(); });
    return () => sub.remove();
  }, []);

  const snooze = () => {
    if (!apk) return;
    const v = { code: apk.latestVersionCode, at: Date.now() };
    setSnoozed(v.code);
    void SecureStore.setItemAsync(LATER_KEY, JSON.stringify(v)).catch(() => {});
  };

  const showApk = !!apk && !apk.forced && (st.apk !== null || snoozed !== apk.latestVersionCode);
  const showOta = !showApk && st.otaReady && !otaHidden;
  if (!showApk && !showOta) return null;

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 70, paddingHorizontal: 12 }}>
      <View style={{ backgroundColor: c.card, borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: c.border, elevation: 10, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.primary + '1f', alignItems: 'center', justifyContent: 'center' }}>
            {showApk ? <Download size={20} color={c.primary} /> : <RefreshCw size={20} color={c.primary} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15 }}>
              {showApk ? `New version${apk!.latestVersionName ? ` ${apk!.latestVersionName}` : ''} available` : 'Update ready'}
            </Text>
            <Text numberOfLines={showApk ? 3 : 2} style={{ color: c.mutedFg, fontSize: 13, marginTop: 1 }}>
              {showApk ? apk!.releaseNotes || `You have ${currentVersionName() || 'an older version'}. Update to get the latest features and fixes.` : 'Restart DualSphere to use the latest version.'}
            </Text>
          </View>
          {st.apk === null && (
            <Pressable onPress={showApk ? snooze : () => setOtaHidden(true)} hitSlop={10} accessibilityLabel="Later">
              <X size={18} color={c.mutedFg} />
            </Pressable>
          )}
        </View>
        {typeof st.apk === 'number' && <Progress value={st.apk} />}
        {!!st.apkError && <Text style={{ color: c.mutedFg, fontSize: 12 }}>{st.apkError}</Text>}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {st.apk === null && (
            <View style={{ flex: 1 }}><Button title="Later" variant="secondary" onPress={showApk ? snooze : () => setOtaHidden(true)} /></View>
          )}
          <View style={{ flex: 1 }}>
            {showApk ? (
              <Button title={progressText(st.apk) ?? 'Update'} loading={st.apk !== null} onPress={() => void installApk(apk!.apkUrl, apk!.latestVersionCode)} />
            ) : (
              <Button title="Restart" onPress={applyOta} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
