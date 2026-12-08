import { useMutation } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import {
  Bookmark, ChevronLeft, ChevronRight, CircleHelp, FileText, KeyRound, Laptop, LifeBuoy, Lock, LogOut, Megaphone, MessageSquareWarning, Moon,
  ScrollText, Settings, Shield, ShieldCheck, Sparkles, UserRound, Wallet,
} from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { errorMessage, post, SITE_URL } from '@/lib/api';
import { setThemePref, useTheme, useThemePref, type ThemePref } from '@/lib/theme';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { GlassScreen, useNavSpace } from './glass';
import { TopBar } from './top-bar';
import { Avatar, Button, Sheet } from './ui';

const ADMIN_URL = 'https://admin-dualsphere.onrender.com';
type Panel = 'main' | 'settings' | 'help' | 'display';

function Row({ icon, label, hint, onPress, chevron, danger }: { icon: ReactNode; label: string; hint?: string; onPress: () => void; chevron?: boolean; danger?: boolean }) {
  const { c, isDark } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15, fontWeight: '500', color: danger ? c.destructive : c.foreground }}>{label}</Text>
        {!!hint && <Text style={{ fontSize: 12, color: c.mutedFg }}>{hint}</Text>}
      </View>
      {chevron && <ChevronRight size={20} color={c.mutedFg} />}
    </Pressable>
  );
}

function SubHeader({ title, onBack }: { title: string; onBack: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingTop: 4, marginBottom: 4 }}>
      <Pressable onPress={onBack} accessibilityLabel="Back" style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.accent : 'transparent' })}>
        <ChevronLeft size={24} color={c.foreground} />
      </Pressable>
      <Text style={{ fontSize: 20, fontWeight: '800', color: c.foreground }}>{title}</Text>
    </View>
  );
}

/**
 * Facebook-style account menu as a full page — the "You" tab in the bottom bar (FrontDS AccountMenu content):
 * profile card, Saved / Creator studio / Wallet / Ads Manager, settings · help · display panels, report a problem, log out.
 */
export function AccountMenuPage() {
  const { c, isDark } = useTheme();
  const { user, logout } = useAuth();
  const { site } = useSettings();
  const router = useRouter();
  const theme = useThemePref();
  const [panel, setPanel] = useState<Panel>('main');
  const [reporting, setReporting] = useState(false);

  // Android back inside a sub-panel goes back to the main panel
  useEffect(() => {
    if (panel === 'main') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setPanel('main'); return true; });
    return () => sub.remove();
  }, [panel]);

  const navSpace = useNavSpace();
  if (!user) return null;
  const go = (href: Href) => () => router.push(href);
  const web = (path: string) => () => { void Linking.openURL(`${SITE_URL}${path}`); };
  const ic = (I: typeof Bookmark) => <I size={20} color={c.foreground} />;
  const year = new Date().getFullYear();
  const linkStyle = { color: c.mutedFg };

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar />
      <GlassScreen>
      <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: Math.max(40, navSpace) }}>
        {panel === 'main' && <Text style={{ color: c.foreground, fontSize: 24, fontWeight: '800', paddingHorizontal: 4, marginBottom: 12 }}>Menu</Text>}
        <View style={{ backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 8 }}>
          <View>
            {panel === 'main' && (
              <>
                {/* Profile card */}
                <View style={{ marginBottom: 8, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 4 }}>
                  <Pressable onPress={go(`/profile/${user.username}`)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, padding: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
                    <Avatar uri={user.avatarUrl} name={user.displayName} size={44} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '700', color: c.foreground }}>{user.displayName}</Text>
                      <Text numberOfLines={1} style={{ fontSize: 12, color: c.mutedFg }}>@{user.username}</Text>
                    </View>
                  </Pressable>
                  {user.role !== 'user' && (
                    <>
                      <View style={{ height: 1, backgroundColor: c.border, marginHorizontal: 8, marginVertical: 4 }} />
                      <Pressable onPress={() => void Linking.openURL(ADMIN_URL)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, padding: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
                        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.warning + '26', alignItems: 'center', justifyContent: 'center' }}><Shield size={20} color={c.warning} /></View>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: c.foreground }}>Admin panel</Text>
                      </Pressable>
                    </>
                  )}
                  <View style={{ height: 1, backgroundColor: c.border, marginHorizontal: 8, marginVertical: 4 }} />
                  <Pressable onPress={go(`/profile/${user.username}`)} style={({ pressed }) => ({ margin: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, paddingVertical: 9, backgroundColor: pressed ? c.accent : isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)' })}>
                    <UserRound size={20} color={c.foreground} />
                    <Text style={{ fontSize: 15, fontWeight: '700', color: c.foreground }}>See your profile</Text>
                  </Pressable>
                </View>

                <Row icon={ic(Bookmark)} label="Saved" hint="Posts you've saved" onPress={go('/saved')} />
                <Row icon={ic(Sparkles)} label="Creator studio" hint="Memberships, tips, paid posts" onPress={web('/creator')} />
                <Row icon={ic(Wallet)} label="Wallet" hint="Earnings, payouts, ad balance" onPress={web('/wallet')} />
                <Row icon={ic(Megaphone)} label="Ads Manager" hint="Business pages, campaigns, AI Ad Studio" onPress={web('/ads')} />
                <Row icon={ic(Settings)} label="Settings & privacy" chevron onPress={() => setPanel('settings')} />
                <Row icon={ic(CircleHelp)} label="Help & support" chevron onPress={() => setPanel('help')} />
                <Row icon={ic(MessageSquareWarning)} label="Report a problem" onPress={() => setReporting(true)} />
                <Row icon={ic(Moon)} label="Display & accessibility" chevron onPress={() => setPanel('display')} />
                <Row icon={ic(LogOut)} label="Log out" onPress={() => void logout().then(() => router.replace('/'))} />

                <Text style={{ marginTop: 8, paddingHorizontal: 8, paddingBottom: 4, fontSize: 12, lineHeight: 18, color: c.mutedFg }}>
                  <Text style={linkStyle} onPress={web('/privacy')}>Privacy</Text> · <Text style={linkStyle} onPress={web('/terms')}>Terms</Text> ·{' '}
                  <Text style={linkStyle} onPress={web('/cookies')}>Cookies</Text> · <Text style={linkStyle} onPress={web('/guidelines')}>Guidelines</Text> ·{' '}
                  <Text style={linkStyle} onPress={web('/help')}>Help</Text> · {site.name} © {year}
                </Text>
              </>
            )}

            {panel === 'settings' && (
              <>
                <SubHeader title="Settings & privacy" onBack={() => setPanel('main')} />
                <Row icon={ic(Settings)} label="Settings" hint="Profile, photos and account" onPress={go('/settings')} />
                <Row icon={ic(Lock)} label="Privacy" hint="Profile lock, friends list, activity status, blocking" onPress={go('/settings')} />
                <Row icon={ic(KeyRound)} label="Password & security" hint="Password and two-factor authentication" onPress={web('/settings?tab=security')} />
                <Row icon={ic(Laptop)} label="Where you're logged in" hint="Active sessions" onPress={web('/settings?tab=sessions')} />
              </>
            )}

            {panel === 'help' && (
              <>
                <SubHeader title="Help & support" onBack={() => setPanel('main')} />
                <Row icon={ic(LifeBuoy)} label="Help Center" onPress={web('/help')} />
                <Row icon={ic(ScrollText)} label="Community guidelines" hint="Rules and how anonymity works" onPress={web('/guidelines')} />
                <Row icon={ic(ShieldCheck)} label="How anonymity works" onPress={web('/guidelines#anonymity')} />
                <Row icon={ic(FileText)} label="Terms & community rules" onPress={web('/terms')} />
                <Row icon={ic(MessageSquareWarning)} label="Report a problem" onPress={() => setReporting(true)} />
              </>
            )}

            {panel === 'display' && (
              <>
                <SubHeader title="Display & accessibility" onBack={() => setPanel('main')} />
                <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingVertical: 8 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)' }}><Moon size={20} color={c.foreground} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '700', color: c.foreground }}>Dark mode</Text>
                    <Text style={{ fontSize: 12, color: c.mutedFg, marginBottom: 8 }}>Adjust the appearance to reduce glare and give your eyes a break.</Text>
                    {([['light', 'Off'], ['dark', 'On']] as [ThemePref, string][]).map(([t, label]) => (
                      <Pressable key={t} onPress={() => setThemePref(t)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 10, backgroundColor: pressed ? c.accent : 'transparent' })}>
                        <Text style={{ fontSize: 15, fontWeight: '500', color: c.foreground }}>{label}</Text>
                        <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: theme === t ? c.primary : c.mutedFg, alignItems: 'center', justifyContent: 'center' }}>
                          {theme === t && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} />}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </>
            )}
          </View>
        </View>
      </ScrollView>
      </GlassScreen>
      <ReportProblemSheet open={reporting} onClose={() => setReporting(false)} />
    </View>
  );
}

const CATEGORIES = [
  { v: 'bug', label: "Something isn't working" },
  { v: 'account', label: 'Account or login' },
  { v: 'safety', label: 'Safety or abuse' },
  { v: 'idea', label: 'Idea or feedback' },
  { v: 'other', label: 'Something else' },
] as const;

/** "Report a problem" → the admin panel's Feedback inbox (same as web). */
export function ReportProblemSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const toast = useToast();
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]['v']>('bug');
  const [message, setMessage] = useState('');
  const m = useMutation({
    mutationFn: () => post('/feedback', { category, message, pageUrl: `app:${Platform.OS}` }),
    onSuccess: () => { toast('Thanks! Your report was sent to the DualSphere team.', 'success'); setMessage(''); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={open} onClose={onClose} title="Report a problem">
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: c.mutedFg, fontSize: 13 }}>Tell us what happened. To report a post, comment or message, use its ⋯ menu instead.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORIES.map((o) => (
            <Pressable key={o.v} onPress={() => setCategory(o.v)} style={{ borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, borderColor: category === o.v ? c.primary : c.border, backgroundColor: category === o.v ? c.primary + '1a' : 'transparent' }}>
              <Text style={{ fontSize: 13, color: category === o.v ? c.primary : c.foreground }}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={message}
          onChangeText={setMessage}
          multiline
          maxLength={2000}
          placeholder="What went wrong? Steps to reproduce help a lot."
          placeholderTextColor={c.mutedFg}
          style={{ minHeight: 120, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 12, color: c.foreground, fontSize: 15, textAlignVertical: 'top' }}
        />
        <Button title="Send report" disabled={message.trim().length < 5} loading={m.isPending} onPress={() => m.mutate()} />
      </ScrollView>
    </Sheet>
  );
}
