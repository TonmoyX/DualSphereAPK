import { BlurTargetView, BlurView } from 'expo-blur';
import { useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { liteDevice } from '@/lib/perf';
import { useTheme } from '@/lib/theme';

/**
 * Water-drop glass for floating bars: the page shows through, blurred, under a clear lens with a soft glint.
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
  // Real blur everywhere except Android without a target — and lower-end Android phones, where re-blurring the page
  // on every scrolled frame costs more than it's worth (they get the frosted look instead)
  const liveTarget = target && !liteDevice ? target : null;
  const blurred = Platform.OS !== 'android' || !!liveTarget;
  // A water drop: crystal clear (a light blur, a whisper of tint — the page stays readable through it), an even hair-thin edge — no bright line along the top —
  // a soft specular glint near the top, and light gathering along the bottom like a lens. Without real blur (Android,
  // no target) the tint turns frosted and mostly opaque.
  const veil = isDark ? `rgba(26,28,36,${blurred ? 0.05 : 0.76})` : `rgba(246,247,250,${blurred ? 0.03 : 0.76})`;
  const edge = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.6)';
  const lens: [string, string, string] = isDark
    ? ['rgba(255,255,255,0.03)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.07)']
    : ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0.24)'];
  const glint = isDark ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.35)';
  return (
    <View style={[{ borderRadius: radius, boxShadow: isDark ? '0 12px 32px rgba(0,0,0,0.45)' : '0 12px 32px rgba(15,23,42,0.14), 0 1px 3px rgba(15,23,42,0.08)' }, style]}>
      <View style={{ borderRadius: radius, overflow: 'hidden' }}>
        <BlurView
          intensity={40}
          tint={isDark ? 'dark' : 'default'}
          blurMethod={liveTarget ? 'dimezisBlurViewSdk31Plus' : 'none'}
          blurTarget={liveTarget ?? undefined}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: veil }]} />
        {/* lens light: faint at the top, clear in the middle, brightest along the bottom (light bends through a drop) */}
        <LinearGradient pointerEvents="none" colors={lens} locations={[0, 0.45, 1]} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
        {/* specular glint: a soft blurred blob near the top-left, no hard edge */}
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', top: 10, left: '10%', width: '16%', height: 8, borderRadius: 8,
            backgroundColor: glint, boxShadow: `0 0 22px 10px ${glint}`,
          }}
        />
        {/* even hair-thin edge + soft inner glow */}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, {
            borderRadius: radius, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: edge,
            boxShadow: isDark ? 'inset 0 0 18px rgba(255,255,255,0.06)' : 'inset 0 0 18px rgba(255,255,255,0.45)',
          }]}
        />
        <View style={contentStyle}>{children}</View>
      </View>
    </View>
  );
}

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
