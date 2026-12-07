import { Pressable, ScrollView, Text } from 'react-native';
import { useTheme } from '@/lib/theme';

export function Segments<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string; count?: number }[] }) {
  const { c } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
      {options.map((o) => {
        const active = o.v === value;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: active ? c.primary + '1f' : c.muted }}>
            <Text style={{ color: active ? c.primary : c.foreground, fontWeight: '600' }}>
              {o.label}{o.count ? ` · ${o.count}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
