import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { Ban, Check, ChevronDown, Globe2, ImagePlus, Lock, Play, Search, UserRound, UserRoundPlus, Users, VenetianMask, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';
import { errorMessage, get, post, SITE_URL } from '@/lib/api';
import { prependPost } from '@/lib/cache';
import { useTheme } from '@/lib/theme';
import type { Community, FriendCard, Post, PostTag, SharePolicy, Visibility } from '@/lib/types';
import { overLimit, uploadAsset } from '@/lib/upload';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { AnonCheck } from './anon-check';
import { AnonAvatar, Avatar, Spinner } from './ui';

const SKY = '#0ea5e9';
const MAX_TAGS = 20;
const POLICIES: { v: SharePolicy; label: string; hint: string; Icon: typeof Globe2 }[] = [
  { v: 'everyone', label: 'Everyone', hint: 'Anyone can share this post', Icon: Globe2 },
  { v: 'friends', label: 'Friends', hint: 'Only your friends can share it', Icon: Users },
  { v: 'none', label: 'No one', hint: 'Sharing is turned off', Icon: Ban },
];
/** "Friends" would reveal a hidden author's friend list, so anonymous posts only get Everyone / No one. */
const policiesFor = (mode: Visibility) => POLICIES.filter((p) => mode === 'identity' || p.v !== 'friends');

interface Pending { key: string; uri: string; type: 'image' | 'video'; id?: string }
type Menu = { kind: 'mode' | 'policy'; x: number; y: number } | null;
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

/**
 * Facebook-style composer (FrontDS PostComposer): a one-line bar that opens a "Create post" modal.
 * The identity/anonymous choice lives inside the modal under your name; the draft survives closing it.
 */
export function PostComposer({ defaultMode = 'identity', community, onPosted }: { defaultMode?: Visibility; community?: Community; onPosted?: (p: Post) => void }) {
  const { c, isDark } = useTheme();
  const { user } = useAuth();
  const { features, limits } = useSettings();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { width, height } = useWindowDimensions();
  const textRef = useRef<ComponentRef<typeof TextInput>>(null);
  const modeRef = useRef<ComponentRef<typeof Pressable>>(null);
  const policyRef = useRef<ComponentRef<typeof Pressable>>(null);
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState('');
  const [mode, setMode] = useState<Visibility>(defaultMode);
  const [sharePolicy, setSharePolicy] = useState<SharePolicy>('everyone');
  const [files, setFiles] = useState<Pending[]>([]);
  const [access, setAccess] = useState<'public' | 'subscribers' | 'paid'>('public');
  const [price, setPrice] = useState('5');
  const [tags, setTags] = useState<PostTag[]>([]);
  const [tagging, setTagging] = useState(false);
  const [menu, setMenu] = useState<Menu>(null);

  // Creators can post members-only or paid content (identity posts outside communities only)
  const { data: creatorMe } = useQuery({
    queryKey: ['creator-me', user?.id],
    queryFn: () => get<{ creator: { isActive: boolean; currency: 'USD' } | null }>('/creators/me'),
    enabled: !!user && !community,
    staleTime: 60_000,
  });

  const anonReason = community?.anonPolicy === 'off'
    ? "This community doesn't allow anonymous posts"
    : !features.anonymousPostingEnabled
      ? 'Anonymous posting is turned off by the admins'
      : user && !user.canPostAnonymously
        ? `Unlocks ${new Date(user.anonAvailableAt).toLocaleString()} — accounts must be ${limits.anonAccountAgeHours}h old`
        : null;
  const identityReason = community?.anonPolicy === 'anon_only' ? 'This community only allows anonymous posts' : null;
  const blockedReason = identityReason && anonReason ? anonReason : null;
  const effectiveMode: Visibility = identityReason ? 'anonymous' : anonReason ? 'identity' : mode;
  const canSell = !!creatorMe?.creator?.isActive && !community && effectiveMode === 'identity';
  const effectiveAccess = canSell ? access : 'public';
  const priceMinor = Math.round(parseFloat(price) * 100);
  const showSharePicker = (!community || community.visibility === 'public') && effectiveAccess === 'public';
  const anon = effectiveMode === 'anonymous';
  const effectivePolicy: SharePolicy = anon && sharePolicy === 'friends' ? 'everyone' : sharePolicy;
  const canTag = !anon && !community;
  const effectiveTags = canTag ? tags : [];

  const reset = () => { setContent(''); setFiles([]); setAccess('public'); setTags([]); setTagging(false); setOpen(false); };
  const create = useMutation({
    mutationFn: () =>
      post<{ post: Post }>(anon ? '/posts/anonymous' : '/posts', {
        content,
        mediaIds: files.map((f) => f.id!),
        sharePolicy: effectivePolicy,
        ...(effectiveTags.length ? { tagIds: effectiveTags.map((t) => t.id) } : {}),
        ...(community ? { communityId: community.id } : {}),
        ...(effectiveAccess !== 'public' ? { access: effectiveAccess, ...(effectiveAccess === 'paid' ? { priceMinor } : {}) } : {}),
      }),
    onSuccess: ({ post: p }) => {
      if (community) {
        onPosted?.(p);
        void qc.invalidateQueries({ queryKey: ['community-posts', community.slug] });
        void qc.invalidateQueries({ queryKey: ['feed', 'communities'] });
        reset();
        toast(p.isPending ? 'Sent to the moderators for approval' : p.visibility === 'anonymous' ? 'Posted anonymously 🎭' : 'Posted!', 'success');
        return;
      }
      prependPost(qc, ['feed', 'all'], p);
      prependPost(qc, ['feed', p.visibility], p);
      if (p.visibility === 'identity') {
        void qc.invalidateQueries({ queryKey: ['profile-posts', user?.username] });
        void qc.invalidateQueries({ queryKey: ['photos'] });
      } else void qc.invalidateQueries({ queryKey: ['my-anonymous'] });
      onPosted?.(p);
      reset();
      toast(p.visibility === 'anonymous' ? 'Posted anonymously 🎭' : p.access === 'paid' ? 'Paid post published' : p.access === 'subscribers' ? 'Members-only post published' : 'Posted!', 'success');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (!user) return null;

  const pickMedia = async () => {
    const room = limits.maxMediaPerPost - files.length;
    if (room <= 0) return toast(`Max ${limits.maxMediaPerPost} attachments`, 'error');
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return toast('Allow photo access to add photos or videos', 'error');
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: features.videoUploadsEnabled ? ['images', 'videos'] : ['images'],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 0.85,
      exif: false,
    });
    if (r.canceled || !r.assets.length) return;
    setOpen(true);
    if (r.assets.length > room) toast(`Max ${limits.maxMediaPerPost} attachments`, 'error');
    for (const a of r.assets.slice(0, room)) {
      const isVideo = a.type === 'video';
      if (isVideo && !features.videoUploadsEnabled) { toast('Video uploads are disabled', 'error'); continue; }
      const maxMb = isVideo ? limits.maxVideoMb : limits.maxImageMb;
      if (overLimit(a, maxMb)) { toast(`${a.fileName ?? 'File'} exceeds ${maxMb} MB`, 'error'); continue; }
      const key = `${a.uri}-${files.length}-${a.fileSize ?? 0}-${a.assetId ?? ''}`;
      setFiles((f) => [...f, { key, uri: a.uri, type: isVideo ? 'video' : 'image' }]);
      uploadAsset(a, 'post')
        .then((m) => setFiles((f) => f.map((x) => (x.key === key ? { ...x, id: m.id } : x))))
        .catch((e) => { toast(errorMessage(e), 'error'); setFiles((f) => f.filter((x) => x.key !== key)); });
    }
  };

  const uploading = files.some((f) => !f.id);
  const over = content.length > limits.maxPostLength;
  const canSubmit = !!(content.trim() || files.length) && !uploading && !over && !create.isPending && !blockedReason
    && (effectiveAccess !== 'paid' || (Number.isFinite(priceMinor) && priceMinor >= 100));
  const first = user.displayName.split(' ')[0];
  const hasDraft = content.trim().length > 0 || files.length > 0;
  const big = !files.length && content.length < 90;
  const chipBg = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)';
  const openMenu = (kind: 'mode' | 'policy') => {
    const ref = (kind === 'mode' ? modeRef : policyRef).current as unknown as Measurable | null;
    ref?.measureInWindow((x, y, _w, h) => setMenu({ kind, x: Math.min(x, width - 296), y: y + h + 4 }));
  };
  const curPolicy = POLICIES.find((p) => p.v === effectivePolicy)!;

  return (
    <>
      {/* ── One-line bar ── */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 12 }}>
        <Pressable onPress={() => router.push(`/profile/${user.username}`)} accessibilityLabel="Your profile">
          <Avatar uri={user.avatarUrl} name={user.displayName} size={40} />
        </Pressable>
        <Pressable onPress={() => setOpen(true)} style={({ pressed }) => ({ flex: 1, minWidth: 0, height: 40, borderRadius: 20, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: pressed ? c.accent : c.muted })}>
          <Text numberOfLines={1} style={{ fontSize: 15, color: hasDraft && !blockedReason ? c.foreground : c.mutedFg }}>
            {blockedReason ?? (hasDraft ? content.trim() || `${files.length} attachment${files.length > 1 ? 's' : ''}` : community ? `Write something in ${community.name}…` : `What's on your mind, ${first}?`)}
          </Text>
        </Pressable>
        {features.mediaUploadsEnabled && (
          <Pressable onPress={() => void pickMedia()} accessibilityLabel="Add photo or video" style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.accent : 'transparent' })}>
            <ImagePlus size={24} color={c.anon} />
          </Pressable>
        )}
      </View>

      {/* ── Create post modal ── */}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} onShow={() => { setTimeout(() => textRef.current?.focus(), 50); }} statusBarTranslucent>
        <BlurView intensity={Platform.OS === 'web' ? 12 : 30} tint="dark" style={StyleSheet.absoluteFill} />
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} onPress={() => setOpen(false)} accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 }} pointerEvents="box-none">
          <View style={{ width: Math.min(540, width - 32), maxHeight: height * 0.92, backgroundColor: c.card, borderRadius: 16, borderWidth: 1, borderColor: c.border, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 24, elevation: 16 }}>
            {/* Header */}
            <View style={{ borderBottomWidth: 1, borderColor: c.border, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center' }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: c.foreground }}>Create post</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityLabel="Close" hitSlop={8} style={{ position: 'absolute', right: 12, top: 12, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', opacity: 0.8 }}>
                <X size={18} color={c.foreground} />
              </Pressable>
            </View>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16 }} keyboardShouldPersistTaps="handled">
              {/* Who's posting + audience selector */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {anon ? <AnonAvatar size={44} /> : <Avatar uri={user.avatarUrl} name={user.displayName} size={44} />}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={2} style={{ fontWeight: '600', fontSize: 15, color: anon ? c.anon : c.foreground }}>
                    {anon ? 'Anonymous' : user.displayName}
                    {effectiveTags.length > 0 && <Text style={{ fontWeight: '400', color: c.mutedFg, fontSize: 14 }}> {taggedLine(effectiveTags)}</Text>}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                    <Pressable ref={modeRef} onPress={() => openMenu('mode')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: anon ? c.anon + '26' : c.muted }}>
                      {anon ? <VenetianMask size={14} color={c.anon} /> : <UserRound size={14} color={c.foreground} />}
                      <Text style={{ fontSize: 12, fontWeight: '600', color: anon ? c.anon : c.foreground }}>{anon ? 'Anonymous' : 'Identity'}</Text>
                      <ChevronDown size={14} color={anon ? c.anon : c.foreground} />
                    </Pressable>
                    {showSharePicker && (
                      <Pressable ref={policyRef} onPress={() => openMenu('policy')} accessibilityLabel="Who can share this post" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: c.muted }}>
                        <curPolicy.Icon size={14} color={c.foreground} />
                        <Text style={{ fontSize: 12, fontWeight: '600', color: c.foreground }}>Share: {curPolicy.label}</Text>
                        <ChevronDown size={14} color={c.foreground} />
                      </Pressable>
                    )}
                  </View>
                  {!!community && <Text numberOfLines={1} style={{ marginTop: 4, fontSize: 12, color: c.mutedFg }}>Posting in <Text style={{ fontWeight: '600', color: c.foreground }}>{community.name}</Text></Text>}
                  {canSell && (
                    <View style={{ marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      {(['public', 'subscribers', 'paid'] as const).map((a) => (
                        <Pressable key={a} onPress={() => setAccess(a)} style={{ borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: access === a ? c.primary : c.muted }}>
                          <Text style={{ fontSize: 12, fontWeight: '600', color: access === a ? '#fff' : c.foreground }}>{a === 'public' ? 'Everyone' : a === 'subscribers' ? 'Members only' : 'Paid'}</Text>
                        </Pressable>
                      ))}
                      {access === 'paid' && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Text style={{ color: c.foreground, fontSize: 12 }}>$</Text>
                          <TextInput value={price} onChangeText={setPrice} keyboardType="decimal-pad" accessibilityLabel="Price" style={{ height: 26, width: 64, borderRadius: 6, borderWidth: 1, borderColor: c.border, paddingHorizontal: 6, color: c.foreground, fontSize: 12 }} />
                        </View>
                      )}
                    </View>
                  )}
                </View>
              </View>

              <TextInput
                ref={textRef}
                value={content}
                onChangeText={setContent}
                placeholder={anon ? "Say what you really think. Other users won't know it's you." : `What's on your mind, ${first}?`}
                placeholderTextColor={c.mutedFg}
                multiline
                style={{ marginTop: 12, color: c.foreground, fontSize: big ? 24 : 16, lineHeight: big ? 30 : 21, minHeight: (files.length ? 3 : 5) * (big ? 30 : 21), textAlignVertical: 'top', paddingVertical: 0 }}
              />

              {files.length > 0 && (
                <View style={{ marginBottom: 12, flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 6 }}>
                  {files.map((f) => (
                    <View key={f.key} style={{ width: files.length > 1 ? '48.8%' : '100%', aspectRatio: files.length > 1 ? 1 : undefined, height: files.length > 1 ? undefined : 260, borderRadius: 8, overflow: 'hidden', backgroundColor: c.muted }}>
                      <Image source={{ uri: f.uri }} style={{ flex: 1 }} contentFit="cover" />
                      {f.type === 'video' && <View style={styles.center}><Play size={30} color="#fff" fill="#fff" /></View>}
                      {!f.id && <View style={[styles.center, { backgroundColor: 'rgba(0,0,0,0.55)' }]}><ActivityIndicator color="#fff" /></View>}
                      <Pressable onPress={() => setFiles((all) => all.filter((x) => x.key !== f.key))} accessibilityLabel="Remove" style={{ position: 'absolute', top: 8, right: 8, width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card + 'e6', alignItems: 'center', justifyContent: 'center' }}>
                        <X size={16} color={c.foreground} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {canTag && tagging && <View style={{ marginBottom: 12 }}><TagPicker value={tags} onChange={setTags} onDone={() => setTagging(false)} /></View>}
              {anon && content.trim().length > 0 && <AnonCheck text={content} onUse={setContent} />}
              {anon && tags.length > 0 && (
                <Text style={{ marginBottom: 12, borderRadius: 8, backgroundColor: c.muted, paddingHorizontal: 12, paddingVertical: 8, fontSize: 12, color: c.mutedFg }}>Tags are removed from anonymous posts so no one can work out who wrote it.</Text>
              )}
              {anon && (
                <View style={{ marginBottom: 12, flexDirection: 'row', gap: 6, borderRadius: 8, backgroundColor: c.anon + '1a', paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Lock size={14} color={c.anon} style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, fontSize: 12, color: c.anon, lineHeight: 17 }}>
                    Won&apos;t appear on your profile, and other users and moderators can&apos;t see it&apos;s you. Administrators can during a logged investigation.{' '}
                    <Text onPress={() => void Linking.openURL(`${SITE_URL}/privacy#admin-access`)} style={{ textDecorationLine: 'underline' }}>Learn more</Text>
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.foreground }}>Add to your post</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ marginRight: 8, fontSize: 12, color: over ? c.destructive : c.mutedFg, fontVariant: ['tabular-nums'] }}>{content.length}/{limits.maxPostLength}</Text>
                  {canTag && (
                    <Pressable onPress={() => setTagging((t) => !t)} accessibilityLabel="Tag people" style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: tagging || tags.length ? SKY + '1a' : 'transparent' }}>
                      <UserRoundPlus size={24} color={SKY} />
                    </Pressable>
                  )}
                  {features.mediaUploadsEnabled && (
                    <Pressable onPress={() => void pickMedia()} disabled={files.length >= limits.maxMediaPerPost} accessibilityLabel="Add photo or video" style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', opacity: files.length >= limits.maxMediaPerPost ? 0.4 : 1 }}>
                      <ImagePlus size={24} color={c.anon} />
                    </Pressable>
                  )}
                </View>
              </View>
              <Pressable
                onPress={() => create.mutate()}
                disabled={!canSubmit}
                style={({ pressed }) => ({ height: 40, borderRadius: 8, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: anon ? c.anon : c.primary, opacity: !canSubmit ? 0.5 : pressed ? 0.85 : 1 })}
              >
                {create.isPending && <ActivityIndicator size="small" color={anon ? '#000' : '#fff'} />}
                <Text style={{ fontSize: 15, fontWeight: '600', color: anon ? '#000' : '#fff' }}>{uploading ? 'Uploading…' : anon ? 'Post anonymously' : 'Post'}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>

        {/* Dropdowns (Identity ▾ / Share: Everyone ▾) */}
        {menu && (
          <>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(null)} />
            <View style={{ position: 'absolute', left: Math.max(8, menu.x), top: menu.y, width: 288, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 4, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 14, elevation: 20 }}>
              {menu.kind === 'mode' ? (
                <>
                  <MenuItem
                    icon={<UserRound size={16} color={c.identity} />} tint={c.identity + '26'} label="Identity" check={!anon} disabled={!!identityReason}
                    hint={identityReason ?? (community ? `Posted as you in ${community.name}` : 'Posted as you · shows on your profile')}
                    onPress={() => { setMode('identity'); setMenu(null); }}
                  />
                  <MenuItem
                    icon={<VenetianMask size={16} color={c.anon} />} tint={c.anon + '26'} label="Anonymous" check={anon} disabled={!!anonReason}
                    hint={anonReason ?? 'No name, never on your profile'}
                    onPress={() => { setMode('anonymous'); setMenu(null); }}
                  />
                </>
              ) : (
                <>
                  <Text style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4, fontSize: 12, fontWeight: '600', color: c.mutedFg }}>Who can share your post?</Text>
                  {policiesFor(effectiveMode).map((p) => (
                    <MenuItem key={p.v} icon={<p.Icon size={16} color={c.foreground} />} tint={chipBg} label={p.label} hint={p.hint} check={effectivePolicy === p.v} onPress={() => { setSharePolicy(p.v); setMenu(null); }} />
                  ))}
                </>
              )}
            </View>
          </>
        )}
      </Modal>
    </>
  );
}

function MenuItem({ icon, tint, label, hint, check, disabled, onPress }: { icon: ReactNode; tint: string; label: string; hint: string; check?: boolean; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8, opacity: disabled ? 0.5 : 1, backgroundColor: pressed ? c.accent : 'transparent' })}>
      <View style={{ marginTop: 2, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: tint }}>{icon}</View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, fontWeight: '500', color: c.foreground }}>{label}</Text>
        <Text style={{ fontSize: 12, color: c.mutedFg }}>{hint}</Text>
      </View>
      {check && <Check size={16} color={c.primary} style={{ marginTop: 4 }} />}
    </Pressable>
  );
}

/** "with Rahim", "with Rahim and Karim", "with Rahim and 3 others". */
function taggedLine(tags: PostTag[]) {
  const shown = tags.length <= 2 ? tags : tags.slice(0, 1);
  const rest = tags.length - shown.length;
  return `with ${shown.map((t) => t.displayName).join(' and ')}${rest > 0 ? ` and ${rest} other${rest > 1 ? 's' : ''}` : ''}`;
}

/** Search your friends and tag them (Facebook-style "Tag people"). Only friends can be tagged. */
function TagPicker({ value, onChange, onDone }: { value: PostTag[]; onChange: (t: PostTag[]) => void; onDone: () => void }) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  const friends = useQuery({
    queryKey: ['friends', 'tag-search', debounced],
    queryFn: async () => (await get<{ friends: FriendCard[] }>(`/friends${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`)).friends,
    staleTime: 30_000,
  });
  const selected = new Set(value.map((t) => t.id));
  const toggle = (f: FriendCard) =>
    onChange(selected.has(f.id) ? value.filter((t) => t.id !== f.id) : value.length >= MAX_TAGS ? value : [...value, { id: f.id, username: f.username, displayName: f.displayName }]);
  return (
    <View style={{ borderRadius: 12, borderWidth: 1, borderColor: c.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Search size={16} color={c.mutedFg} />
        <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Search friends" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 30, color: c.foreground, fontSize: 14 }} />
        <Pressable onPress={onDone} style={{ borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ fontSize: 12, fontWeight: '600', color: c.primary }}>Done</Text></Pressable>
      </View>
      {value.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderBottomWidth: 1, borderColor: c.border, paddingHorizontal: 12, paddingVertical: 8 }}>
          {value.map((t) => (
            <Pressable key={t.id} onPress={() => onChange(value.filter((x) => x.id !== t.id))} accessibilityLabel={`Remove ${t.displayName}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, backgroundColor: c.primary + '1a', paddingLeft: 10, paddingRight: 6, paddingVertical: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '500', color: c.primary }}>{t.displayName}</Text>
              <X size={12} color={c.primary} />
            </Pressable>
          ))}
        </View>
      )}
      <ScrollView style={{ maxHeight: 224 }} contentContainerStyle={{ padding: 4 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {friends.isLoading ? <Spinner style={{ marginVertical: 20 }} /> : !friends.data?.length ? (
          <Text style={{ paddingHorizontal: 12, paddingVertical: 20, textAlign: 'center', fontSize: 14, color: c.mutedFg }}>{debounced ? 'No friends match that name' : 'You can tag your friends here — add some friends first'}</Text>
        ) : friends.data.map((f) => {
          const on = selected.has(f.id);
          return (
            <Pressable key={f.id} onPress={() => toggle(f)} disabled={!on && value.length >= MAX_TAGS} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: pressed ? c.accent : on ? c.primary + '0d' : 'transparent' })}>
              <Avatar uri={f.avatarUrl} name={f.displayName} size={32} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '500', color: c.foreground }}>{f.displayName}</Text>
                <Text numberOfLines={1} style={{ fontSize: 12, color: c.mutedFg }}>@{f.username}</Text>
              </View>
              {on && <Check size={16} color={c.primary} />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
