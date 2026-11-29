import { useCallback, useEffect, useState } from 'react';
import type {
  AuthUser,
  AwardXpResult,
  PassPageData,
  PassReward,
  PassTier,
} from '../game/types';
import { activatePremiumPass, claimPassTier, fetchPassData } from '../net/store';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function CoinIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="url(#pass-coin-grad)" />
      <circle cx="12" cy="12" r="8" fill="none" stroke="#FBBF24" strokeOpacity="0.4" strokeWidth="1" />
      <text x="12" y="16.5" textAnchor="middle" fontFamily="Oxanium,sans-serif" fontWeight="800" fontSize="10" fill="#78350F">φ</text>
      <defs>
        <linearGradient id="pass-coin-grad" x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FCD34D" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function rewardLabel(reward: PassReward): string {
  if (reward.type === 'coins') return `${reward.coins} φ`;
  return reward.label ?? 'Item';
}

function rewardIcon(reward: PassReward): string {
  if (reward.type === 'coins') return '🪙';
  if (reward.item_id?.startsWith('badge')) return '🏷️';
  if (reward.item_id?.startsWith('livery')) return '🎨';
  if (reward.item_id?.startsWith('chassis')) return '🚗';
  if (reward.item_id?.startsWith('track')) return '🏁';
  if (reward.item_id?.startsWith('perf')) return '⚡';
  return '🎁';
}

// ─── Tier Card ────────────────────────────────────────────────────────────────

interface TierCardProps {
  tier: PassTier;
  unlocked: boolean;
  isPremium: boolean;
  claimedFree: boolean;
  claimedPremium: boolean;
  onClaim: (tier: number, track: 'free' | 'premium') => void;
  claiming: boolean;
}

function TierCard({ tier, unlocked, isPremium, claimedFree, claimedPremium, onClaim, claiming }: TierCardProps) {
  const isKeyTier = tier.tier % 10 === 0 || tier.tier === 1 || tier.tier === 25 || tier.tier === 50;

  return (
    <div className={`flex items-stretch gap-0 rounded overflow-hidden border ${unlocked ? 'border-orange-500/30' : 'border-orange-100/10'} ${isKeyTier ? 'ring-1 ring-amber-500/30' : ''}`}>
      {/* Tier number */}
      <div className={`flex flex-col items-center justify-center w-10 shrink-0 text-xs font-telemetry font-bold ${unlocked ? 'bg-gradient-to-b from-[#C81E1E] to-[#D9480F] text-white' : 'bg-[#1B1415] text-stone-500'}`}>
        {tier.tier}
      </div>

      {/* Free reward */}
      <div className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 px-1 ${unlocked ? 'bg-[#1A1113]' : 'bg-[#130E0F]'}`}>
        <span className="text-lg leading-none" role="img">{rewardIcon(tier.freeReward)}</span>
        <span className="text-[9px] text-stone-400 text-center leading-tight">{rewardLabel(tier.freeReward)}</span>
        {unlocked && !claimedFree && (
          <button
            type="button"
            disabled={claiming}
            onClick={() => onClaim(tier.tier, 'free')}
            className="mt-0.5 px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 cursor-pointer disabled:opacity-50"
          >
            Claim
          </button>
        )}
        {claimedFree && <span className="text-[9px] text-emerald-400 font-semibold">✓</span>}
      </div>

      {/* Divider */}
      <div className="w-px bg-orange-100/10" />

      {/* Premium reward */}
      <div className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 px-1 ${isPremium ? (unlocked ? 'bg-[#1E1526]' : 'bg-[#160F1E]') : 'bg-[#130E0F]'}`}>
        <span className={`text-lg leading-none ${!isPremium && !unlocked ? 'opacity-30 grayscale' : ''}`} role="img">{rewardIcon(tier.premiumReward)}</span>
        <span className={`text-[9px] text-center leading-tight ${isPremium ? 'text-purple-300' : 'text-stone-500'}`}>{rewardLabel(tier.premiumReward)}</span>
        {isPremium && unlocked && !claimedPremium && (
          <button
            type="button"
            disabled={claiming}
            onClick={() => onClaim(tier.tier, 'premium')}
            className="mt-0.5 px-2 py-0.5 rounded text-[9px] font-bold bg-purple-500 hover:bg-purple-400 text-white cursor-pointer disabled:opacity-50"
          >
            Claim
          </button>
        )}
        {claimedPremium && <span className="text-[9px] text-emerald-400 font-semibold">✓</span>}
        {!isPremium && <span className="text-[9px] text-stone-600">🔒</span>}
      </div>
    </div>
  );
}

// ─── XP / Coin result banner (shown when arriving from race finish) ──────────

interface XpBannerProps {
  result: AwardXpResult;
  onDismiss: () => void;
}

export function XpAwardBanner({ result, onDismiss }: XpBannerProps) {
  return (
    <div className="fixed inset-x-0 bottom-24 flex justify-center z-50 pointer-events-none px-4">
      <div className="pointer-events-auto max-w-sm w-full bg-[#1A1113] border border-amber-500/40 rounded-xl px-5 py-4 shadow-2xl flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-display font-bold text-white text-sm">Race Rewards</span>
          <button type="button" onClick={onDismiss} className="text-stone-400 hover:text-white cursor-pointer">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div className="flex gap-4 text-sm">
          <span className="flex items-center gap-1 text-amber-400 font-semibold">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
            +{result.xpEarned} XP
          </span>
          <span className="flex items-center gap-1 text-amber-400 font-semibold">
            <CoinIcon className="w-4 h-4" />
            +{result.coinsEarned} Coins
          </span>
        </div>
        {result.tiersGained.length > 0 && (
          <div className="text-xs text-emerald-400 font-semibold">
            🎉 New tier{result.tiersGained.length > 1 ? 's' : ''} unlocked: {result.tiersGained.map((t) => `Tier ${t.tier}`).join(', ')}
          </div>
        )}
        <div className="flex justify-between text-xs text-stone-400 mt-1">
          <span>Total XP: {result.newXp.toLocaleString()}</span>
          <span>Pass Tier: {result.newTier}</span>
        </div>
      </div>
    </div>
  );
}

// ─── Main RacingPassModal ──────────────────────────────────────────────────────

interface RacingPassModalProps {
  authUser: AuthUser | null;
  initialData?: PassPageData | null;
  onClose: () => void;
}

const TOTAL_TIERS = 50;

export default function RacingPassModal({ authUser, initialData, onClose }: RacingPassModalProps) {
  const [data, setData] = useState<PassPageData | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [activating, setActivating] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (!authUser || initialData) return;
    setLoading(true);
    fetchPassData()
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load Racing Pass.'))
      .finally(() => setLoading(false));
  }, [authUser, initialData]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const handleClaim = useCallback(async (tier: number, track: 'free' | 'premium') => {
    setClaiming(true);
    try {
      const result = await claimPassTier(tier, track);
      setData((prev) => {
        if (!prev) return prev;
        const progress = { ...prev.progress };
        if (track === 'free') progress.claimedFreeTiers = [...progress.claimedFreeTiers, tier].sort((a, b) => a - b);
        else progress.claimedPremiumTiers = [...progress.claimedPremiumTiers, tier].sort((a, b) => a - b);
        return { ...prev, progress, coins: result.coins };
      });
      setToast({ msg: 'Reward claimed!', ok: true });
    } catch (e) {
      setToast({ msg: e instanceof Error ? e.message : 'Failed to claim.', ok: false });
    } finally {
      setClaiming(false);
    }
  }, []);

  const handleActivatePremium = useCallback(async () => {
    setActivating(true);
    try {
      const result = await activatePremiumPass();
      if (result.checkoutUrl) {
        setToast({ msg: 'Real-money checkout coming soon! Premium via coins not available yet.', ok: false });
      }
    } catch (e) {
      setToast({ msg: e instanceof Error ? e.message : 'Failed to activate pass.', ok: false });
    } finally {
      setActivating(false);
    }
  }, []);

  const progress = data?.progress;
  const tierReached = progress?.tierReached ?? 0;
  const currentXp = progress?.currentXp ?? 0;
  const isPremium = Boolean(progress?.isPremium);

  // XP to next tier
  const nextTierDef = data?.tiers.find((t) => t.tier === tierReached + 1);
  const prevTierDef = data?.tiers.find((t) => t.tier === tierReached);
  const xpForCurrent = prevTierDef?.xpRequired ?? 0;
  const xpForNext = nextTierDef?.xpRequired ?? currentXp;
  const xpInTier = currentXp - xpForCurrent;
  const xpSpan = xpForNext - xpForCurrent;
  const progressPct = xpSpan > 0 ? Math.min(100, (xpInTier / xpSpan) * 100) : 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-orange-100/15 bg-[#100C0D] shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-orange-100/10 bg-[#140F10]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded bg-gradient-to-br from-purple-700 to-violet-500 flex items-center justify-center">
              <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            </div>
            <div>
              <span className="font-display font-bold text-lg text-white">Racing Pass</span>
              <span className="ml-2 text-xs text-stone-400">Season 1 · 50 Tiers</span>
            </div>
            {data && (
              <span className="flex items-center gap-1 ml-2 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-400">
                <CoinIcon className="w-3.5 h-3.5" />
                {data.coins.toLocaleString()} Coins
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {authUser && !isPremium && (
              <button
                type="button"
                disabled={activating}
                onClick={handleActivatePremium}
                className="px-3 py-1.5 rounded text-xs font-display font-bold bg-gradient-to-r from-purple-700 to-violet-500 hover:from-purple-600 hover:to-violet-400 text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {activating ? 'Loading…' : '⭐ Get Premium — $9.99'}
              </button>
            )}
            {isPremium && (
              <span className="px-3 py-1.5 rounded text-xs font-bold bg-gradient-to-r from-purple-700 to-violet-500 text-white">⭐ Premium Active</span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded hover:bg-white/10 text-stone-400 hover:text-white transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        </div>

        {/* Progress bar */}
        {authUser && progress && (
          <div className="px-6 py-3 bg-[#130D0E] border-b border-orange-100/10">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-telemetry font-bold text-orange-400">TIER {tierReached}</span>
                <span className="text-xs text-stone-400">{currentXp.toLocaleString()} XP</span>
              </div>
              <div className="text-xs text-stone-400">
                {tierReached < TOTAL_TIERS ? (
                  <>{xpSpan - xpInTier > 0 ? `${(xpSpan - xpInTier).toLocaleString()} XP to Tier ${tierReached + 1}` : 'Tier ready!'}</>
                ) : (
                  <span className="text-amber-400 font-semibold">MAX TIER</span>
                )}
              </div>
            </div>
            <div className="relative h-2.5 rounded-full bg-stone-800 overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#C81E1E] via-[#EA580C] to-[#FBBF24] transition-all duration-700"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="mt-1 flex items-center gap-3 text-[10px] text-stone-500">
              <span>Race to earn XP & Coins</span>
              <span>·</span>
              <span>Win = +800 XP · Top 50% = +400 XP · Finish = +200 XP + 50/lap</span>
            </div>
          </div>
        )}

        {/* Column headers */}
        <div className="flex gap-0 px-6 py-2 bg-[#140F10] border-b border-orange-100/10">
          <div className="w-10 shrink-0 text-[10px] text-stone-500 text-center">Tier</div>
          <div className="flex-1 text-[10px] text-stone-400 text-center">Free Rewards</div>
          <div className="w-px" />
          <div className={`flex-1 text-[10px] text-center font-semibold ${isPremium ? 'text-purple-400' : 'text-stone-600'}`}>
            Premium Rewards {!isPremium && '🔒'}
          </div>
        </div>

        {/* Tier grid */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {loading && (
            <div className="flex items-center justify-center h-40">
              <div className="w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {error && <p className="text-sm text-red-400 text-center mt-8">{error}</p>}
          {!authUser && (
            <div className="text-center py-16">
              <p className="text-stone-400 text-sm mb-2">Sign in to track your Racing Pass progress.</p>
              <p className="text-stone-500 text-xs">XP and rewards sync across all devices.</p>
            </div>
          )}
          {authUser && !loading && !error && data && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
              {data.tiers.map((tier) => (
                <TierCard
                  key={tier.tier}
                  tier={tier}
                  unlocked={tier.tier <= tierReached}
                  isPremium={isPremium}
                  claimedFree={(progress?.claimedFreeTiers ?? []).includes(tier.tier)}
                  claimedPremium={(progress?.claimedPremiumTiers ?? []).includes(tier.tier)}
                  onClaim={handleClaim}
                  claiming={claiming}
                />
              ))}
            </div>
          )}
        </div>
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
