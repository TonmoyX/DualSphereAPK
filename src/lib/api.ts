import * as SecureStoreNative from 'expo-secure-store';
import { Platform } from 'react-native';
import { isOnline, reportLatency } from './network';

// expo-secure-store is a no-op on web → the web preview keeps tokens in localStorage instead (native stays in the Keychain/Keystore)
const SecureStore = Platform.OS === 'web'
  ? {
      getItemAsync: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
      setItemAsync: async (k: string, v: string) => { globalThis.localStorage?.setItem(k, v); },
      deleteItemAsync: async (k: string) => { globalThis.localStorage?.removeItem(k); },
    }
  : SecureStoreNative;

/** Backend origin. Set EXPO_PUBLIC_API_URL in .env (dev) or eas.json (store builds). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://backend-dualsphere-2.onrender.com').replace(/\/$/, '');
export const SITE_URL = 'https://dualsphere.onrender.com';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

// ── Tokens: the app can't use the web's HttpOnly cookies, so the API returns tokens to "X-Client: mobile"
// requests and we keep them in the device keychain / keystore.
const ACCESS = 'ds_access';
const REFRESH = 'ds_refresh';
let accessToken: string | null = null;
let refreshToken: string | null = null;
const listeners = new Set<() => void>();

const maintenanceListeners = new Set<(message: string) => void>();
/** Called when any request answers 503 MAINTENANCE (the admin switched maintenance mode on). */
export const onMaintenance = (fn: (message: string) => void) => {
  maintenanceListeners.add(fn);
  return () => void maintenanceListeners.delete(fn);
};

const bannedListeners = new Set<() => void>();
/** Called when any request answers 403 BANNED (account suspended while using the app). */
export const onBanned = (fn: () => void) => {
  bannedListeners.add(fn);
  return () => void bannedListeners.delete(fn);
};

export const getAccessToken = () => accessToken;
export const hasSession = () => !!refreshToken || !!accessToken;
/** Called when the session is really over (refresh token rejected). */
export const onSessionEnded = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export async function loadTokens() {
  try {
    [accessToken, refreshToken] = await Promise.all([SecureStore.getItemAsync(ACCESS), SecureStore.getItemAsync(REFRESH)]);
  } catch {
    accessToken = refreshToken = null;
  }
}
async function saveTokens(t: { accessToken?: string; refreshToken?: string }) {
  if (t.accessToken) { accessToken = t.accessToken; await SecureStore.setItemAsync(ACCESS, t.accessToken).catch(() => {}); }
  if (t.refreshToken) { refreshToken = t.refreshToken; await SecureStore.setItemAsync(REFRESH, t.refreshToken).catch(() => {}); }
}
export async function clearTokens() {
  accessToken = refreshToken = null;
  await Promise.all([SecureStore.deleteItemAsync(ACCESS), SecureStore.deleteItemAsync(REFRESH)]).catch(() => {});
}
export const currentRefreshToken = () => refreshToken;

/**
 * fetch with a time limit: on a weak connection a request could otherwise hang for minutes with a spinner.
 * Reads give up sooner than writes (a write may still be going through). The caller's own abort signal still works.
 */
const READ_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 45_000;
export class TimeoutError extends Error {}
export async function timedFetch(url: string, init: RequestInit = {}, ms?: number): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const limit = ms ?? (method === 'GET' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const ctrl = new AbortController();
  const outer = init.signal;
  const onAbort = () => ctrl.abort();
  if (outer) { if (outer.aborted) ctrl.abort(); else outer.addEventListener('abort', onAbort); }
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, limit);
  const started = Date.now();
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (method === 'GET') reportLatency(Date.now() - started);
    return res;
  } catch (e) {
    if (timedOut) { reportLatency(limit); throw new TimeoutError('timeout'); }
    throw e;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

type RefreshResult = 'ok' | 'invalid' | 'unreachable';
let refreshing: Promise<RefreshResult> | null = null;

async function refreshSession(): Promise<RefreshResult> {
  if (!refreshToken) return 'invalid';
  refreshing ??= timedFetch(`${API_URL}/api/v1/auth/refresh`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-Client': 'mobile' },
    body: JSON.stringify({ refreshToken }),
  })
    .then(async (r): Promise<RefreshResult> => {
      const data = await r.json().catch(() => null);
      if (r.ok) {
        // A response that never gets read here (app killed mid-request) used to sign people out later; the server
        // now accepts the previous token from the same phone, so a lost response is harmless
        if (data?.tokens) await saveTokens(data.tokens);
        return 'ok';
      }
      // Only our API's own "session over" answer signs out — not an edge / proxy error page that happens to be 401/403
      return r.status === 401 && data?.error ? 'invalid' : 'unreachable';
    })
    .catch((): RefreshResult => 'unreachable')
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** Seconds until the access token expires (from its JWT payload); 0 if unknown. */
function accessTtl(): number {
  try {
    const part = accessToken?.split('.')[1];
    if (!part) return 0;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof json.exp === 'number' ? json.exp - Date.now() / 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * The access token, refreshed first if it's about to expire. The socket handshake uses this: an expired token
 * would connect as an anonymous viewer and silently get no messages or calls (e.g. after a while in the background).
 */
export async function freshAccessToken(): Promise<string | null> {
  if (refreshToken && accessTtl() < 90) await refreshSession();
  return accessToken;
}

const NO_REFRESH = ['/auth/login', '/auth/refresh', '/auth/logout', '/auth/signup', '/auth/login/mfa'];

type Opts = Omit<RequestInit, 'body'> & { body?: unknown; retry?: boolean };

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const { body, retry = true, headers, ...rest } = opts;
  // Known to be offline: fail at once with a clear message instead of waiting for the request to time out
  if (!isOnline()) throw new ApiError(0, 'OFFLINE', "You're offline — check your internet connection");
  let res: Response;
  try {
    res = await timedFetch(`${API_URL}/api/v1${path}`, {
      ...rest,
      credentials: 'omit',
      headers: {
        'X-Client': 'mobile',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(headers as Record<string, string> | undefined),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e instanceof TimeoutError) throw new ApiError(0, 'TIMEOUT', 'The connection is slow — please try again');
    if (opts.signal?.aborted) throw e; // cancelled by the caller (e.g. the screen closed), not a network problem
    throw new ApiError(0, 'NETWORK', "Can't reach DualSphere — check your connection");
  }

  if (retry && !NO_REFRESH.includes(path) && res.status === 401 && refreshToken) {
    const r = await refreshSession();
    if (r === 'ok') return api<T>(path, { ...opts, retry: false });
    if (r === 'invalid') { await clearTokens(); listeners.forEach((fn) => fn()); }
    else throw new ApiError(503, 'SERVER_UNREACHABLE', "Can't reach the server right now — try again in a moment");
  }

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status === 403 && data?.error?.code === 'BANNED') bannedListeners.forEach((fn) => fn());
    if (res.status === 503 && data?.error?.code === 'MAINTENANCE') maintenanceListeners.forEach((fn) => fn(data.error.message ?? ''));
    throw new ApiError(res.status, data?.error?.code ?? 'HTTP_ERROR', data?.error?.message ?? `Request failed (${res.status})`, data?.error?.details);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json();
  if (data && typeof data === 'object' && 'tokens' in data) {
    await saveTokens(data.tokens);
    delete data.tokens;
  }
  return data as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const put = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} });
export const patch = <T>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body: body ?? {} });
export const del = <T>(path: string, body?: unknown) => api<T>(path, { method: 'DELETE', body });

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
