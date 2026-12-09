import { Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { useTheme } from '@/lib/theme';

/** Card with a bold title (and an optional action on the right) — the creator, wallet and ads screens. */
export function Section({ title, right, hint, children }: { title: string; right?: React.ReactNode; hint?: string; children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: c.foreground, fontSize: 17, fontWeight: '800' }}>{title}</Text>
          {!!hint && <Text style={{ color: c.mutedFg, fontSize: 12, marginTop: 2 }}>{hint}</Text>}
        </View>
        {right}
      </View>
      {children}
    </Card>
  );
}
