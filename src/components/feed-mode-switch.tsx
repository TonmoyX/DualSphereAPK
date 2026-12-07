import { LinearGradient } from 'expo-linear-gradient';
import { Layers, UserRound, Users, VenetianMask } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '@/lib/theme';
import type { FeedMode } from '@/lib/types';

const OPTIONS: { v: FeedMode; label: string; Icon: typeof Layers; icon: string; grad: [string, string, string] }[] = [
  { v: 'all', label: 'Everything', Icon: Layers, icon: '#d946ef', grad: ['#7c3aed', '#d946ef', '#ec4899'] },
  { v: 'identity', label: 'Identity', Icon: UserRound, icon: '#3b82f6', grad: ['#38bdf8', '#3b82f6', '#4f46e5'] },
  { v: 'anonymous', label: 'Anonymous', Icon: VenetianMask, icon: '#f97316', grad: ['#fbbf24', '#f97316', '#f43f5e'] },
  { v: 'communities', label: 'Communities', Icon: Users, icon: '#10b981', grad: ['#34d399', '#14b8a6', '#0891b2'] },
];

/** The segmented gradient pill under the top bar (icons only, like the web's mobile view). */
export function FeedModeSwitch({ mode, onChange }: { mode: FeedMode; onChange: (m: FeedMode) => void }) {
  const { isDark } = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.8)', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)' }]}>
      {OPTIONS.map((o) => {
        const active = mode === o.v;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} style={styles.btn} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={o.label}>
            {active && <LinearGradient colors={o.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[StyleSheet.absoluteFill, { borderRadius: 999 }]} />}
            <View style={{ zIndex: 1 }}><o.Icon size={20} color={active ? '#fff' : o.icon} strokeWidth={active ? 2.5 : 2.2} /></View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', gap: 2, padding: 4, borderRadius: 999, borderWidth: 1 },
  btn: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden' },
});
