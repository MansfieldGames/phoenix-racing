import type {
  AwardXpResult,
  PassPageData,
  PlayerInventoryEntry,
  StoreItem,
  StorePageData,
} from '../game/types';

// ─── Store ─────────────────────────────────────────────────────────────────────

export async function fetchStoreData(): Promise<StorePageData> {
  const res = await fetch('/api/store', { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as StorePageData;
}

export async function purchaseStoreItem(
  itemId: string,
  currency: 'coins' | 'usd',
): Promise<{ inventory: PlayerInventoryEntry[]; coins: number; checkoutUrl?: string }> {
  const res = await fetch('/api/store/purchase', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId, currency }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as { inventory: PlayerInventoryEntry[]; coins: number; checkoutUrl?: string };
}

export async function fetchStoreItems(): Promise<StoreItem[]> {
  const res = await fetch('/api/store/items', { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return (data.items ?? []) as StoreItem[];
}

// ─── Racing Pass ───────────────────────────────────────────────────────────────

export async function fetchPassData(): Promise<PassPageData> {
  const res = await fetch('/api/pass', { credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as PassPageData;
}

export async function activatePremiumPass(): Promise<{ success: boolean; checkoutUrl?: string }> {
  const res = await fetch('/api/pass/activate', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as { success: boolean; checkoutUrl?: string };
}

export async function claimPassTier(
  tier: number,
  track: 'free' | 'premium',
): Promise<{ inventory: PlayerInventoryEntry[]; coins: number }> {
  const res = await fetch(`/api/pass/claim/${tier}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as { inventory: PlayerInventoryEntry[]; coins: number };
}

export async function awardRaceXp(payload: {
  position: number;
  totalRacers: number;
  bestLapMs: number | null;
  totalLaps: number;
}): Promise<AwardXpResult> {
  const res = await fetch('/api/pass/award-xp', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  return data as AwardXpResult;
}
