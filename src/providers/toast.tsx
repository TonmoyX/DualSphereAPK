import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';

type Kind = 'info' | 'success' | 'error';
interface Toast { text: string; kind: Kind; action?: { label: string; onPress: () => void } }
const Ctx = createContext<(t: string | Toast, kind?: Kind) => void>(() => {});

/** Small sonner-like toast at the top of the screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { c } = useTheme();

  const show = useCallback((t: string | Toast, kind: Kind = 'info') => {
    const next = typeof t === 'string' ? { text: t, kind } : t;
    setToast(next);
    if (timer.current) clearTimeout(timer.current);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true }).start();
    timer.current = setTimeout(() => {
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setToast(null));
    }, next.action ? 5000 : 2800);
  }, [anim]);

  const color = toast?.kind === 'error' ? c.destructive : toast?.kind === 'success' ? c.anon : c.foreground;
  return (
    <Ctx.Provider value={show}>
      {children}
      {toast && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.wrap, { top: insets.top + 8, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-20, 0] }) }] }]}
        >
          <Pressable onPress={() => anim.setValue(0)} style={[styles.toast, { backgroundColor: c.card, borderColor: c.border }]}>
            <Text style={{ color, flex: 1, fontSize: 14, fontWeight: '500' }}>{toast.text}</Text>
            {toast.action && (
              <Text onPress={() => { toast.action!.onPress(); anim.setValue(0); setToast(null); }} style={{ color: c.primary, fontWeight: '700', marginLeft: 12 }}>
                {toast.action.label}
              </Text>
            )}
          </Pressable>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 1000, alignItems: 'center' },
  toast: {
    flexDirection: 'row', alignItems: 'center', maxWidth: 520, width: '100%', paddingHorizontal: 16, paddingVertical: 12,
    borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
});
