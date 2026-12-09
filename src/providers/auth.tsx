import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { ApiError, clearTokens, currentRefreshToken, get, hasSession, loadTokens, onBanned, onSessionEnded, post } from '@/lib/api';
import { startCallService, stopCallService } from '@/lib/call-service';
import { readJson, removeJson, writeJson } from '@/lib/disk';
import { unregisterPush } from '@/lib/push';
import { closeSocket, getSocket, reconnectSocket } from '@/lib/socket';
import type { SelfUser } from '@/lib/types';

interface AuthState {
  user: SelfUser | null;
  loading: boolean;
  suspended: boolean;
  setUser: (u: SelfUser | null) => void;
  setSuspended: (v: boolean) => void;
  refetch: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUserState] = useState<SelfUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [suspended, setSuspended] = useState(false);

  // The signed-in profile is also kept on the phone: with a weak or no connection the app opens straight to the feed
  // (saved posts) instead of waiting on the server — or wrongly showing the sign-in screen.
  useEffect(() => {
    if (user) void writeJson('me', user);
  }, [user]);

  const refetch = useCallback(async () => {
    if (!hasSession()) { setUserState(null); void removeJson('me'); return; }
    try {
      const r = await get<{ user: SelfUser }>('/auth/me');
      setUserState(r.user);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'BANNED') setSuspended(true);
      // Server asleep / offline: keep whatever we had — never sign out for that
      else if (e instanceof ApiError && e.status === 401) { setUserState(null); void removeJson('me'); }
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await loadTokens();
      const saved = hasSession() ? await readJson<SelfUser>('me') : null;
      if (saved && alive) {
        // Open at once with the saved profile; the server check runs in the background
        setUserState(saved);
        setLoading(false);
        void refetch();
        return;
      }
      await refetch();
      if (alive) setLoading(false);
    })();
    const off = onSessionEnded(() => { void stopCallService(); setUserState(null); void removeJson('me'); qc.clear(); closeSocket(); });
    const offBan = onBanned(() => setSuspended(true));
    return () => { alive = false; off(); offBan(); };
  }, [refetch, qc]);

  // Server-side revocation (admin ban, role change, password reset, session revoke) — the server pushes it over the
  // socket and then drops the connection. Banned → suspension screen at once; otherwise re-check the session (a dead
  // refresh token signs out, a role change picks up the new role).
  useEffect(() => {
    if (!user) return;
    const s = getSocket();
    const onRevoked = (p: { reason?: string } | undefined) => {
      if (p?.reason === 'banned') setSuspended(true);
      else void refetch();
    };
    s.on('session:revoked', onRevoked);
    return () => void s.off('session:revoked', onRevoked);
  }, [user, refetch]);

  const setUser = useCallback((u: SelfUser | null) => {
    setUserState(u);
    if (u) { setSuspended(false); reconnectSocket(); }
  }, []);

  // Signed in → keep a "ready for calls" connection in the background (Android) and register for push.
  // Re-checked whenever the app comes back on screen, in case the system stopped the service.
  useEffect(() => {
    if (!user) return;
    void startCallService(user.id);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void startCallService(user.id);
    });
    return () => sub.remove();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const logout = useCallback(async () => {
    await stopCallService();
    await unregisterPush(); // before the session goes, so the server stops ringing this phone
    const refreshToken = currentRefreshToken();
    await post('/auth/logout', { refreshToken }).catch(() => {});
    await clearTokens();
    closeSocket();
    qc.clear();
    void removeJson('me');
    void removeJson('query-cache');
    setUserState(null);
    setSuspended(false);
  }, [qc]);

  const value = useMemo(() => ({ user, loading, suspended, setUser, setSuspended, refetch, logout }), [user, loading, suspended, setUser, refetch, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
