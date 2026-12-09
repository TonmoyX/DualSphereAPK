import { LinearGradient } from 'expo-linear-gradient';
import { Check, Layers, UserRound, Users, VenetianMask } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';
import type { FeedMode } from '@/lib/types';
import { Glass } from './glass';

const OPTIONS: { v: FeedMode; label: string; hint: string; Icon: typeof Layers; icon: string; grad: [string, string, string] }[] = [
  { v: 'all', label: 'Everything', hint: 'All posts', Icon: Layers, icon: '#d946ef', grad: ['#7c3aed', '#d946ef', '#ec4899'] },
  { v: 'identity', label: 'Identity', hint: 'Posts with names', Icon: UserRound, icon: '#3b82f6', grad: ['#38bdf8', '#3b82f6', '#4f46e5'] },
  { v: 'anonymous', label: 'Anonymous', hint: 'Anonymous posts', Icon: VenetianMask, icon: '#f97316', grad: ['#fbbf24', '#f97316', '#f43f5e'] },
  { v: 'communities', label: 'Communities', hint: 'From communities you joined', Icon: Users, icon: '#10b981', grad: ['#34d399', '#14b8a6', '#0891b2'] },
];

/**
 * Feed filter in the top bar, right of Messages: a small gradient dot showing the chosen feed. Tapping it drops down
 * the four feeds (glass menu under the bar).
 */
export function FeedModePicker({ mode, onChange, top }: { mode: FeedMode; onChange: (m: FeedMode) => void; top?: number }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const cur = OPTIONS.find((o) => o.v === mode) ?? OPTIONS[0];
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Feed: ${cur.label}. Change feed`}
        style={({ pressed }) => [styles.dotWrap, pressed && { transform: [{ scale: 0.92 }] }]}
      >
        <LinearGradient colors={cur.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.dot}>
          <cur.Icon size={17} color="#fff" strokeWidth={2.5} />
        </LinearGradient>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <View pointerEvents="box-none" style={{ position: 'absolute', top: top ?? insets.top + 60, right: 10 }}>
          <Glass radius={22} contentStyle={{ padding: 6, width: 236 }}>
            {OPTIONS.map((o) => {
              const active = o.v === mode;
              return (
                <Pressable
                  key={o.v}
                  onPress={() => { setOpen(false); onChange(o.v); }}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected: active }}
                  style={({ pressed }) => [styles.item, (active || pressed) && { backgroundColor: c.foreground + (active ? '14' : '0d') }]}
                >
                  <View style={styles.itemIcon}>
                    {active
                      ? <LinearGradient colors={o.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 17 }]} />
                      : <View style={[StyleSheet.absoluteFill, { borderRadius: 17, backgroundColor: o.icon + '22' }]} />}
                    <View style={{ zIndex: 1 }}><o.Icon size={17} color={active ? '#fff' : o.icon} strokeWidth={2.4} /></View>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 14 }}>{o.label}</Text>
                    <Text style={{ color: c.mutedFg, fontSize: 12 }} numberOfLines={1}>{o.hint}</Text>
                  </View>
                  {active && <Check size={16} color={c.primary} />}
                </Pressable>
              );
            })}
          </Glass>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  dotWrap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(124,58,237,0.35)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 16 },
  itemIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
});
