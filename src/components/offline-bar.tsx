import { WifiOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNetwork } from '@/lib/network';

/**
 * Thin bar under the status bar while there's no internet ("showing saved posts"), and a short "Back online"
 * once it returns. Doesn't take touches — the app stays usable underneath.
 */
export function OfflineBar() {
  const { online } = useNetwork();
  const insets = useSafeAreaInsets();
  const [back, setBack] = useState(false);
  // Came back online → show "Back online" for a moment (state adjusted while rendering, not in an effect)
  const [prevOnline, setPrevOnline] = useState(online);
  if (online !== prevOnline) { setPrevOnline(online); setBack(online); }
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(false), 2500);
    return () => clearTimeout(t);
  }, [back]);

  if (online && !back) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 6, left: 0, right: 0, alignItems: 'center', zIndex: 1000, elevation: 1000 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: online ? '#10b981' : 'rgba(24,24,27,0.94)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
        {!online && <WifiOff size={15} color="#fff" />}
        <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '700' }}>{online ? 'Back online' : 'No internet · showing saved posts'}</Text>
      </View>
    </View>
  );
}
