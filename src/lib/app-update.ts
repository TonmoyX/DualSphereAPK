import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Updates from 'expo-updates';
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';
import type { PublicSettings } from './types';

/**
 * App updates — the app isn't on the Play Store, so it updates itself:
 *
 * 1. Over the air (EAS Update): most changes (screens, fixes) are published without a new APK. The app checks on
 *    start and when it comes back to the foreground, downloads in the background and offers "Restart to update".
 *    Only builds with the same native code receive an update (runtimeVersion = fingerprint), so it can't break.
 * 2. New APK (native changes): the admin panel publishes the latest build number + APK link (Settings → Android app).
 *    Older builds offer "Update"; the app downloads the APK and opens Android's installer (one tap on "Install").
 *    Below the admin's minimum build the update is required.
 */
export type ApkInfo = NonNullable<PublicSettings['app']>;

/** This build's number (Android versionCode); null on web / unknown. */
export const currentBuild = (): number | null => {
  const n = Number(Application.nativeBuildVersion);
  return Platform.OS === 'android' && Number.isFinite(n) && n > 0 ? n : null;
};
export const currentVersionName = () => Application.nativeApplicationVersion ?? '';

export function apkUpdate(app: ApkInfo | undefined) {
  const build = currentBuild();
  if (!app || build === null || !app.apkUrl || app.latestVersionCode <= build) return null;
  return { ...app, apkUrl: app.apkUrl, forced: app.minVersionCode > build };
}

// ── shared state (prompt + Settings screen) ──
interface State {
  /** APK download: null = idle, 0..1 = downloading, 'installing' = installer opened */
  apk: number | 'installing' | null;
  apkError: string | null;
  /** OTA: an update was downloaded and is applied by restarting */
  otaReady: boolean;
  checking: boolean;
  lastCheck: number;
}
let state: State = { apk: null, apkError: null, otaReady: false, checking: false, lastCheck: 0 };
const listeners = new Set<() => void>();
const setState = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useUpdateState = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);

/** Download the APK and hand it to Android's package installer. */
export async function installApk(url: string, versionCode: number) {
  if (Platform.OS !== 'android' || typeof state.apk === 'number') return;
  setState({ apk: 0, apkError: null });
  try {
    const target = `${FileSystem.cacheDirectory}DualSphere-${versionCode}.apk`;
    const info = await FileSystem.getInfoAsync(target);
    let uri = target;
    if (!info.exists || (info.size ?? 0) < 1_000_000) {
      const dl = FileSystem.createDownloadResumable(url, target, {}, (p) => {
        if (p.totalBytesExpectedToWrite > 0) setState({ apk: p.totalBytesWritten / p.totalBytesExpectedToWrite });
      });
      const res = await dl.downloadAsync();
      if (!res || res.status >= 400) throw new Error('Download failed');
      uri = res.uri;
    }
    setState({ apk: 'installing' });
    const contentUri = await FileSystem.getContentUriAsync(uri);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      type: 'application/vnd.android.package-archive',
      flags: 1, // FLAG_GRANT_READ_URI_PERMISSION — the installer reads the file through our content:// link
    });
    setState({ apk: null });
  } catch {
    setState({ apk: null, apkError: "Couldn't download the update here — opening it in the browser instead." });
    void Linking.openURL(url).catch(() => {});
  }
}

/** Over-the-air: look for a newer update for this build and download it (then "Restart to update"). */
export async function checkOta(force = false): Promise<'ready' | 'none' | 'error' | 'disabled'> {
  if (!Updates.isEnabled || __DEV__) return 'disabled';
  if (state.otaReady) return 'ready';
  if (state.checking || (!force && Date.now() - state.lastCheck < 30 * 60_000)) return 'none';
  setState({ checking: true, lastCheck: Date.now() });
  try {
    const r = await Updates.checkForUpdateAsync();
    if (!r.isAvailable) return 'none';
    const f = await Updates.fetchUpdateAsync();
    if (f.isNew) { setState({ otaReady: true }); return 'ready'; }
    return 'none';
  } catch {
    return 'error';
  } finally {
    setState({ checking: false });
  }
}

export const applyOta = () => void Updates.reloadAsync().catch(() => {});

/** The update this build is running (for Settings → About). */
export const otaLabel = () => {
  if (!Updates.isEnabled || !Updates.updateId || Updates.isEmbeddedLaunch) return null;
  return Updates.createdAt ? Updates.createdAt.toISOString().slice(0, 16).replace('T', ' ') : Updates.updateId.slice(0, 8);
};
