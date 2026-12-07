import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { get, onMaintenance } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import type { PublicSettings } from '@/lib/types';

const DEFAULTS: PublicSettings = {
  site: { name: 'DualSphere', tagline: '', description: '', logoUrl: null, footerText: '', announcement: { enabled: false, text: '', variant: 'info', link: null } },
  features: {
    registrationEnabled: true, anonymousPostingEnabled: true, commentsEnabled: true, mediaUploadsEnabled: true, messagingEnabled: true,
    videoUploadsEnabled: true, requireEmailVerification: false, maintenanceMode: false, maintenanceMessage: '',
  },
  limits: { maxPostLength: 5000, maxCommentLength: 2000, maxMediaPerPost: 10, maxImageMb: 10, maxVideoMb: 200, anonAccountAgeHours: 0 },
};

export function useSettings(): PublicSettings {
  const { data } = useQuery({
    queryKey: ['settings'],
    queryFn: () => get<PublicSettings>('/settings/public'),
    staleTime: 5 * 60_000,
    // In maintenance, poll so the app reopens by itself when the admin switches it off
    refetchInterval: (q) => (q.state.data?.features.maintenanceMode ? 30_000 : false),
  });
  return data ?? DEFAULTS;
}

/**
 * Keeps the settings live: admin changes arrive over the socket (settings:update), and any request refused
 * with 503 MAINTENANCE flips the app into its maintenance screen at once. Mount once, near the root.
 */
export function useSettingsSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const s = getSocket();
    const onUpdate = (next: PublicSettings) => qc.setQueryData(['settings'], next);
    s.on('settings:update', onUpdate);
    const off = onMaintenance((message) =>
      qc.setQueryData<PublicSettings>(['settings'], (prev) => {
        const base = prev ?? DEFAULTS;
        return { ...base, features: { ...base.features, maintenanceMode: true, maintenanceMessage: message || base.features.maintenanceMessage } };
      }),
    );
    // Coming back to the app: re-check (maintenance may have started or ended while it was in the background)
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void qc.invalidateQueries({ queryKey: ['settings'] });
    });
    return () => {
      s.off('settings:update', onUpdate);
      off();
      sub.remove();
    };
  }, [qc]);
}
