import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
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

/** presign → PUT the bytes straight to storage → confirm (same flow as the web app). */
export async function uploadAsset(asset: ImagePickerAsset, purpose: Purpose = 'post'): Promise<UploadedMedia> {
  const contentType = guessMime(asset);
  return uploadUri(asset.uri, contentType, purpose, asset.fileName ?? undefined, asset.fileSize ?? undefined);
}

/** Upload any local file (e.g. a voice recording) by URI. */
export async function uploadUri(uri: string, contentType: string, purpose: Purpose, filename?: string, knownSize?: number): Promise<UploadedMedia> {
  // Web preview: URIs are blob:/data: URLs → send the Blob
  const body: Blob | File = Platform.OS === 'web' ? await (await fetch(uri)).blob() : new File(uri);
  const size = knownSize ?? (body instanceof Blob ? body.size : (body as File).size) ?? 0;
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
