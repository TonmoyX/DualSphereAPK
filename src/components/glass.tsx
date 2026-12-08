import { BlurTargetView, BlurView } from 'expo-blur';
import { useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';

/**
 * iOS-style "liquid glass" for floating bars: the page shows through, blurred, under a bright edge and soft sheen.
 *
 * Android only blurs what's inside a BlurTargetView, and a glass bar must not sit inside the target it blurs. So a
 * screen wraps its scrolling content in <GlassScreen>, and floating bars are rendered next to it (not inside).
 * Without a target (or on old devices) the glass falls back to a frosted, mostly opaque surface.
 */
export type BlurTarget = RefObject<ComponentRef<typeof View> | null>;
type Target = BlurTarget;

// ── The blur target of the tab screen in front, for the floating tab bar ──
let current: Target | null = null;
const listeners = new Set<() => void>();
const setCurrent = (t: Target | null) => { current = t; listeners.forEach((l) => l()); };
export const useFrontBlurTarget = () =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => null);

/**
 * Wraps a screen's content as the thing glass bars blur. `register`: this is a tab screen, so the tab bar blurs it while
 * it's in front. `overlay` renders floating glass bars over the content (they receive the target).
 */
export function GlassScreen({ children, style, register = true, overlay, background }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; register?: boolean; overlay?: (target: Target) => ReactNode; background?: string;
}) {
  const { c } = useTheme();
  // The target view, kept in state (callback ref) → a stable { current } object for the glass bars, updated once it mounts
  const [node, setNode] = useState<ComponentRef<typeof View> | null>(null);
  const ref = useMemo<Target>(() => ({ current: node }), [node]);
  const focused = useIsFocused();
  useEffect(() => {
    if (!register || !focused || !node) return;
    setCurrent(ref);
    return () => { if (current === ref) setCurrent(null); };
  }, [register, focused, node, ref]);
  return (
    <View style={[{ flex: 1 }, style]}>
      {/* The target needs its own background — that's what shows (blurred) behind the glass */}
      <BlurTargetView ref={setNode} style={{ flex: 1, backgroundColor: background ?? c.background }}>{children}</BlurTargetView>
      {overlay?.(ref)}
    </View>
  );
}

export function Glass({ children, target, radius = 999, style, contentStyle, dark }: {
  children: ReactNode; target?: Target | null; radius?: number; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>;
  /** Dark glass regardless of the theme (over videos, e.g. Reels) */
  dark?: boolean;
}) {
  const theme = useTheme();
  const isDark = dark ?? theme.isDark;
  // Real blur everywhere except Android without a target
  const blurred = Platform.OS !== 'android' || !!target;
  // Light glass stays clear (a faint white wash over the blur, bright rim, soft shadow) so the page reads through it;
  // dark glass is a smoky tint. Without real blur (Android, no target) both turn frosted and mostly opaque.
  const veil = isDark ? `rgba(22,22,30,${blurred ? 0.14 : 0.86})` : `rgba(255,255,255,${blurred ? 0.06 : 0.86})`;
  const sheen: [string, string, string] = isDark
    ? ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0.06)']
    : ['rgba(255,255,255,0.42)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0.18)'];
  return (
    <View style={[styles.shadow, { borderRadius: radius }, isDark && { shadowOpacity: 0.45 }, style]}>
      <View style={[styles.clip, { borderRadius: radius, borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)' }]}>
        <BlurView
          intensity={Platform.OS === 'web' ? 55 : 70}
          tint={isDark ? 'dark' : 'default'}
          blurMethod={target ? 'dimezisBlurView' : 'none'}
          blurTarget={target ?? undefined}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veil }]} />
        <LinearGradient pointerEvents="none" colors={sheen} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
        {/* thin inner rim, brighter on top — the "liquid" edge */}
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderTopWidth: 1.5, borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.7)', borderTopColor: isDark ? 'rgba(255,255,255,0.18)' : '#fff' }]} />
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Android draws elevation shadows through translucent views (dark smudge) → shadow on iOS / web only
  shadow: { shadowColor: '#000', shadowOpacity: 0.16, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } },
  clip: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
});

// ── Room for the floating tab bar at the bottom of scrolling content ──
export const NAV_H = 62;
const NavCtx = createContext(false);
export const FloatingNavArea = ({ children }: { children: ReactNode }) => <NavCtx.Provider value>{children}</NavCtx.Provider>;
/** Distance from the bottom of the screen to the bar's top edge. */
// Just above the system navigation (gesture bar / buttons); a hair off the edge when there's none
export const navBottom = (insetBottom: number) => (insetBottom > 0 ? insetBottom : 4);
/** Bottom padding a list needs so its last item can scroll clear of the floating tab bar (0 on pages without it). */
export function useNavSpace() {
  const inArea = useContext(NavCtx);
  const insets = useSafeAreaInsets();
  return inArea ? navBottom(insets.bottom) + NAV_H + 10 : 0;
}
