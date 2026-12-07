import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Ban, BellOff, Camera, Check, Copy, Flag, Forward, LogOut, Pencil, Pin, PinOff, Reply, Search, Trash2, UserPlus, Users, X } from 'lucide-react-native';
import { format } from 'date-fns';
import { useEffect, useState, type ReactNode } from 'react';
import { FlatList, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { AnimatedEmoji, QUICK_REACTIONS } from '@/components/animated-emoji';
import { Avatar, Button, Sheet, SheetItem, Spinner, Verified } from '@/components/ui';
import { del, errorMessage, get, patch, post } from '@/lib/api';
import { convTitle, dmKeys } from '@/lib/dm';
import { useTheme } from '@/lib/theme';
import type { ChatMessage, Conversation, PublicUser } from '@/lib/types';
import { uploadAsset } from '@/lib/upload';
import { useToast } from '@/providers/toast';

/** Single avatar with an online dot, or two stacked avatars for groups (FrontDS chat-avatar). */
export function ConversationAvatar({ c: conv, size = 56 }: { c: Conversation; size?: number }) {
  const { c } = useTheme();
  const online = conv.participants.some((p) => p.online);
  const dot = Math.max(12, Math.round(size * 0.24));
  const Dot = online ? <View style={{ position: 'absolute', right: 0, bottom: 0, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: '#22c55e', borderWidth: 2, borderColor: c.background }} /> : null;
  if (conv.isGroup && conv.avatarUrl) {
    return <View style={{ width: size, height: size }}><Avatar uri={conv.avatarUrl} name={conv.title ?? 'Group'} size={size} />{Dot}</View>;
  }
  if (conv.isGroup && conv.participants.length > 1) {
    const [a, b] = conv.participants;
    const s = Math.round(size * 0.72);
    return (
      <View style={{ width: size, height: size }}>
        <View style={{ position: 'absolute', top: 0, right: 0 }}><Avatar uri={b.avatarUrl} name={b.displayName} size={s} /></View>
        <View style={{ position: 'absolute', bottom: 0, left: 0, borderRadius: s, borderWidth: 2, borderColor: c.background }}><Avatar uri={a.avatarUrl} name={a.displayName} size={s - 4} /></View>
        {Dot}
      </View>
    );
  }
  if (conv.isGroup) {
    return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.primary + '22', alignItems: 'center', justifyContent: 'center' }}><Users size={size * 0.45} color={c.primary} /></View>;
  }
  const p = conv.participants[0];
  return <View style={{ width: size, height: size }}><Avatar uri={p?.avatarUrl} name={p?.displayName ?? '?'} size={size} />{Dot}</View>;
}

/** Simple confirm sheet (Alert buttons don't work in the web preview). */
export function ConfirmSheet({ open, title, body, confirm, destructive = true, onConfirm, onClose, children }: {
  open: boolean; title: string; body?: string; confirm: string; destructive?: boolean; onConfirm: () => void; onClose: () => void; children?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <Sheet open={open} onClose={onClose}>
      <View style={{ padding: 20, gap: 10 }}>
        <Text style={{ color: c.foreground, fontSize: 18, fontWeight: '800' }}>{title}</Text>
        {!!body && <Text style={{ color: c.mutedFg, fontSize: 14, lineHeight: 20 }}>{body}</Text>}
        {children}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
          <Button title="Cancel" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
          <Button title={confirm} variant={destructive ? 'destructive' : 'primary'} onPress={onConfirm} style={{ flex: 1 }} />
        </View>
      </View>
    </Sheet>
  );
}

/** Long-press menu: quick reactions + actions (FrontDS context menu). */
export function MessageMenu({ m, myId, pinned, canEdit, onClose, onReact, onReply, onEdit, onForward, onPin, onDelete, onReport }: {
  m: ChatMessage | null; myId: string; pinned: boolean; canEdit: boolean; onClose: () => void;
  onReact: (e: string | null) => void; onReply: () => void; onEdit: () => void; onForward: () => void; onPin: () => void; onDelete: () => void; onReport: () => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  if (!m) return <Sheet open={false} onClose={onClose}><View /></Sheet>;
  const mine = m.sender?.id === myId;
  const isCall = m.kind === 'call';
  const myReaction = m.reactions.find((r) => r.userId === myId)?.emoji ?? null;
  const run = (fn: () => void) => () => { onClose(); fn(); };
  const ic = (I: typeof Reply, danger = false) => <I size={20} color={danger ? c.destructive : c.foreground} />;
  return (
    <Sheet open onClose={onClose}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 14, marginTop: 8, marginBottom: 4, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 30, backgroundColor: c.muted }}>
        {QUICK_REACTIONS.map((e) => (
          <Pressable key={e} onPress={run(() => onReact(myReaction === e ? null : e))} style={{ padding: 3, borderRadius: 20, backgroundColor: myReaction === e ? c.primary + '33' : 'transparent' }} accessibilityLabel={`React ${e}`}>
            <AnimatedEmoji emoji={e} size={32} />
          </Pressable>
        ))}
      </View>
      <ScrollView>
        <SheetItem icon={ic(Reply)} label="Reply" onPress={run(onReply)} />
        {canEdit && <SheetItem icon={ic(Pencil)} label="Edit" onPress={run(onEdit)} />}
        {!!m.content && m.kind !== 'heart' && !isCall && (
          <SheetItem icon={ic(Copy)} label="Copy text" onPress={run(() => void Clipboard.setStringAsync(m.content).then(() => toast('Copied to clipboard', 'success')))} />
        )}
        {!isCall && <SheetItem icon={ic(Forward)} label="Forward" onPress={run(onForward)} />}
        <SheetItem icon={ic(pinned ? PinOff : Pin)} label={pinned ? 'Unpin' : 'Pin'} onPress={run(onPin)} />
        {!mine && <SheetItem icon={ic(Flag)} label="Report" onPress={run(onReport)} />}
        <SheetItem icon={ic(Trash2, true)} label="Delete" danger onPress={run(onDelete)} />
        <Text style={{ color: c.mutedFg, fontSize: 12, paddingHorizontal: 18, paddingTop: 6 }}>
          {format(new Date(m.createdAt), 'd MMM yyyy, HH:mm')}{m.editedAt ? ` · edited ${format(new Date(m.editedAt), 'HH:mm')}` : ''}
        </Text>
      </ScrollView>
    </Sheet>
  );
}

/** Telegram's delete: your message → "Also delete for <name>"; someone else's → for me only. */
export function DeleteMessageSheet({ m, mine, conv, onClose, onConfirm }: { m: ChatMessage | null; mine: boolean; conv: Conversation; onClose: () => void; onConfirm: (scope: 'me' | 'everyone') => void }) {
  const { c } = useTheme();
  const [forAll, setForAll] = useState(true);
  const other = conv.isGroup ? null : conv.participants[0];
  const label = conv.isGroup ? 'Delete for everyone' : `Also delete for ${other?.displayName.split(' ')[0] ?? 'them'}`;
  return (
    <ConfirmSheet
      open={!!m}
      title="Delete message"
      body={mine ? 'Are you sure you want to delete this message?' : 'This message will be deleted for you only. Others in the chat will still see it.'}
      confirm="Delete"
      onClose={onClose}
      onConfirm={() => onConfirm(mine && forAll ? 'everyone' : 'me')}
    >
      {mine && (
        <Pressable onPress={() => setForAll((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
          <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: forAll ? c.primary : c.mutedFg, backgroundColor: forAll ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            {forAll && <Check size={14} color="#fff" strokeWidth={3} />}
          </View>
          <Text style={{ color: c.foreground, fontSize: 15 }}>{label}</Text>
        </Pressable>
      )}
    </ConfirmSheet>
  );
}

function SearchField({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 999, paddingHorizontal: 12, margin: 12 }}>
      <Search size={16} color={c.mutedFg} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 40, marginLeft: 8, color: c.foreground }} autoCapitalize="none" />
    </View>
  );
}

function Tick({ on }: { on: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.primary : c.mutedFg + '66', backgroundColor: on ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {on && <Check size={13} color="#fff" strokeWidth={3} />}
    </View>
  );
}

/** Forward a message to one or more chats. */
export function ForwardSheet({ m, onClose }: { m: ChatMessage | null; onClose: () => void }) {
  const { c } = useTheme();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const { data, isLoading } = useQuery({
    queryKey: ['dm', 'forward-targets'],
    queryFn: async () => (await get<{ conversations: Conversation[] }>('/conversations?folder=primary')).conversations,
    enabled: !!m,
  });
  const list = (data ?? []).filter((x) => !x.blockedByMe && !x.blockedMe && convTitle(x).toLowerCase().includes(q.toLowerCase()));
  const close = () => { setPicked([]); setQ(''); onClose(); };
  const send = useMutation({
    mutationFn: () => post<{ forwardedTo: string[] }>(`/messages/${m!.id}/forward`, { conversationIds: picked }),
    onSuccess: (r) => { toast(r.forwardedTo.length === 1 ? 'Message forwarded' : `Forwarded to ${r.forwardedTo.length} chats`, 'success'); close(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={!!m} onClose={close} title="Forward to…" full>
      <SearchField value={q} onChange={setQ} />
      <FlatList
        style={{ flex: 1 }}
        data={list}
        keyExtractor={(x) => x.id}
        ListEmptyComponent={isLoading ? <Spinner style={{ margin: 20 }} /> : <Text style={{ color: c.mutedFg, textAlign: 'center', padding: 30 }}>No chats found.</Text>}
        renderItem={({ item }) => {
          const on = picked.includes(item.id);
          return (
            <Pressable onPress={() => setPicked((p) => (on ? p.filter((x) => x !== item.id) : [...p, item.id]))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
              <ConversationAvatar c={item} size={44} />
              <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontWeight: '600', fontSize: 15 }}>{convTitle(item)}</Text>
              <Tick on={on} />
            </Pressable>
          );
        }}
      />
      <View style={{ padding: 12, borderTopWidth: 1, borderColor: c.border }}>
        <Button title={picked.length > 1 ? `Forward to ${picked.length} chats` : 'Forward'} disabled={!picked.length} loading={send.isPending} onPress={() => send.mutate()} />
      </View>
    </Sheet>
  );
}

/** "Send in Messages": send a link (post, profile…) to one or more chats with an optional note — same as the web's SendLinkDialog. */
export function SendLinkSheet({ url, open, onClose, title = 'Send in Messages' }: { url: string; open: boolean; onClose: () => void; title?: string }) {
  const { c } = useTheme();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const { data, isLoading } = useQuery({
    queryKey: ['dm', 'forward-targets'],
    queryFn: async () => (await get<{ conversations: Conversation[] }>('/conversations?folder=primary')).conversations,
    enabled: open,
  });
  const list = (data ?? []).filter((x) => !x.blockedByMe && !x.blockedMe && convTitle(x).toLowerCase().includes(q.toLowerCase()));
  const close = () => { setPicked([]); setQ(''); setNote(''); onClose(); };
  const send = useMutation({
    mutationFn: async () => {
      const content = note.trim() ? `${note.trim()}\n${url}` : url;
      const results = await Promise.allSettled(picked.map((id) => post(`/conversations/${id}/messages`, { content })));
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      if (!ok) throw (results[0] as PromiseRejectedResult).reason;
      return ok;
    },
    onSuccess: (n) => { toast(n === 1 ? 'Sent' : `Sent to ${n} chats`, 'success'); close(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={open} onClose={close} title={title} full>
      <SearchField value={q} onChange={setQ} />
      <FlatList
        style={{ flex: 1 }}
        data={list}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={isLoading ? <Spinner style={{ margin: 20 }} /> : <Text style={{ color: c.mutedFg, textAlign: 'center', padding: 30 }}>No chats found.</Text>}
        renderItem={({ item }) => {
          const on = picked.includes(item.id);
          return (
            <Pressable onPress={() => setPicked((p) => (on ? p.filter((x) => x !== item.id) : [...p, item.id]))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
              <ConversationAvatar c={item} size={44} />
              <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontWeight: '600', fontSize: 15 }}>{convTitle(item)}</Text>
              <Tick on={on} />
            </Pressable>
          );
        }}
      />
      <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderColor: c.border }}>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Write a message (optional)"
          placeholderTextColor={c.mutedFg}
          maxLength={1000}
          style={{ height: 40, borderRadius: 10, backgroundColor: c.muted, paddingHorizontal: 12, color: c.foreground, fontSize: 14 }}
        />
        <Button title={picked.length > 1 ? `Send to ${picked.length} chats` : 'Send'} disabled={!picked.length} loading={send.isPending} onPress={() => send.mutate()} />
      </View>
    </Sheet>
  );
}

/** People picker. With `onPick` it returns users (add to group); otherwise it starts a chat / creates a group. */
export function NewChatSheet({ open, onClose, title = 'New group or chat', exclude = [], onPick }: {
  open: boolean; onClose: () => void; title?: string; exclude?: string[]; onPick?: (users: PublicUser[]) => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  const router = useRouter();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<PublicUser[]>([]);
  const [groupName, setGroupName] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const { data, isFetching } = useQuery({
    queryKey: ['users', 'search', term],
    queryFn: () => get<{ users: PublicUser[] }>(`/users?q=${encodeURIComponent(term)}`),
    enabled: open && term.length > 0,
  });
  const users = (data?.users ?? []).filter((u) => !exclude.includes(u.id));
  const close = () => { setQ(''); setPicked([]); setGroupName(''); onClose(); };
  const start = useMutation({
    mutationFn: async () => {
      if (onPick) { onPick(picked); return null; }
      return (await post<{ conversation: Conversation }>('/conversations', { userIds: picked.map((u) => u.id), title: picked.length > 1 && groupName.trim() ? groupName.trim() : undefined })).conversation;
    },
    onSuccess: (conv) => {
      close();
      if (conv) { void qc.invalidateQueries({ queryKey: ['dm', 'list'] }); router.push(`/messages/${conv.id}`); }
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={open} onClose={close} title={title} full>
      <SearchField value={q} onChange={setQ} placeholder="Search people" />
      {picked.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
          {picked.map((u) => (
            <Pressable key={u.id} onPress={() => setPicked((p) => p.filter((x) => x.id !== u.id))} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.primary + '1a', borderRadius: 16, paddingLeft: 4, paddingRight: 8, paddingVertical: 3 }}>
              <Avatar uri={u.avatarUrl} name={u.displayName} size={22} />
              <Text style={{ color: c.primary, fontWeight: '600', fontSize: 13 }}>{u.displayName.split(' ')[0]}</Text>
              <X size={14} color={c.primary} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {!onPick && picked.length > 1 && (
        <TextInput value={groupName} onChangeText={setGroupName} maxLength={60} placeholder="Group name (optional)" placeholderTextColor={c.mutedFg} style={{ marginHorizontal: 12, marginBottom: 8, height: 40, borderRadius: 10, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, color: c.foreground }} />
      )}
      <FlatList
        style={{ flex: 1 }}
        data={users}
        keyExtractor={(u) => u.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={isFetching ? <Spinner style={{ margin: 20 }} /> : <Text style={{ color: c.mutedFg, textAlign: 'center', padding: 30 }}>{term ? 'No people found.' : 'Search for people by name or username.'}</Text>}
        renderItem={({ item }) => {
          const on = picked.some((p) => p.id === item.id);
          return (
            <Pressable onPress={() => setPicked((p) => (on ? p.filter((x) => x.id !== item.id) : [...p, item]))} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
              <Avatar uri={item.avatarUrl} name={item.displayName} size={44} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '600', fontSize: 15 }}>{item.displayName}</Text>{item.isVerified && <Verified />}</View>
                <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 13 }}>@{item.username}</Text>
              </View>
              <Tick on={on} />
            </Pressable>
          );
        }}
      />
      <View style={{ padding: 12, borderTopWidth: 1, borderColor: c.border }}>
        <Button title={onPick ? 'Add' : picked.length > 1 ? 'Create group chat' : 'Chat'} disabled={!picked.length} loading={start.isPending} onPress={() => start.mutate()} />
      </View>
    </Sheet>
  );
}

type Confirm = null | 'delete' | 'leave' | 'block';

/** Chat details: group photo/name, mute, members, block / leave / delete (FrontDS conversation-info). */
export function ConversationInfo({ conv, open, onClose }: { conv: Conversation; open: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState(conv.title ?? '');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const other = !conv.isGroup ? conv.participants[0] : undefined;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: dmKeys.conv(conv.id) });
    void qc.invalidateQueries({ queryKey: ['dm', 'list'] });
    void qc.invalidateQueries({ queryKey: dmKeys.unread });
  };
  const run = (fn: () => Promise<unknown>, ok?: string) => fn().then(() => { if (ok) toast(ok, 'success'); refresh(); }).catch((e) => toast(errorMessage(e), 'error'));

  const changePhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
    if (r.canceled) return;
    setPhotoBusy(true);
    try {
      const m = await uploadAsset(r.assets[0], 'group');
      await patch(`/conversations/${conv.id}`, { avatarMediaId: m.id });
      toast('Group photo updated', 'success');
      refresh();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const doConfirm = async () => {
    const what = confirm;
    setConfirm(null);
    if (what === 'block' && other) {
      if (conv.blockedByMe) await run(() => del(`/blocks/${other.id}`), `Unblocked ${other.displayName}`);
      else await run(() => post(`/blocks/${other.id}`), `Blocked ${other.displayName}`);
      return;
    }
    if (what === 'delete') await run(() => del(`/conversations/${conv.id}`), 'Chat deleted');
    if (what === 'leave') await run(() => post(`/conversations/${conv.id}/leave`), 'You left the group');
    onClose();
    router.replace('/messages');
  };

  const row = (icon: ReactNode, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: pressed ? c.destructive + '14' : 'transparent' })}>
      {icon}<Text style={{ color: c.destructive, fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <Sheet open={open && !adding && !confirm} onClose={onClose} title="Details" full>
        <ScrollView>
          {conv.isGroup && (
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 18, borderBottomWidth: 1, borderColor: c.border }}>
              <Pressable onPress={() => void changePhoto()} disabled={photoBusy} accessibilityLabel="Change group photo">
                <ConversationAvatar c={conv} size={96} />
                <View style={{ position: 'absolute', right: 0, bottom: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: c.primary, borderWidth: 2, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                  {photoBusy ? <Spinner /> : <Camera size={16} color="#fff" />}
                </View>
              </Pressable>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button size="sm" variant="outline" title={conv.avatarUrl ? 'Change photo' : 'Add group photo'} icon={<Camera size={16} color={c.foreground} />} onPress={() => void changePhoto()} disabled={photoBusy} />
                {conv.avatarUrl && <Button size="sm" variant="ghost" title="Remove" textStyle={{ color: c.destructive }} onPress={() => void run(() => patch(`/conversations/${conv.id}`, { avatarMediaId: null }), 'Group photo removed')} />}
              </View>
            </View>
          )}

          <View style={{ paddingHorizontal: 18, paddingVertical: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
              <BellOff size={20} color={c.foreground} />
              <Text style={{ flex: 1, marginLeft: 12, color: c.foreground, fontSize: 15 }}>Mute messages</Text>
              <Switch value={conv.muted} onValueChange={(v) => void run(() => patch(`/conversations/${conv.id}`, { muted: v }))} trackColor={{ false: c.border, true: c.primary }} />
            </View>
            {conv.isGroup && (
              <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 8 }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 10 }}>
                  <Pencil size={16} color={c.mutedFg} />
                  <TextInput value={title} onChangeText={setTitle} maxLength={60} placeholder={convTitle({ ...conv, title: null })} placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 40, marginLeft: 8, color: c.foreground }} />
                </View>
                <Button title="Save" variant="outline" disabled={title === (conv.title ?? '')} onPress={() => void run(() => patch(`/conversations/${conv.id}`, { title: title.trim() || null }), 'Group renamed')} />
              </View>
            )}
          </View>

          <View style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, marginBottom: 4 }}>
              <Text style={{ flex: 1, color: c.foreground, fontWeight: '700', fontSize: 15 }}>{conv.isGroup ? `Members (${conv.memberCount})` : 'Member'}</Text>
              {conv.isGroup && <Button size="sm" variant="ghost" title="Add people" icon={<UserPlus size={16} color={c.foreground} />} onPress={() => setAdding(true)} />}
            </View>
            {conv.participants.map((p) => (
              <Pressable key={p.id} onPress={() => { onClose(); router.push(`/profile/${p.username}`); }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8, backgroundColor: pressed ? c.accent : 'transparent' })}>
                <Avatar uri={p.avatarUrl} name={p.displayName} size={44} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Text numberOfLines={1} style={{ color: c.foreground, fontWeight: '600' }}>{p.displayName}</Text>{p.isVerified && <Verified />}</View>
                  <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 13 }}>@{p.username}{p.role === 'admin' && conv.isGroup ? ' · Admin' : ''}{p.deactivated ? ' · Unavailable' : ''}</Text>
                </View>
              </Pressable>
            ))}
          </View>

          <View style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 8 }}>
            {other && row(<Ban size={20} color={c.destructive} />, conv.blockedByMe ? 'Unblock' : 'Block', () => setConfirm('block'))}
            {conv.isGroup && row(<LogOut size={20} color={c.destructive} />, 'Leave chat', () => setConfirm('leave'))}
            {row(<Trash2 size={20} color={c.destructive} />, 'Delete chat', () => setConfirm('delete'))}
          </View>
        </ScrollView>
      </Sheet>

      <NewChatSheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add people"
        exclude={conv.participants.map((p) => p.id)}
        onPick={(users) => void run(() => post(`/conversations/${conv.id}/members`, { userIds: users.map((u) => u.id) }), 'Added to group')}
      />

      <ConfirmSheet
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={() => void doConfirm()}
        destructive={!(confirm === 'block' && conv.blockedByMe)}
        title={confirm === 'delete' ? 'Delete chat?' : confirm === 'leave' ? 'Leave chat?' : conv.blockedByMe ? `Unblock ${other?.displayName}?` : `Block ${other?.displayName}?`}
        body={
          confirm === 'delete' ? 'This removes the chat and its history for you only. Other people in the chat will still see it.'
            : confirm === 'leave' ? "You won't get messages from this group unless someone adds you back."
              : conv.blockedByMe ? "They'll be able to message you again." : "They won't be able to message you. They won't be notified that you blocked them."
        }
        confirm={confirm === 'delete' ? 'Delete' : confirm === 'leave' ? 'Leave' : conv.blockedByMe ? 'Unblock' : 'Block'}
      />
    </>
  );
}
