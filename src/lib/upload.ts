import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';
import { API_URL, ApiError, freshAccessToken, post } from './api';

export type Purpose = 'post' | 'avatar' | 'cover' | 'message' | 'story' | 'community' | 'ad' | 'group';
export interface UploadedMedia { id: string; url: string; kind: 'image' | 'video' | 'audio'; mime: string }
interface Presign { mediaId: string; uploadUrl: string; method: 'PUT'; headers: Record<string, string> }

const guessMime = (a: ImagePickerAsset) => {
  if (a.mimeType) return a.mimeType;
  const ext = (a.fileName ?? a.uri).split('.').pop()?.toLowerCase();
  if (a.type === 'video') return ext === 'mov' ? 'video/quicktime' : 'video/mp4';
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
};

/** Formats the server takes as-is. Anything else from the gallery (HEIC/HEIF, BMP…) is re-saved as JPEG. */
const SERVER_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
/**
 * Longest side kept for photos (like Facebook's 2048): sharp on any phone screen, but a fraction of a 12–50 MP
 * original — uploads finish on a weak connection and everyone's feed loads faster.
 */
const MAX_SIDE = 2048;
/** Photos above this size are re-compressed even when their dimensions are fine. */
const MAX_PLAIN_BYTES = 1.5 * 1024 * 1024;

/**
 * Phone photos are often HEIC (refused by the server — the photo used to drop out of the post silently) and many
 * megabytes. Before upload they're turned into a JPEG with the longest side ≤ 2048 px; small photos in a supported
 * format go up as they are, and GIFs are never touched (they'd lose their animation).
 */
async function normalizeImage(asset: ImagePickerAsset): Promise<{ uri: string; mime: string; size?: number; name?: string }> {
  const mime = guessMime(asset);
  const big = Math.max(asset.width ?? 0, asset.height ?? 0) > MAX_SIDE;
  const heavy = (asset.fileSize ?? 0) > MAX_PLAIN_BYTES;
  if (Platform.OS === 'web' || asset.type === 'video' || mime === 'image/gif' || (SERVER_IMAGES.has(mime) && !big && !heavy)) {
    return { uri: asset.uri, mime, size: asset.fileSize ?? undefined, name: asset.fileName ?? undefined };
  }
  const ctx = ImageManipulator.manipulate(asset.uri);
  if (big) ctx.resize((asset.width ?? 0) >= (asset.height ?? 0) ? { width: MAX_SIDE } : { height: MAX_SIDE });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
  const base = (asset.fileName ?? 'photo').replace(/\.[^.]+$/, '');
  return { uri: out.uri, mime: 'image/jpeg', name: `${base}.jpg` };
}

/** Over the size limit even after upload prep? Photos that get re-saved as JPEG are judged after conversion. */
export function overLimit(asset: ImagePickerAsset, maxMb: number) {
  if (!asset.fileSize || asset.fileSize <= maxMb * 1024 * 1024) return false;
  if (asset.type === 'video' || Platform.OS === 'web') return true;
  const mime = guessMime(asset);
  return mime === 'image/gif'; // every other photo is shrunk before upload
}

/** presign → PUT the bytes straight to storage → confirm (same flow as the web app). */
export async function uploadAsset(asset: ImagePickerAsset, purpose: Purpose = 'post'): Promise<UploadedMedia> {
  const f = await normalizeImage(asset);
  return uploadUri(f.uri, f.mime, purpose, f.name, f.size);
}

/** Upload any local file (e.g. a voice recording) by URI. */
export async function uploadUri(uri: string, contentType: string, purpose: Purpose, filename?: string, knownSize?: number): Promise<UploadedMedia> {
  // Web preview: URIs are blob:/data: URLs → send the Blob
  const body: Blob | File = Platform.OS === 'web' ? await (await fetch(uri)).blob() : new File(uri);
  // The real file size wins over the picker's (it can be stale or missing) — the server checks it against the bytes
  const size = (body instanceof Blob ? body.size : (body as File).size) || knownSize || 0;
  const name = filename ?? `upload.${contentType.split('/')[1] ?? 'bin'}`;
  const p = await post<Presign>('/media/presign', { filename: name, contentType, size, purpose });
  const res = Platform.OS === 'web'
    ? await fetch(p.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType, ...p.headers }, body: body as Blob })
    : await expoFetch(p.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType, ...p.headers }, body: body as File });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    let msg = `Upload failed (${res.status})`;
    try { msg = JSON.parse(t)?.error?.message ?? msg; } catch {}
    throw new Error(msg);
  }
  const { media } = await post<{ media: UploadedMedia }>(`/media/${p.mediaId}/complete`);
  return media;
}

/**
 * Verification ID photo (passport / national ID): POSTed as the raw body to our API — never to the public media
 * bucket. The server stores it encrypted; only the review team can open it. Returns the document id.
 */
export async function uploadVerificationDoc(asset: ImagePickerAsset): Promise<string> {
  const contentType = guessMime(asset);
  const token = await freshAccessToken();
  const headers = { 'Content-Type': contentType, 'X-Client': 'mobile', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const url = `${API_URL}/api/v1/account/verification/documents`;
  let res;
  try {
    res = Platform.OS === 'web'
      ? await fetch(url, { method: 'POST', headers, body: await (await fetch(asset.uri)).blob() })
      : await expoFetch(url, { method: 'POST', headers, body: new File(asset.uri) });
  } catch {
    throw new ApiError(0, 'NETWORK', "Can't reach DualSphere — check your connection");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'HTTP_ERROR', data?.error?.message ?? `Upload failed (${res.status})`);
  return data.id as string;
}
