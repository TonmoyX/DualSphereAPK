import * as Device from 'expo-device';
import { Platform } from 'react-native';

const GB = 1024 ** 3;

/**
 * Lower-end Android phones (4 GB of RAM or less, or older than Android 12): the app skips its costliest extras there —
 * the live blur behind the floating bars (frosted instead) — and keeps fewer posts ready off screen, so scrolling
 * and switching tabs stay smooth. (A "4 GB" phone reports a little under 4 GB.)
 */
export const liteDevice =
  Platform.OS === 'android' && ((Device.totalMemory ?? 8 * GB) < 5 * GB || (Device.platformApiLevel ?? 99) < 31);
