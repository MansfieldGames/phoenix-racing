import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Link2Off,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { TRACKS } from '../game/tracks';
import type { AuthUser, DriverCareerStats, EosConfigSummary, VehicleLoadout } from '../game/types';
import {
  authenticateEpicSandbox,
  getEpicOAuthStartUrl,
  loginAccount,
  logoutAccount,
  registerAccount,
  unlinkEpicAccount,
  updateDriverProfile,
} from '../net/auth';

export type AuthModalInitialView = 'login' | 'register' | 'account' | 'eos_sandbox';

interface AuthModalProps {
  initialView: AuthModalInitialView;
  initialBannerError?: string | null;
  initialBannerNotice?: string | null;
  required?: boolean;
  user: AuthUser | null;
  eosConfig: EosConfigSummary | null;
  currentDriverName: string;
  currentLoadout: VehicleLoadout;
  careerStats?: DriverCareerStats;
  cloudSaveStatus?: {
    syncedAt: string | null;
    syncing: boolean;
    storage: string | null;
  };
  onSyncCloudNow?: () => Promise<void>;
  onAuthChange: (nextUser: AuthUser | null) => void;
  onClose: () => void;
}

export function EpicShieldIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M4 2.5H20V16.2L12 21.5L4 16.2V2.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="miter"
      />
      <path
        d="M8.5 7H15.5V9H10.7V10.8H14.8V12.7H10.7V14.7H15.5V16.7H8.5V7Z"
        fill="currentColor"
      />
    </svg>
  );
}

function deriveCodePreview(name: string): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (clean.slice(0, 3) || 'PHX').padEnd(3, 'X');
}

export default function AuthModal({
  initialView,
  initialBannerError = null,
  initialBannerNotice = null,
  required = false,
  user,
  eosConfig,
  currentDriverName,
  currentLoadout,
  careerStats,
  cloudSaveStatus,
  onSyncCloudNow,
  onAuthChange,
  onClose,
}: AuthModalProps) {
  const [view, setView] = useState<'login' | 'register' | 'account' | 'eos_sandbox'>(
    user && initialView !== 'eos_sandbox' ? 'account' : initialView,
  );
  const [eosMode, setEosMode] = useState<'login' | 'register' | 'link'>(
    user ? 'link' : initialView === 'register' ? 'register' : 'login',
  );

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register form state
  const [regName, setRegName] = useState(
    currentDriverName && currentDriverName !== 'Phoenix Driver' ? currentDriverName : '',
  );
  const [regCode, setRegCode] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // EOS Sandbox form state
  const [eosDisplayName, setEosDisplayName] = useState(
    user?.displayName ||
      (currentDriverName && currentDriverName !== 'Phoenix Driver'
        ? currentDriverName
        : 'EpicRacer'),
  );
  const [eosCustomAccountId, setEosCustomAccountId] = useState('');
  const [showPortalGuide, setShowPortalGuide] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);

  // Account profile editing state
  const [profileName, setProfileName] = useState(user?.displayName ?? currentDriverName);
  const [profileCode, setProfileCode] = useState(user?.driverCode ?? '');

  // Shared UI status state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialBannerError);
  const [notice, setNotice] = useState<string | null>(initialBannerNotice);

  useEffect(() => {
    if (user) {
      setProfileName(user.displayName);
      setProfileCode(user.driverCode);
    }
  }, [user]);

  useEffect(() => {
    if (required) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, required]);

  const eosLiveConfigured = Boolean(eosConfig?.configured);
  const eosSandboxAvailable = eosConfig ? eosConfig.sandboxModeAvailable : true;
  const redirectUri =
    eosConfig?.redirectUri || `${window.location.origin}/api/auth/epic/callback`;
  const eosScopes = eosConfig?.scopes ?? ['basic_profile'];

  const handleLaunchEpicAuth = (mode: 'login' | 'register' | 'link') => {
    setError(null);
    setNotice(null);
    setEosMode(mode);

    if (eosLiveConfigured) {
      setBusy(true);
      window.location.assign(getEpicOAuthStartUrl(mode));
      return;
    }

    if (eosSandboxAvailable) {
      setView('eos_sandbox');
      return;
    }

    setError(
      'Epic Online Services OAuth is not configured on this server yet. Add EOS_CLIENT_ID and EOS_CLIENT_SECRET to .env.',
    );
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!loginEmail.trim() || !loginPassword) {
      setError('Enter both your email address and password.');
      return;
    }

    setBusy(true);
    try {
      const signedIn = await loginAccount({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      onAuthChange(signedIn);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanName = regName.trim();
    if (cleanName.length < 2) {
      setError('Driver callsign must be at least 2 characters.');
      return;
    }
    if (!regEmail.trim()) {
      setError('Please enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const created = await registerAccount({
        email: regEmail.trim(),
        password: regPassword,
        displayName: cleanName,
        driverCode: regCode.trim() || undefined,
        loadout: currentLoadout,
      });
      onAuthChange(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleEpicSandboxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanName = eosDisplayName.trim();
    if (cleanName.length < 2) {
      setError('Enter an Epic Display Name (at least 2 characters).');
      return;
    }

    setBusy(true);
    try {
      const authed = await authenticateEpicSandbox({
        displayName: cleanName,
        epicAccountId: eosCustomAccountId.trim() || undefined,
        mode: eosMode,
        loadout: eosMode === 'link' ? undefined : currentLoadout,
      });
      onAuthChange(authed);
      if (eosMode === 'link') {
        setNotice('Epic Online Services account linked to your Phoenix Racing profile.');
        setView('account');
      } else {
        onClose();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to complete EOS Sandbox sign-in.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setNotice(null);

    if (profileName.trim().length < 2) {
      setError('Driver callsign must be at least 2 characters.');
      return;
    }

    setBusy(true);
    try {
      const updated = await updateDriverProfile({
        displayName: profileName.trim(),
        driverCode: profileCode.trim() || undefined,
        loadout: currentLoadout,
      });
      onAuthChange(updated);
      setNotice('Driver license and garage loadout saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save driver profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkEpic = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const updated = await unlinkEpicAccount();
      onAuthChange(updated);
      setNotice('Epic Online Services account unlinked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlink Epic account.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    setBusy(true);
    try {
      await logoutAccount();
      onAuthChange(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign out.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRedirect = () => {
    void navigator.clipboard?.writeText(redirectUri).then(() => {
      setCopiedRedirect(true);
      window.setTimeout(() => setCopiedRedirect(false), 1800);
    });
  };

  const chassisName = CHASSIS_SPECS[currentLoadout.chassis]?.name ?? currentLoadout.chassis;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#070506]/85 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Phoenix Racing Driver Account and Epic Online Services"
      data-testid="auth-modal"
      onMouseDown={(e) => {
        if (!required && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-[#100C0D] border border-orange-100/15 rounded-md overflow-hidden shadow-2xl my-auto">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-orange-100/10 flex items-center justify-between gap-3 bg-[#150F11]">
          <div className="min-w-0">
            {required && (
              <div className="font-display font-extrabold text-[11px] tracking-[0.25em] text-amber-400 mb-0.5">
                PHOENIX RACING
              </div>
            )}
            <h2 className="font-display font-extrabold text-lg text-white tracking-wide">
              {view === 'account'
                ? 'Driver License'
                : view === 'eos_sandbox'
                  ? 'Epic Online Services'
                  : view === 'register'
                    ? 'Create Driver Account'
                    : 'Driver Sign In'}
            </h2>
            <p className="text-xs text-stone-400 mt-0.5">
              {view === 'account'
                ? 'Cloud garage sync, verified leaderboard tag & EOS link'
                : view === 'eos_sandbox'
                  ? 'Epic Account Services (OAuth 2.0 / OpenID Connect)'
                  : required
                    ? 'Sign in or register a driver license to enter the grid'
                    : 'Sync your garage, callsign, and verified lap records'}
            </p>
          </div>
          {!required && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account modal"
              className="p-2 rounded bg-[#1D1517] hover:bg-[#2B1F21] text-stone-300 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Auth Tab Switcher (Login / Register) */}
        {(view === 'login' || view === 'register') && (
          <div className="px-6 pt-5">
            <div
              className="grid grid-cols-2 gap-1 p-1 bg-[#181213] rounded border border-orange-100/10"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'login'}
                data-testid="auth-tab-login"
                onClick={() => {
                  setView('login');
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 rounded text-xs font-display font-bold tracking-wide transition-colors cursor-pointer ${
                  view === 'login'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'register'}
                data-testid="auth-tab-register"
                onClick={() => {
                  setView('register');
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 rounded text-xs font-display font-bold tracking-wide transition-colors cursor-pointer ${
                  view === 'register'
                    ? 'bg-amber-500 text-stone-950'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                Register
              </button>
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded bg-red-500/12 border border-red-400/35 text-xs text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="p-3 rounded bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-200 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* LOGIN VIEW */}
          {view === 'login' && (
            <div className="space-y-4">
              {/* Epic Online Services Primary Option */}
              <button
                type="button"
                disabled={busy}
                data-testid="eos-login-btn"
                onClick={() => handleLaunchEpicAuth('login')}
                className="w-full px-4 py-3 rounded bg-[#1A1A1F] hover:bg-[#24242B] border border-white/20 hover:border-white/40 text-white transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded bg-white text-[#101014] flex items-center justify-center shrink-0">
                    <EpicShieldIcon className="w-5 h-5" />
                  </span>
                  <span className="text-left">
                    <span className="block font-display font-bold text-sm leading-tight">
                      Continue with Epic Games
                    </span>
                    <span className="block text-[11px] text-stone-400 leading-tight mt-0.5">
                      Epic Online Services (EOS)
                    </span>
                  </span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-telemetry text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                    eosLiveConfigured
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                  }`}
                >
                  {eosLiveConfigured ? 'OAuth 2.0' : 'Sandbox'}
                </span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-orange-100/12" />
                <span className="px-3 text-[11px] uppercase tracking-wider text-stone-500 font-medium">
                  or sign in with email
                </span>
                <div className="flex-1 border-t border-orange-100/12" />
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-3.5" noValidate>
                <div>
                  <label htmlFor="auth-login-email" className="block text-xs text-stone-400 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="auth-login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="driver@phoenixracing.gg"
                    className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="auth-login-password"
                    className="block text-xs text-stone-400 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="auth-login-password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-3 pr-10 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((s) => !s)}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="auth-login-submit"
                  className="w-full py-2.5 px-4 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Sign In to Paddock</span>
                </button>
              </form>

              <p className="text-center text-xs text-stone-400 pt-1">
                New to Phoenix Racing?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setView('register');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-amber-400 hover:text-amber-300 font-medium underline underline-offset-2 cursor-pointer"
                >
                  Create a Driver Account
                </button>
              </p>
            </div>
          )}

          {/* REGISTER VIEW */}
          {view === 'register' && (
            <div className="space-y-4">
              {/* Epic Online Services Register Option */}
              <button
                type="button"
                disabled={busy}
                data-testid="eos-register-btn"
                onClick={() => handleLaunchEpicAuth('register')}
                className="w-full px-4 py-3 rounded bg-[#1A1A1F] hover:bg-[#24242B] border border-white/20 hover:border-white/40 text-white transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
              >
                <span className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded bg-white text-[#101014] flex items-center justify-center shrink-0">
                    <EpicShieldIcon className="w-5 h-5" />
                  </span>
                  <span className="text-left">
                    <span className="block font-display font-bold text-sm leading-tight">
                      Register with Epic Games
                    </span>
                    <span className="block text-[11px] text-stone-400 leading-tight mt-0.5">
                      Instant setup via Epic Online Services (EOS)
                    </span>
                  </span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-telemetry text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                    eosLiveConfigured
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                  }`}
                >
                  {eosLiveConfigured ? 'OAuth 2.0' : 'Sandbox'}
                </span>
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-orange-100/12" />
                <span className="px-3 text-[11px] uppercase tracking-wider text-stone-500 font-medium">
                  or register with email
                </span>
                <div className="flex-1 border-t border-orange-100/12" />
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3" noValidate>
                <div className="grid grid-cols-12 gap-2.5">
                  <div className="col-span-8">
                    <label htmlFor="auth-reg-name" className="block text-xs text-stone-400 mb-1">
                      Driver Callsign
                    </label>
                    <input
                      id="auth-reg-name"
                      type="text"
                      maxLength={24}
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g. A. Navarro"
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div className="col-span-4">
                    <label htmlFor="auth-reg-code" className="block text-xs text-stone-400 mb-1">
                      Tag (3-char)
                    </label>
                    <input
                      id="auth-reg-code"
                      type="text"
                      maxLength={3}
                      value={regCode}
                      onChange={(e) =>
                        setRegCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      placeholder={deriveCodePreview(regName)}
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm font-telemetry uppercase text-amber-400 placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-reg-email" className="block text-xs text-stone-400 mb-1">
                    Email Address
                  </label>
                  <input
                    id="auth-reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="driver@phoenixracing.gg"
                    className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="auth-reg-password"
                      className="block text-xs text-stone-400 mb-1"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="auth-reg-password"
                        type={showRegPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="w-full pl-3 pr-9 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((s) => !s)}
                        aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                      >
                        {showRegPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="auth-reg-confirm"
                      className="block text-xs text-stone-400 mb-1"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="auth-reg-confirm"
                      type={showRegPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={regConfirm}
                      onChange={(e) => setRegConfirm(e.target.value)}
                      placeholder="Repeat password"
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="auth-register-submit"
                  className="w-full py-2.5 px-4 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Create Driver License</span>
                </button>
              </form>

              <p className="text-center text-xs text-stone-400 pt-1">
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-amber-400 hover:text-amber-300 font-medium underline underline-offset-2 cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </div>
          )}

          {/* EOS SANDBOX VIEW (when EOS_CLIENT_ID / EOS_CLIENT_SECRET are not set in .env) */}
          {view === 'eos_sandbox' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setView(user ? 'account' : eosMode === 'register' ? 'register' : 'login');
                }}
                className="text-xs text-stone-400 hover:text-stone-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to {user ? 'Driver License' : 'Sign In'}</span>
              </button>

              <div className="p-3.5 rounded bg-[#18181D] border border-white/15 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-7 h-7 rounded bg-white text-[#101014] flex items-center justify-center shrink-0">
                      <EpicShieldIcon className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="font-display font-bold text-sm text-white leading-tight">
                        Epic Account Services
                      </div>
                      <div className="text-[11px] text-stone-400">
                        {eosMode === 'link'
                          ? 'Link Epic ID to your Phoenix Racing profile'
                          : eosMode === 'register'
                            ? 'Register a new driver via Epic Online Services'
                            : 'Sign in with your Epic Games identity'}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 font-telemetry text-[10px] font-semibold text-amber-300 uppercase">
                    Dev Sandbox
                  </span>
                </div>

                <p className="text-xs text-stone-300 leading-relaxed pt-1">
                  Live EOS OAuth 2.0 (<code className="font-telemetry text-[11px] text-stone-200">epicgames.com/id/authorize</code>) activates automatically once{' '}
                  <code className="font-telemetry text-[11px] text-amber-300">EOS_CLIENT_ID</code> and{' '}
                  <code className="font-telemetry text-[11px] text-amber-300">EOS_CLIENT_SECRET</code> are set in{' '}
                  <code className="font-telemetry text-[11px] text-stone-200">.env</code>. Use the local EOS Sandbox below to test the full flow immediately.
                </p>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-stone-400">Requested scopes:</span>
                  {eosScopes.map((scope) => (
                    <span
                      key={scope}
                      className="px-1.5 py-0.5 rounded bg-white/8 font-telemetry text-[10px] text-stone-200"
                    >
                      {scope}
                    </span>
                  ))}
                </div>
              </div>

              <form onSubmit={handleEpicSandboxSubmit} className="space-y-3" noValidate>
                <div>
                  <label htmlFor="eos-sandbox-name" className="block text-xs text-stone-400 mb-1">
                    Epic Display Name
                  </label>
                  <input
                    id="eos-sandbox-name"
                    type="text"
                    maxLength={24}
                    required
                    value={eosDisplayName}
                    onChange={(e) => setEosDisplayName(e.target.value)}
                    placeholder="e.g. PhoenixApex"
                    className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-white/15 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-white/50"
                  />
                </div>

                <div>
                  <label htmlFor="eos-sandbox-id" className="block text-xs text-stone-400 mb-1">
                    Epic Account ID <span className="text-stone-500">(optional, auto-generated if blank)</span>
                  </label>
                  <input
                    id="eos-sandbox-id"
                    type="text"
                    maxLength={32}
                    value={eosCustomAccountId}
                    onChange={(e) => setEosCustomAccountId(e.target.value)}
                    placeholder="32-char hex EOS Account ID"
                    className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-white/15 font-telemetry text-xs text-stone-200 placeholder:text-stone-500 focus:outline-none focus:border-white/50"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="eos-sandbox-submit"
                  className="w-full py-2.5 px-4 rounded bg-white hover:bg-stone-200 text-[#101014] font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <EpicShieldIcon className="w-4 h-4" />
                  )}
                  <span>
                    {eosMode === 'link'
                      ? 'Authorize & Link Epic Account'
                      : 'Authorize & Continue with EOS'}
                  </span>
                </button>
              </form>

              {/* Collapsible Epic Developer Portal Setup Reference */}
              <div className="border-t border-orange-100/10 pt-3">
                <button
                  type="button"
                  onClick={() => setShowPortalGuide((s) => !s)}
                  className="w-full flex items-center justify-between text-xs text-stone-400 hover:text-stone-200 cursor-pointer"
                >
                  <span>Connect Live Epic Developer Portal Credentials</span>
                  {showPortalGuide ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {showPortalGuide && (
                  <div className="mt-2.5 p-3 rounded bg-[#0B0809] border border-orange-100/10 space-y-2 text-[11px] text-stone-300">
                    <div>
                      1. In Epic Developer Portal → Product Settings → Clients, create a Web Application client with <code className="font-telemetry text-stone-200">basic_profile</code>.
                    </div>
                    <div>
                      2. Add this Authorized Redirect URI:
                      <div className="mt-1 flex items-center gap-1.5">
                        <code className="flex-1 px-2 py-1 rounded bg-[#161113] font-telemetry text-[10px] text-amber-300 truncate">
                          {redirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={handleCopyRedirect}
                          aria-label="Copy redirect URI"
                          className="p-1.5 rounded bg-[#1E1718] hover:bg-[#2C2123] text-stone-200 cursor-pointer shrink-0"
                        >
                          {copiedRedirect ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div>
                      3. Add to <code className="font-telemetry text-stone-200">.env</code> and restart:
                      <pre className="mt-1 p-2 rounded bg-[#161113] font-telemetry text-[10px] text-stone-300 overflow-x-auto">
{`EOS_CLIENT_ID="your_client_id"
EOS_CLIENT_SECRET="your_client_secret"
EOS_DEPLOYMENT_ID="your_deployment_id"`}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ACCOUNT / PROFILE VIEW (signed in) */}
          {view === 'account' && user && (
            <div className="space-y-4">
              {/* Driver Badge Summary */}
              <div className="p-3.5 rounded bg-[#181213] border border-orange-100/12 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded bg-gradient-to-br from-[#C81E1E] to-[#D9480F] flex items-center justify-center font-telemetry font-bold text-sm text-white shrink-0">
                    {user.driverCode}
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-base text-white truncate">
                      {user.displayName}
                    </div>
                    <div className="text-xs text-stone-400 truncate">
                      {user.email || 'Signed in via Epic Online Services'}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-1 rounded bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-medium text-emerald-300 flex items-center gap-1 shrink-0">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Active</span>
                </span>
              </div>

              {/* Editable Driver Profile */}
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div className="grid grid-cols-12 gap-2.5">
                  <div className="col-span-8">
                    <label htmlFor="profile-name" className="block text-xs text-stone-400 mb-1">
                      Driver Callsign
                    </label>
                    <input
                      id="profile-name"
                      type="text"
                      maxLength={24}
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 text-sm text-white focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div className="col-span-4">
                    <label htmlFor="profile-code" className="block text-xs text-stone-400 mb-1">
                      Tag
                    </label>
                    <input
                      id="profile-code"
                      type="text"
                      maxLength={3}
                      value={profileCode}
                      onChange={(e) =>
                        setProfileCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      className="w-full px-3 py-2 rounded bg-[#0D0A0B] border border-orange-100/15 font-telemetry text-sm uppercase text-amber-400 focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-stone-400 bg-[#140F10] border border-orange-100/10 rounded px-3 py-2">
                  <span>Synced Garage Vehicle</span>
                  <span className="text-stone-200 font-medium">
                    #{currentLoadout.raceNumber} · {chassisName}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 px-4 rounded bg-[#241B1C] hover:bg-[#322527] border border-orange-100/15 text-stone-100 font-medium text-xs cursor-pointer disabled:opacity-60"
                >
                  Save Profile &amp; Sync Garage
                </button>
              </form>

              {/* Cloudflare D1 Cloud Save & Career Stats */}
              {careerStats && (
                <div
                  className="p-3.5 rounded bg-[#140F10] border border-orange-500/25 space-y-2.5"
                  data-testid="cloud-save-card"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Cloud className="w-4 h-4 text-amber-400 shrink-0" />
                      <div>
                        <div className="font-display font-bold text-xs text-white leading-tight">
                          Cloud Save
                        </div>
                        <div className="text-[10px] text-stone-400">
                          {cloudSaveStatus?.storage === 'cloudflare-d1'
                            ? 'Cloudflare D1 Database'
                            : cloudSaveStatus?.storage === 'local-file'
                              ? 'Local Dev Store'
                              : 'Auto-Sync Active'}
                          {cloudSaveStatus?.syncedAt
                            ? ` · ${new Date(cloudSaveStatus.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    {onSyncCloudNow && (
                      <button
                        type="button"
                        disabled={busy || cloudSaveStatus?.syncing}
                        onClick={() => {
                          setError(null);
                          void onSyncCloudNow()
                            .then(() => setNotice('Cloud save synced to Cloudflare D1.'))
                            .catch((e) =>
                              setError(e instanceof Error ? e.message : 'Cloud sync failed.'),
                            );
                        }}
                        className="px-2.5 py-1 rounded bg-[#23191B] hover:bg-[#312326] border border-orange-100/15 text-[10px] font-telemetry font-bold text-amber-300 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${cloudSaveStatus?.syncing ? 'animate-spin' : ''}`}
                        />
                        <span>{cloudSaveStatus?.syncing ? 'SYNCING' : 'SYNC NOW'}</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    <div className="p-1.5 rounded bg-[#0D0A0B] border border-orange-100/10">
                      <div className="text-[9px] text-stone-400 uppercase">Races</div>
                      <div className="font-telemetry font-bold text-xs text-white mt-0.5">
                        {careerStats.races}
                      </div>
                    </div>
                    <div className="p-1.5 rounded bg-[#0D0A0B] border border-orange-100/10">
                      <div className="text-[9px] text-stone-400 uppercase">Wins</div>
                      <div className="font-telemetry font-bold text-xs text-amber-400 mt-0.5">
                        {careerStats.wins}
                      </div>
                    </div>
                    <div className="p-1.5 rounded bg-[#0D0A0B] border border-orange-100/10">
                      <div className="text-[9px] text-stone-400 uppercase">Podiums</div>
                      <div className="font-telemetry font-bold text-xs text-emerald-300 mt-0.5">
                        {careerStats.podiums}
                      </div>
                    </div>
                    <div className="p-1.5 rounded bg-[#0D0A0B] border border-orange-100/10">
                      <div className="text-[9px] text-stone-400 uppercase">Track PBs</div>
                      <div className="font-telemetry font-bold text-xs text-stone-200 mt-0.5">
                        {Object.keys(careerStats.bestLapsByTrack).length}/{TRACKS.length}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Epic Online Services Connection Section */}
              <div className="p-3.5 rounded bg-[#16161B] border border-white/15 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <EpicShieldIcon className="w-4 h-4 text-white" />
                    <span className="font-display font-bold text-xs text-white tracking-wide">
                      Epic Online Services (EOS)
                    </span>
                  </div>
                  {user.epicAccount ? (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 font-telemetry text-[10px] text-emerald-300 uppercase">
                      {user.epicAccount.sandboxMode ? 'Linked · Sandbox' : 'Linked · Live'}
                    </span>
                  ) : (
                    <span className="text-[11px] text-stone-400">Not linked</span>
                  )}
                </div>

                {user.epicAccount ? (
                  <div className="space-y-2">
                    <div className="text-xs text-stone-300 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-stone-400">Epic Display Name</span>
                        <span className="font-medium text-white">
                          {user.epicAccount.displayName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-stone-400">EOS Account ID</span>
                        <span className="font-telemetry text-[11px] text-stone-300 truncate max-w-[190px]">
                          {user.epicAccount.accountId}
                        </span>
                      </div>
                    </div>

                    {user.hasPassword ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleUnlinkEpic}
                        className="w-full py-1.5 px-3 rounded bg-[#231B1C] hover:bg-red-950/60 border border-red-400/25 text-xs text-red-200 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Link2Off className="w-3.5 h-3.5" />
                        <span>Unlink Epic Account</span>
                      </button>
                    ) : (
                      <div className="text-[11px] text-stone-400 flex items-center gap-1.5 pt-0.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>Primary sign-in provider for this driver license.</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-stone-400">
                      Link your Epic Games account for cross-session EOS identity and verified leaderboard flair.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      data-testid="eos-link-btn"
                      onClick={() => handleLaunchEpicAuth('link')}
                      className="w-full py-2 px-3 rounded bg-white hover:bg-stone-200 text-[#101014] font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>
                        Link Epic Games Account {eosLiveConfigured ? '(OAuth 2.0)' : '(Sandbox)'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Sign Out */}
              <div className="pt-1 border-t border-orange-100/10">
                <button
                  type="button"
                  disabled={busy}
                  data-testid="auth-logout-btn"
                  onClick={handleLogout}
                  className="w-full py-2 px-4 rounded bg-transparent hover:bg-red-500/10 border border-orange-100/12 hover:border-red-400/35 text-xs text-stone-300 hover:text-red-200 font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
