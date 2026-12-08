import { LinearGradient } from 'expo-linear-gradient';
import { Layers, UserRound, Users, VenetianMask } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import type { FeedMode } from '@/lib/types';
import { Glass, type BlurTarget } from './glass';

const OPTIONS: { v: FeedMode; label: string; Icon: typeof Layers; icon: string; grad: [string, string, string] }[] = [
  { v: 'all', label: 'Everything', Icon: Layers, icon: '#d946ef', grad: ['#7c3aed', '#d946ef', '#ec4899'] },
  { v: 'identity', label: 'Identity', Icon: UserRound, icon: '#3b82f6', grad: ['#38bdf8', '#3b82f6', '#4f46e5'] },
  { v: 'anonymous', label: 'Anonymous', Icon: VenetianMask, icon: '#f97316', grad: ['#fbbf24', '#f97316', '#f43f5e'] },
  { v: 'communities', label: 'Communities', Icon: Users, icon: '#10b981', grad: ['#34d399', '#14b8a6', '#0891b2'] },
];

/** The floating liquid-glass switch under the top bar (icons only); the chosen feed gets a gradient circle. */
export function FeedModeSwitch({ mode, onChange, blurTarget }: { mode: FeedMode; onChange: (m: FeedMode) => void; blurTarget?: BlurTarget }) {
  return (
    <Glass target={blurTarget} radius={26} contentStyle={styles.wrap}>
      {OPTIONS.map((o) => {
        const active = mode === o.v;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} style={styles.btn} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={o.label}>
            <View style={styles.circle}>
              {active && <LinearGradient colors={o.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
              <View style={{ zIndex: 1 }}><o.Icon size={20} color={active ? '#fff' : o.icon} strokeWidth={active ? 2.5 : 2.2} /></View>
            </View>
          </Pressable>
        );
      })}
    </Glass>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', padding: 4 },
  btn: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
