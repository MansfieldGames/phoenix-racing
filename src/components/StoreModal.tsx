import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuthUser,
  PlayerInventoryEntry,
  StoreItem,
  StoreItemCategory,
  StorePageData,
} from '../game/types';
import { purchaseStoreItem, fetchStoreData } from '../net/store';

// ─── Rarity helpers ───────────────────────────────────────────────────────────

function rarityColor(rarity: string) {
  if (rarity === 'legendary') return 'from-amber-500 to-yellow-300 text-stone-950';
  if (rarity === 'epic') return 'from-purple-500 to-violet-400 text-white';
  if (rarity === 'rare') return 'from-sky-500 to-cyan-400 text-white';
  return 'from-stone-500 to-stone-400 text-white';
}

function rarityBorder(rarity: string) {
  if (rarity === 'legendary') return 'border-amber-500/60';
  if (rarity === 'epic') return 'border-purple-500/60';
  if (rarity === 'rare') return 'border-sky-500/40';
  return 'border-orange-100/15';
}

function rarityGlow(rarity: string) {
  if (rarity === 'legendary') return 'shadow-amber-500/30';
  if (rarity === 'epic') return 'shadow-purple-500/20';
  return '';
}

// ─── Category labels & icons ──────────────────────────────────────────────────

const CATEGORY_LABELS: Record<StoreItemCategory, string> = {
  livery: 'Liveries',
  chassis_skin: 'Chassis Skins',
  badge: 'Badges',
  track: 'Bonus Tracks',
  performance: 'Performance',
};

const CATEGORY_ORDER: StoreItemCategory[] = ['livery', 'chassis_skin', 'badge', 'track', 'performance'];

function CoinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="url(#coin-grad)" />
      <circle cx="12" cy="12" r="8" fill="none" stroke="#FBBF24" strokeOpacity="0.4" strokeWidth="1" />
      <text x="12" y="16.5" textAnchor="middle" fontFamily="Oxanium,sans-serif" fontWeight="800" fontSize="10" fill="#78350F">φ</text>
      <defs>
        <linearGradient id="coin-grad" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FCD34D" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
      </defs>
    </svg>
  );
}

// ─── Colour preview ───────────────────────────────────────────────────────────

function LiveryColorSwatch({ meta }: { meta: Record<string, unknown> }) {
  const primary = typeof meta.primaryColor === 'string' ? meta.primaryColor : '#1A1A1A';
  const accent = typeof meta.accentColor === 'string' ? meta.accentColor : '#F59E0B';
  return (
    <div className="flex items-center gap-1 mt-1">
      <div className="w-5 h-5 rounded-full border border-white/20 shadow-inner" style={{ background: primary }} title="Primary" />
      <div className="w-5 h-5 rounded-full border border-white/20 shadow-inner" style={{ background: accent }} title="Accent" />
    </div>
  );
}

// ─── Store Item Card ───────────────────────────────────────────────────────────

interface StoreItemCardProps {
  item: StoreItem;
  owned: boolean;
  coins: number;
  onBuy: (item: StoreItem, currency: 'coins' | 'usd') => void;
  buying: boolean;
}

function StoreItemCard({ item, owned, coins, onBuy, buying }: StoreItemCardProps) {
  const canAffordCoins = item.priceCoins > 0 && coins >= item.priceCoins;
  const isExclusive = Boolean(item.metadata.exclusive);

  return (
    <div
      className={`relative flex flex-col rounded-lg border bg-[#140F10]/90 overflow-hidden transition-shadow shadow-md ${rarityBorder(item.rarity)} ${rarityGlow(item.rarity)} ${owned ? 'opacity-70' : ''}`}
    >
      {/* Rarity ribbon */}
      <div className={`px-2 py-0.5 text-[10px] font-telemetry font-bold uppercase tracking-widest bg-gradient-to-r ${rarityColor(item.rarity)} text-center`}>
        {item.rarity}{isExclusive ? ' · Exclusive' : ''}
      </div>

      <div className="p-4 flex flex-col flex-1 gap-2">
        {item.category === 'livery' && <LiveryColorSwatch meta={item.metadata} />}
        {item.category === 'badge' && (
          <span className="text-3xl" role="img">{String(item.metadata.icon ?? '🏁')}</span>
        )}

        <div>
          <p className="text-sm font-display font-bold text-stone-100 leading-tight">{item.name}</p>
          <p className="text-xs text-stone-400 mt-0.5 leading-snug">{item.description}</p>
        </div>

        <div className="flex-1" />

        {owned ? (
          <span className="mt-2 flex items-center gap-1.5 text-xs text-emerald-400 font-semibold">
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
            Owned
          </span>
        ) : isExclusive ? (
          <span className="mt-2 text-xs text-amber-400 font-semibold">Pass Exclusive</span>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.priceCoins > 0 && (
              <button
                type="button"
                disabled={buying || !canAffordCoins}
                onClick={() => onBuy(item, 'coins')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  canAffordCoins
                    ? 'bg-amber-500 hover:bg-amber-400 text-stone-950'
                    : 'bg-stone-700 text-stone-400 cursor-not-allowed'
                }`}
              >
                <CoinIcon className="w-3.5 h-3.5" />
                {item.priceCoins.toLocaleString()}
              </button>
            )}
            {item.priceUsdCents > 0 && (
              <button
                type="button"
                disabled={buying}
                onClick={() => onBuy(item, 'usd')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-gradient-to-r from-[#C81E1E] to-[#D9480F] hover:from-[#DC2626] hover:to-[#EA580C] text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                ${(item.priceUsdCents / 100).toFixed(2)}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main StoreModal ───────────────────────────────────────────────────────────

interface StoreModalProps {
  authUser: AuthUser | null;
  initialData?: StorePageData | null;
  onClose: () => void;
}

export default function StoreModal({ authUser, initialData, onClose }: StoreModalProps) {
  const [data, setData] = useState<StorePageData | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<StoreItemCategory | 'all'>('all');
  const [buying, setBuying] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (initialData) return;
    setLoading(true);
    fetchStoreData()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load store.'))
      .finally(() => setLoading(false));
  }, [initialData]);

  const ownedSet = useMemo(() => {
    return new Set((data?.inventory ?? []).map((i: PlayerInventoryEntry) => i.itemId));
  }, [data]);

  const displayedItems = useMemo(() => {
    if (!data) return [];
    if (activeCategory === 'all') return data.items;
    return data.items.filter((i) => i.category === activeCategory);
  }, [data, activeCategory]);

  const handleBuy = useCallback(async (item: StoreItem, currency: 'coins' | 'usd') => {
    if (!authUser) {
      setToast({ msg: 'Sign in to purchase items.', ok: false });
      return;
    }
    if (currency === 'usd') {
      setToast({ msg: 'Real-money checkout coming soon! Items are available for Phoenix Coins now.', ok: false });
      return;
    }
    setBuying(item.id);
    try {
      const result = await purchaseStoreItem(item.id, currency);
      setData((prev) => prev ? { ...prev, coins: result.coins, inventory: result.inventory.map((r) => ({ itemId: r.itemId, source: r.source as 'purchase_coins', acquiredAt: r.acquiredAt })) } : prev);
      setToast({ msg: `${item.name} added to your inventory!`, ok: true });
    } catch (e) {
      setToast({ msg: e instanceof Error ? e.message : 'Purchase failed.', ok: false });
    } finally {
      setBuying(null);
    }
  }, [authUser]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="relative w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl border border-orange-100/15 bg-[#100C0D] shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-orange-100/10 bg-[#140F10]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded bg-gradient-to-br from-[#C81E1E] to-[#D9480F] flex items-center justify-center">
              <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 9h6M9 12h6M9 15h4" /></svg>
            </div>
            <span className="font-display font-bold text-lg text-white">Phoenix Store</span>
            {data && (
              <span className="flex items-center gap-1 ml-2 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-400">
                <CoinIcon className="w-3.5 h-3.5" />
                {data.coins.toLocaleString()} Coins
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-white/10 text-stone-400 hover:text-white transition-colors cursor-pointer"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>

        {/* Category tabs */}
        <div className="flex gap-1 px-6 pt-3 pb-2 overflow-x-auto border-b border-orange-100/10">
          {(['all', ...CATEGORY_ORDER] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeCategory === cat
                  ? 'bg-gradient-to-r from-[#C81E1E] to-[#D9480F] text-white'
                  : 'bg-[#1B1415] hover:bg-[#241A1C] text-stone-300 border border-orange-100/12'
              }`}
            >
              {cat === 'all' ? 'All Items' : CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && (
            <div className="flex items-center justify-center h-40">
              <div className="w-8 h-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {error && <p className="text-sm text-red-400 text-center mt-8">{error}</p>}
          {!loading && !error && displayedItems.length === 0 && (
            <p className="text-sm text-stone-400 text-center mt-8">No items in this category.</p>
          )}
          {!loading && !error && displayedItems.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {displayedItems.map((item) => (
                <StoreItemCard
                  key={item.id}
                  item={item}
                  owned={ownedSet.has(item.id)}
                  coins={data?.coins ?? 0}
                  onBuy={handleBuy}
                  buying={buying === item.id}
                />
              ))}
            </div>
          )}
        </div>

        {/* Not signed in notice */}
        {!authUser && (
          <div className="px-6 py-3 border-t border-orange-100/10 bg-[#140F10] text-xs text-amber-400 text-center">
            Sign in to purchase items and sync your inventory across devices.
          </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 px-5 py-3 rounded-lg shadow-xl text-sm font-semibold z-[60] transition-all ${toast.ok ? 'bg-emerald-700 text-white' : 'bg-red-800 text-white'}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
