import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Lock, PenSquare } from 'lucide-react-native';
import { Dimensions, Text, View } from 'react-native';
import { PostList } from '@/components/post-list';
import { BackBar } from '@/components/top-bar';
import { Button, Center, Empty, Spinner } from '@/components/ui';
import { errorMessage, get, post } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import type { Community, CommunityRule } from '@/lib/types';
import { compact } from '@/lib/utils';
import { useToast } from '@/providers/toast';

const W = Dimensions.get('window').width;

export default function CommunityPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['community', slug], queryFn: () => get<{ community: Community; rules: CommunityRule[] }>(`/communities/${slug}`) });
  const cm = q.data?.community;
  const membership = useMutation({
    mutationFn: (join: boolean) => post(`/communities/${slug}/${join ? 'join' : 'leave'}`),
    onSuccess: (_r, join) => {
      void q.refetch();
      void qc.invalidateQueries({ queryKey: ['communities'] });
      void qc.invalidateQueries({ queryKey: ['community-posts', slug] });
      toast(join ? (cm?.visibility === 'public' ? 'Joined' : 'Request sent') : 'Left the community', 'success');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  if (q.isLoading) return <View style={{ flex: 1, backgroundColor: c.background }}><BackBar /><Center><Spinner size="large" /></Center></View>;
  if (!cm) return <View style={{ flex: 1, backgroundColor: c.background }}><BackBar /><Empty title="Community not found">{q.error ? errorMessage(q.error) : undefined}</Empty></View>;
  const v = cm.viewer;

  const header = (
    <View style={{ backgroundColor: c.card, marginBottom: 10 }}>
      {cm.bannerUrl ? <Image source={{ uri: cm.bannerUrl }} style={{ width: W, height: W * 0.38 }} contentFit="cover" /> : <LinearGradient colors={[c.primary + '66', c.anon + '44']} style={{ width: W, height: W * 0.3 }} />}
      <View style={{ padding: 16, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {cm.iconUrl ? <Image source={{ uri: cm.iconUrl }} style={{ width: 56, height: 56, borderRadius: 14, marginTop: -40, borderWidth: 3, borderColor: c.card }} /> : (
            <View style={{ width: 56, height: 56, borderRadius: 14, marginTop: -40, borderWidth: 3, borderColor: c.card, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800' }}>{cm.name[0]}</Text>
            </View>
          )}
        </View>
        <Text style={{ color: c.foreground, fontSize: 22, fontWeight: '800' }}>{cm.name}</Text>
        <Text style={{ color: c.mutedFg }}>
          {cm.visibility === 'public' ? 'Public' : cm.visibility === 'private' ? 'Private' : 'Invite only'} community · {compact(cm.memberCount)} members
          {cm.anonPolicy === 'anon_only' ? ' · anonymous posts only' : cm.anonPolicy === 'allowed' ? ' · anonymous posts allowed' : ''}
        </Text>
        {!!cm.description && <Text style={{ color: c.foreground, marginTop: 4 }}>{cm.description}</Text>}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {v.isMember ? (
            <>
              {v.canPost && <Button title="Write a post" icon={<PenSquare size={16} color="#fff" />} onPress={() => router.push(`/compose?community=${cm.slug}`)} style={{ flex: 1 }} />}
              {!v.isOwner && <Button title="Leave" variant="secondary" onPress={() => membership.mutate(false)} loading={membership.isPending} />}
            </>
          ) : v.isBanned ? (
            <Text style={{ color: c.destructive }}>You can&apos;t join this community.</Text>
          ) : v.hasRequested ? (
            <Button title="Request sent" variant="secondary" disabled style={{ flex: 1 }} />
          ) : (
            <Button title={cm.visibility === 'public' ? 'Join community' : 'Request to join'} onPress={() => membership.mutate(true)} loading={membership.isPending} style={{ flex: 1 }} />
          )}
        </View>
      </View>
      {(q.data?.rules.length ?? 0) > 0 && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 4 }}>
          <Text style={{ color: c.foreground, fontWeight: '700' }}>Rules</Text>
          {q.data!.rules.map((r, i) => <Text key={r.id} style={{ color: c.mutedFg, fontSize: 13 }}>{i + 1}. {r.title}</Text>)}
        </View>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title={cm.name} />
      {v.canSeeContent ? (
        <PostList queryKey={['community-posts', cm.slug]} path={`/communities/${cm.slug}/posts`} header={header} trackSeen />
      ) : (
        <>
          {header}
          <Empty icon={<Lock size={30} color={c.mutedFg} />} title="This community is private">Join it to see its posts.</Empty>
        </>
      )}
    </View>
  );
}
