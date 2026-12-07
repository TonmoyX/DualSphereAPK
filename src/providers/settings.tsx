import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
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
  const { data } = useQuery({ queryKey: ['settings'], queryFn: () => get<PublicSettings>('/settings/public'), staleTime: 5 * 60_000 });
  return data ?? DEFAULTS;
}
