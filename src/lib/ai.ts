import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { API_URL, ApiError, del, freshAccessToken, get, patch, post } from './api';

export type AiStatus = {
  enabled: boolean; perDay: number; remaining: number; images?: boolean; maxImages?: number; voice?: boolean; anonCheck?: boolean;
  /** The AI provider is resting (limit reached / outage) → show "under maintenance"; check again after `retryIn` seconds. */
  maintenance?: boolean; retryIn?: number;
};
export const AI_MAINTENANCE = 'AI_MAINTENANCE';
/** True when the AI is under maintenance (shown as a calm notice, not as an error). */
export const isAiMaintenance = (e: unknown) => e instanceof ApiError && e.code === AI_MAINTENANCE;
export type AiImage = { id: string; url: string; w?: number; h?: number };
export type AiChat = { id: string; title: string; pinned: boolean; createdAt: string; updatedAt: string };
export type AiMessage = { id: string; role: 'user' | 'assistant'; content: string; images: AiImage[]; createdAt: string };
export type AnonCheckResult = { risky: boolean; items: { quote: string; reason: string }[]; suggestion: string; remaining: number };

// React Native's own fetch can't read a response while it's still arriving; expo/fetch can (the web's fetch already does)
const streamFetch = (Platform.OS === 'web' ? globalThis.fetch : expoFetch) as typeof globalThis.fetch;
const errorOf = async (res: Response, fallback: string) => {
  const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  return new ApiError(res.status, data?.error?.code ?? 'HTTP_ERROR', data?.error?.message ?? fallback);
};

/** A request with the session token; on 401 the session is refreshed (through the normal request path) and it's tried once more. */
async function authed(path: string, init: RequestInit, retry = true): Promise<Response> {
  const token = await freshAccessToken();
  let res: Response;
  try {
    res = await streamFetch(`${API_URL}/api/v1${path}`, {
      ...init,
      credentials: 'omit',
      headers: { 'X-Client': 'mobile', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers as Record<string, string>) },
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new ApiError(0, 'NETWORK', "Can't reach DualSphere — check your connection");
  }
  if (res.status === 401 && retry) {
    await get('/ai/status').catch(() => {});
    return authed(path, init, false);
  }
  return res;
}

export const getAiStatus = () => get<AiStatus>('/ai/status');
export const listAiChats = (q?: string) => get<{ chats: AiChat[] }>(`/ai/chats${q ? `?q=${encodeURIComponent(q)}` : ''}`).then((r) => r.chats);
export const getAiChat = (id: string) => get<{ chat: AiChat; messages: AiMessage[] }>(`/ai/chats/${id}`);
export const updateAiChat = (id: string, body: { title?: string; pinned?: boolean }) => patch<{ chat: AiChat }>(`/ai/chats/${id}`, body).then((r) => r.chat);
export const deleteAiChat = (id: string) => del(`/ai/chats/${id}`);
export const deleteAllAiChats = () => del('/ai/chats');

export type SendInput =
  | { mode: 'send'; chatId?: string; content: string; images?: string[] }
  | { mode: 'edit'; chatId: string; messageId: string; content: string }
  | { mode: 'regenerate'; chatId: string };
export type SendEvents = {
  onStart?: (e: { chat: AiChat; userMessage: { id: string; images: AiImage[] } | null }) => void;
  onPiece: (text: string) => void;
  /** "looking": the AI is reading the attached pictures. */
  onStatus?: (status: string) => void;
};
export type SendResult = { remaining: number | null; assistantMessage: { id: string } | null; title: string | null };

/** Sends a message in a saved chat (or starts one) and streams the reply. Only the typed text and pictures are sent. */
export async function sendAiMessage(input: SendInput, ev: SendEvents, signal?: AbortSignal): Promise<SendResult> {
  const res = await authed('/ai/chats/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal });
  if (!res.ok) throw await errorOf(res, `Request failed (${res.status})`);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let result: SendResult = { remaining: null, assistantMessage: null, title: null };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, sep).trim();
      buf = buf.slice(sep + 2);
      if (!line.startsWith('data:')) continue;
      const e = JSON.parse(line.slice(5));
      if (e.error) throw new ApiError(503, e.code ?? 'AI_FAILED', e.error);
      if (e.chat) ev.onStart?.(e);
      if (e.status) ev.onStatus?.(e.status);
      if (e.t) ev.onPiece(e.t);
      if (e.done) result = { remaining: e.remaining ?? null, assistantMessage: e.assistantMessage ?? null, title: e.title ?? null };
    }
  }
  return result;
}

/** Speech → text from a recording on the phone. The recording is only used for this and isn't kept. */
export async function transcribeVoice(uri: string, mime: string): Promise<string> {
  const body = Platform.OS === 'web' ? await (await fetch(uri)).blob() : new File(uri);
  const res = await authed('/ai/transcribe', { method: 'POST', headers: { 'Content-Type': mime }, body: body as Blob });
  if (!res.ok) throw await errorOf(res, 'Could not understand the recording');
  const data = (await res.json().catch(() => null)) as { text?: string } | null;
  return String(data?.text ?? '');
}

/** Looks for anything in an anonymous draft that could identify its author. */
export const checkAnonymity = (text: string) => post<AnonCheckResult>('/ai/anon-check', { text });
