import { useEffect } from 'react';
import { Cloud, CloudRain, CloudSun, Flag, LogIn, Sun, Timer, UserPlus } from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { getTrackDefinition } from '../game/tracks';
import type { AuthUser, SessionFormat, VehicleLoadout, WeatherSetting } from '../game/types';
import { WEATHER_SETTING_OPTIONS } from '../game/weather';
import { EpicShieldIcon, getAuthProviderShortLabel, SocialProviderIcon } from './AuthModal';

interface TitleOverlayProps {
  trackId: string;
  weatherSetting: WeatherSetting;
  onChangeWeather: (next: WeatherSetting) => void;
  sessionFormat: SessionFormat;
  onChangeSessionFormat: (next: SessionFormat) => void;
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  loadout: VehicleLoadout;
  onlineConnected: boolean;
  activeRoomCount: number;
  authUser: AuthUser | null;
  authLoading: boolean;
  authModalOpen: boolean;
  onOpenAuth: (view: 'login' | 'register' | 'account' | 'eos') => void;
  onStartRace: () => void;
  onOpenGarage: () => void;
  onOpenHub: () => void;
  onOpenStore: () => void;
  onOpenPass: () => void;
  onStartSpectate: () => void;
}

function WeatherIcon({ id, className }: { id: WeatherSetting; className?: string }) {
  if (id === 'sunny') return <Sun className={className} />;
  if (id === 'overcast') return <Cloud className={className} />;
  if (id === 'rainy') return <CloudRain className={className} />;
  return <CloudSun className={className} />;
}

export default function TitleOverlay({
  trackId,
  weatherSetting,
  onChangeWeather,
  sessionFormat,
  onChangeSessionFormat,
  playerName,
  onPlayerNameChange,
  loadout,
  onlineConnected,
  activeRoomCount,
  authUser,
  authLoading,
  authModalOpen,
  onOpenAuth,
  onStartRace,
  onOpenGarage,
  onOpenHub,
  onOpenStore,
  onOpenPass,
  onStartSpectate,
}: TitleOverlayProps) {
  const track = getTrackDefinition(trackId);
  const chassis = CHASSIS_SPECS[loadout.chassis];

  // Title-to-start Enter / Space handshake (disabled when auth modal is open or typing)
  useEffect(() => {
    if (authModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStartRace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStartRace, authModalOpen]);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
      {/* Top-Right Driver Account & Epic Online Services Bar */}
      <div className="absolute top-5 right-6 sm:right-10 z-30 pointer-events-auto">
        {authUser ? (
          <button
            type="button"
            data-testid="title-account-pill"
            onClick={() => onOpenAuth('account')}
            className="px-3 py-2 rounded bg-[#140F10]/92 hover:bg-[#1E1618] border border-orange-100/18 hover:border-amber-400/45 transition-colors flex items-center gap-2.5 cursor-pointer shadow-lg"
          >
            <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-[#C81E1E] to-[#D9480F] font-telemetry font-bold text-[11px] text-white">
              {authUser.driverCode}
            </span>
            <span className="text-xs font-semibold text-stone-100 max-w-[140px] truncate">
              {authUser.displayName}
            </span>
            {authUser.epicAccount ? (
              <span className="px-1.5 py-0.5 rounded bg-white/12 border border-white/25 text-[10px] font-telemetry font-semibold text-white flex items-center gap-1">
                <EpicShieldIcon className="w-3 h-3" />
                <span>EOS</span>
              </span>
            ) : authUser.authProvider !== 'local' && authUser.authProvider !== 'epic' ? (
              <span className="px-1.5 py-0.5 rounded bg-white/12 border border-white/25 text-[10px] font-telemetry font-semibold text-white flex items-center gap-1">
                <SocialProviderIcon provider={authUser.authProvider} className="w-3 h-3" />
                <span>{getAuthProviderShortLabel(authUser.authProvider)}</span>
              </span>
            ) : null}
          </button>
        ) : (
          <div className="flex items-center gap-2 bg-[#120D0E]/90 border border-orange-100/15 rounded p-1.5 shadow-lg">
            <button
              type="button"
              disabled={authLoading}
              data-testid="title-login-btn"
              onClick={() => onOpenAuth('login')}
              className="px-3 py-1.5 rounded bg-[#1E1718] hover:bg-[#2C2123] text-xs font-medium text-stone-100 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5 text-amber-400" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              disabled={authLoading}
              data-testid="title-register-btn"
              onClick={() => onOpenAuth('register')}
              className="px-3 py-1.5 rounded bg-gradient-to-r from-[#C81E1E] to-[#D9480F] hover:from-[#DC2626] hover:to-[#F97316] text-xs font-display font-bold text-white flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register</span>
            </button>
            <button
              type="button"
              disabled={authLoading}
              data-testid="title-eos-quick-btn"
              onClick={() => onOpenAuth('eos')}
              title="Sign in or Register with Epic Online Services"
              className="px-2.5 py-1.5 rounded bg-[#1A1A1F] hover:bg-[#282830] border border-white/20 text-[11px] font-telemetry font-semibold text-white flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-60"
            >
              <EpicShieldIcon className="w-3.5 h-3.5" />
              <span>EOS</span>
            </button>
          </div>
        )}
      </div>
      {/* Left-third warm obsidian contrast scrim leaving center-right 3D world fully unobstructed */}
      <div
        className="absolute inset-y-0 left-0 w-full max-w-2xl pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(11,8,9,0.94) 0%, rgba(15,10,11,0.74) 55%, rgba(11,8,9,0) 100%)',
        }}
      />

      {/* Main Left-Third Focal Column */}
      <div className="relative z-10 flex-1 flex flex-col justify-center px-8 sm:px-14 max-w-xl pointer-events-auto">
        {/* Custom Inline SVG Flame-Inspired Motorsport Shield Emblem & Phoenix Racing Lockup */}
        <div className="mb-8">
          <svg
            viewBox="0 0 410 98"
            className="w-full max-w-[388px] h-auto"
            role="img"
            aria-label="Phoenix Racing"
          >
            <defs>
              <linearGradient id="phx-shield-rim" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FDE68A" />
                <stop offset="50%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#DC2626" />
              </linearGradient>
              <linearGradient id="phx-flame-core" x1="50%" y1="100%" x2="50%" y2="0%">
                <stop offset="0%" stopColor="#B91C1C" />
                <stop offset="55%" stopColor="#EA580C" />
                <stop offset="100%" stopColor="#FBBF24" />
              </linearGradient>
              <linearGradient id="phx-divider" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#DC2626" />
                <stop offset="55%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.15" />
              </linearGradient>
            </defs>

            {/* Motorsport Heraldic Shield Outer Rim */}
            <path
              d="M 16 8 L 76 8 L 86 18 L 82 58 L 46 92 L 10 58 L 6 18 Z"
              fill="#140D0E"
              stroke="url(#phx-shield-rim)"
              strokeWidth="3"
              strokeLinejoin="miter"
            />
            {/* Inner Shield Bevel */}
            <path
              d="M 20 14 L 72 14 L 79 21 L 76 55 L 46 84 L 16 55 L 13 21 Z"
              fill="#1D1112"
              stroke="#F59E0B"
              strokeOpacity="0.28"
              strokeWidth="1"
            />

            {/* Outer Crimson Phoenix Wing Plumes */}
            <path
              d="M 46 76 L 23 54 L 19 26 L 34 40 L 29 22 L 42 38 L 46 19 L 50 38 L 63 22 L 58 40 L 73 26 L 69 54 Z"
              fill="#DC2626"
            />
            {/* Mid Ember Orange Rising Flame Layer */}
            <path
              d="M 46 72 L 29 53 L 28 33 L 39 45 L 46 25 L 53 45 L 64 33 L 63 53 Z"
              fill="url(#phx-flame-core)"
            />
            {/* Inner Molten Gold Crown Crest & Center Speed Needle */}
            <path
              d="M 46 66 L 36 52 L 41 44 L 46 31 L 51 44 L 56 52 Z"
              fill="#FBBF24"
            />
            <polygon points="46,41 43,54 46,60 49,54" fill="#FEF3C7" />

            {/* Stacked Brand Wordmark */}
            <text
              x="104"
              y="48"
              fill="#FAF7F5"
              fontFamily="Oxanium, sans-serif"
              fontWeight="800"
              fontSize="42"
              letterSpacing="2.5"
            >
              PHOENIX
            </text>
            <rect x="106" y="56" width="238" height="2.5" fill="url(#phx-divider)" />
            <text
              x="106"
              y="82"
              fill="#F59E0B"
              fontFamily="Oxanium, sans-serif"
              fontWeight="700"
              fontSize="22"
              letterSpacing="9"
            >
              RACING
            </text>
          </svg>
          <p className="mt-3 text-sm text-stone-300 leading-relaxed max-w-md">
            Real-time multiplayer championship racing across 50 global circuits with custom vehicle loadouts, voice comms, and live esports broadcast tools.
          </p>
        </div>

        {/* Active Setup Summary (clean unboxed metadata) */}
        <div className="mb-6 pb-5 border-b border-orange-100/12">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-400">
            <span className="text-stone-100 font-medium">{track.name}</span>
            <span aria-hidden="true">·</span>
            <span>{track.country}</span>
            <span aria-hidden="true">·</span>
            <span>{chassis.name}</span>
            <span aria-hidden="true">·</span>
            <span>
              {onlineConnected ? `${activeRoomCount} Live Servers` : 'Local Championship Grid'}
            </span>
          </div>

          <div className="mt-4 flex items-center gap-3 max-w-xs">
            <label
              htmlFor="driver-callsign"
              className="text-xs font-medium text-stone-400 whitespace-nowrap"
            >
              Driver Name
            </label>
            <input
              id="driver-callsign"
              type="text"
              value={playerName}
              maxLength={20}
              onChange={(e) => onPlayerNameChange(e.target.value)}
              placeholder="Enter callsign"
              className="w-full px-3 py-1.5 text-sm bg-[#161011] border border-orange-100/15 rounded text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
            />
          </div>

          {/* Live Weather Selector (immediately updates 3D circuit atmosphere) */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Track weather">
            <span className="text-xs font-medium text-stone-400 mr-1">Weather</span>
            {WEATHER_SETTING_OPTIONS.map((opt) => {
              const active = weatherSetting === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeWeather(opt.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-stone-950 font-semibold'
                      : 'bg-[#161011] border border-orange-100/14 text-stone-300 hover:bg-[#241A1C] hover:text-white'
                  }`}
                >
                  <WeatherIcon id={opt.id} className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Race Weekend Format Selector: Qualifying + Race vs Direct Race */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Event format">
            <span className="text-xs font-medium text-stone-400 mr-1">Session</span>
            <button
              type="button"
              onClick={() => onChangeSessionFormat('qualifying_race')}
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                sessionFormat === 'qualifying_race'
                  ? 'bg-amber-500 text-stone-950 font-semibold'
                  : 'bg-[#161011] border border-orange-100/14 text-stone-300 hover:bg-[#241A1C] hover:text-white'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>Qualifying + Race</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeSessionFormat('direct_race')}
              className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                sessionFormat === 'direct_race'
                  ? 'bg-amber-500 text-stone-950 font-semibold'
                  : 'bg-[#161011] border border-orange-100/14 text-stone-300 hover:bg-[#241A1C] hover:text-white'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Direct Race</span>
            </button>
          </div>
        </div>

        {/* Primary Action Cluster (<= 3 primary actions + spectate link) */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStartRace();
            }}
            className="px-7 py-3.5 rounded font-display font-bold text-base tracking-wide text-white bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] active:translate-y-px transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {sessionFormat === 'qualifying_race' ? 'Start Qualifying' : 'Race Now'}
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            className="px-5 py-3.5 rounded font-medium text-sm text-stone-100 bg-[#1B1415] hover:bg-[#291D1F] border border-orange-100/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Garage &amp; Tracks
          </button>
          <button
            type="button"
            onClick={onOpenHub}
            className="px-5 py-3.5 rounded font-medium text-sm text-stone-100 bg-[#1B1415] hover:bg-[#291D1F] border border-orange-100/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Multiplayer &amp; Ranks
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenStore}
            className="px-4 py-2 rounded font-medium text-xs text-amber-300 bg-[#1B1415] hover:bg-[#291D1F] border border-amber-500/25 transition-colors whitespace-nowrap cursor-pointer"
          >
            Phoenix Store
          </button>
          <button
            type="button"
            onClick={onOpenPass}
            className="px-4 py-2 rounded font-medium text-xs text-purple-300 bg-[#1B1415] hover:bg-[#291D1F] border border-purple-500/25 transition-colors whitespace-nowrap cursor-pointer"
          >
            Racing Pass
          </button>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={onStartSpectate}
            className="text-sm font-medium text-amber-400 hover:text-amber-300 underline underline-offset-4 transition-colors cursor-pointer"
          >
            Tune into Live Esports Broadcast
          </button>
        </div>
      </div>

      {/* Flat Borderless Control Hint Line in Bottom Safe Margin */}
      <div className="relative z-10 px-8 sm:px-14 pb-5 flex items-center justify-between text-xs text-stone-400">
        <span>
          WASD / Arrows Drive · Space Drift · Shift Boost · B Pit Box · C Camera · N Radar · T Weather · V Voice PTT · Esc Pause
        </span>
      </div>
    </div>
  );
}
