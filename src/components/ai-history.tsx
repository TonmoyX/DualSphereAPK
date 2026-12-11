import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Pencil, Pin, PinOff, Search, SquarePen, Trash2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { deleteAiChat, deleteAllAiChats, listAiChats, updateAiChat, type AiChat } from '@/lib/ai';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useToast } from '@/providers/toast';
import { AiMark } from './ai-mark';
import { ConfirmSheet } from './chat/dialogs';
import { Button, Sheet, SheetItem, Spinner } from './ui';

const DAY = 86_400_000;
/** Pinned · Today · Yesterday · Previous 7 days · Previous 30 days · Older */
function groupChats(chats: AiChat[]) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const groups: { label: string; items: AiChat[] }[] = [];
  for (const c of chats) {
    const t = new Date(c.updatedAt).getTime();
    const label = c.pinned ? 'Pinned' : t >= today ? 'Today' : t >= today - DAY ? 'Yesterday' : t >= today - 7 * DAY ? 'Previous 7 days' : t >= today - 30 * DAY ? 'Previous 30 days' : 'Older';
    let g = groups.find((x) => x.label === label);
    if (!g) groups.push((g = { label, items: [] }));
    g.items.push(c);
  }
  return groups;
}

/** Your saved AI chats (ChatGPT-style list): open, search, rename, pin, delete. */
export function AiHistory({ open, onClose, activeId, onPick, onNew, onDeleted }: {
  open: boolean; onClose: () => void; activeId: string | null; onPick: (id: string) => void; onNew: () => void; onDeleted: (id: string | 'all') => void;
}) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const chats = useQuery({ queryKey: ['ai-chats', term], queryFn: () => listAiChats(term || undefined), enabled: open, placeholderData: keepPreviousData });
  const [menu, setMenu] = useState<AiChat | null>(null);
  const [renaming, setRenaming] = useState<AiChat | null>(null);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<AiChat | 'all' | null>(null);

  const refresh = () => void qc.invalidateQueries({ queryKey: ['ai-chats'] });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; title?: string; pinned?: boolean }) => updateAiChat(id, body),
    onSuccess: (chat) => { refresh(); qc.setQueryData(['ai-chat', chat.id], (d: { chat: AiChat } | undefined) => (d ? { ...d, chat } : d)); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: (what: AiChat | 'all') => (what === 'all' ? deleteAllAiChats() : deleteAiChat(what.id)),
    onSuccess: (_r, what) => {
      refresh();
      toast(what === 'all' ? 'All chats deleted' : 'Chat deleted', 'success');
      if (what !== 'all') qc.removeQueries({ queryKey: ['ai-chat', what.id] });
      onDeleted(what === 'all' ? 'all' : what.id);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const list = chats.data ?? [];
  return (
    <>
      <Sheet open={open} onClose={onClose} full>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 }}>
            <AiMark size={30} />
            <Text style={{ flex: 1, color: c.foreground, fontSize: 18, fontWeight: '800' }}>Your chats</Text>
            <Pressable onPress={onNew} accessibilityLabel="New chat" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pressed ? c.accent : c.muted })}>
              <SquarePen size={16} color={c.foreground} />
              <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 14 }}>New chat</Text>
            </Pressable>
          </View>
          <View style={{ marginHorizontal: 16, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: c.muted, paddingHorizontal: 14 }}>
            <Search size={17} color={c.mutedFg} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search chats" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 42, color: c.foreground, fontSize: 15 }} />
            {!!q && <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityLabel="Clear search"><X size={17} color={c.mutedFg} /></Pressable>}
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            {chats.isLoading ? (
              <Spinner style={{ marginTop: 30 }} />
            ) : list.length === 0 ? (
              <Text style={{ textAlign: 'center', color: c.mutedFg, marginTop: 30, fontSize: 14 }}>{term ? 'No chats match your search.' : 'Your chats will show up here.'}</Text>
            ) : (
              groupChats(list).map((g) => (
                <View key={g.label} style={{ marginTop: 8 }}>
                  <Text style={{ color: c.mutedFg, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 6 }}>{g.label}</Text>
                  {g.items.map((chat) => {
                    const active = chat.id === activeId;
                    return (
                      <Pressable
                        key={chat.id}
                        onPress={() => onPick(chat.id)}
                        onLongPress={() => setMenu(chat)}
                        delayLongPress={350}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', borderRadius: 10, paddingLeft: 12, backgroundColor: active ? c.accent : pressed ? c.muted : 'transparent' })}
                      >
                        {chat.pinned && <Pin size={13} color={c.mutedFg} style={{ marginRight: 6 }} />}
                        <Text numberOfLines={1} style={{ flex: 1, color: c.foreground, fontSize: 15, fontWeight: active ? '700' : '400', paddingVertical: 11 }}>{chat.title}</Text>
                        <Pressable onPress={() => setMenu(chat)} hitSlop={6} accessibilityLabel={`Options for ${chat.title}`} style={{ padding: 10 }}>
                          <MoreHorizontal size={18} color={c.mutedFg} />
                        </Pressable>
                      </Pressable>
                    );
                  })}
                </View>
              ))
            )}
            {list.length > 0 && !term && (
              <Pressable onPress={() => setDeleting('all')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, paddingHorizontal: 12, paddingVertical: 10 }}>
                <Trash2 size={16} color={c.destructive} />
                <Text style={{ color: c.destructive, fontWeight: '600' }}>Delete all chats</Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      </Sheet>

      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.title}>
        <SheetItem icon={<Pencil size={20} color={c.foreground} />} label="Rename" onPress={() => { setName(menu!.title); setRenaming(menu); setMenu(null); }} />
        <SheetItem
          icon={menu?.pinned ? <PinOff size={20} color={c.foreground} /> : <Pin size={20} color={c.foreground} />}
          label={menu?.pinned ? 'Unpin' : 'Pin'}
          onPress={() => { update.mutate({ id: menu!.id, pinned: !menu!.pinned }); setMenu(null); }}
        />
        <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Delete" danger onPress={() => { setDeleting(menu); setMenu(null); }} />
      </Sheet>

      <Sheet open={!!renaming} onClose={() => setRenaming(null)} title="Rename chat">
        <View style={{ padding: 16, gap: 12 }}>
          <TextInput autoFocus value={name} onChangeText={setName} maxLength={80} style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingHorizontal: 12, height: 46, color: c.foreground, fontSize: 15 }} />
          <Button
            title="Save"
            disabled={!name.trim()}
            onPress={() => { if (renaming && name.trim() && name.trim() !== renaming.title) update.mutate({ id: renaming.id, title: name.trim() }); setRenaming(null); }}
          />
        </View>
      </Sheet>

      <ConfirmSheet
        open={!!deleting}
        title={deleting === 'all' ? 'Delete all chats?' : 'Delete chat?'}
        body={deleting === 'all' ? "Every AI chat and the pictures in them will be permanently deleted. This can't be undone." : `“${deleting ? deleting.title : ''}” and its pictures will be permanently deleted. This can't be undone.`}
        confirm="Delete"
        onConfirm={() => { if (deleting) remove.mutate(deleting); setDeleting(null); }}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
