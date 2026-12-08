import { Text, type TextStyle } from 'react-native';
import { useTheme } from '@/lib/theme';

/** Web: CSS gradient text (MaskedView doesn't mask on web). Same colours as the native version and the web logo. */
export const BRAND_GRADIENT = ['#fbbf24', '#f97316', '#f43f5e'] as const;

export function splitBrand(name: string) {
  const m = /^(.+?)([A-Z][a-z]+)$/.exec(name);
  return m ? [m[1]!, m[2]!] as const : null;
}

const gradientText = {
  backgroundImage: `linear-gradient(to right, ${BRAND_GRADIENT.join(', ')})`,
  backgroundClip: 'text',
  WebkitBackgroundClip: 'text',
  color: 'transparent',
} as unknown as TextStyle;

export function BrandName({ name, style }: { name: string; style?: TextStyle }) {
  const { c } = useTheme();
  const split = splitBrand(name);
  return (
    <Text style={[{ color: c.foreground }, style]} accessibilityLabel={name}>
      {split ? split[0] : name}
      {!!split && <Text style={gradientText}>{split[1]}</Text>}
    </Text>
  );
}
