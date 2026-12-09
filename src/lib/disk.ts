import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/**
 * Small JSON files kept on the phone between launches (the last feed, the signed-in profile…), so the app opens with
 * content straight away on a slow or missing connection. Web preview: localStorage. Never holds secrets — tokens stay
 * in the secure store.
 */
const web = Platform.OS === 'web';
const file = (name: string) => new File(Paths.document, `ds-${name}.json`);

export async function readJson<T>(name: string): Promise<T | null> {
  try {
    if (web) {
      const v = globalThis.localStorage?.getItem(`ds-${name}`);
      return v ? (JSON.parse(v) as T) : null;
    }
    const f = file(name);
    if (!f.exists) return null;
    return JSON.parse(await f.text()) as T;
  } catch {
    return null;
  }
}

export async function writeJson(name: string, value: unknown): Promise<void> {
  try {
    const text = JSON.stringify(value);
    if (web) { globalThis.localStorage?.setItem(`ds-${name}`, text); return; }
    const f = file(name);
    if (!f.exists) f.create();
    f.write(text);
  } catch {
    // full disk / private mode: the app simply starts without the saved copy next time
  }
}

export async function removeJson(name: string): Promise<void> {
  try {
    if (web) { globalThis.localStorage?.removeItem(`ds-${name}`); return; }
    const f = file(name);
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
}
