import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import {
  Ban, Briefcase, Camera, Check, ChevronDown, Clapperboard, Flag, GraduationCap, Heart, Image as ImageIcon, Link2, Lock, LockOpen, MapPin, MoreHorizontal, Play, Plus,
  Search, Send, Settings, ShieldCheck, Trash2, Upload, UserMinus, UserPlus, Users, VenetianMask,
} from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { FloatingNavArea, GlassScreen, NAV_H, navBottom } from '@/components/glass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BottomNav, type TabName } from '@/components/bottom-nav';
import { ConfirmSheet } from '@/components/chat/dialogs';
import { FriendButton } from '@/components/friend-button';
import { CreatorCard } from '@/components/money/creator-card';
import { ImageViewer } from '@/components/media-grid';
import { ReportSheet } from '@/components/post-card';
import { PostComposer } from '@/components/post-composer';
import { PostList } from '@/components/post-list';
import { TopBar, useTopBarSpace } from '@/components/top-bar';
import { Avatar, Button, Empty, RoleBadge, Sheet, SheetItem, Spinner, Verified } from '@/components/ui';
import { del, errorMessage, get, post, put, SITE_URL } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { FollowUser, FriendCard, Photo, Post, Profile, SelfUser } from '@/lib/types';
import { uploadAsset } from '@/lib/upload';
import { compact } from '@/lib/utils';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';

type Tab = 'posts' | 'friends' | 'photos' | 'reels' | 'anonymous';
type PhotoKind = 'avatar' | 'cover';

/** Profile page — same layout as the website's phone view (FrontDS app/profile/[username]/page.tsx). */
export default function ProfilePage() {
  const { username, join } = useLocalSearchParams<{ username: string; join?: string }>();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const navSpace = navBottom(insets.bottom) + NAV_H + 10; // room under the floating tab bar
  const { user: me, setUser } = useAuth();
  const { features } = useSettings();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { show, onScrollY } = useChrome();
  const topSpace = useTopBarSpace(); // the top bar floats over the page
  const [tab, setTab] = useState<Tab>('posts');
  const [menu, setMenu] = useState(false);
  const [photoMenu, setPhotoMenu] = useState<PhotoKind | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PhotoKind | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [unfollowOpen, setUnfollowOpen] = useState(false);
  const [report, setReport] = useState(false);
  const [edit, setEdit] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [followList, setFollowList] = useState<'followers' | 'following' | null>(null);

  // Bars come back when you open a profile and when you leave it
  useEffect(() => { show(); return () => show(); }, [show]);

  const q = useQuery({ queryKey: ['profile', username], queryFn: () => get<{ user: Profile }>(`/users/${encodeURIComponent(username)}`) });
  const u = q.data?.user;
  const isMe = !!u && (u.isMe || me?.id === u.id);
  const locked = !!u?.profileLocked;
  const restricted = !!u?.restricted && !isMe;

  const refreshProfile = () => {
    void qc.invalidateQueries({ queryKey: ['profile'] });
    void qc.invalidateQueries({ queryKey: ['profile-posts'] });
  };
  const onSelf = (r: { user: SelfUser | null }) => { if (r.user) setUser(r.user); refreshProfile(); };

  const uploadPhoto = useMutation({
    mutationFn: async (kind: PhotoKind) => {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) throw new Error('Allow photo access to change your picture');
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: kind === 'avatar' ? [1, 1] : [16, 9], quality: 0.9 });
      if (r.canceled) return null;
      const m = await uploadAsset(r.assets[0], kind);
      return put<{ user: SelfUser | null }>('/users/me', kind === 'avatar' ? { avatarMediaId: m.id } : { coverMediaId: m.id });
    },
    onSuccess: (r, kind) => {
      if (!r) return;
      onSelf(r);
      void qc.invalidateQueries({ queryKey: ['feed'] });
      toast(kind === 'avatar' ? 'Profile picture updated' : 'Cover photo updated', 'success');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const removePhoto = useMutation({
    mutationFn: (kind: PhotoKind) => put<{ user: SelfUser | null }>('/users/me', kind === 'avatar' ? { avatarMediaId: null } : { coverMediaId: null }),
    onSuccess: (r, kind) => { onSelf(r); toast(kind === 'avatar' ? 'Profile picture removed' : 'Cover photo removed', 'success'); },
    onError: (e) => toast(errorMessage(e), 'error'),
    onSettled: () => setConfirmRemove(null),
  });
  const toggleLock = useMutation({
    mutationFn: (v: boolean) => put<{ user: SelfUser | null }>('/users/me', { profileLocked: v }),
    onSuccess: (r) => { onSelf(r); toast(r.user?.profileLocked ? 'Your profile is locked' : 'Your profile is unlocked', 'success'); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const message = useMutation({
    mutationFn: () => post<{ conversation: { id: string } }>('/conversations', { userIds: [u!.id] }),
    onSuccess: (r) => router.push(`/messages/${r.conversation.id}`),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const toggleBlock = useMutation({
    mutationFn: () => (u!.blockedByMe ? del(`/blocks/${u!.id}`) : post(`/blocks/${u!.id}`)),
    onSuccess: () => {
      toast(u!.blockedByMe ? `Unblocked @${u!.username}` : `Blocked @${u!.username}`, 'success');
      refreshProfile();
      void qc.invalidateQueries({ queryKey: ['dm'] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const follow = useMutation({
    mutationFn: (on: boolean) => (on ? post(`/users/${u!.username}/follow`) : del(`/users/${u!.username}/follow`)),
    onSuccess: (_r, on) => {
      const first = u!.displayName.split(' ')[0];
      toast(on ? `You're following ${first}` : u!.friends.status === 'friends' ? `Unfollowed ${first}. You're still friends.` : `Unfollowed ${first}`, 'success');
      void qc.invalidateQueries({ queryKey: ['profile'] });
      void qc.invalidateQueries({ queryKey: ['follows'] });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const addStory = useMutation({
    mutationFn: async () => {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.9, videoMaxDuration: 60 });
      if (r.canceled) return false;
      const m = await uploadAsset(r.assets[0], 'story');
      await post('/stories', { mediaId: m.id, audience: 'friends' });
      return true;
    },
    onSuccess: (ok) => { if (ok) { toast('Story shared', 'success'); void qc.invalidateQueries({ queryKey: ['stories'] }); } },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const goTab = (name: TabName) => router.navigate((name === 'index' ? '/' : `/${name}`) as Href);
  const copyLink = () => { void Clipboard.setStringAsync(`${SITE_URL}/profile/${u?.username ?? username}`); toast('Profile link copied', 'success'); };
  const photoAction = (kind: PhotoKind) => ((kind === 'avatar' ? u?.avatarUrl : u?.coverUrl) ? setPhotoMenu(kind) : uploadPhoto.mutate(kind));

  const shell = (body: ReactNode) => (
    <FloatingNavArea>
      <View style={{ flex: 1, backgroundColor: c.background }}>
        {/* The page scrolls under the floating top bar and the floating glass tab bar (blurred behind it) */}
        <GlassScreen register={false} overlay={(target) => <BottomNav onTab={goTab} blurTarget={target} />}>{body}</GlassScreen>
        <TopBar collapsible />
      </View>
    </FloatingNavArea>
  );
  if (q.isLoading) return shell(<Spinner size="large" style={{ marginTop: topSpace + 60 }} />);
  if (!u) return shell(<View style={{ paddingTop: topSpace }}><Empty title="User not found">{q.error ? errorMessage(q.error) : "This account doesn't exist or has been suspended."}</Empty></View>);

  const tabs: Tab[] = ['posts', 'friends', 'photos', 'reels', ...(isMe ? (['anonymous'] as const) : [])];

  const card = (
    <View style={{ paddingHorizontal: 10, paddingTop: topSpace + 12, paddingBottom: 16 }}>
      <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, overflow: 'hidden' }}>
        {/* Cover */}
        <View>
          <Pressable disabled={!u.coverUrl || restricted} onPress={() => u.coverUrl && setViewer(u.coverUrl)} accessibilityLabel="View cover photo">
            {u.coverUrl && !restricted ? (
              <Image source={{ uri: u.coverUrl }} style={{ height: 192, width: '100%' }} contentFit="cover" />
            ) : (
              <LinearGradient colors={[c.identity + '66', c.primary + '33', c.anon + '33']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 192 }} />
            )}
          </Pressable>
          {isMe && (
            <Pressable
              onPress={() => photoAction('cover')}
              accessibilityLabel={u.coverUrl ? 'Edit cover photo' : 'Add cover photo'}
              style={({ pressed }) => ({ position: 'absolute', right: 16, bottom: 16, height: 32, paddingHorizontal: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.muted : c.accent, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 })}
            >
              {uploadPhoto.isPending && uploadPhoto.variables === 'cover' ? <Spinner /> : <Camera size={16} color={c.foreground} />}
            </Pressable>
          )}
        </View>

        <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
          {/* Avatar, with the name and @username on its right (below the cover) */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View style={{ marginTop: -64 }}>
            <Pressable onPress={() => u.avatarUrl && setViewer(u.avatarUrl)} accessibilityLabel="View profile picture" style={{ borderRadius: 64, borderWidth: 5, borderColor: c.card, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 16, elevation: 8 }}>
              <Avatar uri={u.avatarUrl} name={u.displayName} size={118} />
            </Pressable>
            {locked ? (
              <View accessibilityLabel="Locked profile" style={{ position: 'absolute', right: 4, bottom: 8, width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: c.card, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
                <Lock size={16} color="#fff" />
              </View>
            ) : isMe ? (
              <Pressable
                onPress={() => photoAction('avatar')}
                accessibilityLabel={u.avatarUrl ? 'Profile picture options' : 'Add profile picture'}
                style={({ pressed }) => ({ position: 'absolute', right: 4, bottom: 8, width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: c.card, backgroundColor: pressed ? c.muted : c.accent, alignItems: 'center', justifyContent: 'center' })}
              >
                {uploadPhoto.isPending && uploadPhoto.variables === 'avatar' ? <Spinner /> : <Camera size={16} color={c.foreground} />}
              </Pressable>
            ) : null}
          </View>
            <View style={{ flex: 1, minWidth: 0, paddingBottom: 8 }}>
              {/* One line: long names shrink a little to fit, then end in "…"; the badge always stays right after the name */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  ellipsizeMode="tail"
                  style={{ fontSize: 22, lineHeight: 27, fontWeight: '700', color: c.foreground, flexShrink: 1 }}
                >
                  {u.displayName}
                </Text>
                {u.isVerified && <View style={{ flexShrink: 0 }}><Verified /></View>}
                {!!u.role && u.role !== 'user' && <View style={{ flexShrink: 0 }}><RoleBadge role={u.role} /></View>}
              </View>
              <Text numberOfLines={1} style={{ marginTop: 2, fontSize: 15, color: c.mutedFg }}>@{u.username}</Text>
            </View>
          </View>

          {/* Stats */}
          <View style={{ marginTop: 10 }}>
            {!restricted && (
              <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 }}>
                {u.follow?.followers != null && (
                  <Text onPress={() => setFollowList('followers')} style={{ fontSize: 14, color: c.mutedFg }}>
                    <Text style={{ fontWeight: '600', color: c.foreground }}>{compact(u.follow.followers)}</Text> follower{u.follow.followers === 1 ? '' : 's'}
                  </Text>
                )}
                {u.follow?.following != null && (
                  <Text onPress={() => setFollowList('following')} style={{ fontSize: 14, color: c.mutedFg }}>
                    <Text style={{ fontWeight: '600', color: c.foreground }}>{compact(u.follow.following)}</Text> following
                  </Text>
                )}
              </View>
            )}
            {isMe && locked && (
              <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 8, backgroundColor: c.primary + '1a', paddingHorizontal: 12, paddingVertical: 8 }}>
                <ShieldCheck size={16} color={c.primary} />
                <Text style={{ flex: 1, fontSize: 14, color: c.primary }}>You locked your profile. Only your friends can see your posts, bio and photos here.</Text>
              </View>
            )}
            {!restricted && (
              <>
                {!!u.bio && <Text style={{ marginTop: 12, fontSize: 15, color: c.foreground }}>{u.bio}</Text>}
                {!!(u.work || u.education || u.location) && (
                  <View style={{ marginTop: 8, flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 4 }}>
                    {!!u.work && <Detail icon={<Briefcase size={16} color={c.mutedFg} />} text={u.work} />}
                    {!!u.education && <Detail icon={<GraduationCap size={16} color={c.mutedFg} />} text={u.education} />}
                    {!!u.location && <Detail icon={<MapPin size={16} color={c.mutedFg} />} text={u.location} />}
                  </View>
                )}
              </>
            )}
            {!isMe && !restricted && <MutualFriendsLine p={u} onOpen={() => setTab('friends')} />}
          </View>

          {/* Actions */}
          <View style={{ marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {isMe ? (
              <>
                <WebBtn icon={<Plus size={16} color="#fff" strokeWidth={2.75} />} title="Add to story" loading={addStory.isPending} onPress={() => addStory.mutate()} />
                <WebBtn variant="secondary" icon={<Settings size={16} color={c.foreground} />} title="Edit profile" onPress={() => setEdit(true)} />
                <IconBox label="Profile options" onPress={() => setMenu(true)}><MoreHorizontal size={16} color={c.foreground} /></IconBox>
              </>
            ) : me ? (
              <>
                {!u.blockedByMe && <FriendButton userId={u.id} name={u.displayName} status={u.friends.status} onChange={() => void q.refetch()} />}
                {!u.blockedByMe && u.follow && (
                  u.follow.isFollowing ? (
                    <WebBtn variant="secondary" small icon={<Check size={16} color={c.foreground} />} title="Following" right={<ChevronDown size={16} color={c.mutedFg} />} loading={follow.isPending} onPress={() => setUnfollowOpen(true)} />
                  ) : (
                    <WebBtn variant="secondary" small icon={<UserPlus size={16} color={c.foreground} />} title="Follow" loading={follow.isPending} onPress={() => follow.mutate(true)} />
                  )
                )}
                {features.messagingEnabled && !u.blockedByMe && (
                  <WebBtn
                    small
                    variant={u.friends.status === 'none' || u.friends.status === 'outgoing' ? 'secondary' : 'primary'}
                    icon={<Send size={16} color={u.friends.status === 'none' || u.friends.status === 'outgoing' ? c.foreground : '#fff'} />}
                    label="Message"
                    loading={message.isPending}
                    onPress={() => message.mutate()}
                  />
                )}
                {u.blockedByMe && <WebBtn variant="outline" small title="Unblock" onPress={() => toggleBlock.mutate()} />}
                <IconBox label="More options" onPress={() => setMenu(true)}><MoreHorizontal size={16} color={c.foreground} /></IconBox>
              </>
            ) : null}
          </View>
          {!isMe && !u.blockedByMe && !restricted && <CreatorCard userId={u.id} username={u.username} name={u.displayName} openJoin={join === '1'} />}
        </View>

        {/* Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderTopWidth: 1, borderColor: c.border }} contentContainerStyle={{ paddingHorizontal: 4 }}>
          {tabs.map((t) => {
            const on = tab === t;
            const label = t === 'friends' && !isMe && !restricted && u.friends.mutualCount && !u.friends.canSeeList ? 'Mutual friends' : t[0].toUpperCase() + t.slice(1);
            return (
              <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 12, paddingVertical: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: on ? c.primary : c.mutedFg }}>{label}</Text>
                {on && <View style={{ position: 'absolute', left: 8, right: 8, bottom: 0, height: 3, borderRadius: 2, backgroundColor: c.primary }} />}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );

  const scrollY = (e: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) =>
    onScrollY(e.nativeEvent.contentOffset.y, e.nativeEvent.contentSize.height, e.nativeEvent.layoutMeasurement.height);
  const scrollPage = (content: ReactNode) => (
    <ScrollView onScroll={scrollY} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: navSpace }}>
      {card}
      <View style={{ paddingHorizontal: 10 }}>{content}</View>
    </ScrollView>
  );

  let body: ReactNode;
  if (tab === 'posts') {
    body = restricted ? scrollPage(<LockedCard name={u.displayName} />) : (
      <PostList
        key="posts"
        queryKey={['profile-posts', u.username]}
        path={`/users/${u.username}/posts`}
        trackSeen={!isMe}
        onScroll={onScrollY}
        topInset={topSpace}
        header={
          <View>
            {card}
            <View style={{ paddingHorizontal: 10 }}>
              {isMe && <View style={{ marginBottom: 16 }}><PostComposer /></View>}
              <View style={{ marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Lock size={14} color={c.anon} />
                <Text style={{ flex: 1, fontSize: 12, color: c.mutedFg }}>Profiles only show identity posts. Anonymous posts are never linked here.</Text>
              </View>
            </View>
          </View>
        }
        empty={<Empty title="No posts yet">{isMe ? 'Your identity posts will appear here.' : `@${u.username} hasn't posted yet.`}</Empty>}
      />
    );
  } else if (tab === 'anonymous' && isMe) {
    body = (
      <PostList
        key="anonymous"
        queryKey={['my-anonymous']}
        path="/feed/my-anonymous"
        onScroll={onScrollY}
        topInset={topSpace}
        header={
          <View>
            {card}
            <View style={{ marginHorizontal: 10, marginBottom: 16, flexDirection: 'row', gap: 12, borderRadius: 12, borderWidth: 1, borderColor: c.anon + '40', backgroundColor: c.anon + '1a', paddingHorizontal: 16, paddingVertical: 12 }}>
              <VenetianMask size={16} color={c.anon} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, fontSize: 14, color: c.foreground }}>
                <Text style={{ fontWeight: '600' }}>Only you can see this. </Text>
                <Text style={{ color: c.mutedFg }}>Everyone else sees these posts as Anonymous, and they never show on your profile for anyone else.</Text>
              </Text>
            </View>
          </View>
        }
        empty={<Empty icon={<VenetianMask size={32} color={c.mutedFg} />} title="No anonymous posts yet">Posts you share anonymously will be listed here, just for you.</Empty>}
      />
    );
  } else if (tab === 'friends') {
    body = scrollPage(restricted ? <EmptyTab icon={<Users size={32} color={c.mutedFg} />} title="No friends to show" /> : <FriendsTab p={u} />);
  } else if (tab === 'photos') {
    body = scrollPage(restricted ? <EmptyTab icon={<ImageIcon size={32} color={c.mutedFg} />} title="No photos to show" /> : <PhotosTab p={u} />);
  } else {
    body = scrollPage(restricted ? <EmptyTab icon={<Clapperboard size={32} color={c.mutedFg} />} title="No reels to show" /> : <ReelsTab p={u} />);
  }

  return (
    <>
      {shell(body)}

      {/* ⋯ menus */}
      <Sheet open={menu} onClose={() => setMenu(false)}>
        {isMe ? (
          <>
            <SheetItem icon={<Settings size={20} color={c.foreground} />} label="Edit profile" onPress={() => { setMenu(false); setEdit(true); }} />
            <SheetItem icon={<Link2 size={20} color={c.foreground} />} label="Copy profile link" onPress={() => { setMenu(false); copyLink(); }} />
            <SheetItem icon={locked ? <LockOpen size={20} color={c.foreground} /> : <Lock size={20} color={c.foreground} />} label={locked ? 'Unlock profile' : 'Lock profile'} onPress={() => { setMenu(false); setConfirmLock(true); }} />
          </>
        ) : (
          <>
            <SheetItem icon={<Link2 size={20} color={c.foreground} />} label="Copy profile link" onPress={() => { setMenu(false); copyLink(); }} />
            <SheetItem icon={<Flag size={20} color={c.foreground} />} label="Report profile" onPress={() => { setMenu(false); setTimeout(() => setReport(true), 250); }} />
            <SheetItem icon={<Ban size={20} color={c.destructive} />} label={`${u.blockedByMe ? 'Unblock' : 'Block'} @${u.username}`} danger onPress={() => { setMenu(false); if (u.blockedByMe) toggleBlock.mutate(); else setConfirmBlock(true); }} />
          </>
        )}
      </Sheet>
      <Sheet open={!!photoMenu} onClose={() => setPhotoMenu(null)}>
        <SheetItem icon={<Upload size={20} color={c.foreground} />} label="Upload new photo" onPress={() => { const k = photoMenu!; setPhotoMenu(null); uploadPhoto.mutate(k); }} />
        <SheetItem icon={<Trash2 size={20} color={c.destructive} />} label="Remove" danger onPress={() => { const k = photoMenu!; setPhotoMenu(null); setConfirmRemove(k); }} />
      </Sheet>
      <Sheet open={unfollowOpen} onClose={() => setUnfollowOpen(false)}>
        <SheetItem
          icon={<UserMinus size={20} color={c.foreground} />}
          label="Unfollow"
          hint={u.friends.status === 'friends' ? `Stay friends, but stop following ${u.displayName.split(' ')[0]}` : undefined}
          onPress={() => { setUnfollowOpen(false); follow.mutate(false); }}
        />
      </Sheet>

      <ConfirmSheet
        open={!!confirmRemove}
        title={confirmRemove === 'avatar' ? 'Remove profile picture?' : 'Remove cover photo?'}
        body={confirmRemove === 'avatar'
          ? 'Your profile will show your initials instead. Posts you already shared to the feed stay as they are.'
          : 'Your profile will show the default background instead. Posts you already shared to the feed stay as they are.'}
        confirm={removePhoto.isPending ? 'Removing…' : 'Remove'}
        onConfirm={() => confirmRemove && removePhoto.mutate(confirmRemove)}
        onClose={() => !removePhoto.isPending && setConfirmRemove(null)}
      />
      <ConfirmSheet
        open={confirmLock}
        destructive={false}
        title={locked ? 'Unlock your profile?' : 'Lock your profile?'}
        body={locked
          ? 'Everyone will be able to see your bio, cover photo, stats and the posts on your profile again.'
          : '• Only your friends can see your full profile. Everyone else sees just your name, username and profile picture.\n• Your bio, cover photo, friends list, stats and profile posts become friends-only.\n• People can still message you (unless you block them).\n• Posts you share to the feed are still shown in the feed.'}
        confirm={locked ? 'Unlock profile' : 'Lock your profile'}
        onConfirm={() => { setConfirmLock(false); toggleLock.mutate(!locked); }}
        onClose={() => setConfirmLock(false)}
      />
      <ConfirmSheet
        open={confirmBlock}
        title={`Block ${u.displayName}?`}
        body="They won't be able to see your profile or message you."
        confirm="Block"
        onConfirm={() => { setConfirmBlock(false); toggleBlock.mutate(); }}
        onClose={() => setConfirmBlock(false)}
      />

      <FollowListSheet username={u.username} kind={followList} onClose={() => setFollowList(null)} />
      <ImageViewer images={viewer ? [{ url: viewer, type: 'image' }] : []} index={viewer ? 0 : null} onClose={() => setViewer(null)} />
      {report && <ReportSheet target={{ type: 'user', id: u.username }} onClose={() => setReport(false)} />}
      {edit && <EditProfile profile={u} onClose={() => setEdit(false)} onSaved={() => void q.refetch()} />}
    </>
  );
}

/** Web Button look: h-9, rounded-md, primary / secondary / outline. `label` = icon-only with an accessibility label. */
function WebBtn({ title, label, icon, right, onPress, variant = 'primary', small, loading }: {
  title?: string; label?: string; icon?: ReactNode; right?: ReactNode; onPress: () => void; variant?: 'primary' | 'secondary' | 'outline'; small?: boolean; loading?: boolean;
}) {
  const { c } = useTheme();
  const bg = variant === 'primary' ? c.primary : variant === 'secondary' ? c.accent : 'transparent';
  const fg = variant === 'primary' ? '#fff' : c.foreground;
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityLabel={label ?? title}
      style={({ pressed }) => ({ height: small ? 32 : 36, paddingHorizontal: title ? (small ? 12 : 16) : 10, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: bg, borderWidth: variant === 'outline' ? 1 : 0, borderColor: c.border, opacity: pressed ? 0.85 : 1 })}
    >
      {loading ? <Spinner /> : icon}
      {!!title && <Text style={{ color: fg, fontSize: 14, fontWeight: '500' }}>{title}</Text>}
      {right}
    </Pressable>
  );
}

function IconBox({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={({ pressed }) => ({ borderRadius: 8, borderWidth: 1, borderColor: c.border, padding: 9, backgroundColor: pressed ? c.accent : 'transparent' })}>
      {children}
    </Pressable>
  );
}

function Detail({ icon, text }: { icon: ReactNode; text: string }) {
  const { c } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{icon}<Text style={{ fontSize: 14, color: c.mutedFg }}>{text}</Text></View>;
}

function LockedCard({ name }: { name: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 20 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary + '1a', alignItems: 'center', justifyContent: 'center' }}><Lock size={20} color={c.primary} /></View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', fontSize: 15, color: c.foreground }}>{name.split(' ')[0]} locked their profile</Text>
        <Text style={{ fontSize: 14, color: c.mutedFg }}>Only their friends can see their posts and photos.</Text>
      </View>
    </View>
  );
}

function EmptyTab({ icon, title }: { icon: ReactNode; title: string }) {
  const { c } = useTheme();
  return <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}><Empty icon={icon} title={title} /></View>;
}

function TabCard({ title, children }: { title: ReactNode; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, padding: 16 }}>
      {typeof title === 'string' ? <Text style={{ marginBottom: 16, fontSize: 18, fontWeight: '700', color: c.foreground }}>{title}</Text> : title}
      {children}
    </View>
  );
}

/** "3 mutual friends · including Rafi and Nadia" with an avatar stack. */
function MutualFriendsLine({ p, onOpen }: { p: Profile; onOpen: () => void }) {
  const { c } = useTheme();
  const { mutualCount: n, mutualPreview: pv } = p.friends;
  if (!n) return null;
  const names = pv.slice(0, 2).map((x) => x.displayName.split(' ')[0]);
  const text = n === 1 ? names[0] : `including ${names.join(' and ')}`;
  return (
    <Pressable onPress={onOpen} style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flexDirection: 'row' }}>
        {pv.slice(0, 5).map((m, i) => (
          <View key={m.id} style={{ marginLeft: i ? -8 : 0, borderRadius: 16, borderWidth: 2, borderColor: c.card }}><Avatar uri={m.avatarUrl} name={m.displayName} size={28} /></View>
        ))}
      </View>
      <Text style={{ flex: 1, fontSize: 14, color: c.mutedFg }}><Text style={{ fontWeight: '600', color: c.foreground }}>{n} mutual friend{n > 1 ? 's' : ''}</Text> · {text}</Text>
    </Pressable>
  );
}

function FriendsTab({ p }: { p: Profile }) {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['friends', 'of', p.username.toLowerCase(), me?.id ?? 'anon'],
    queryFn: () => get<{ mode: 'all' | 'mutual' | 'hidden' | 'locked'; friends: FriendCard[] }>(`/users/${p.username}/friends`),
  });
  const list = (data?.friends ?? []).filter((f) => !q || `${f.displayName} ${f.username}`.toLowerCase().includes(q.toLowerCase()));
  const first = p.displayName.split(' ')[0];
  return (
    <TabCard
      title={
        <View style={{ marginBottom: 16, gap: 10 }}>
          <View>
            <Text style={{ fontSize: 18, fontWeight: '700', color: c.foreground }}>{data?.mode === 'mutual' ? 'Mutual friends' : 'Friends'}</Text>
            {data?.mode === 'mutual' && <Text style={{ fontSize: 14, color: c.mutedFg }}>{first} only shares their friends list with some people. You can see friends you have in common.</Text>}
            {data?.mode === 'all' && <Text style={{ fontSize: 14, color: c.mutedFg }}>{data.friends.length} friend{data.friends.length === 1 ? '' : 's'}</Text>}
          </View>
          {!!data?.friends.length && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, borderRadius: 18, backgroundColor: c.muted, paddingHorizontal: 12 }}>
              <Search size={16} color={c.mutedFg} />
              <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={c.mutedFg} style={{ flex: 1, height: 36, color: c.foreground, fontSize: 14 }} />
            </View>
          )}
        </View>
      }
    >
      {isLoading && <Spinner />}
      {(data?.mode === 'locked' || data?.mode === 'hidden') && <Empty icon={<Lock size={32} color={c.mutedFg} />} title={data.mode === 'hidden' ? 'Friends list is private' : 'No friends to show'} />}
      {data && data.mode !== 'hidden' && data.mode !== 'locked' && list.length === 0 && (
        <Empty icon={<Users size={32} color={c.mutedFg} />} title={q ? 'No one matches' : data.mode === 'mutual' ? 'No mutual friends' : 'No friends to show'} />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 }}>
        {list.map((f) => (
          <View key={f.id} style={{ width: '48.5%', borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, overflow: 'hidden' }}>
            <Pressable onPress={() => router.push(`/profile/${f.username}`)} style={{ aspectRatio: 1, backgroundColor: c.muted }}>
              {f.avatarUrl ? <Image source={{ uri: f.avatarUrl }} style={{ flex: 1 }} contentFit="cover" /> : (
                <LinearGradient colors={[c.identity + '40', c.anon + '33']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 36, fontWeight: '700', color: c.identity }}>{f.displayName.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()}</Text>
                </LinearGradient>
              )}
            </Pressable>
            <View style={{ padding: 12, gap: 4 }}>
              <Text numberOfLines={1} onPress={() => router.push(`/profile/${f.username}`)} style={{ fontWeight: '600', color: c.foreground }}>{f.displayName}</Text>
              <Text numberOfLines={1} style={{ minHeight: 16, fontSize: 12, color: c.mutedFg }}>{f.mutualCount ? `${f.mutualCount} mutual friend${f.mutualCount > 1 ? 's' : ''}` : ''}</Text>
              <View style={{ paddingTop: 8 }}>
                <FriendButton userId={f.id} name={f.displayName} status={f.viewerStatus ?? (me?.id === f.id ? 'self' : 'none')} />
              </View>
            </View>
          </View>
        ))}
      </View>
    </TabCard>
  );
}

function PhotosTab({ p }: { p: Profile }) {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const [open, setOpen] = useState<number | null>(null);
  const q = useInfiniteQuery({
    queryKey: ['photos', p.username.toLowerCase(), me?.id ?? 'anon'],
    queryFn: ({ pageParam }) => get<{ photos: Photo[]; hasMore: boolean; locked: boolean }>(`/users/${p.username}/photos?page=${pageParam}&limit=30`),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.hasMore ? all.length + 1 : undefined),
  });
  const photos = q.data?.pages.flatMap((pg) => pg.photos) ?? [];
  return (
    <TabCard title="Photos">
      {q.isLoading && <Spinner />}
      {!q.isLoading && photos.length === 0 && (
        <Empty icon={<ImageIcon size={32} color={c.mutedFg} />} title="No photos yet">
          {p.isMe ? 'Photos you share in identity posts will appear here.' : `Photos ${p.displayName.split(' ')[0]} shares will appear here.`}
        </Empty>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {photos.map((ph, i) => (
          <Pressable key={`${ph.postId}-${ph.url}`} onPress={() => setOpen(i)} accessibilityLabel="Open photo" style={{ width: '32.4%', aspectRatio: 1, borderRadius: 6, overflow: 'hidden', backgroundColor: c.muted }}>
            <Image source={{ uri: ph.url }} style={{ flex: 1 }} contentFit="cover" />
          </Pressable>
        ))}
      </View>
      {q.hasNextPage && (
        <Button title={q.isFetchingNextPage ? 'Loading…' : 'See more photos'} variant="secondary" size="sm" onPress={() => void q.fetchNextPage()} style={{ alignSelf: 'center', marginTop: 16 }} />
      )}
      <ImageViewer images={photos.map((ph) => ({ url: ph.url, type: 'image' as const }))} index={open} onClose={() => setOpen(null)} />
    </TabCard>
  );
}

/** Profile "Reels" tab: every video the person posted (identity posts only), as a 9:16 grid. */
function ReelsTab({ p }: { p: Profile }) {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const q = useInfiniteQuery({
    queryKey: ['reels', p.username.toLowerCase(), me?.id ?? 'anon'],
    queryFn: ({ pageParam }) => get<{ reels: Post[]; hasMore: boolean; locked: boolean }>(`/users/${p.username}/reels?page=${pageParam}&limit=24`),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.hasMore ? all.length + 1 : undefined),
  });
  const reels = q.data?.pages.flatMap((pg) => pg.reels) ?? [];
  return (
    <TabCard title="Reels">
      {q.isLoading && <Spinner />}
      {!q.isLoading && reels.length === 0 && (
        <Empty icon={<Clapperboard size={32} color={c.mutedFg} />} title="No reels yet">
          {p.isMe ? 'Videos you share in identity posts will appear here as reels.' : `Videos ${p.displayName.split(' ')[0]} shares will appear here.`}
        </Empty>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
        {reels.map((r) => <ReelThumb key={r.id} reel={r} />)}
      </View>
      {q.hasNextPage && (
        <Button title={q.isFetchingNextPage ? 'Loading…' : 'See more reels'} variant="secondary" size="sm" onPress={() => void q.fetchNextPage()} style={{ alignSelf: 'center', marginTop: 16 }} />
      )}
    </TabCard>
  );
}

function ReelThumb({ reel }: { reel: Post }) {
  const router = useRouter();
  const uri = reel.media.find((m) => m.type === 'video')?.url ?? '';
  const player = useVideoPlayer(uri, (pl) => { pl.muted = true; });
  return (
    <Pressable onPress={() => router.push(`/post/${reel.id}`)} accessibilityLabel="Open reel" style={{ width: '32.4%', aspectRatio: 9 / 16, borderRadius: 6, overflow: 'hidden', backgroundColor: '#18181b' }}>
      <View pointerEvents="none" style={{ flex: 1 }}>
        <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} surfaceType="textureView" />
      </View>
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.65)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 48 }} pointerEvents="none" />
      <View pointerEvents="none" style={{ position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Play size={12} color="#fff" fill="#fff" />
        {reel.likesCount > 0 && <><Heart size={12} color="#fff" /><Text style={{ color: '#fff', fontSize: 11, fontWeight: '600' }}>{compact(reel.likesCount)}</Text></>}
      </View>
    </Pressable>
  );
}

/** Followers / Following list for a profile. */
function FollowListSheet({ username, kind, onClose }: { username: string; kind: 'followers' | 'following' | null; onClose: () => void }) {
  const { c } = useTheme();
  const { user: me } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ['follows', username.toLowerCase(), kind, me?.id ?? 'anon'],
    queryFn: () => get<{ locked: boolean; users: FollowUser[] }>(`/users/${username}/${kind}`),
    enabled: !!kind,
  });
  const toggle = useMutation({
    mutationFn: (x: FollowUser) => (x.viewerFollows ? del(`/users/${x.username}/follow`) : post(`/users/${x.username}/follow`)),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['follows'] }); void qc.invalidateQueries({ queryKey: ['profile'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Sheet open={!!kind} onClose={onClose} title={kind === 'followers' ? 'Followers' : 'Following'}>
      <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ padding: 8 }}>
        {isLoading && <Spinner style={{ marginVertical: 24 }} />}
        {data?.locked && <Empty icon={<Lock size={32} color={c.mutedFg} />} title="This list is private" />}
        {data && !data.locked && data.users.length === 0 && <Empty icon={<Users size={32} color={c.mutedFg} />} title={kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'} />}
        {data?.users.map((x) => (
          <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 8 }}>
            <Pressable onPress={() => { onClose(); router.push(`/profile/${x.username}`); }} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar uri={x.avatarUrl} name={x.displayName} size={44} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600', color: c.foreground }}>{x.displayName}</Text>
                  {x.isVerified && <Verified />}
                </View>
                <Text numberOfLines={1} style={{ fontSize: 14, color: c.mutedFg }}>@{x.username}</Text>
              </View>
            </Pressable>
            {!!me && !x.isMe && (
              <Pressable onPress={() => toggle.mutate(x)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, borderRadius: 6, paddingHorizontal: 10, backgroundColor: x.viewerFollows ? c.accent : c.primary }}>
                {x.viewerFollows ? <Check size={14} color={c.foreground} /> : <UserPlus size={14} color="#fff" />}
                <Text style={{ fontSize: 12, fontWeight: '600', color: x.viewerFollows ? c.foreground : '#fff' }}>{x.viewerFollows ? 'Following' : 'Follow'}</Text>
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}

function EditProfile({ profile, onClose, onSaved }: { profile: Profile; onClose: () => void; onSaved: () => void }) {
  const { c } = useTheme();
  const { setUser } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ displayName: profile.displayName, bio: profile.bio ?? '', work: profile.work ?? '', education: profile.education ?? '', location: profile.location ?? '' });
  const save = useMutation({
    mutationFn: () => put<{ user: SelfUser | null }>('/users/me', f),
    onSuccess: (r) => { if (r.user) setUser(r.user); onSaved(); toast('Profile updated', 'success'); onClose(); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const fields: [keyof typeof f, string, boolean][] = [['displayName', 'Name', false], ['bio', 'Bio', true], ['work', 'Work', false], ['education', 'Education', false], ['location', 'Lives in', false]];
  return (
    <Sheet open onClose={onClose} title="Edit profile" full>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {fields.map(([k, label, multiline]) => (
          <View key={k} style={{ gap: 4 }}>
            <Text style={{ color: c.mutedFg, fontSize: 12, fontWeight: '600' }}>{label}</Text>
            <TextInput
              value={f[k]}
              onChangeText={(v) => setF((s) => ({ ...s, [k]: v }))}
              multiline={multiline}
              placeholderTextColor={c.mutedFg}
              style={{ color: c.foreground, backgroundColor: c.muted, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: multiline ? 80 : 44, textAlignVertical: multiline ? 'top' : 'center' }}
            />
          </View>
        ))}
        <Button title="Save" onPress={() => save.mutate()} loading={save.isPending} />
      </ScrollView>
    </Sheet>
  );
}
