import { ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { isAiMaintenance, checkAnonymity, type AnonCheckResult } from '@/lib/ai';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useSettings } from '@/providers/settings';

/**
 * Anonymous drafts: an AI check for anything that could give the author away (names, numbers, school, office…),
 * with a rewritten version to use instead. Only the draft text is sent — never who is writing it. (Same as the web.)
 */
export function AnonCheck({ text, onUse }: { text: string; onUse: (rewritten: string) => void }) {
  const { c } = useTheme();
  const { ai } = useSettings();
  const [result, setResult] = useState<(AnonCheckResult & { for: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; resting: boolean } | null>(null);
  if (!ai?.enabled || ai.anonCheck === false) return null;
  const draft = text.trim();
  const current = result && result.for === draft ? result : null; // goes stale as soon as the text changes

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult({ ...(await checkAnonymity(draft)), for: draft });
    } catch (e) {
      setError({ text: errorMessage(e), resting: isAiMaintenance(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginBottom: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 9 }}>
      {!current ? (
        <Pressable onPress={() => void run()} disabled={busy || draft.length < 3} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: busy || draft.length < 3 ? 0.55 : 1 }}>
          {busy ? <ActivityIndicator size="small" color={c.anon} /> : <Sparkles size={16} color={c.anon} />}
          <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: c.anon }}>{busy ? 'Checking…' : 'Check if this could reveal who you are (AI)'}</Text>
        </Pressable>
      ) : !current.risky ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={16} color={c.anon} />
          <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: c.anon }}>Nothing here seems to point to you.</Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={16} color={c.warning} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: c.warning }}>This could help people recognise you</Text>
          </View>
          {current.items.map((it, i) => (
            <Text key={i} style={{ fontSize: 13, lineHeight: 19, color: c.foreground }}>
              <Text style={{ fontWeight: '600', backgroundColor: c.warning + '26' }}> {it.quote} </Text>
              <Text style={{ color: c.mutedFg }}> — {it.reason}</Text>
            </Text>
          ))}
          {!!current.suggestion && (
            <View style={{ borderRadius: 8, backgroundColor: c.muted, padding: 10 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.mutedFg, marginBottom: 4 }}>Safer version</Text>
              <Text style={{ fontSize: 13, lineHeight: 19, color: c.foreground }}>{current.suggestion}</Text>
              <Pressable onPress={() => onUse(current.suggestion)} style={{ alignSelf: 'flex-start', marginTop: 8, borderRadius: 999, backgroundColor: c.anon, paddingHorizontal: 12, paddingVertical: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#fff' }}>Use this version</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}
      {!!error && <Text style={{ marginTop: 4, fontSize: 12, color: error.resting ? c.mutedFg : c.destructive }}>{error.text}</Text>}
    </View>
  );
}
