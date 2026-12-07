import { useLocalSearchParams } from 'expo-router';
import { Bookmark, VenetianMask } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { PostList } from '@/components/post-list';
import { Segments } from '@/components/segments';
import { BackBar } from '@/components/top-bar';
import { Empty } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export default function Saved() {
  const { c } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'saved' | 'anonymous'>(params.tab === 'anonymous' ? 'anonymous' : 'saved');
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <BackBar title={tab === 'saved' ? 'Saved' : 'My anonymous posts'} />
      <PostList
        key={tab}
        queryKey={tab === 'saved' ? ['saved'] : ['profile-posts', 'my-anonymous']}
        path={tab === 'saved' ? '/feed/saved' : '/feed/my-anonymous'}
        header={<Segments value={tab} onChange={setTab} options={[{ v: 'saved', label: 'Saved' }, { v: 'anonymous', label: 'My anonymous posts' }]} />}
        empty={tab === 'saved'
          ? <Empty icon={<Bookmark size={32} color={c.mutedFg} />} title="Nothing saved yet">Tap ··· on a post and choose Save.</Empty>
          : <Empty icon={<VenetianMask size={32} color={c.mutedFg} />} title="No anonymous posts">Only you can see this list.</Empty>}
      />
    </View>
  );
}
