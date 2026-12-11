import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';
import { API_URL, ApiError, freshAccessToken, post } from './api';

export type Purpose = 'post' | 'avatar' | 'cover' | 'message' | 'story' | 'community' | 'ad' | 'group' | 'ai';
type VariantName = 'md' | 'sd' | 'poster';
export interface UploadedMedia {
  id: string; url: string; kind: 'image' | 'video' | 'audio'; mime: string;
  w?: number; h?: number; dur?: number; md?: string; sd?: string; poster?: string;
}
interface Target { uploadUrl: string; method: 'PUT'; headers: Record<string, string> }
interface Presign extends Target { mediaId: string; variants?: Partial<Record<VariantName, Target>> }

/** A file ready to upload: the (re-encoded) main file plus smaller copies made on the phone. */
interface Prepared {
  uri: string; mime: string; name?: string; size?: number;
  meta?: { w?: number; h?: number; dur?: number };
  variants: { name: VariantName; uri: string; mime: string }[];
}

const guessMime = (a: ImagePickerAsset) => {
  if (a.mimeType) return a.mimeType;
  const ext = (a.fileName ?? a.uri).split('.').pop()?.toLowerCase();
  if (a.type === 'video') return ext === 'mov' ? 'video/quicktime' : 'video/mp4';
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
};
const baseName = (a: ImagePickerAsset, fallback: string) => (a.fileName ?? fallback).replace(/\.[^.]+$/, '');
const fileUri = (p: string) => (p.startsWith('file://') || p.startsWith('content://') ? p : `file://${p}`);

// ── Photos ──
// Every photo is re-saved (never uploaded as picked): HEIC becomes something every phone/browser shows, EXIF (GPS
// location, device serials) is stripped — important for anonymous posts — and WebP is ~30% smaller than JPEG.

/** Longest side kept, per use (like Facebook's 2048 for posts); profile/group pictures never show bigger. */
const MAX_SIDE: Record<Purpose, number> = { post: 2048, message: 2048, story: 2048, ad: 2048, cover: 2048, community: 2048, avatar: 1080, group: 1080, ai: 1600 };
/** Feed-size copy: what feeds show; the full photo loads only when opened. */
const MD_SIDE = 1080;
const WITH_COPIES: Purpose[] = ['post', 'message', 'story'];

async function saveWebp(uri: string, w: number, h: number, maxSide: number, compress: number) {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(w, h) > maxSide) ctx.resize(w >= h ? { width: maxSide } : { height: maxSide });
  const img = await ctx.renderAsync();
  return img.saveAsync({ format: SaveFormat.WEBP, compress });
}

async function prepareImage(asset: ImagePickerAsset, purpose: Purpose): Promise<Prepared> {
  const mime = guessMime(asset);
  // GIFs would lose their animation; the web preview uploads what the browser picked
  if (Platform.OS === 'web' || mime === 'image/gif') return { uri: asset.uri, mime, size: asset.fileSize ?? undefined, name: asset.fileName ?? undefined, variants: [] };
  const main = await saveWebp(asset.uri, asset.width ?? 0, asset.height ?? 0, MAX_SIDE[purpose], 0.8);
  const out: Prepared = { uri: main.uri, mime: 'image/webp', name: `${baseName(asset, 'photo')}.webp`, meta: { w: main.width, h: main.height }, variants: [] };
  if (WITH_COPIES.includes(purpose) && Math.max(main.width, main.height) > MD_SIDE * 1.15) {
    try {
      const md = await saveWebp(main.uri, main.width, main.height, MD_SIDE, 0.75);
      out.variants.push({ name: 'md', uri: md.uri, mime: 'image/webp' });
    } catch { /* the full photo is enough */ }
  }
  return out;
}

// ── Videos ──
// Re-encoded on the phone (react-native-compressor, hardware H.264): a 720p main file, a 360p copy for slow
// connections, and a still frame shown while it loads. The native part ships in APK build 17 — older installs
// (updated over the air) don't have it and upload the original, as before.

type CompressorLib = typeof import('react-native-compressor');
let compressorLib: CompressorLib | null | undefined;
function compressor(): CompressorLib | null {
  if (compressorLib !== undefined) return compressorLib;
  compressorLib = null;
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const lib = require('react-native-compressor') as CompressorLib;
    if (typeof lib?.Video?.compress === 'function') compressorLib = lib;
  } catch { /* no native module in this APK */ }
  return compressorLib;
}

const HD = { long: 1280, bitrate: 1_600_000 };
const SD = { long: 640, bitrate: 450_000 };

async function prepareVideo(asset: ImagePickerAsset, purpose: Purpose, onProgress?: (p: number) => void): Promise<Prepared> {
  const original: Prepared = { uri: asset.uri, mime: guessMime(asset), size: asset.fileSize ?? undefined, name: asset.fileName ?? undefined, variants: [] };
  const lib = compressor();
  if (!lib) return original;
  try {
    const opts = { compressionMethod: 'manual' as const, preserveMetadata: false, minimumFileSizeForCompress: 0, progressDivider: 5 };
    const hdPath = fileUri(await lib.Video.compress(asset.uri, { ...opts, maxSize: HD.long, bitrate: HD.bitrate }, (p) => onProgress?.(p * 0.75)));
    const hdSize = new File(hdPath).size;
    // A small file that came out bigger stays as it was (rare: an already-light 720p clip)
    const keepOriginal = !!asset.fileSize && hdSize >= asset.fileSize;
    const mainUri = keepOriginal ? asset.uri : hdPath;
    const meta = await lib.getVideoMetaData(hdPath).catch(() => null);
    const out: Prepared = {
      uri: mainUri,
      mime: keepOriginal ? original.mime : 'video/mp4',
      name: keepOriginal ? original.name : `${baseName(asset, 'video')}.mp4`,
      meta: {
        ...(meta?.width && meta?.height && !keepOriginal ? { w: meta.width, h: meta.height } : asset.width && asset.height ? { w: asset.width, h: asset.height } : {}),
        ...(asset.duration ? { dur: Math.round(asset.duration / 100) / 10 } : {}),
      },
      variants: [],
    };
    const short = Math.min(meta?.width ?? asset.width ?? 0, meta?.height ?? asset.height ?? 0);
    if (purpose !== 'ad' && short > 400) {
      try {
        const sdPath = fileUri(await lib.Video.compress(hdPath, { ...opts, maxSize: SD.long, bitrate: SD.bitrate }, (p) => onProgress?.(0.75 + p * 0.2)));
        if (new File(sdPath).size < new File(mainUri).size) out.variants.push({ name: 'sd', uri: sdPath, mime: 'video/mp4' });
      } catch { /* the main file plays everywhere */ }
    }
    try {
      const thumb = await lib.createVideoThumbnail(hdPath);
      const w = (thumb as { width?: number }).width ?? 0;
      const h = (thumb as { height?: number }).height ?? 0;
      const poster = await saveWebp(fileUri(thumb.path), w, h, 1280, 0.75);
      out.variants.push({ name: 'poster', uri: poster.uri, mime: 'image/webp' });
    } catch { /* no still frame — the player shows black until it loads */ }
    onProgress?.(1);
    return out;
  } catch {
    return original;
  }
}

/** Over the size limit? Photos (and, on build 17+, videos) are judged after they're shrunk on the phone. */
export function overLimit(asset: ImagePickerAsset, maxMb: number) {
  if (!asset.fileSize || asset.fileSize <= maxMb * 1024 * 1024) return false;
  if (Platform.OS === 'web') return true;
  if (asset.type === 'video') return !compressor() || asset.fileSize > 2048 * 1024 * 1024;
  return guessMime(asset) === 'image/gif'; // every other photo is shrunk before upload
}

/** Optimise on the phone, then presign → PUT the bytes straight to storage → confirm (same flow as the web app). */
export async function uploadAsset(asset: ImagePickerAsset, purpose: Purpose = 'post', onProgress?: (p: number) => void): Promise<UploadedMedia> {
  const f = asset.type === 'video' ? await prepareVideo(asset, purpose, onProgress) : await prepareImage(asset, purpose);
  return uploadPrepared(f, purpose);
}

/** Upload any local file (e.g. a voice recording) by URI. */
export async function uploadUri(uri: string, contentType: string, purpose: Purpose, filename?: string, knownSize?: number): Promise<UploadedMedia> {
  return uploadPrepared({ uri, mime: contentType, name: filename, size: knownSize, variants: [] }, purpose);
}

const bodyOf = async (uri: string): Promise<Blob | File> => (Platform.OS === 'web' ? (await fetch(uri)).blob() : new File(uri));
const sizeOf = (b: Blob | File) => (b instanceof Blob ? b.size : (b as File).size);

async function put(t: Target, contentType: string, body: Blob | File) {
  const res = Platform.OS === 'web'
    ? await fetch(t.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType, ...t.headers }, body: body as Blob })
    : await expoFetch(t.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType, ...t.headers }, body: body as File });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    let msg = `Upload failed (${res.status})`;
    try { msg = JSON.parse(txt)?.error?.message ?? msg; } catch {}
    throw new Error(msg);
  }
}

async function uploadPrepared(f: Prepared, purpose: Purpose): Promise<UploadedMedia> {
  const body = await bodyOf(f.uri);
  // The real file size wins over the picker's (it can be stale or missing) — the server checks it against the bytes
  const size = sizeOf(body) || f.size || 0;
  const name = f.name ?? `upload.${f.mime.split('/')[1] ?? 'bin'}`;
  const copies = await Promise.all(f.variants.map(async (v) => ({ ...v, body: await bodyOf(v.uri) })));
  const sized = copies.filter((v) => sizeOf(v.body) > 0);
  const p = await post<Presign>('/media/presign', {
    filename: name, contentType: f.mime, size, purpose,
    ...(f.meta && Object.keys(f.meta).length ? { meta: f.meta } : {}),
    ...(sized.length ? { variants: sized.map((v) => ({ name: v.name, contentType: v.mime, size: sizeOf(v.body) })) } : {}),
  });
  await put(p, f.mime, body);
  // A copy that fails to upload is dropped by the server; the main file still works
  for (const v of sized) {
    const t = p.variants?.[v.name];
    if (t) await put(t, v.mime, v.body).catch(() => {});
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
