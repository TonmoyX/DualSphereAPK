import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Check, Heart, Mic, Paperclip, Pencil, Reply, SendHorizontal, Smile, Trash2, VenetianMask, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedEmoji, EMOJI_PICKER } from '@/components/animated-emoji';
import { Spinner } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { ChatMessage } from '@/lib/types';
import { uploadAsset, uploadUri, type UploadedMedia } from '@/lib/upload';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { useChatColors } from './message-bubble';
import { RecordingBar, useVoiceRecorder } from './voice';
import { useKeyboardVisible } from '@/hooks/use-keyboard';

export type SendPayload = { content?: string; mediaIds?: string[]; heart?: boolean; media?: UploadedMedia[]; voiceDuration?: number };

interface Pending { key: string; uri: string; video: boolean; media?: UploadedMedia }

/**
 * Telegram-style composer (same as FrontDS): [ 📎 message… ♡ 😊 ] (🎤 / ➤)
 * Reply and edit show a bar with a coloured left border above the input.
 */
export function Composer({ conversationId, replyTo, editing, onCancel, onSend, onSaveEdit, myId, isGroup = false, anonymous = false, onToggleAnonymous }: {
  conversationId: string; isGroup?: boolean; anonymous?: boolean; onToggleAnonymous?: () => void;
  replyTo: ChatMessage | null; editing: ChatMessage | null; onCancel: () => void;
  onSend: (p: SendPayload) => void; onSaveEdit: (m: ChatMessage, content: string) => void; myId: string;
}) {
  const { c } = useChatColors();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardVisible();
  const { features } = useSettings();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Pending[]>([]);
  const [picker, setPicker] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const typing = useRef<{ on: boolean; timer?: ReturnType<typeof setTimeout> }>({ on: false });
  const anonRef = useRef(anonymous);
  useEffect(() => { anonRef.current = anonymous; }, [anonymous]);
  const voice = useVoiceRecorder();
  const [sendingVoice, setSendingVoice] = useState(false);

  // Typing indicator: emit once, stop after 3 s idle / on send / on unmount
  const setTyping = (on: boolean) => {
    const t = typing.current;
    if (t.timer) clearTimeout(t.timer);
    if (on) t.timer = setTimeout(() => setTyping(false), 3000);
    if (t.on === on) return;
    if (on && anonRef.current) return; // "X is typing…" would give an anonymous sender away
    t.on = on;
    getSocket().emit('dm:typing', { conversationId, typing: on });
  };
  useEffect(() => () => setTyping(false), [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Entering edit mode pre-fills the text
  const editingId = editing?.id;
  const [lastEditing, setLastEditing] = useState<string | undefined>(undefined);
  if (editingId !== lastEditing) {
    setLastEditing(editingId);
    if (editing) setText(editing.content);
    else if (lastEditing) setText('');
  }
  useEffect(() => { if (replyTo || editing) input.current?.focus(); }, [replyTo, editing]);

  const startVoice = async () => {
    try {
      setPicker(false);
      await voice.start();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const sendVoice = async () => {
    const r = await voice.stop();
    if (!r) return;
    setSendingVoice(true);
    try {
      const media = await uploadUri(r.uri, r.mime, 'message', `voice-${Date.now()}.${r.ext}`);
      onSend({ mediaIds: [media.id], media: [media], voiceDuration: r.duration });
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setSendingVoice(false);
    }
  };

  const attach = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: features.videoUploadsEnabled === false ? ['images'] : ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 10 - files.length, quality: 0.85 });
    if (r.canceled) return;
    for (const a of r.assets.slice(0, 10 - files.length)) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setFiles((f) => [...f, { key, uri: a.uri, video: a.type === 'video' }]);
      uploadAsset(a, 'message')
        .then((media) => setFiles((f) => f.map((x) => (x.key === key ? { ...x, media } : x))))
        .catch((e) => { toast(errorMessage(e), 'error'); setFiles((f) => f.filter((x) => x.key !== key)); });
    }
  };

  const uploading = files.some((f) => !f.media);
  const canSend = editing ? text.trim().length > 0 || editing.media.length > 0 : (!!text.trim() || files.length > 0) && !uploading;

  const submit = () => {
    if (!canSend) return;
    if (editing) {
      if (text.trim() !== editing.content) onSaveEdit(editing, text.trim());
      onCancel();
      setText('');
      return;
    }
    onSend({ content: text.trim() || undefined, mediaIds: files.map((f) => f.media!.id), media: files.map((f) => f.media!) });
    setFiles([]);
    setText('');
    setTyping(false);
  };

  const bar = editing ?? replyTo;
  const muted = c.mutedFg;

  return (
    <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 8, paddingTop: 8, paddingBottom: kb ? 8 : Math.max(insets.bottom, 10) }}>
      {bar && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, marginBottom: 8 }}>
          {editing ? <Pencil size={20} color={c.primary} /> : <Reply size={20} color={c.primary} />}
          <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 3, borderColor: c.primary, paddingLeft: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: c.primary }}>{editing ? 'Edit message' : `Reply to ${replyTo!.sender?.id === myId ? 'yourself' : replyTo!.sender?.displayName ?? 'Anonymous'}`}</Text>
            <Text numberOfLines={1} style={{ fontSize: 13, color: muted }}>{bar.content || (bar.media.length ? '📷 Photo' : bar.kind === 'heart' ? '❤️' : '')}</Text>
          </View>
          <Pressable onPress={() => { onCancel(); if (editing) setText(''); }} hitSlop={8} accessibilityLabel="Cancel" style={{ padding: 4 }}><X size={20} color={muted} /></Pressable>
        </View>
      )}

      {files.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 4 }}>
          {files.map((f) => (
            <View key={f.key} style={{ width: 64, height: 64, borderRadius: 10, overflow: 'hidden', backgroundColor: c.muted }}>
              <Image source={{ uri: f.uri }} style={{ width: 64, height: 64 }} contentFit="cover" />
              {!f.media && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}><Spinner /></View>}
              <Pressable onPress={() => setFiles((all) => all.filter((x) => x.key !== f.key))} hitSlop={6} style={{ position: 'absolute', top: 3, right: 3, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.7)', padding: 2 }} accessibilityLabel="Remove">
                <X size={12} color="#fff" />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      )}

      {picker && !voice.recording && (
        <ScrollView style={{ maxHeight: 230, marginBottom: 8, borderRadius: 14, backgroundColor: c.muted }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: 6 }} keyboardShouldPersistTaps="handled">
          {EMOJI_PICKER.map((e, i) => (
            <Pressable key={e + i} onPress={() => setText((t) => t + e)} style={{ width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={e}>
              <AnimatedEmoji emoji={e} size={30} still />
            </Pressable>
          ))}
        </ScrollView>
      )}

      {voice.recording || sendingVoice ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Pressable onPress={voice.cancel} disabled={sendingVoice} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Cancel recording">
            <Trash2 size={22} color={c.destructive} />
          </Pressable>
          <View style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: c.muted, flexDirection: 'row', alignItems: 'center' }}>
            {sendingVoice ? <Text style={{ paddingHorizontal: 16, color: muted, fontSize: 14 }}>Sending voice message…</Text> : <RecordingBar seconds={voice.seconds} levels={voice.levels} max={voice.max} />}
          </View>
          <Pressable onPress={() => void sendVoice()} disabled={sendingVoice} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Send voice message">
            {sendingVoice ? <Spinner /> : <SendHorizontal size={20} color="#fff" />}
          </Pressable>
        </View>
      ) : (
        <>
          {isGroup && anonymous && !editing && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, marginBottom: 6 }}>
              <VenetianMask size={14} color={c.anon} />
              <Text style={{ flex: 1, fontSize: 12, fontWeight: '500', color: c.anon }}>Sending anonymously — others see “Anonymous”. Admins can still see who sent it.</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
            <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, backgroundColor: c.muted, paddingHorizontal: 4, borderWidth: isGroup && anonymous && !editing ? 2 : 0, borderColor: c.anon + '80' }}>
              {onToggleAnonymous && !editing && (
                <Pressable onPress={onToggleAnonymous} style={{ width: 36, height: 36, marginBottom: 4, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: anonymous ? c.anon + '33' : 'transparent' }} accessibilityLabel={anonymous ? 'Send as yourself' : 'Send anonymously'}>
                  <VenetianMask size={20} color={anonymous ? c.anon : muted} />
                </Pressable>
              )}
              {features.mediaUploadsEnabled !== false && !editing && (
                <Pressable onPress={() => void attach()} style={{ width: 36, height: 36, marginBottom: 4, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Attach photo or video">
                  <Paperclip size={20} color={muted} style={{ transform: [{ rotate: '-45deg' }] }} />
                </Pressable>
              )}
              <TextInput
                ref={input}
                value={text}
                onChangeText={(t) => { setText(t); if (!editing) setTyping(t.length > 0); }}
                onFocus={() => setPicker(false)}
                maxLength={2000}
                multiline
                {...(Platform.OS === 'web' ? { rows: 1 } as object : null)}
                placeholder={isGroup && anonymous && !editing ? 'Message anonymously' : 'Message'}
                placeholderTextColor={muted}
                accessibilityLabel="Message"
                style={{ flex: 1, minHeight: 44, maxHeight: 140, paddingHorizontal: 8, paddingTop: Platform.OS === 'ios' ? 12 : 10, paddingBottom: 10, fontSize: 15, color: c.foreground, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : null) }}
              />
              {!text && !files.length && !editing && (
                <Pressable onPress={() => onSend({ heart: true })} style={{ width: 36, height: 36, marginBottom: 4, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Send a heart">
                  <Heart size={20} color={muted} />
                </Pressable>
              )}
              <Pressable onPress={() => { setPicker((v) => !v); input.current?.blur(); }} style={{ width: 36, height: 36, marginBottom: 4, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Emoji">
                <Smile size={20} color={picker ? c.primary : muted} />
              </Pressable>
            </View>
            {canSend || uploading || editing ? (
              <Pressable onPress={submit} disabled={!canSend} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: canSend ? 1 : 0.5 }} accessibilityLabel={editing ? 'Save' : 'Send'}>
                {editing ? <Check size={20} color="#fff" strokeWidth={3} /> : <SendHorizontal size={20} color="#fff" />}
              </Pressable>
            ) : (
              <Pressable onPress={() => void startVoice()} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Record voice message">
                <Mic size={20} color="#fff" />
              </Pressable>
            )}
          </View>
        </>
      )}
    </View>
  );
}
