import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import {
  Ban, Bookmark, BookmarkCheck, Check, Eye, EyeOff, Flag, Globe2, Heart, Link2, MessageCircle, MoreHorizontal, Pencil,
  PenLine, Repeat2, Search, Send, TimerOff, Upload, Zap, Trash2, UserRoundX, Users, VenetianMask,
} from 'lucide-react-native';
import { memo, useState } from 'react';
import { Alert, FlatList, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { del, errorMessage, patch, post as apiPost, SITE_URL, get } from '@/lib/api';
import { dropPosts, patchPost, prependPost } from '@/lib/cache';
import { useTheme } from '@/lib/theme';
import type { Post, SharePolicy } from '@/lib/types';
import { formatDistanceToNowStrict } from 'date-fns';
import { compact, timeAgo } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { SendLinkSheet } from './chat/dialogs';
import { MediaGrid } from './media-grid';
import { AnonAvatar, Avatar, Button, RoleBadge, Sheet, SheetItem, Spinner, Verified } from './ui';

/** "3 days", "17 days", "5 minutes" — same as the web's TimeAgo. */
const strictAgo = (d: string) => formatDistanceToNowStrict(new Date(d));

export const SHARE_POLICIES = [
  { v: 'everyone' as const, label: 'Everyone', hint: 'Anyone can share this post', Icon: Globe2 },
  { v: 'friends' as const, label: 'Friends', hint: 'Only your friends can share it', Icon: Users },
  { v: 'none' as const, label: 'No one', hint: 'Sharing is turned off', Icon: Ban },
];
export const policiesFor = (anon: boolean) => SHARE_POLICIES.filter((p) => !anon || p.v !== 'friends');

/** variant: feed → tapping opens the post page · detail → on the post page itself */
function PostCardInner({ post, variant = 'feed' }: { post: Post; variant?: 'feed' | 'detail' }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [likesOpen, setLikesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const anon = post.visibility === 'anonymous' || !post.author;
  const views = post.viewsCount ?? 0;
  const shareCount = (post.isShare ? post.sharedPost?.sharesCount : post.sharesCount) ?? 0;
  const patchMe = (fn: (p: Post) => Post) => patchPost(qc, post.id, fn);
  const requireUser = (fn: () => void) => () => (user ? fn() : router.push('/login'));
  const open = () => variant === 'feed' && router.push(`/post/${post.id}`);
  const closeMenu = (fn: () => void) => () => { setMenu(false); setTimeout(fn, 250); };

  const like = useMutation({
    mutationFn: () => apiPost<{ liked: boolean; likesCount: number }>(`/posts/${post.id}/like`),
    onMutate: () => patchMe((p) => ({ ...p, likedByMe: !p.likedByMe, likesCount: p.likesHidden ? 0 : p.likesCount + (p.likedByMe ? -1 : 1) })),
    onSuccess: (r) => patchMe((p) => ({ ...p, likedByMe: r.liked, likesCount: r.likesCount })),
    onError: (e) => {
      patchMe((p) => ({ ...p, likedByMe: !p.likedByMe, likesCount: p.likesHidden ? 0 : p.likesCount + (p.likedByMe ? -1 : 1) }));
      toast(errorMessage(e), 'error');
    },
  });
  const save = useMutation({
    mutationFn: (on: boolean) => (on ? apiPost(`/posts/${post.id}/save`) : del(`/posts/${post.id}/save`)),
    onMutate: (on) => patchMe((p) => ({ ...p, savedByMe: on })),
    onSuccess: (_r, on) => { void qc.invalidateQueries({ queryKey: ['saved'] }); toast(on ? 'Saved' : 'Removed from saved', 'success'); },
    onError: (e, on) => { patchMe((p) => ({ ...p, savedByMe: !on })); toast(errorMessage(e), 'error'); },
  });
  const hideLikes = useMutation({
    mutationFn: (hide: boolean) => patch(`/posts/${post.id}`, { hideLikes: hide }),
    onMutate: (hide) => patchMe((p) => ({ ...p, hideLikes: hide })),
    onSuccess: (_r, hide) => toast(hide ? 'Likes hidden — only you can see who liked this' : 'Likes are visible to everyone again', 'success'),
    onError: (e, hide) => { patchMe((p) => ({ ...p, hideLikes: !hide })); toast(errorMessage(e), 'error'); },
  });
  const setPolicy = useMutation({
    mutationFn: (v: SharePolicy) => patch(`/posts/${post.id}`, { sharePolicy: v }),
    onMutate: (v) => { const prev = post.sharePolicy; patchMe((p) => ({ ...p, sharePolicy: v })); return prev; },
    onError: (e, _v, prev) => { patchMe((p) => ({ ...p, sharePolicy: prev })); toast(errorMessage(e), 'error'); },
  });
  const remove = useMutation({
    mutationFn: () => del(`/posts/${post.id}`),
    onSuccess: () => {
      dropPosts(qc, (p) => p.id === post.id);
      toast('Post deleted', 'success');
      if (variant === 'detail') router.back();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const taggedMe = !!user && !!post.tags?.some((t) => t.id === user.id);
  const untag = useMutation({
    mutationFn: () => del(`/posts/${post.id}/tags/me`),
    onSuccess: () => { patchMe((p) => ({ ...p, tags: (p.tags ?? []).filter((t) => t.id !== user?.id) })); toast('Tag removed', 'success'); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const hidePost = () => {
    dropPosts(qc, (p) => p.id === post.id);
    apiPost(`/feed/hide/${post.id}`)
      .then(() => toast({ text: 'Post hidden', kind: 'info', action: { label: 'Undo', onPress: () => void del(`/feed/hide/${post.id}`).then(() => qc.invalidateQueries({ queryKey: ['feed'] })) } }))
      .catch((e) => toast(errorMessage(e), 'error'));
  };
  const snooze = () => {
    const a = post.author;
    if (!a) return;
    dropPosts(qc, (p) => p.author?.id === a.id);
    apiPost(`/feed/snooze/${a.id}`)
      .then(() => toast({ text: `Snoozed ${a.displayName} for 30 days`, kind: 'info', action: { label: 'Undo', onPress: () => void del(`/feed/snooze/${a.id}`).then(() => qc.invalidateQueries({ queryKey: ['feed'] })) } }))
      .catch((e) => toast(errorMessage(e), 'error'));
  };
  const confirmDelete = () =>
    Alert.alert('Delete this post?', "It will disappear from all feeds. This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate() },
    ]);

  const goProfile = () => post.author && !anon && router.push(`/profile/${post.author.username}`);
  const subtitle = anon ? null
    : post.postType === 'avatar_update' ? 'updated their profile picture'
    : post.postType === 'cover_update' ? 'updated their cover photo'
    : post.isShare ? 'shared a post'
    : post.tags?.length ? `is with ${post.tags[0].displayName}${post.tags.length > 1 ? ` and ${post.tags.length - 1} other${post.tags.length > 2 ? 's' : ''}` : ''}`
    : null;

  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, variant === 'detail' && { borderRadius: 0, borderWidth: 0 }]}>
      <View style={styles.header}>
        <Pressable onPress={goProfile}>{anon ? <AnonAvatar /> : <Avatar uri={post.author!.avatarUrl} name={post.author!.displayName} />}</Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* One wrapping line like the web: name ✓ [Admin] @username · 3 days — it wraps onto a second line on phones */}
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 1 }}>
            {anon ? (
              <>
                <Text style={{ color: c.anon, fontWeight: '600', fontSize: 15 }}>Anonymous</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 6, borderWidth: 1, borderColor: c.anon + '33', paddingHorizontal: 5, paddingVertical: 1, backgroundColor: c.anon + '1a' }}>
                  <VenetianMask size={11} color={c.anon} />
                  <Text style={{ color: c.anon, fontSize: 11, fontWeight: '600' }}>Anon</Text>
                </View>
                {post.isShare && <Text style={{ color: c.mutedFg, fontSize: 14 }}>shared a post</Text>}
              </>
            ) : (
              <>
                <Text onPress={goProfile} numberOfLines={1} style={{ color: c.foreground, fontWeight: '600', fontSize: 15, flexShrink: 1 }}>{post.author!.displayName}</Text>
                {post.author!.isVerified && <Verified />}
                <RoleBadge role={post.author!.role} />
                <Text numberOfLines={1} style={{ color: c.mutedFg, fontSize: 14, flexShrink: 1 }}>{subtitle ?? `@${post.author!.username}`}</Text>
              </>
            )}
            <Text style={{ color: c.mutedFg, fontSize: 14 }}>·</Text>
            <Text onPress={open} style={{ color: c.mutedFg, fontSize: 12 }}>{strictAgo(post.createdAt)}</Text>
            {!!post.editedAt && <Text style={{ color: c.mutedFg, fontSize: 12 }}>· Edited</Text>}
            {post.isOwner && anon && <Text style={{ color: c.mutedFg, fontSize: 11 }}>(only you can see this is yours)</Text>}
          </View>
          {!!post.community && (
            <Text onPress={() => router.push(`/c/${post.community!.slug}`)} style={{ color: c.mutedFg, fontSize: 12, fontWeight: '500', marginTop: 2 }}>{post.community.name}</Text>
          )}
        </View>
        <Pressable onPress={() => setMenu(true)} hitSlop={10} style={{ padding: 4 }} accessibilityLabel="Post options">
          <MoreHorizontal size={20} color={c.mutedFg} />
        </Pressable>
      </View>

      {post.isRemoved && <Text style={{ color: c.destructive, marginHorizontal: 14, marginTop: 8, fontSize: 12 }}>Removed by moderators</Text>}
      {!!post.content && (
        <Pressable onPress={open} disabled={variant !== 'feed'}>
          <Text style={{ color: c.foreground, fontSize: 15, lineHeight: 22, marginHorizontal: 14, marginTop: 10 }} numberOfLines={variant === 'feed' ? 12 : undefined}>
            {post.content}
          </Text>
        </Pressable>
      )}
      {post.locked && (
        <View style={{ margin: 14, padding: 14, borderRadius: 12, backgroundColor: c.muted }}>
          <Text style={{ color: c.foreground, fontWeight: '600' }}>{post.access === 'paid' ? 'Paid post' : 'Members-only post'}</Text>
          <Text style={{ color: c.mutedFg, marginTop: 4, fontSize: 13 }}>Open DualSphere on the web to unlock it.</Text>
        </View>
      )}
      {post.media.length > 0 && <View style={{ marginTop: 10 }}><MediaGrid media={post.media} /></View>}
      {post.isShare && (
        post.sharedPost ? (
          <Pressable onPress={() => router.push(`/post/${post.sharedPost!.id}`)} style={{ marginHorizontal: 14, marginTop: 10, borderWidth: 1, borderColor: c.border, borderRadius: 14, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
              {post.sharedPost.author ? <Avatar uri={post.sharedPost.author.avatarUrl} name={post.sharedPost.author.displayName} size={28} /> : <AnonAvatar size={28} />}
              <Text style={{ color: post.sharedPost.author ? c.foreground : c.anon, fontWeight: '600' }}>{post.sharedPost.author?.displayName ?? 'Anonymous'}</Text>
              <Text style={{ color: c.mutedFg, fontSize: 12 }}>· {timeAgo(post.sharedPost.createdAt)}</Text>
            </View>
            {!!post.sharedPost.content && <Text numberOfLines={6} style={{ color: c.foreground, paddingHorizontal: 10, paddingBottom: 10 }}>{post.sharedPost.content}</Text>}
            {post.sharedPost.media.length > 0 && <MediaGrid media={post.sharedPost.media.slice(0, 1)} />}
          </Pressable>
        ) : (
          <Text style={{ color: c.mutedFg, margin: 14, padding: 12, borderRadius: 12, backgroundColor: c.muted }}>This content isn&apos;t available right now.</Text>
        )
      )}

      <View style={styles.actions}>
        <Pressable onPress={requireUser(() => like.mutate())} style={styles.action} hitSlop={6} accessibilityLabel="Like">
          <Heart size={21} color={post.likedByMe ? c.pink : c.mutedFg} fill={post.likedByMe ? c.pink : 'transparent'} />
        </Pressable>
        {post.likesCount > 0 && !post.likesHidden && (
          <Text onPress={() => setLikesOpen(true)} style={{ color: post.likedByMe ? c.pink : c.mutedFg, marginLeft: -6, marginRight: 6, fontSize: 14 }}>{compact(post.likesCount)}</Text>
        )}
        <Pressable onPress={() => router.push(`/post/${post.id}${variant === 'detail' ? '' : '?comments=1'}`)} style={styles.action} hitSlop={6} accessibilityLabel="Comments">
          <MessageCircle size={21} color={c.mutedFg} />
          {post.commentsCount > 0 && <Text style={{ color: c.mutedFg, fontSize: 14 }}>{compact(post.commentsCount)}</Text>}
        </Pressable>
        <Pressable onPress={requireUser(() => setShareOpen(true))} style={styles.action} hitSlop={6} accessibilityLabel="Share">
          <Send size={20} color={c.mutedFg} />
          {shareCount > 0 && <Text style={{ color: c.mutedFg, fontSize: 14 }}>{compact(shareCount)}</Text>}
        </Pressable>
        {views > 0 && (
          <View style={[styles.action, { marginLeft: 'auto' }]}>
            <Eye size={19} color={c.mutedFg} />
            <Text style={{ color: c.mutedFg, fontSize: 14 }}>{compact(views)}</Text>
          </View>
        )}
      </View>
      <LikedBy post={post} onOpen={() => setLikesOpen(true)} />

      {/* ── 3-dot menu ── */}
      <Sheet open={menu} onClose={() => setMenu(false)}>
        <SheetItem icon={<Link2 size={20} color={c.foreground} />} label="Copy link" onPress={closeMenu(() => { void Clipboard.setStringAsync(`${SITE_URL}/post/${post.id}`); toast('Link copied', 'success'); })} />
        <SheetItem
          icon={post.savedByMe ? <BookmarkCheck size={20} color={c.primary} /> : <Bookmark size={20} color={c.foreground} />}
          label={post.savedByMe ? 'Unsave post' : 'Save post'}
          onPress={closeMenu(requireUser(() => save.mutate(!post.savedByMe)))}
        />
        {post.isOwner && !post.isRemoved && (
          <SheetItem icon={<Pencil size={20} color={c.foreground} />} label={anon ? 'Edit anonymous post' : 'Edit post'} hint={anon ? 'Stays anonymous after editing' : undefined} onPress={closeMenu(() => router.push(`/compose?edit=${post.id}`))} />
        )}
        {post.isOwner && (
          <SheetItem
            icon={post.hideLikes ? <Heart size={20} color={c.foreground} /> : <EyeOff size={20} color={c.foreground} />}
            label={post.hideLikes ? 'Show likes' : 'Hide likes'}
            hint={post.hideLikes ? 'Let everyone see who liked this' : 'Only you will see who liked this'}
            onPress={closeMenu(() => hideLikes.mutate(!post.hideLikes))}
          />
        )}
        {post.isOwner && !post.isShare && (
          <SheetItem
            icon={<Repeat2 size={20} color={c.foreground} />}
            label="Who can share"
            right={<Text style={{ color: c.mutedFg, fontSize: 13 }}>{SHARE_POLICIES.find((p) => p.v === (post.sharePolicy ?? 'everyone'))?.label}</Text>}
            onPress={closeMenu(() => setPolicyOpen(true))}
          />
        )}
        {user && !post.isOwner && variant === 'feed' && (
          <SheetItem icon={<EyeOff size={20} color={c.foreground} />} label="Hide post" hint="See fewer posts like this" onPress={closeMenu(hidePost)} />
        )}
        {user && !post.isOwner && !anon && post.author && post.author.id !== user.id && variant === 'feed' && (
          <SheetItem icon={<TimerOff size={20} color={c.foreground} />} label={`Snooze ${post.author.displayName} for 30 days`} hint="Temporarily stop seeing their posts" onPress={closeMenu(snooze)} />
        )}
        {taggedMe && <SheetItem icon={<UserRoundX size={20} color={c.foreground} />} label="Remove tag" hint="Take your name off this post" onPress={closeMenu(() => untag.mutate())} />}
        {!post.isOwner && <SheetItem icon={<Flag size={20} color={c.foreground} />} label="Report" onPress={closeMenu(requireUser(() => setReportOpen(true)))} />}
        {post.isOwner && <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Delete" danger onPress={closeMenu(confirmDelete)} />}
      </Sheet>

      <Sheet open={policyOpen} onClose={() => setPolicyOpen(false)} title="Who can share">
        {policiesFor(anon).map((o) => (
          <SheetItem
            key={o.v}
            icon={<o.Icon size={20} color={c.foreground} />}
            label={o.label}
            hint={o.hint}
            right={(post.sharePolicy ?? 'everyone') === o.v ? <Check size={20} color={c.primary} /> : undefined}
            onPress={() => { setPolicyOpen(false); if (o.v !== (post.sharePolicy ?? 'everyone')) setPolicy.mutate(o.v); }}
          />
        ))}
      </Sheet>

      {likesOpen && <LikesSheet postId={post.id} count={post.likesCount} onClose={() => setLikesOpen(false)} />}
      {shareOpen && <ShareSheet post={post} onClose={() => setShareOpen(false)} />}
      {reportOpen && <ReportSheet target={{ type: 'post', id: post.id }} onClose={() => setReportOpen(false)} />}
    </View>
  );
}
export const PostCard = memo(PostCardInner);

/** "Liked by rafi and 3 others" (friends first). */
function LikedBy({ post, onOpen }: { post: Post; onOpen: () => void }) {
  const { c } = useTheme();
  if (post.likesHidden || post.likesCount <= 0) return null;
  const preview = post.likePreview;
  const first = preview ? preview.displayName : post.likedByMe ? 'you' : null;
  const others = first ? post.likesCount - 1 : post.likesCount;
  const b = { color: c.foreground, fontWeight: '700' as const };
  return (
    <Text onPress={onOpen} style={{ color: c.mutedFg, fontSize: 13, marginHorizontal: 14, marginBottom: 12, marginTop: -2 }}>
      {first ? (
        <>
          Liked by <Text style={b}>{first}</Text>
          {others > 0 && <> and <Text style={b}>{others === 1 && post.likedByMe && preview ? 'you' : `${others.toLocaleString()} ${others === 1 ? 'other' : 'others'}`}</Text></>}
        </>
      ) : (
        <><Text style={b}>{post.likesCount.toLocaleString()}</Text> {post.likesCount === 1 ? 'like' : 'likes'}</>
      )}
      {post.isOwner && post.hideLikes ? '  · Only you can see this' : ''}
    </Text>
  );
}

interface Liker { id: string; username: string; displayName: string; avatarUrl: string | null; isVerified: boolean; isFriend: boolean; isMe: boolean }

/** Instagram-style likes list. */
export function LikesSheet({ postId, count, onClose }: { postId: string; count: number; onClose: () => void }) {
  const { c } = useTheme();
  const router = useRouter();
  const [q, setQ] = useState('');
  const list = useInfiniteQuery({
    queryKey: ['post-likes', postId],
    queryFn: ({ pageParam }) => get<{ users: Liker[]; cursor: string | null }>(`/posts/${postId}/likes${pageParam ? `?cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.cursor ?? undefined,
  });
  const t = q.trim().toLowerCase();
  const people = (list.data?.pages.flatMap((p) => p.users) ?? []).filter((u) => !t || u.displayName.toLowerCase().includes(t) || u.username.toLowerCase().includes(t));
  return (
    <Sheet open onClose={onClose} title="Likes" full>
      <Text style={{ color: c.mutedFg, textAlign: 'center', fontSize: 12, marginTop: 6 }}>{count.toLocaleString()} {count === 1 ? 'person' : 'people'} liked this</Text>
      <View style={{ margin: 12, flexDirection: 'row', alignItems: 'center', backgroundColor: c.muted, borderRadius: 10, paddingHorizontal: 10 }}>
        <Search size={16} color={c.mutedFg} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 38, marginLeft: 6, color: c.foreground }} />
      </View>
      {list.isLoading && <Spinner style={{ marginTop: 30 }} />}
      {list.error && <Text style={{ color: c.mutedFg, textAlign: 'center', marginTop: 30 }}>{errorMessage(list.error)}</Text>}
      <FlatList
        data={people}
        keyExtractor={(u) => u.id}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && void list.fetchNextPage()}
        ListEmptyComponent={list.data ? <Text style={{ color: c.mutedFg, textAlign: 'center', marginTop: 30 }}>{q ? 'No one matches that name' : 'No likes yet'}</Text> : undefined}
        renderItem={({ item: u }) => (
          <Pressable onPress={() => { onClose(); router.push(`/profile/${u.username}`); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
            <View>
              <Avatar uri={u.avatarUrl} name={u.displayName} size={44} />
              <View style={{ position: 'absolute', right: -2, bottom: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: '#ec4899', borderWidth: 2, borderColor: c.card, alignItems: 'center', justifyContent: 'center' }}>
                <Heart size={9} color="#fff" fill="#fff" />
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={{ color: c.foreground, fontWeight: '600' }}>{u.isMe ? 'You' : u.displayName}</Text>
                {u.isVerified && <Verified size={13} />}
              </View>
              <Text style={{ color: c.mutedFg, fontSize: 12 }}>@{u.username}{u.isFriend && !u.isMe ? ' · Friend' : ''}</Text>
            </View>
          </Pressable>
        )}
      />
    </Sheet>
  );
}

/** Share button menu (FrontDS ShareMenu): Share now · Share to feed · Send in Messages · Copy link. */
export function ShareSheet({ post, onClose }: { post: Post; onClose: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const toast = useToast();
  const [step, setStep] = useState<'menu' | 'compose' | 'send'>('menu');
  // A share always re-shares the original, so the link and preview point at it
  const target = post.isShare ? post.sharedPost : post;
  const canShare = post.canShare !== false && !!target;
  const url = `${SITE_URL}/post/${target?.id ?? post.id}`;
  const quick = useMutation({
    mutationFn: () => apiPost<{ post: Post }>(`/posts/${post.id}/share`, { mode: 'identity' }),
    onSuccess: ({ post: p }) => {
      prependPost(qc, ['feed', 'all'], p);
      if (target) patchPost(qc, target.id, (x) => ({ ...x, sharesCount: (x.sharesCount ?? 0) + 1 }));
      toast('Shared to your feed', 'success');
      onClose();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (step === 'compose') return <ShareComposeSheet post={post} onClose={onClose} />;
  if (step === 'send') return <SendLinkSheet open url={url} onClose={onClose} />;
  return (
    <Sheet open onClose={onClose} title="Share">
      {canShare ? (
        <>
          <SheetItem icon={<Zap size={20} color={c.foreground} />} label="Share now" hint="Post to your feed as yourself" onPress={() => quick.mutate()} />
          <SheetItem icon={<PenLine size={20} color={c.foreground} />} label="Share to feed" hint="Add a caption, share as you or anonymously" onPress={() => setStep('compose')} />
        </>
      ) : (
        <Text style={{ color: c.mutedFg, fontSize: 13, paddingHorizontal: 16, paddingVertical: 10 }}>
          {target?.sharePolicy === 'friends' ? "Only the author's friends can share this post." : 'The author turned off sharing for this post.'}
        </Text>
      )}
      <View style={{ height: 1, backgroundColor: c.border, marginVertical: 4 }} />
      <SheetItem icon={<MessageCircle size={20} color={c.foreground} />} label="Send in Messages" onPress={() => setStep('send')} />
      <SheetItem icon={<Link2 size={20} color={c.foreground} />} label="Copy link" onPress={() => { void Clipboard.setStringAsync(url); toast('Link copied', 'success'); onClose(); }} />
      <SheetItem icon={<Upload size={20} color={c.foreground} />} label="More options…" onPress={() => { onClose(); void Share.share({ message: url }); }} />
    </Sheet>
  );
}

/** "Share to feed" with a caption and identity/anonymous choice. */
function ShareComposeSheet({ post, onClose }: { post: Post; onClose: () => void }) {
  const { c } = useTheme();
  const { user } = useAuth();
  const { features } = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const [content, setContent] = useState('');
  const [anon, setAnon] = useState(false);
  const anonAllowed = features.anonymousPostingEnabled && !!user?.canPostAnonymously;
  const target = post.isShare ? post.sharedPost : post;
  const share = useMutation({
    mutationFn: () => apiPost<{ post: Post }>(`/posts/${post.id}/share`, { content, mode: anon && anonAllowed ? 'anonymous' : 'identity' }),
    onSuccess: ({ post: p }) => {
      prependPost(qc, ['feed', 'all'], p);
      if (target) patchPost(qc, target.id, (x) => ({ ...x, sharesCount: (x.sharesCount ?? 0) + 1 }));
      toast(anon ? 'Shared anonymously 🎭' : 'Shared to your feed', 'success');
      onClose();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open onClose={onClose} title="Share to feed">
      <View style={{ padding: 16, gap: 12 }}>
        <TextInput
          value={content}
          onChangeText={setContent}
          placeholder="Say something about this…"
          placeholderTextColor={c.mutedFg}
          multiline
          autoFocus
          style={{ minHeight: 80, color: c.foreground, fontSize: 16, textAlignVertical: 'top', backgroundColor: c.muted, borderRadius: 12, padding: 12 }}
        />
        {!!target && (
          <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 10, gap: 4 }}>
            <Text style={{ color: target.author ? c.foreground : c.anon, fontWeight: '600', fontSize: 13 }}>{target.author?.displayName ?? 'Anonymous'}</Text>
            {!!target.content && <Text numberOfLines={3} style={{ color: c.mutedFg, fontSize: 13 }}>{target.content}</Text>}
          </View>
        )}
        {anonAllowed && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button size="sm" title="As you" variant={anon ? 'secondary' : 'primary'} onPress={() => setAnon(false)} />
            <Button size="sm" title="Anonymously" variant={anon ? 'primary' : 'secondary'} style={anon ? { backgroundColor: c.anon } : undefined} onPress={() => setAnon(true)} />
          </View>
        )}
        <Button title="Share now" onPress={() => share.mutate()} loading={share.isPending} />
      </View>
    </Sheet>
  );
}

const REASONS = [
  { v: 'spam', label: 'Spam', desc: 'Ads, scams or repetitive content' },
  { v: 'harassment', label: 'Harassment', desc: 'Bullying, threats or hate' },
  { v: 'misinformation', label: 'Misinformation', desc: 'Deliberately false or misleading' },
  { v: 'illegal', label: 'Illegal content', desc: 'Breaks the law' },
  { v: 'other', label: 'Other', desc: 'Something else' },
];

export function ReportSheet({ target, onClose }: { target: { type: 'post' | 'comment' | 'user' | 'message'; id: string }; onClose: () => void }) {
  const { c } = useTheme();
  const toast = useToast();
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const path = target.type === 'post' ? `/posts/${target.id}/report` : target.type === 'comment' ? `/comments/${target.id}/report` : target.type === 'message' ? `/messages/${target.id}/report` : `/users/${target.id}/report`;
  const m = useMutation({
    mutationFn: () => apiPost(path, { reason, details: details || undefined }),
    onSuccess: () => { toast('Thanks — our moderators will take a look', 'success'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open onClose={onClose} title="Report">
      <View style={{ padding: 16, gap: 8 }}>
        {REASONS.map((r) => (
          <Pressable key={r.v} onPress={() => setReason(r.v)} style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: reason === r.v ? c.primary : c.border, backgroundColor: reason === r.v ? c.primary + '14' : 'transparent' }}>
            <Text style={{ color: c.foreground, fontWeight: '600' }}>{r.label}</Text>
            <Text style={{ color: c.mutedFg, fontSize: 12 }}>{r.desc}</Text>
          </Pressable>
        ))}
        <TextInput value={details} onChangeText={setDetails} placeholder="Anything else? (optional)" placeholderTextColor={c.mutedFg} multiline style={{ minHeight: 60, color: c.foreground, backgroundColor: c.muted, borderRadius: 12, padding: 12, textAlignVertical: 'top' }} />
        <Button title="Send report" onPress={() => m.mutate()} loading={m.isPending} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingTop: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4 },
});
