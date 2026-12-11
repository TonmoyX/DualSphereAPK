import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { ArrowUp, Check, Copy, ImagePlus, Lock, Menu, Mic, Pencil, RefreshCw, Square, SquarePen, Wrench, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, type TextStyle } from 'react-native';
import { AiHistory } from '@/components/ai-history';
import { AiMark } from '@/components/ai-mark';
import { AiMarkdown } from '@/components/ai-markdown';
import { RecordingBar, useVoiceRecorder } from '@/components/chat/voice';
import { GlassScreen, useNavSpace } from '@/components/glass';
import { TopBar } from '@/components/top-bar';
import { Button, Sheet, SheetItem, Spinner } from '@/components/ui';
import { getAiChat, getAiStatus, isAiMaintenance, sendAiMessage, transcribeVoice, type AiImage, type AiStatus, type SendInput } from '@/lib/ai';
import { errorMessage } from '@/lib/api';
import { removeJson } from '@/lib/disk';
import { useTheme } from '@/lib/theme';
import { overLimit, uploadAsset } from '@/lib/upload';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

type Msg = { key: string; id?: string; role: 'user' | 'assistant'; content: string; images: AiImage[] };
type Pending = { key: string; uri: string; progress: number; id?: string; failed?: boolean; w?: number; h?: number };

const LINE = 34; // one line of the message box = the height of the buttons beside it
// Web: no browser focus ring on the message box (the rounded box around it already shows where you type)
const NO_RING = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;
let seq = 0;
const newKey = () => `m${Date.now()}-${seq++}`;

export default function AiScreen() {
  const { c, isDark } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navSpace = useNavSpace();
  // While under maintenance the status is checked again when the provider is due back, so the box returns by itself
  const status = useQuery({
    queryKey: ['ai-status'],
    queryFn: getAiStatus,
    enabled: !!user,
    refetchInterval: (q) => (q.state.data?.maintenance ? Math.min(Math.max(q.state.data.retryIn ?? 30, 15), 60) * 1000 : false),
  });
  const [chatId, setChatId] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [opening, setOpening] = useState(false);
  const [text, setText] = useState('');
  const [pics, setPics] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [history, setHistory] = useState(false);
  const [menu, setMenu] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [hearing, setHearing] = useState(false);
  const [boxH, setBoxH] = useState(LINE); // the box starts one line tall (level with the buttons) and grows with the text
  const voice = useVoiceRecorder();
  const stop = useRef<AbortController | null>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const atBottom = useRef(true);
  const opened = useRef(0); // which "open chat" call is current, so a slow load can't overwrite a newer one

  useEffect(() => () => stop.current?.abort(), []);
  // Chats used to be kept only on the phone — they're saved to the account now, so the old copy is removed
  useEffect(() => { if (user?.id) void removeJson(`ai-chat-${user.id}`); }, [user?.id]);
  // The keyboard covers the floating tab bar → the box then sits right on the keyboard instead of above the bar
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const cfg = status.data;
  const off = cfg ? !cfg.enabled : false;
  const out = cfg?.remaining === 0;
  const resting = !off && !!cfg?.maintenance;
  const maxPics = cfg?.images === false ? 0 : (cfg?.maxImages ?? 4);
  const uploading = pics.some((p) => !p.id && !p.failed);

  const reset = useCallback(() => {
    stop.current?.abort();
    opened.current++;
    setChatId(null);
    setTitle(null);
    setMsgs([]);
    setError(null);
    setRetry(false);
    setOpening(false);
    setEditing(null);
  }, []);

  const openChat = async (id: string) => {
    setHistory(false);
    if (id === chatId) return;
    reset();
    const mine = opened.current;
    setChatId(id);
    setOpening(true);
    try {
      const data = await getAiChat(id);
      if (mine !== opened.current) return;
      setTitle(data.chat.title);
      setMsgs(data.messages.map((m) => ({ key: m.id, id: m.id, role: m.role, content: m.content, images: m.images ?? [] })));
      atBottom.current = true;
    } catch (e) {
      if (mine !== opened.current) return;
      toast(errorMessage(e), 'error');
      setChatId(null);
    } finally {
      if (mine === opened.current) setOpening(false);
    }
  };

  /** Streams one AI reply into the last (empty) assistant row. */
  const run = async (input: SendInput, onLost?: () => void) => {
    setError(null);
    setRetry(false);
    setBusy(true);
    setLooking(false);
    atBottom.current = true;
    const ctrl = new AbortController();
    stop.current = ctrl;
    const mine = opened.current;
    let started = input.mode !== 'send';
    const live = () => mine === opened.current;
    const patchLast = (fn: (m: Msg) => Msg) =>
      setMsgs((cur) => { if (!cur.length) return cur; const next = [...cur]; next[next.length - 1] = fn(next[next.length - 1]); return next; });
    try {
      const res = await sendAiMessage(input, {
        onStart: (e) => {
          if (!live()) return;
          started = true;
          setChatId(e.chat.id);
          setTitle(e.chat.title);
          if (e.userMessage) {
            const um = e.userMessage;
            setMsgs((cur) => {
              const i = cur.length - 2;
              if (i < 0 || cur[i].role !== 'user') return cur;
              const next = [...cur];
              const local = next[i].images;
              next[i] = { ...next[i], id: um.id, images: um.images.length ? um.images.map((im, k) => ({ ...im, w: im.w ?? local[k]?.w, h: im.h ?? local[k]?.h })) : local };
              return next;
            });
          }
        },
        onStatus: (s) => { if (live()) setLooking(s === 'looking'); },
        onPiece: (t) => { if (!live()) return; setLooking(false); patchLast((m) => ({ ...m, content: m.content + t })); },
      }, ctrl.signal);
      if (!live()) return;
      if (res.assistantMessage) { const aid = res.assistantMessage.id; patchLast((m) => ({ ...m, id: aid })); }
      if (res.title) setTitle(res.title);
      if (res.remaining !== null) qc.setQueryData<AiStatus>(['ai-status'], (s) => (s ? { ...s, remaining: res.remaining! } : s));
    } catch (e) {
      if (!live()) return;
      if (!ctrl.signal.aborted) {
        if (isAiMaintenance(e)) qc.setQueryData<AiStatus>(['ai-status'], (st) => (st ? { ...st, maintenance: true, retryIn: st.retryIn || 30 } : st));
        else setError(errorMessage(e));
        if (!started) onLost?.();
        else if (!isAiMaintenance(e)) setRetry(true);
      }
    } finally {
      if (live()) {
        // An empty answer (error, or stopped before anything arrived) is dropped — "Try again" asks for a new one
        setMsgs((cur) => (cur[cur.length - 1]?.role === 'assistant' && !cur[cur.length - 1].content ? cur.slice(0, -1) : cur));
        setBusy(false);
        setLooking(false);
        stop.current = null;
      }
      void qc.invalidateQueries({ queryKey: ['ai-chats'] });
      void qc.invalidateQueries({ queryKey: ['ai-status'] });
    }
  };

  const send = () => {
    const content = text.trim();
    const ready = pics.filter((p) => p.id);
    if ((!content && !ready.length) || busy || uploading) return;
    const before = { text, pics };
    setText('');
    setPics([]);
    setMsgs((cur) => [
      ...cur,
      { key: newKey(), role: 'user', content, images: ready.map((p) => ({ id: p.id!, url: p.uri, w: p.w, h: p.h })) },
      { key: newKey(), role: 'assistant', content: '', images: [] },
    ]);
    void run({ mode: 'send', chatId: chatId ?? undefined, content, images: ready.map((p) => p.id!) }, () => {
      // Nothing was saved → put the message back in the box so it can be sent again
      setMsgs((cur) => cur.slice(0, -2));
      setText(before.text);
      setPics(before.pics);
    });
  };

  const regenerate = () => {
    if (!chatId || busy) return;
    setMsgs((cur) => {
      let end = cur.length;
      while (end > 0 && cur[end - 1].role === 'assistant') end--;
      return [...cur.slice(0, end), { key: newKey(), role: 'assistant', content: '', images: [] }];
    });
    void run({ mode: 'regenerate', chatId });
  };

  const saveEdit = () => {
    const e = editing;
    setEditing(null);
    if (!e || !chatId || busy || !e.text.trim()) return;
    setMsgs((cur) => {
      const i = cur.findIndex((m) => m.id === e.id);
      if (i < 0) return cur;
      return [...cur.slice(0, i), { ...cur[i], content: e.text.trim() }, { key: newKey(), role: 'assistant', content: '', images: [] }];
    });
    void run({ mode: 'edit', chatId, messageId: e.id, content: e.text.trim() });
  };

  const copy = (s: string) => {
    void Clipboard.setStringAsync(s).then(() => toast('Copied', 'success'));
  };

  const pickPictures = async () => {
    const room = maxPics - pics.length;
    if (room <= 0) { toast(`You can add up to ${maxPics} picture${maxPics === 1 ? '' : 's'}`, 'error'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: room > 1, selectionLimit: room, quality: 0.85, exif: false });
    if (r.canceled) return;
    for (const a of r.assets.slice(0, room)) {
      if (overLimit(a, 15)) { toast('Pictures can be up to 15 MB', 'error'); continue; }
      const key = newKey();
      setPics((cur) => [...cur, { key, uri: a.uri, progress: 0, w: a.width || undefined, h: a.height || undefined }]);
      const set = (fn: (p: Pending) => Pending) => setPics((cur) => cur.map((p) => (p.key === key ? fn(p) : p)));
      uploadAsset(a, 'ai', (progress) => set((p) => ({ ...p, progress })))
        .then((m) => set((p) => ({ ...p, id: m.id, progress: 1 })))
        .catch((e) => { set((p) => ({ ...p, failed: true })); toast(errorMessage(e), 'error'); });
    }
  };

  const startVoice = async () => {
    try { await voice.start(); } catch (e) { toast(errorMessage(e), 'error'); }
  };
  const finishVoice = async () => {
    const rec = await voice.stop();
    if (!rec) return;
    setHearing(true);
    try {
      const said = (await transcribeVoice(rec.uri, rec.mime)).trim();
      if (said) setText((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said).slice(0, 4000));
      else toast("Couldn't hear anything — try again", 'error');
    } catch (e) {
      toast(errorMessage(e), isAiMaintenance(e) ? 'info' : 'error');
    } finally {
      setHearing(false);
    }
  };
  // The recorder stops by itself at the time limit → turn what was said into text
  const hitLimit = voice.recording && voice.seconds >= voice.max;
  useEffect(() => {
    if (!hitLimit) return;
    const t = setTimeout(() => void finishVoice(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hitLimit]);

  const bubbleMine = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.06)';
  const lastAi = msgs.length - 1 - [...msgs].reverse().findIndex((m) => m.role === 'assistant');
  const canSend = (!!text.trim() || pics.some((p) => p.id)) && !uploading && !hearing;
  const first = user?.displayName.split(' ')[0] ?? '';

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <TopBar />
      <GlassScreen>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          {/* header: chats · title · new chat */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1, borderColor: c.border }}>
            <Pressable onPress={() => setHistory(true)} accessibilityLabel="Your chats" hitSlop={6} style={({ pressed }) => ({ padding: 9, borderRadius: 999, backgroundColor: pressed ? c.accent : 'transparent' })}>
              <Menu size={22} color={c.foreground} />
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
              <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '800', color: c.foreground }}>{title ?? 'DualSphere AI'}</Text>
              {cfg && cfg.perDay > 0 && <Text style={{ fontSize: 11, color: c.mutedFg }}>{cfg.remaining} of {cfg.perDay} requests left today</Text>}
            </View>
            <Pressable onPress={reset} disabled={!chatId && !msgs.length} accessibilityLabel="New chat" hitSlop={6} style={({ pressed }) => ({ padding: 9, borderRadius: 999, backgroundColor: pressed ? c.accent : 'transparent', opacity: !chatId && !msgs.length ? 0.4 : 1 })}>
              <SquarePen size={21} color={c.foreground} />
            </Pressable>
          </View>

          <ScrollView
            ref={scroller}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 14, gap: 16, flexGrow: 1 }}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={64}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              atBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
            }}
            onContentSizeChange={() => { if (atBottom.current) scroller.current?.scrollToEnd({ animated: !opening }); }}
          >
            {!user || opening ? (
              <Spinner style={{ marginTop: 40 }} />
            ) : msgs.length === 0 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingBottom: 30 }}>
                <AiMark size={56} active />
                <Text style={{ marginTop: 14, fontSize: 22, fontWeight: '800', color: c.foreground }}>Hi {first} 👋</Text>
                <Text style={{ marginTop: 2, fontSize: 16, color: c.mutedFg }}>What can I help with?</Text>
                <View style={{ flexDirection: 'row', gap: 7, marginTop: 18, maxWidth: 340 }}>
                  <Lock size={13} color={c.mutedFg} style={{ marginTop: 2 }} />
                  <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, color: c.mutedFg }}>
                    Only what you type (and pictures you add) goes to the AI service — never your name or account. The AI can&apos;t see anyone&apos;s
                    posts or who wrote an anonymous post. Your chats are saved privately to your account so only you can see them, and deleting a
                    chat removes it for good.
                  </Text>
                </View>
              </View>
            ) : (
              msgs.map((m, i) =>
                m.role === 'user' ? (
                  <Pressable key={m.key} onLongPress={() => setMenu(m)} delayLongPress={350} style={{ alignItems: 'flex-end', gap: 6 }}>
                    {m.images.length > 0 && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, maxWidth: '85%' }}>
                        {m.images.map((im) => (
                          m.images.length === 1 ? (
                            <OnePicture key={im.id} im={im} bg={c.muted} />
                          ) : (
                            <Image key={im.id} source={{ uri: im.url }} contentFit="cover" style={{ width: 110, height: 110, borderRadius: 14, backgroundColor: c.muted }} />
                          )
                        ))}
                      </View>
                    )}
                    {!!m.content && (
                      <View style={{ maxWidth: '85%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: bubbleMine }}>
                        <Text selectable style={{ fontSize: 15, lineHeight: 22, color: c.foreground }}>{m.content}</Text>
                      </View>
                    )}
                  </Pressable>
                ) : (
                  <View key={m.key} style={{ flexDirection: 'row', gap: 10 }}>
                    <AiMark size={26} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {m.content ? (
                        <AiMarkdown text={m.content} />
                      ) : busy && i === msgs.length - 1 ? (
                        looking ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 3 }}>
                            <ActivityIndicator size="small" color={c.mutedFg} />
                            <Text style={{ fontSize: 14, color: c.mutedFg }}>Looking at your picture…</Text>
                          </View>
                        ) : (
                          <TypingDots color={c.mutedFg} />
                        )
                      ) : null}
                      {!!m.content && !(busy && i === msgs.length - 1) && (
                        <View style={{ flexDirection: 'row', gap: 2, marginTop: 4, marginLeft: -8 }}>
                          <IconBtn label="Copy" onPress={() => copy(m.content)}><Copy size={16} color={c.mutedFg} /></IconBtn>
                          {i === lastAi && !busy && chatId && <IconBtn label="Regenerate" onPress={regenerate}><RefreshCw size={16} color={c.mutedFg} /></IconBtn>}
                        </View>
                      )}
                    </View>
                  </View>
                ),
              )
            )}
            {error ? (
              <View style={{ alignItems: 'center', gap: 8 }}>
                <Text style={{ textAlign: 'center', fontSize: 13, color: c.destructive }}>{error}</Text>
                {retry && chatId && !busy && !resting && <Button title="Try again" size="sm" variant="secondary" icon={<RefreshCw size={14} color={c.foreground} />} onPress={regenerate} />}
              </View>
            ) : !busy && !opening && chatId && msgs[msgs.length - 1]?.role === 'user' && !resting && !out && !off ? (
              // the last message never got an answer (e.g. during maintenance) → ask for it now
              <View style={{ alignItems: 'center' }}>
                <Button title="Get answer" size="sm" variant="secondary" icon={<RefreshCw size={14} color={c.foreground} />} onPress={regenerate} />
              </View>
            ) : null}
          </ScrollView>

          <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: keyboard ? 8 : Math.max(12, navSpace) }}>
            {off ? (
              <Text style={{ textAlign: 'center', fontSize: 14, color: c.mutedFg, paddingVertical: 8 }}>The AI assistant isn&apos;t available right now.</Text>
            ) : resting ? (
              <MaintenanceNotice />
            ) : out ? (
              <Text style={{ textAlign: 'center', fontSize: 14, color: c.mutedFg, paddingVertical: 8 }}>You&apos;ve used today&apos;s AI requests — come back tomorrow.</Text>
            ) : (
              <View style={{ borderRadius: 24, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 6 }}>
                {pics.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 4, paddingBottom: 6 }}>
                    {pics.map((p) => (
                      <View key={p.key} style={{ width: 64, height: 64 }}>
                        <Image source={{ uri: p.uri }} contentFit="cover" style={{ width: 64, height: 64, borderRadius: 12, opacity: p.id ? 1 : 0.5 }} />
                        {!p.id && !p.failed && (
                          <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12, textShadowColor: '#000', textShadowRadius: 4 }}>{Math.round(p.progress * 100)}%</Text>
                          </View>
                        )}
                        {p.failed && <View style={{ position: 'absolute', inset: 0, borderRadius: 12, borderWidth: 2, borderColor: c.destructive }} />}
                        <Pressable
                          onPress={() => setPics((cur) => cur.filter((x) => x.key !== p.key))}
                          accessibilityLabel="Remove picture"
                          hitSlop={6}
                          style={{ position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: 10, backgroundColor: c.foreground, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <X size={12} color={c.background} />
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                )}
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                  {voice.recording ? (
                    <>
                      <IconBtn label="Cancel recording" onPress={voice.cancel} size={34}><X size={19} color={c.mutedFg} /></IconBtn>
                      <View style={{ flex: 1, height: 34, justifyContent: 'center' }}>
                        <RecordingBar seconds={voice.seconds} levels={voice.levels} max={voice.max} />
                      </View>
                      <Pressable onPress={() => void finishVoice()} accessibilityLabel="Done recording" style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary }}>
                        <Check size={18} color={c.primaryFg} />
                      </Pressable>
                    </>
                  ) : (
                    <>
                      {maxPics > 0 && (
                        <IconBtn label="Add pictures" onPress={() => void pickPictures()} disabled={busy || pics.length >= maxPics} size={34}>
                          <ImagePlus size={20} color={c.mutedFg} />
                        </IconBtn>
                      )}
                      <TextInput
                        value={text}
                        onChangeText={(t) => setText(t.slice(0, 4000))}
                        multiline
                        editable={!hearing}
                        placeholder={hearing ? 'Turning your voice into text…' : 'Message DualSphere AI'}
                        placeholderTextColor={c.mutedFg}
                        accessibilityLabel="Message DualSphere AI"
                        numberOfLines={Platform.OS === 'web' ? 1 : undefined} // web: a textarea starts 2 rows tall otherwise
                        onContentSizeChange={(e) => setBoxH(Math.min(140, Math.max(LINE, Math.ceil(e.nativeEvent.contentSize.height))))}
                        style={[{ flex: 1, height: text ? boxH : LINE, paddingVertical: 7, paddingHorizontal: maxPics > 0 ? 4 : 8, fontSize: 15, lineHeight: 20, color: c.foreground, textAlignVertical: 'center' }, NO_RING]}
                      />
                      {cfg?.voice !== false && !busy && (
                        hearing ? (
                          <View style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="small" color={c.mutedFg} /></View>
                        ) : (
                          <IconBtn label="Speak" onPress={() => void startVoice()} size={34}><Mic size={20} color={c.mutedFg} /></IconBtn>
                        )
                      )}
                      {busy ? (
                        <Pressable onPress={() => stop.current?.abort()} accessibilityLabel="Stop" style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.foreground }}>
                          <Square size={13} color={c.background} fill={c.background} />
                        </Pressable>
                      ) : (
                        <Pressable
                          onPress={send}
                          disabled={!canSend}
                          accessibilityLabel="Send"
                          style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary, opacity: canSend ? 1 : 0.4 }}
                        >
                          <ArrowUp size={18} color={c.primaryFg} />
                        </Pressable>
                      )}
                    </>
                  )}
                </View>
              </View>
            )}
            {!keyboard && <Text style={{ textAlign: 'center', fontSize: 11, color: c.mutedFg, marginTop: 6 }}>DualSphere AI can make mistakes. Check important info.</Text>}
          </View>
        </KeyboardAvoidingView>
      </GlassScreen>

      <AiHistory
        open={history}
        onClose={() => setHistory(false)}
        activeId={chatId}
        onPick={(id) => void openChat(id)}
        onNew={() => { setHistory(false); reset(); }}
        onDeleted={(id) => { if (id === 'all' || id === chatId) reset(); }}
      />

      <Sheet open={!!menu} onClose={() => setMenu(null)}>
        {!!menu?.content && <SheetItem icon={<Copy size={20} color={c.foreground} />} label="Copy" onPress={() => { copy(menu.content); setMenu(null); }} />}
        {menu?.id && chatId && !busy && (
          <SheetItem icon={<Pencil size={20} color={c.foreground} />} label="Edit" hint="Changes this message and asks again" onPress={() => { setEditing({ id: menu.id!, text: menu.content }); setMenu(null); }} />
        )}
      </Sheet>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title="Edit message">
        <View style={{ padding: 16, gap: 12 }}>
          <TextInput
            autoFocus
            multiline
            value={editing?.text ?? ''}
            onChangeText={(t) => setEditing((e) => (e ? { ...e, text: t.slice(0, 4000) } : e))}
            style={{ borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 12, minHeight: 90, maxHeight: 220, color: c.foreground, fontSize: 15, textAlignVertical: 'top' }}
          />
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>Messages after this one are replaced by a new answer.</Text>
          <Button title="Save & ask again" disabled={!editing?.text.trim()} onPress={saveEdit} />
        </View>
      </Sheet>
    </View>
  );
}

/** A lone picture keeps its shape (within 220×280) instead of being cut to a square; the size is read when it loads if we don't know it. */
function OnePicture({ im, bg }: { im: AiImage; bg: string }) {
  const [size, setSize] = useState(im.w && im.h ? { w: im.w, h: im.h } : null);
  const k = size ? Math.min(220 / size.w, 280 / size.h) : 0;
  const style = size ? { width: Math.max(90, Math.round(size.w * k)), height: Math.max(90, Math.round(size.h * k)) } : { width: 200, height: 200 };
  return (
    <Image
      source={{ uri: im.url }}
      contentFit="cover"
      onLoad={(e) => { if (!size && e.source.width && e.source.height) setSize({ w: e.source.width, h: e.source.height }); }}
      style={[style, { borderRadius: 14, backgroundColor: bg }]}
    />
  );
}

/** Shown instead of the message box while the AI provider is resting (limit reached / outage). */
function MaintenanceNotice() {
  const { c } = useTheme();
  return (
    <View accessibilityRole="summary" style={{ flexDirection: 'row', gap: 12, borderRadius: 24, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, paddingHorizontal: 14, paddingVertical: 12 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(245,158,11,0.15)' }}>
        <Wrench size={17} color="#d97706" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: c.foreground }}>DualSphere AI is under maintenance</Text>
        <Text style={{ marginTop: 2, fontSize: 13, lineHeight: 18, color: c.mutedFg }}>We&apos;re making a few improvements. Your chats are safe — please check back in a little while.</Text>
      </View>
    </View>
  );
}

function IconBtn({ label, onPress, disabled, size = 32, children }: { label: string; onPress: () => void; disabled?: boolean; size?: number; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.accent : 'transparent', opacity: disabled ? 0.4 : 1 })}
    >
      {children}
    </Pressable>
  );
}

/** Three dots that pulse one after another while the reply is on its way. */
function TypingDots({ color }: { color: string }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 3, duration: 900, useNativeDriver: Platform.OS !== 'web' }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={{ flexDirection: 'row', gap: 4, paddingVertical: 8 }}>
      {[0, 1, 2].map((i) => (
        <Animated.View
          key={i}
          style={{
            width: 7, height: 7, borderRadius: 4, backgroundColor: color,
            opacity: v.interpolate({ inputRange: [0, i, i + 0.5, i + 1, 3], outputRange: [0.3, 0.3, 1, 0.3, 0.3], extrapolate: 'clamp' }),
          }}
        />
      ))}
    </View>
  );
}
