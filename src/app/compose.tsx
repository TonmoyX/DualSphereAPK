import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, Image as ImageIcon, Play, UserRound, VenetianMask, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { AnonCheck } from '@/components/anon-check';
import { policiesFor, SHARE_POLICIES } from '@/components/post-card';
import { BackBar } from '@/components/top-bar';
import { AnonAvatar, Avatar, Button, Center, Sheet, SheetItem, Spinner } from '@/components/ui';
import { errorMessage, get, patch, post as apiPost } from '@/lib/api';
import { patchPost, prependPost } from '@/lib/cache';
import { useTheme } from '@/lib/theme';
import type { Community, Post, SharePolicy, Visibility } from '@/lib/types';
import { overLimit, uploadAsset } from '@/lib/upload';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';

interface Item { key: string; uri: string; type: 'image' | 'video' | 'audio'; id?: string; uploading?: boolean; error?: string }

/** Create a post (identity or anonymous, optionally in a community) or edit one (?edit=<id>). */
export default function Compose() {
  const params = useLocalSearchParams<{ mode?: string; edit?: string; pick?: string; community?: string }>();
  const editId = params.edit;
  const { data: editing, isLoading } = useQuery({ queryKey: ['post', editId], queryFn: () => get<{ post: Post }>(`/posts/${editId}`), enabled: !!editId });
  const { data: comm } = useQuery({ queryKey: ['community', params.community], queryFn: () => get<{ community: Community }>(`/communities/${params.community}`), enabled: !!params.community });
  if (editId && isLoading) return <Center><Spinner size="large" /></Center>;
  if (params.community && !comm) return <Center><Spinner size="large" /></Center>;
  return <Composer editing={editing?.post} initialMode={params.mode === 'anonymous' ? 'anonymous' : 'identity'} autoPick={params.pick === '1'} community={comm?.community} />;
}

function Composer({ editing, initialMode, autoPick, community }: { editing?: Post; initialMode: Visibility; autoPick: boolean; community?: Community }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const { features, limits } = useSettings();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState(editing?.content ?? '');
  const [items, setItems] = useState<Item[]>(() => editing?.media.map((m, i) => ({ key: m.id ?? `${m.url}-${i}`, uri: m.url, type: m.type, id: m.id })) ?? []);
  const [mode, setMode] = useState<Visibility>(editing?.visibility ?? (community?.anonPolicy === 'anon_only' ? 'anonymous' : initialMode));
  const [policy, setPolicy] = useState<SharePolicy>(editing?.sharePolicy ?? 'everyone');
  const [modeOpen, setModeOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);

  const anonAllowed = features.anonymousPostingEnabled && !!user?.canPostAnonymously && community?.anonPolicy !== 'off';
  const identityAllowed = community?.anonPolicy !== 'anon_only';
  const anon = mode === 'anonymous';
  const effectivePolicy: SharePolicy = anon && policy === 'friends' ? 'everyone' : policy;

  const pick = async () => {
    const left = limits.maxMediaPerPost - items.length;
    if (left <= 0) return toast(`Up to ${limits.maxMediaPerPost} photos or videos`, 'error');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return toast('Allow photo access to add media', 'error');
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: features.videoUploadsEnabled ? ['images', 'videos'] : ['images'],
      allowsMultipleSelection: true,
      selectionLimit: left,
      quality: 0.85,
      exif: false,
    });
    if (r.canceled) return;
    for (const a of r.assets) {
      const key = `${a.uri}-${Date.now()}-${Math.random()}`;
      const type = a.type === 'video' ? 'video' : 'image';
      const maxMb = type === 'video' ? limits.maxVideoMb : limits.maxImageMb;
      if (overLimit(a, maxMb)) { toast(`${type === 'video' ? 'Videos' : 'Photos'} can be up to ${maxMb} MB`, 'error'); continue; }
      setItems((all) => [...all, { key, uri: a.uri, type, uploading: true }]);
      uploadAsset(a, 'post')
        .then((m) => setItems((all) => all.map((x) => (x.key === key ? { ...x, id: m.id, uploading: false } : x))))
        .catch((e) => {
          setItems((all) => all.filter((x) => x.key !== key));
          toast(errorMessage(e), 'error');
        });
    }
  };
  const picked = useRef(false);
  useEffect(() => {
    if (autoPick && !picked.current) { picked.current = true; void pick(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPick]);

  const uploading = items.some((i) => i.uploading);
  const canSubmit = !uploading && (text.trim().length > 0 || items.length > 0) && text.length <= limits.maxPostLength;

  const submit = useMutation({
    mutationFn: async () => {
      const mediaIds = items.map((i) => i.id).filter((x): x is string => !!x);
      if (editing) {
        const mediaChanged = JSON.stringify(mediaIds) !== JSON.stringify(editing.media.map((m) => m.id));
        return patch<{ post: Post }>(`/posts/${editing.id}`, {
          ...(text !== editing.content ? { content: text } : {}),
          ...(mediaChanged ? { mediaIds } : {}),
          ...(!editing.isShare && effectivePolicy !== (editing.sharePolicy ?? 'everyone') ? { sharePolicy: effectivePolicy } : {}),
        });
      }
      return apiPost<{ post: Post }>(anon ? '/posts/anonymous' : '/posts', {
        content: text,
        mediaIds,
        sharePolicy: effectivePolicy,
        ...(community ? { communityId: community.id } : {}),
      });
    },
    onSuccess: ({ post: p }) => {
      if (editing) {
        patchPost(qc, editing.id, (old) => ({ ...old, ...p, likedByMe: old.likedByMe, savedByMe: old.savedByMe }));
        toast('Post updated', 'success');
      } else if (community) {
        void qc.invalidateQueries({ queryKey: ['community-posts', community.slug] });
        toast(p.isPending ? 'Sent to the moderators for approval' : 'Posted!', 'success');
      } else {
        prependPost(qc, ['feed', 'all'], p);
        prependPost(qc, ['feed', p.visibility], p);
        void qc.invalidateQueries({ queryKey: ['profile-posts'] });
        toast(p.visibility === 'anonymous' ? 'Posted anonymously 🎭' : 'Posted!', 'success');
      }
      router.back();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (!user) return null;
  const policyMeta = SHARE_POLICIES.find((p) => p.v === effectivePolicy)!;

  return (
    <View style={{ flex: 1, backgroundColor: c.card }}>
      <BackBar
        title={editing ? (anon ? 'Edit anonymous post' : 'Edit post') : community ? `Post in ${community.name}` : 'Create post'}
        right={<Button size="sm" title={editing ? 'Save' : 'Post'} onPress={() => submit.mutate()} loading={submit.isPending} disabled={!canSubmit} style={anon ? { backgroundColor: c.anon } : undefined} />}
      />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            {anon ? <AnonAvatar size={44} /> : <Avatar uri={user.avatarUrl} name={user.displayName} size={44} />}
            <View style={{ gap: 4 }}>
              <Text style={{ color: anon ? c.anon : c.foreground, fontWeight: '700', fontSize: 16 }}>{anon ? 'Anonymous' : user.displayName}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {!editing && (anonAllowed || anon) && identityAllowed && (
                  <Pill onPress={() => setModeOpen(true)} icon={anon ? <VenetianMask size={13} color={c.anon} /> : <UserRound size={13} color={c.foreground} />} label={anon ? 'Anonymous' : 'As you'} />
                )}
                {!editing?.isShare && <Pill onPress={() => setPolicyOpen(true)} icon={<policyMeta.Icon size={13} color={c.foreground} />} label={`Share: ${policyMeta.label}`} />}
              </View>
            </View>
          </View>
          {anon && !editing && <Text style={{ color: c.anon, fontSize: 12 }}>Your name won&apos;t be shown. Photos are re-encoded on our servers so location data isn&apos;t kept.</Text>}
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={anon ? 'Say it anonymously…' : `What's on your mind, ${user.displayName.split(' ')[0]}?`}
            placeholderTextColor={c.mutedFg}
            multiline
            autoFocus={!autoPick}
            style={{ color: c.foreground, fontSize: items.length || text.length > 120 ? 17 : 22, minHeight: 140, textAlignVertical: 'top' }}
          />
          {anon && text.trim().length > 0 && <AnonCheck text={text} onUse={setText} />}
          {text.length > limits.maxPostLength * 0.9 && <Text style={{ color: text.length > limits.maxPostLength ? c.destructive : c.mutedFg, fontSize: 12, textAlign: 'right' }}>{text.length}/{limits.maxPostLength}</Text>}
          {items.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {items.map((it) => (
                <View key={it.key} style={{ width: '32%', aspectRatio: 1, borderRadius: 10, overflow: 'hidden', backgroundColor: c.muted }}>
                  <Image source={{ uri: it.uri }} style={{ flex: 1 }} contentFit="cover" />
                  {it.type === 'video' && <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}><Play size={26} color="#fff" fill="#fff" /></View>}
                  {it.uploading && <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
                  <Pressable onPress={() => setItems((all) => all.filter((x) => x.key !== it.key))} hitSlop={6} style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, padding: 3 }}>
                    <X size={16} color="#fff" />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
        {features.mediaUploadsEnabled && (
          <Pressable onPress={pick} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 16, borderTopWidth: 1, borderColor: c.border }}>
            <ImageIcon size={24} color="#22c55e" />
            <Text style={{ color: c.foreground, fontWeight: '600' }}>Photo/video</Text>
          </Pressable>
        )}
      </KeyboardAvoidingView>

      <Sheet open={modeOpen} onClose={() => setModeOpen(false)} title="Post as">
        <SheetItem icon={<UserRound size={20} color={c.identity} />} label="As you" hint="Your name and photo are shown" onPress={() => { setMode('identity'); setModeOpen(false); }} />
        <SheetItem icon={<VenetianMask size={20} color={c.anon} />} label="Anonymously" hint="No name attached — not even to friends" onPress={() => { setMode('anonymous'); setModeOpen(false); }} />
      </Sheet>
      <Sheet open={policyOpen} onClose={() => setPolicyOpen(false)} title="Who can share your post?">
        {policiesFor(anon).map((o) => (
          <SheetItem key={o.v} icon={<o.Icon size={20} color={c.foreground} />} label={o.label} hint={o.hint} onPress={() => { setPolicy(o.v); setPolicyOpen(false); }} />
        ))}
      </Sheet>
    </View>
  );
}

function Pill({ icon, label, onPress }: { icon: React.ReactNode; label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.muted, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
      {icon}
      <Text style={{ color: c.foreground, fontSize: 12, fontWeight: '600' }}>{label}</Text>
      <ChevronDown size={13} color={c.foreground} />
    </Pressable>
  );
}
