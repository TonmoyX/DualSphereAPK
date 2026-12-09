import * as ImagePicker from 'expo-image-picker';
import type { useToast } from '@/providers/toast';

/** Pick up to `room` photos / videos from the gallery for an ad (null = picker cancelled). */
export async function pickAdMedia(room: number, toast: ReturnType<typeof useToast>) {
  if (room <= 0) return [];
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) { toast('Allow photo access to add photos or videos', 'error'); return []; }
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.85, exif: false });
  if (r.canceled) return null;
  return r.assets.slice(0, room);
}
