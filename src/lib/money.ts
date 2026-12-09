/** Money helpers and types shared by the creator, wallet and ads screens (same as FrontDS lib/utils + types). */
export type Currency = 'USD';

export function formatMoney(minor: number | null | undefined, currency: string = 'USD') {
  const v = (minor ?? 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(v);
  } catch {
    return `$${v.toFixed(2)}`;
  }
}

/** "12.5" → 1250 (cents). NaN when it isn't a number. */
export function toMinor(v: string) {
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return v.trim() && Number.isFinite(n) ? Math.round(n * 100) : Number.NaN;
}

export interface Tier {
  id: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: Currency;
  benefits: string[];
  isActive: boolean;
  memberCount?: number;
}

export interface CreatorPublic {
  isCreator: boolean;
  tagline?: string;
  tipsEnabled: boolean;
  currency?: Currency;
  tiers: Tier[];
  membership: { id: string; tierId: string; status: 'active' | 'canceled'; currentPeriodEnd: string } | null;
}

export type Provider = 'stripe' | 'sslcommerz' | 'test';

export interface PayRequest {
  purpose: 'tip' | 'unlock' | 'membership' | 'ad_topup';
  creatorId?: string;
  postId?: string;
  tierId?: string;
  businessId?: string;
  amountMinor?: number;
  note?: string;
}

export interface PaymentStatus {
  id: string;
  purpose: string;
  status: string;
  amountMinor: number;
  currency: string;
  postId: string | null;
  businessId: string | null;
}
