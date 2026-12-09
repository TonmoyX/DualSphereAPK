import { Image } from 'expo-image';
import { BadgeCheck, Eye, EyeOff, ShieldCheck, VenetianMask, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/lib/theme';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

/** Same as the web's UserAvatar: photo, or initials in the identity colour on a 15% identity tint. */
export function Avatar({ uri, name, size = 40, style }: { uri?: string | null; name: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const base = { width: size, height: size, borderRadius: size / 2 };
  if (uri) return <Image source={{ uri }} style={[base, style as object]} contentFit="cover" cachePolicy="memory-disk" recyclingKey={uri} transition={150} />;
  return (
    <View style={[base, { backgroundColor: c.identity + '26', alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text style={{ color: c.identity, fontWeight: '500', fontSize: size >= 96 ? size * 0.28 : size * 0.35 }}>{initials(name)}</Text>
    </View>
  );
}

/** Admin / Mod pill next to a name (web RoleBadge). */
export function RoleBadge({ role }: { role?: string }) {
  const { c } = useTheme();
  if (!role || role === 'user') return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: c.warning + '1a' }}>
      <ShieldCheck size={12} color={c.warning} />
      <Text style={{ fontSize: 11, fontWeight: '600', color: c.warning }}>{role === 'admin' ? 'Admin' : 'Mod'}</Text>
    </View>
  );
}

export function AnonAvatar({ size = 40 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.anon + '22', alignItems: 'center', justifyContent: 'center' }}>
      <VenetianMask size={size * 0.5} color={c.anon} />
    </View>
  );
}

export function Verified({ size = 16 }: { size?: number }) {
  const { c } = useTheme();
  // Same as the web's VerifiedMark: outline badge-check in the identity colour
  return <BadgeCheck size={size} color={c.identity} accessibilityLabel="Verified" />;
}

export function Spinner({ size = 'small', style }: { size?: 'small' | 'large'; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <ActivityIndicator size={size} color={c.primary} style={style} />;
}

export function Center({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }, style]}>{children}</View>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 8 }}>
      {icon}
      <Text style={{ color: c.foreground, fontSize: 16, fontWeight: '600', textAlign: 'center' }}>{title}</Text>
      {typeof children === 'string' ? <Text style={{ color: c.mutedFg, textAlign: 'center' }}>{children}</Text> : children}
    </View>
  );
}

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'outline';
export function Button({
  title, onPress, variant = 'primary', disabled, loading, icon, style, size = 'md', textStyle,
}: {
  title?: string; onPress?: PressableProps['onPress']; variant?: BtnVariant; disabled?: boolean; loading?: boolean; icon?: ReactNode;
  style?: StyleProp<ViewStyle>; size?: 'sm' | 'md' | 'lg'; textStyle?: StyleProp<TextStyle>;
}) {
  const { c } = useTheme();
  const bg = { primary: c.primary, secondary: c.muted, ghost: 'transparent', destructive: c.destructive, outline: 'transparent' }[variant];
  const fg = { primary: c.primaryFg, secondary: c.foreground, ghost: c.foreground, destructive: '#fff', outline: c.foreground }[variant];
  const h = { sm: 34, md: 42, lg: 50 }[size];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          height: h, paddingHorizontal: size === 'sm' ? 12 : 18, borderRadius: 999, backgroundColor: bg, flexDirection: 'row', alignItems: 'center',
          justifyContent: 'center', gap: 8, opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        variant === 'outline' && { borderWidth: 1, borderColor: c.border },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon}
      {!!title && <Text style={[{ color: fg, fontWeight: '600', fontSize: size === 'lg' ? 16 : size === 'sm' ? 13 : 15 }, textStyle]}>{title}</Text>}
    </Pressable>
  );
}

/** Text field. Password fields (secureTextEntry) get an eye button to show / hide what was typed. */
export function Input({ style, error, secureTextEntry, ...props }: TextInputProps & { error?: string }) {
  const { c } = useTheme();
  const [shown, setShown] = useState(false);
  const password = !!secureTextEntry;
  return (
    <View style={{ gap: 4 }}>
      <View>
        <TextInput
          placeholderTextColor={c.mutedFg}
          {...props}
          secureTextEntry={password && !shown}
          style={[
            { height: 50, borderRadius: 14, borderWidth: 1, borderColor: error ? c.destructive : c.border, backgroundColor: c.card, paddingHorizontal: 16, fontSize: 16, color: c.foreground },
            password && { paddingRight: 52 },
            style,
          ]}
        />
        {password && (
          <Pressable
            onPress={() => setShown((v) => !v)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide password' : 'Show password'}
            style={({ pressed }) => ({ position: 'absolute', right: 4, top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
          >
            {shown ? <EyeOff size={20} color={c.mutedFg} /> : <Eye size={20} color={c.mutedFg} />}
          </Pressable>
        )}
      </View>
      {!!error && <Text style={{ color: c.destructive, fontSize: 12, marginLeft: 6 }}>{error}</Text>}
    </View>
  );
}

export function CountBadge({ n, style }: { n?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  if (!n) return null;
  return (
    <View style={[{ position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, backgroundColor: c.destructive, borderWidth: 2, borderColor: c.background, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

/** Bottom sheet (used for menus, the likes list, comments, …). */
export function Sheet({ open, onClose, title, children, full, scroll = false }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; full?: boolean; scroll?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]} onPress={onClose} />
        <View style={{ flex: 1 }} pointerEvents="box-none" />
        <View
          style={{
            backgroundColor: c.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: Math.max(insets.bottom, 12),
            maxHeight: full ? '92%' : '80%', height: full ? '92%' : undefined,
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: 8 }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.border }} />
          </View>
          {title && (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
              <Text style={{ flex: 1, textAlign: 'center', color: c.foreground, fontWeight: '700', fontSize: 16 }}>{title}</Text>
              <Pressable onPress={onClose} hitSlop={10} style={{ position: 'absolute', right: 12 }}>
                <X size={22} color={c.mutedFg} />
              </Pressable>
            </View>
          )}
          {/* scroll: as tall as its content up to the sheet's max height, then it scrolls (flex: 1 would collapse to 0) */}
          {scroll && !full ? (
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>{children}</ScrollView>
          ) : (
            <View style={full ? { flex: 1 } : undefined}>{children}</View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SheetItem({ icon, label, hint, onPress, danger, right }: { icon?: ReactNode; label: string; hint?: string; onPress: () => void; danger?: boolean; right?: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: pressed ? c.accent : 'transparent' })}>
      {icon}
      <View style={{ flex: 1 }}>
        <Text style={{ color: danger ? c.destructive : c.foreground, fontSize: 15, fontWeight: '600' }}>{label}</Text>
        {!!hint && <Text style={{ color: c.mutedFg, fontSize: 12, marginTop: 1 }}>{hint}</Text>}
      </View>
      {right}
    </Pressable>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: c.border }, style]} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  return <View style={[{ backgroundColor: c.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }, style]}>{children}</View>;
}

/** On/off switch: brand colour when on, a clear grey track when off (same look on Android, iOS and web). */
export function Toggle({ value, onValueChange, disabled }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  const off = c.mutedFg + '73';
  return (
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      trackColor={{ false: off, true: c.primary }}
      thumbColor="#ffffff"
      ios_backgroundColor={off}
      {...({ activeThumbColor: '#ffffff' } as object)}
    />
  );
}
