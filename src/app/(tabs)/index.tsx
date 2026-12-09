import { useRouter } from 'expo-router';
import { MailWarning, UsersRound } from 'lucide-react-native';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { FeedModePicker } from '@/components/feed-mode-switch';
import { GlassScreen } from '@/components/glass';
import { PostComposer } from '@/components/post-composer';
import { type FeedRow, PostList } from '@/components/post-list';
import { StoriesBar } from '@/components/stories';
import { TopBar, useTopBarSpace } from '@/components/top-bar';
import { Card, Empty } from '@/components/ui';
import { errorMessage, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { onHomeTop } from '@/lib/home-events';
import type { FeedMode, FeedPage } from '@/lib/types';
import { useAuth } from '@/providers/auth';
import { useChrome } from '@/providers/chrome';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';

export default function Home() {
  const { c } = useTheme();
  const [mode, setMode] = useState<FeedMode>('all');
  const router = useRouter();
  const chrome = useChrome();
  const { show } = chrome;
  const qc = useQueryClient();
  const listRef = useRef<FlatList<FeedRow>>(null);
  const pick = (m: FeedMode) => { setMode(m); show(); };
  const topSpace = useTopBarSpace();

  // Logo / Home tapped again → scroll to the top and reload the newest posts (Facebook-style)
  useEffect(() => onHomeTop(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    show();
    const key = ['feed', mode];
    // keep only the first page so the refresh brings in the newest posts quickly
    qc.setQueryData<InfiniteData<FeedPage>>(key, (d) => (d ? { pages: d.pages.slice(0, 1), pageParams: d.pageParams.slice(0, 1) } : d));
    void qc.refetchQueries({ queryKey: key, exact: true });
    void qc.invalidateQueries({ queryKey: ['stories'] });
  }), [mode, qc, show]);

  const header = (
    <View style={{ gap: 10, paddingTop: topSpace + SWITCH_SPACE, paddingBottom: 10 }}>
      <VerifyBanner />
      {mode === 'communities' ? (
        <Card style={{ marginHorizontal: 10, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={{ flex: 1, color: c.mutedFg, fontSize: 13 }}>Posts from the communities you&apos;ve joined. To post, open a community.</Text>
          <Pressable onPress={() => router.push('/communities')} style={{ backgroundColor: c.primary, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Communities</Text>
          </Pressable>
        </Card>
      ) : (
        <>
          <View style={{ marginHorizontal: 10 }}><PostComposer defaultMode={mode === 'anonymous' ? 'anonymous' : 'identity'} /></View>
          <StoriesBar />
        </>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <GlassScreen>
      <PostList
        key={mode}
        queryKey={['feed', mode]}
        path={`/feed?mode=${mode}`}
        header={header}
        trackSeen
        live
        sponsored={mode !== 'communities'}
        onScroll={chrome.onScrollY}
        listRef={listRef}
        topInset={topSpace + SWITCH_SPACE}
        empty={mode === 'communities' ? (
          <Empty icon={<UsersRound size={32} color={c.mutedFg} />} title="Nothing from your communities yet">
            <Text onPress={() => router.push('/communities')} style={{ color: c.primary }}>Find communities to join</Text>
          </Empty>
        ) : undefined}
      />
      </GlassScreen>
      {/* the feed filter sits in the top bar, right of Messages */}
      <TopBar collapsible right={<FeedModePicker mode={mode} onChange={pick} />} />
    </View>
  );
}

const SWITCH_SPACE = 8; // a little air between the top bar and the first item

function VerifyBanner() {
  const { c } = useTheme();
  const { user, refetch } = useAuth();
  const { features } = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Only while the admin requires verified emails (older API: isVerified was the email flag)
  if (!features.requireEmailVerification || !user || (user.emailVerified ?? user.isVerified)) return null;
  const resend = () => {
    setBusy(true);
    post<{ sent: boolean; alreadyVerified: boolean; to?: string }>('/auth/resend-verification')
      .then((r) => {
        if (r.alreadyVerified) { toast('Your email is already verified', 'success'); void refetch(); return; }
        toast(`Verification email sent to ${r.to ?? 'your inbox'} — check Spam too`, 'success');
      })
      .catch((e) => toast(errorMessage(e), 'error'))
      .finally(() => setBusy(false));
  };
  return (
    <View style={{ marginHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 14, borderWidth: 1, borderColor: c.warning + '40', backgroundColor: c.warning + '1a', paddingHorizontal: 14, paddingVertical: 10 }}>
      <MailWarning size={16} color={c.warning} />
      <Text style={{ flex: 1, color: c.warning, fontSize: 13 }}>Verify your email to start posting. Check your inbox (and Spam).</Text>
      <Text onPress={busy ? undefined : resend} style={{ color: c.warning, fontWeight: '700' }}>{busy ? 'Sending…' : 'Resend'}</Text>
      <Text onPress={() => void refetch()} style={{ color: c.warning, fontWeight: '700' }}>Done?</Text>
    </View>
  );
}
