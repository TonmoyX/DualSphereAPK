import { LinearGradient } from 'expo-linear-gradient';
import { Text, View } from 'react-native';

/**
 * The glossy "AI" circle (same look as the web's navbar button): a colour gradient with a soft white shine on top.
 * Used as the AI tab's icon and in the AI page header.
 */
export function AiMark({ size = 28, active }: { size?: number; active?: boolean }) {
  return (
    <View
      style={{
        width: size, height: size, borderRadius: size / 2,
        shadowColor: '#a855f7', shadowOpacity: active ? 0.55 : 0.35, shadowRadius: size / 5, shadowOffset: { width: 0, height: 2 }, elevation: active ? 5 : 3,
      }}
    >
      <LinearGradient
        colors={['#6366f1', '#a855f7', '#ec4899', '#f59e0b']}
        locations={[0, 0.4, 0.75, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
      >
        {/* the gloss: a white sheen fading out over the top half */}
        <LinearGradient
          colors={['rgba(255,255,255,0.75)', 'rgba(255,255,255,0.08)']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{ position: 'absolute', top: size * 0.05, left: size * 0.16, right: size * 0.16, height: size * 0.46, borderRadius: size / 2 }}
        />
        <Text style={{ color: '#fff', fontSize: size * 0.4, fontWeight: '800', letterSpacing: 0.3, textShadowColor: 'rgba(0,0,0,0.25)', textShadowRadius: 2, textShadowOffset: { width: 0, height: 1 } }}>
          AI
        </Text>
      </LinearGradient>
    </View>
  );
}
