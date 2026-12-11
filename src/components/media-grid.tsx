import { Image } from 'expo-image';
import { X } from 'lucide-react-native';
import { useState } from 'react';
import { Dimensions, FlatList, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Media } from '@/lib/types';
import { FeedVideo, mediaBox } from './video';

/** Photo sizes seen so far: scrolling back to a post keeps its box shape straight away (no jump, no re-measure). */
const imageSizes = new Map<string, { width: number; height: number }>();
/** Width of a feed card's media, once measured — later cards start at the right size (no second layout pass). */
let cardWidth = 0;
/** Very wide photos (> ~5:1) still get a readable strip; the rest of the box is letterboxed, nothing is cut off. */
const MIN_WIDE_HEIGHT = 84;

function SingleImage({ uri, width, known, onPress }: { uri: string; width: number; known?: { width: number; height: number }; onPress: () => void }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(() => imageSizes.get(uri) ?? known ?? null);
  const box = mediaBox(width, size ?? { width: 1, height: 1 });
  // Wide photos (panoramas, banners, screenshots of wide pages) are shown whole: the box follows the photo's own
  // shape instead of a 2:1 crop that cut most of it away. Only tall photos keep the cropped 4:5 box.
  const ratio = size && size.width > 0 && size.height > 0 ? size.height / size.width : 1;
  const wide = ratio < 0.5;
  const height = wide ? Math.max(MIN_WIDE_HEIGHT, Math.round(width * ratio)) : box.height;
  return (
    <Pressable onPress={onPress} style={{ width, height, backgroundColor: '#111' }}>
      <Image
        source={{ uri }}
        style={{ flex: 1 }}
        contentFit={wide || !box.clamped ? 'contain' : 'cover'}
        cachePolicy="memory-disk"
        recyclingKey={uri}
        transition={size ? 0 : 150}
        onLoad={(e) => {
          const next = { width: e.source.width, height: e.source.height };
          imageSizes.set(uri, next);
          if (!size || size.width !== next.width || size.height !== next.height) setSize(next);
        }}
      />
    </Pressable>
  );
}

/** Size sent with newer uploads — the box has the right shape before the file loads. */
const sizeOf = (m: Media) => (m.w && m.h ? { width: m.w, height: m.h } : undefined);

/** Post media, edge to edge like the web feed: 1 = full, 2+ = grid, "+N" on the 4th. Tap an image for full screen. */
export function MediaGrid({ media }: { media: Media[] }) {
  const [viewer, setViewer] = useState<number | null>(null);
  // Real width of the card (feed cards are inset from the screen edges); screen width until measured
  const [measured, setMeasured] = useState(cardWidth);
  if (!media.length) return null;
  const n = media.length;
  const W = measured || Dimensions.get('window').width;
  const shown = media.slice(0, 4);
  const images = media.filter((m) => m.type === 'image');

  const tile = (m: Media, i: number, w: number, h: number) => (
    <View key={m.url + i} style={{ width: w, height: h, backgroundColor: '#111' }}>
      {m.type === 'video' ? (
        <FeedVideo uri={m.url} sd={m.sd} poster={m.poster} style={{ width: w, height: h }} feedAutoplay={media.find((x) => x.type === 'video') === m} />
      ) : (
        <Pressable onPress={() => setViewer(Math.max(0, images.indexOf(m)))} style={{ flex: 1 }}>
          <Image source={{ uri: m.md ?? m.url }} style={{ flex: 1 }} contentFit={n === 1 ? 'contain' : 'cover'} cachePolicy="memory-disk" recyclingKey={m.url} transition={150} />
        </Pressable>
      )}
      {i === 3 && n > 4 && (
        <Pressable onPress={() => setViewer(3)} style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>+{n - 4}</Text>
        </Pressable>
      )}
    </View>
  );

  let body;
  // One item: the box follows the photo/video's own shape (no black bars above/below)
  if (n === 1) body = media[0].type === 'video'
    ? <FeedVideo uri={media[0].url} sd={media[0].sd} poster={media[0].poster} known={sizeOf(media[0])} autoWidth={W} feedAutoplay />
    : <SingleImage uri={media[0].md ?? media[0].url} known={sizeOf(media[0])} width={W} onPress={() => setViewer(0)} />;
  else if (n === 2) body = <View style={{ flexDirection: 'row', gap: 2 }}>{shown.map((m, i) => tile(m, i, (W - 2) / 2, (W - 2) / 2))}</View>;
  else if (n === 3)
    body = (
      <View style={{ flexDirection: 'row', gap: 2 }}>
        {tile(shown[0], 0, (W - 2) / 2, W)}
        <View style={{ gap: 2 }}>{shown.slice(1).map((m, i) => tile(m, i + 1, (W - 2) / 2, (W - 2) / 2))}</View>
      </View>
    );
  else
    body = (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
        {shown.map((m, i) => tile(m, i, (W - 2) / 2, (W - 2) / 2))}
      </View>
    );

  return (
    <>
      <View onLayout={(e) => { const w = Math.round(e.nativeEvent.layout.width); if (w && w !== measured) { cardWidth = w; setMeasured(w); } }}>{body}</View>
      <ImageViewer images={images} index={viewer} onClose={() => setViewer(null)} />
    </>
  );
}

export function ImageViewer({ images, index, onClose }: { images: Media[]; index: number | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = Dimensions.get('window');
  return (
    <Modal visible={index !== null} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <FlatList
          data={images}
          horizontal
          pagingEnabled
          initialScrollIndex={index ?? 0}
          getItemLayout={(_d, i) => ({ length: W, offset: W * i, index: i })}
          keyExtractor={(m, i) => m.url + i}
          renderItem={({ item }) => <Image source={{ uri: item.url }} placeholder={item.md ? { uri: item.md } : undefined} placeholderContentFit="contain" style={{ width: W, height: H }} contentFit="contain" />}
        />
        <Pressable onPress={onClose} hitSlop={12} style={{ position: 'absolute', top: insets.top + 8, right: 16, padding: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)' }}>
          <X size={24} color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}
