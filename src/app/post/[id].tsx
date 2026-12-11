import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Heart, MoreHorizontal, Send, VenetianMask, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Pressable, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PostCard, ReportSheet } from '@/components/post-card';
import { BackBar } from '@/components/top-bar';
import { FeedVideo } from '@/components/video';
import { AnonAvatar, Avatar, Button, Center, Divider, Empty, Sheet, SheetItem, Spinner, Verified } from '@/components/ui';
import { del, errorMessage, get, post as apiPost } from '@/lib/api';
import { patchPost } from '@/lib/cache';
import { getSocket } from '@/lib/socket';
import { useTheme } from '@/lib/theme';
import type { Comment, Post } from '@/lib/types';
import { compact, timeAgo } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { useKeyboardVisible } from '@/hooks/use-keyboard';

type Comments = { comments: Comment[]; hasMore: boolean };

export default function PostPage() {
  const { id, comments: focus } = useLocalSearchParams<{ id: string; comments?: string }>();
  const { c } = useTheme();
  const { user } = useAuth();
  const { features, limits } = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardVisible();
  const win = useWindowDimensions();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [asAuthor, setAsAuthor] = useState(true);

  const p = useQuery({ queryKey: ['post', id], queryFn: () => get<{ post: Post }>(`/posts/${id}`) });
  const cm = useQuery({ queryKey: ['comments', id], queryFn: () => get<Comments>(`/posts/${id}/comments`), enabled: !!p.data });
  const post = p.data?.post;
  const anonAuthor = !!post?.isOwner && post.visibility === 'anonymous';
  // A video post (or reel): the video stays pinned at the top and keeps playing — carrying on from where it was in the
  // feed / reels — while you scroll the comments and type one (like the website's post view)
  const pinnedVideo = post && !post.locked && post.media.length === 1 && post.media[0].type === 'video' ? post.media[0] : null;

  // Opening a post counts as a view (never the author's own)
  useEffect(() => {
    if (post && user && !post.isOwner) void apiPost('/feed/seen', { postIds: [post.id] }).catch(() => {});
  }, [post?.id, post?.isOwner, user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (focus === '1' && post) setTimeout(() => input.current?.focus(), 400);
  }, [focus, post?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live comments
  useEffect(() => {
    const s = getSocket();
    const onNew = (x: { postId?: string; comment?: Comment }) => {
      if (x?.postId !== id || !x.comment) return;
      qc.setQueryData<Comments>(['comments', id], (d) => (d && !d.comments.some((k) => k.id === x.comment!.id) ? { ...d, comments: [...d.comments, x.comment!] } : d));
    };
    const watch = () => s.emit('post:watch', id);
    watch();
    s.on('connect', watch);
    s.on('comment:new', onNew);
    return () => { s.emit('post:unwatch', id); s.off('connect', watch); s.off('comment:new', onNew); };
  }, [id, qc]);

  // Threads: top-level comments, each followed by its replies
  const rows = useMemo(() => {
    const all = cm.data?.comments ?? [];
    const top = all.filter((k) => !k.parentId);
    return top.flatMap((t) => [t, ...all.filter((k) => k.parentId === t.id)]);
  }, [cm.data]);

  const send = useMutation({
    mutationFn: () =>
      apiPost<{ comment: Comment }>(`/posts/${id}/comments`, {
        content: text.trim(),
        parentId: replyTo ? (replyTo.parentId ?? replyTo.id) : null,
        ...(anonAuthor && asAuthor ? { asPostAuthor: true } : {}),
      }),
    onSuccess: ({ comment }) => {
      qc.setQueryData<Comments>(['comments', id], (d) =>
        d ? { ...d, comments: d.comments.some((k) => k.id === comment.id) ? d.comments.map((k) => (k.id === comment.id ? comment : k)) : [...d.comments, comment] } : d,
      );
      patchPost(qc, id, (x) => ({ ...x, commentsCount: x.commentsCount + 1 }));
      setText('');
      setReplyTo(null);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (p.isLoading) return <View style={{ flex: 1, backgroundColor: c.background }}><BackBar title="Post" /><Center><Spinner size="large" /></Center></View>;
  if (!post)
    return (
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <BackBar title="Post" />
        <Empty title="This post isn't available">{p.error ? errorMessage(p.error) : 'It may have been deleted.'}</Empty>
        <Button title="Go back" variant="secondary" onPress={() => router.back()} style={{ alignSelf: 'center' }} />
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: c.card }}>
      <BackBar title={post.author && post.visibility === 'identity' ? `${post.author.displayName.split(' ')[0]}'s post` : 'Post'} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        {pinnedVideo && (
          <FeedVideo
            key={pinnedVideo.url}
            uri={pinnedVideo.url}
            sd={pinnedVideo.sd}
            poster={pinnedVideo.poster}
            known={pinnedVideo.w && pinnedVideo.h ? { width: pinnedVideo.w, height: pinnedVideo.h } : undefined}
            autoWidth={win.width}
            maxHeight={Math.round(win.height * (kb ? 0.3 : 0.42))}
            resume
          />
        )}
        <FlatList
          data={rows}
          keyExtractor={(k) => k.id}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              <PostCard post={post} variant="detail" hideMedia={!!pinnedVideo} />
              <Divider />
              <Text style={{ color: c.foreground, fontWeight: '700', fontSize: 15, padding: 14, paddingBottom: 6 }}>Comments</Text>
            </View>
          }
          ListEmptyComponent={cm.isLoading ? <Spinner style={{ margin: 20 }} /> : <Text style={{ color: c.mutedFg, textAlign: 'center', padding: 24 }}>No comments yet. Be the first.</Text>}
          renderItem={({ item }) => <CommentRow comment={item} postId={id} onReply={() => { setReplyTo(item); input.current?.focus(); }} />}
          contentContainerStyle={{ paddingBottom: 16 }}
        />
        {features.commentsEnabled && (
          <View style={{ borderTopWidth: 1, borderColor: c.border, paddingHorizontal: 10, paddingTop: 8, paddingBottom: kb ? 8 : Math.max(insets.bottom, 8), backgroundColor: c.card }}>
            {replyTo && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6, paddingHorizontal: 4 }}>
                <Text style={{ flex: 1, color: c.mutedFg, fontSize: 12 }}>Replying to <Text style={{ fontWeight: '700' }}>{replyTo.author?.displayName ?? 'Anonymous'}</Text></Text>
                <Pressable onPress={() => setReplyTo(null)} hitSlop={8}><X size={16} color={c.mutedFg} /></Pressable>
              </View>
            )}
            {anonAuthor && (
              <Pressable onPress={() => setAsAuthor((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, paddingHorizontal: 4 }}>
                <VenetianMask size={14} color={asAuthor ? c.anon : c.mutedFg} />
                <Text style={{ color: asAuthor ? c.anon : c.mutedFg, fontSize: 12, fontWeight: '600' }}>{asAuthor ? 'Replying as Anonymous · Author (tap to reply as yourself)' : 'Replying as yourself — this reveals you (tap to stay anonymous)'}</Text>
              </Pressable>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              {user && (anonAuthor && asAuthor ? <AnonAvatar size={34} /> : <Avatar uri={user.avatarUrl} name={user.displayName} size={34} />)}
              <TextInput
                ref={input}
                value={text}
                onChangeText={setText}
                placeholder="Write a comment…"
                placeholderTextColor={c.mutedFg}
                multiline
                maxLength={limits.maxCommentLength}
                style={{ flex: 1, maxHeight: 120, minHeight: 38, backgroundColor: c.muted, borderRadius: 19, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 9, color: c.foreground, fontSize: 15 }}
              />
              <Pressable onPress={() => text.trim() && !send.isPending && send.mutate()} hitSlop={8} style={{ paddingBottom: 7 }}>
                {send.isPending ? <Spinner /> : <Send size={24} color={text.trim() ? c.primary : c.mutedFg} />}
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

function CommentRow({ comment: k, postId, onReply }: { comment: Comment; postId: string; onReply: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const setComment = (fn: (x: Comment) => Comment) =>
    qc.setQueryData<Comments>(['comments', postId], (d) => d && { ...d, comments: d.comments.map((x) => (x.id === k.id ? fn(x) : x)) });
  const like = useMutation({
    mutationFn: () => apiPost<{ liked: boolean; likesCount: number }>(`/comments/${k.id}/like`),
    onMutate: () => setComment((x) => ({ ...x, likedByMe: !x.likedByMe, likesCount: x.likesCount + (x.likedByMe ? -1 : 1) })),
    onSuccess: (r) => setComment((x) => ({ ...x, likedByMe: r.liked, likesCount: r.likesCount })),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const remove = useMutation({
    mutationFn: () => del(`/comments/${k.id}`),
    onSuccess: () => {
      setComment((x) => ({ ...x, isRemoved: true, content: '' }));
      patchPost(qc, postId, (x) => ({ ...x, commentsCount: Math.max(0, x.commentsCount - 1) }));
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const reply = !!k.parentId;
  const anon = !k.author;
  const name = k.author?.displayName ?? (k.isPostAuthor ? 'Anonymous · Author' : 'Anonymous');
  return (
    <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingVertical: 6, paddingLeft: reply ? 58 : 14 }}>
      <Pressable onPress={() => k.author && router.push(`/profile/${k.author.username}`)}>
        {anon ? <AnonAvatar size={reply ? 28 : 36} /> : <Avatar uri={k.author!.avatarUrl} name={k.author!.displayName} size={reply ? 28 : 36} />}
      </Pressable>
      <View style={{ flex: 1 }}>
        <Pressable onLongPress={() => setMenu(true)} style={{ alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: c.muted, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ color: anon ? c.anon : c.foreground, fontWeight: '700', fontSize: 13 }}>{name}</Text>
            {k.author?.isVerified && <Verified size={12} />}
          </View>
          <Text style={{ color: k.isRemoved ? c.mutedFg : c.foreground, fontSize: 15, fontStyle: k.isRemoved ? 'italic' : 'normal' }}>{k.isRemoved ? 'Comment removed' : k.content}</Text>
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 10, paddingTop: 3 }}>
          <Text style={{ color: c.mutedFg, fontSize: 12 }}>{timeAgo(k.createdAt)}</Text>
          {!k.isRemoved && <Text onPress={() => like.mutate()} style={{ color: k.likedByMe ? c.pink : c.mutedFg, fontSize: 12, fontWeight: '700' }}>Like</Text>}
          {!k.isRemoved && <Text onPress={onReply} style={{ color: c.mutedFg, fontSize: 12, fontWeight: '700' }}>Reply</Text>}
          {k.likesCount > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Heart size={12} color={c.pink} fill={c.pink} />
              <Text style={{ color: c.mutedFg, fontSize: 12 }}>{compact(k.likesCount)}</Text>
            </View>
          )}
          {!k.isRemoved && <Pressable onPress={() => setMenu(true)} hitSlop={8} style={{ marginLeft: 'auto' }}><MoreHorizontal size={16} color={c.mutedFg} /></Pressable>}
        </View>
      </View>
      <Sheet open={menu} onClose={() => setMenu(false)}>
        {k.isMine ? (
          <SheetItem label="Delete comment" danger onPress={() => { setMenu(false); Alert.alert('Delete comment?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => remove.mutate() }]); }} />
        ) : (
          <SheetItem label="Report comment" onPress={() => { setMenu(false); setTimeout(() => setReport(true), 250); }} />
        )}
      </Sheet>
      {report && <ReportSheet target={{ type: 'comment', id: k.id }} onClose={() => setReport(false)} />}
    </View>
  );
}
