import { useMutation } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { BackBar } from '@/components/top-bar';
import { Card, Divider, Toggle } from '@/components/ui';
import { errorMessage, put } from '@/lib/api';
import { DEFAULT_CHAT_PREFS, setChatPrefs, TEXT_SIZES, useChatPrefs, type ChatPrefs } from '@/lib/chat-prefs';
import { playMessageAlert, startRingtone } from '@/lib/sounds';
import { useTheme } from '@/lib/theme';
import type { SelfUser } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

const SIZES: { v: ChatPrefs['textSize']; label: string }[] = [
  { v: 'small', label: 'Small' },
  { v: 'default', label: 'Default' },
  { v: 'large', label: 'Large' },
];

/**
 * Chat settings (like Telegram's "Notifications and Sounds" + "Privacy" + "Chat Settings"):
 * notifications and text size are kept on this phone; read receipts / who can message you / active status are
 * account settings (shared with the website).
 */
export default function ChatSettings() {
  const { c } = useTheme();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const prefs = useChatPrefs();
  // "Preview ringing" with the current Calls choices (3 s)
  const stopRing = useRef<(() => void) | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const preview = () => {
    stopRing.current?.();
    if (previewing) { setPreviewing(false); return; }
    const stop = startRingtone(prefs.callSound, prefs.callVibrate);
    const t = setTimeout(() => { stop(); setPreviewing(false); }, 3000);
    stopRing.current = () => { clearTimeout(t); stop(); };
    setPreviewing(true);
  };
  useEffect(() => () => stopRing.current?.(), []);
  const save = useMutation({
    mutationFn: (body: Partial<SelfUser>) => put<{ user: SelfUser }>('/users/me', body),
    onMutate: (body) => { if (user) setUser({ ...user, ...body }); }, // instant switch
    onSuccess: (r) => r.user && setUser(r.user),
    onError: (e) => { if (user) setUser(user); toast(errorMessage(e), 'error'); },
  });
  if (!user) return null;

  const section = (title: string, children: ReactNode, footer?: string) => (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.primary, fontWeight: '700', fontSize: 13, marginLeft: 6 }}>{title}</Text>
      <Card style={{ overflow: 'hidden' }}>{children}</Card>
      {!!footer && <Text style={{ color: c.mutedFg, fontSize: 12, marginHorizontal: 6, lineHeight: 17 }}>{footer}</Text>}
    </View>
  );
  const toggle = (label: string, hint: string | null, value: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>{label}</Text>
        {!!hint && <Text style={{ color: c.mutedFg, fontSize: 12, marginTop: 2 }}>{hint}</Text>}
      </View>
      <Toggle value={value} disabled={disabled} onValueChange={onChange} />
    </View>
  );
  const choice = <T extends string>(label: string, options: { v: T; label: string }[], value: T, onChange: (v: T) => void) => (
    <View style={{ paddingHorizontal: 16, paddingVertical: 13, gap: 10 }}>
      <Text style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {options.map((o) => (
          <Pressable key={o.v} onPress={() => onChange(o.v)} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: value === o.v ? c.primary : c.muted }}>
            <Text style={{ color: value === o.v ? '#fff' : c.foreground, fontWeight: '600' }}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  const anyNotify = prefs.notifyPrivate || prefs.notifyGroups;
  const receipts = user.readReceipts ?? true;
  const privacy = user.messagePrivacy ?? 'everyone';

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title="Chat settings" />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 18, paddingBottom: 40 }}>
        {section('Notifications', (
          <>
            {toggle('Private chats', 'New messages from one-to-one chats', prefs.notifyPrivate, (v) => setChatPrefs({ notifyPrivate: v }))}
            <Divider />
            {toggle('Groups', 'New messages in group chats', prefs.notifyGroups, (v) => setChatPrefs({ notifyGroups: v }))}
            <Divider />
            {toggle('Message preview', "Show the sender's name and the text", prefs.preview, (v) => setChatPrefs({ preview: v }), !anyNotify)}
            <Divider />
            {toggle('Sound', 'Play a sound for new messages', prefs.msgSound, (v) => { setChatPrefs({ msgSound: v }); if (v) playMessageAlert(true, false); }, !anyNotify)}
            <Divider />
            {toggle('Vibration', 'Vibrate for new messages', prefs.msgVibrate, (v) => { setChatPrefs({ msgVibrate: v }); if (v) playMessageAlert(false, true); }, !anyNotify)}
            <Divider />
            {toggle('In-app notifications', 'A banner when a message arrives in another chat while you use the app', prefs.inApp, (v) => setChatPrefs({ inApp: v }))}
            <Divider />
            {toggle('Activity', 'Likes, comments, replies, tags and friend requests', prefs.notifyActivity, (v) => setChatPrefs({ notifyActivity: v }))}
            {Platform.OS !== 'web' && (
              <>
                <Divider />
                <Pressable onPress={() => void Linking.openSettings()} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 }}>
                  <Text style={{ flex: 1, color: c.foreground, fontWeight: '600', fontSize: 15 }}>Phone notification settings</Text>
                  <ChevronRight size={18} color={c.mutedFg} />
                </Pressable>
              </>
            )}
          </>
        ), 'Notifications reach you while the app is closed or the screen is off. Muted chats stay silent.')}

        {section('Calls', (
          <>
            {toggle('Ringtone', 'Ring for incoming voice and video calls', prefs.callSound, (v) => setChatPrefs({ callSound: v }))}
            <Divider />
            {toggle('Vibration', 'Vibrate while a call is ringing', prefs.callVibrate, (v) => setChatPrefs({ callVibrate: v }))}
            <Divider />
            <Pressable onPress={preview} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text style={{ flex: 1, color: c.primary, fontWeight: '600', fontSize: 15 }}>{previewing ? 'Stop' : 'Preview ringing'}</Text>
            </Pressable>
          </>
        ), 'With both off, calls still show on screen silently.')}

        {section('Privacy', (
          <>
            {toggle('Read receipts', "Others see when you've read their messages", receipts, (v) => save.mutate({ readReceipts: v }))}
            <Divider />
            {toggle('Show when you are active', 'Online status and "last seen" in chats', user.showActivity, (v) => save.mutate({ showActivity: v }))}
            <Divider />
            {choice('Who can message you', [{ v: 'everyone', label: 'Everyone' }, { v: 'friends', label: 'Friends' }], privacy, (v) => save.mutate({ messagePrivacy: v }))}
          </>
        ), "If you turn off read receipts, you won't see other people's either. With \"Friends\", only your friends can start a new chat with you — existing chats and groups are not affected.")}

        {section('Appearance', (
          <>
            {choice('Message text size', SIZES, prefs.textSize, (v) => setChatPrefs({ textSize: v }))}
            <View style={{ paddingHorizontal: 16, paddingBottom: 16, gap: 6 }}>
              <View style={{ alignSelf: 'flex-start', maxWidth: '80%', backgroundColor: c.muted, borderRadius: 16, borderBottomLeftRadius: 4, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ ...TEXT_SIZES[prefs.textSize], color: c.foreground }}>Hey! How are you? 👋</Text>
              </View>
              <View style={{ alignSelf: 'flex-end', maxWidth: '80%', backgroundColor: c.primary, borderRadius: 16, borderBottomRightRadius: 4, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ ...TEXT_SIZES[prefs.textSize], color: '#fff' }}>All good — this is how chats look.</Text>
              </View>
            </View>
          </>
        ))}

        <Pressable
          onPress={() => setChatPrefs(DEFAULT_CHAT_PREFS)}
          style={{ alignSelf: 'center', padding: 10 }}
        >
          <Text style={{ color: c.destructive, fontWeight: '600' }}>Reset notification & appearance settings</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}
