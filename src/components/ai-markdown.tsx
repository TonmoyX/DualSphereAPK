import * as Clipboard from 'expo-clipboard';
import { Check, Copy } from 'lucide-react-native';
import { memo, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View, type TextStyle } from 'react-native';
import { parseMarkdown, type Block, type Inline } from '@/lib/markdown';
import { useTheme } from '@/lib/theme';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

/** `python\nx = 1` squeezed into inline code (often inside a table) → real lines; null for ordinary inline code. */
function multiLine(v: string): string | null {
  if (!/\\n/.test(v)) return null;
  return v.replace(/^(python|py|js|javascript|ts|typescript|bash|sh|json|html|css|java|kotlin|c|cpp|c\+\+|go|rust|sql|php|ruby)\\n/i, '').replace(/\\n/g, '\n').replace(/\n+$/, '');
}

function Inlines({ items, color }: { items: Inline[]; color: string }): ReactNode {
  const { c, isDark } = useTheme();
  return items.map((it, i) => {
    switch (it.t) {
      case 'text': return it.v;
      case 'bold': return <Text key={i} style={{ fontWeight: '700' }}><Inlines items={it.c} color={color} /></Text>;
      case 'italic': return <Text key={i} style={{ fontStyle: 'italic' }}><Inlines items={it.c} color={color} /></Text>;
      case 'strike': return <Text key={i} style={{ textDecorationLine: 'line-through' }}><Inlines items={it.c} color={color} /></Text>;
      case 'code': {
        const v = multiLine(it.v) ?? it.v;
        return <Text key={i} style={{ fontFamily: MONO, fontSize: 13.5, backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)' }}>{v.includes('\n') ? `\n${v}\n` : ` ${v} `}</Text>;
      }
      case 'link':
        return <Text key={i} onPress={() => void Linking.openURL(it.href)} style={{ color: c.primary, textDecorationLine: 'underline', fontWeight: '600' }}><Inlines items={it.c} color={color} /></Text>;
    }
  });
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ marginVertical: 8, borderRadius: 12, overflow: 'hidden', backgroundColor: '#0d1117' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 12, paddingVertical: 6 }}>
        <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, fontFamily: MONO }}>{lang || 'code'}</Text>
        <Pressable
          onPress={() => void Clipboard.setStringAsync(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
          hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          {copied ? <Check size={14} color="rgba(255,255,255,0.8)" /> : <Copy size={14} color="rgba(255,255,255,0.8)" />}
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>{copied ? 'Copied' : 'Copy'}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 12 }}>
        <Text selectable style={{ color: '#e6edf3', fontFamily: MONO, fontSize: 13, lineHeight: 20 }}>{code}</Text>
      </ScrollView>
    </View>
  );
}

function BlockView({ b, base }: { b: Block; base: TextStyle }) {
  const { c } = useTheme();
  const color = base.color as string;
  switch (b.t) {
    case 'heading':
      return <Text selectable style={[base, { fontWeight: '800', fontSize: [0, 21, 19, 17, 16][b.level], lineHeight: [0, 28, 26, 24, 22][b.level], marginTop: 10, marginBottom: 4 }]}><Inlines items={b.c} color={color} /></Text>;
    case 'para':
      return <Text selectable style={[base, { marginVertical: 4 }]}><Inlines items={b.c} color={color} /></Text>;
    case 'list':
      return (
        <View style={{ marginVertical: 4, gap: 4 }}>
          {b.items.map((it, i) => (
            <View key={i} style={{ flexDirection: 'row', paddingLeft: 4 }}>
              <Text style={[base, { width: b.ordered ? 26 : 16 }]}>{b.ordered ? `${b.start + i}.` : '•'}</Text>
              <Text selectable style={[base, { flex: 1 }]}><Inlines items={it} color={color} /></Text>
            </View>
          ))}
        </View>
      );
    case 'quote':
      return (
        <View style={{ marginVertical: 6, borderLeftWidth: 3, borderColor: c.primary + '66', paddingLeft: 10 }}>
          <Text selectable style={[base, { color: c.mutedFg }]}><Inlines items={b.c} color={c.mutedFg} /></Text>
        </View>
      );
    case 'hr':
      return <View style={{ height: 1, backgroundColor: c.border, marginVertical: 10 }} />;
    case 'code':
      return <CodeBlock lang={b.lang} code={b.v} />;
    case 'table':
      return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>
          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, overflow: 'hidden' }}>
            {[b.head, ...b.rows].map((row, r) => (
              <View key={r} style={{ flexDirection: 'row', backgroundColor: r === 0 ? c.muted : 'transparent', borderTopWidth: r ? 1 : 0, borderColor: c.border }}>
                {row.map((cell, j) => (
                  <View key={j} style={{ width: 150, paddingHorizontal: 10, paddingVertical: 8 }}>
                    <Text selectable style={[base, { fontSize: 14, lineHeight: 20, fontWeight: r === 0 ? '700' : '400' }]}><Inlines items={cell} color={color} /></Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
  }
}

/** An AI reply rendered from Markdown (plain native text — nothing is ever run or injected). */
export const AiMarkdown = memo(function AiMarkdown({ text }: { text: string }) {
  const { c } = useTheme();
  const base: TextStyle = { color: c.foreground, fontSize: 15, lineHeight: 23 };
  return <View>{parseMarkdown(text).map((b, i) => <BlockView key={i} b={b} base={base} />)}</View>;
});
