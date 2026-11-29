import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Cloud,
  CloudRain,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Fuel,
  Map as MapIcon,
  Mic,
  MicOff,
  Pause,
  Sun,
  Timer,
  Tv,
  Volume2,
  VolumeX,
  Wrench,
} from './Icons';
import { getFuelUnit } from '../game/fuel';
import { TIRE_SPECS } from '../game/loadouts';
import { formatGap, formatLapTime } from '../game/physics';
import { PIT_TIRE_OPTIONS } from '../game/pitStop';
import { QUALIFYING_LAPS } from '../game/qualifying';
import { EMPTY_RACE_FLAG } from '../game/raceFlags';
import { getUpcomingCorner, signedTrackDistanceMeters } from '../game/trackAnalysis';
import { getBakedTrack, getTrackDefinition } from '../game/tracks';
import type {
  PlayerCameraMode,
  RaceFlagState,
  RacerTelemetry,
  TireId,
  WeatherCondition,
  WeatherSetting,
} from '../game/types';
import { WEATHER_SPECS } from '../game/weather';
import type { VoiceStatusSnapshot } from '../net/voiceChat';
import RaceFlagBadge from './RaceFlagBadge';
import TrackMinimap, { type MinimapViewMode } from './TrackMinimap';

interface RacingHudProps {
  trackId: string;
  raceLaps?: number;
  sessionMode?: 'race' | 'qualifying';
  qualifyingRemainingMs?: number;
  poleTimeMs?: number | null;
  qualifiedGridPosition?: number | null;
  racers: RacerTelemetry[];
  localRacer: RacerTelemetry | null;
  raceElapsedMs: number;
  countdownSec: number;
  playerCameraMode: PlayerCameraMode;
  activeWeather: WeatherCondition;
  weatherSetting: WeatherSetting;
  weatherGripPct: number;
  pitRequested?: boolean;
  pitTargetTire?: TireId;
  pitServiceProgress?: number;
  pitServiceRemainingMs?: number;
  inPitEntryZone?: boolean;
  raceFlag?: RaceFlagState;
  audioMuted: boolean;
  voiceStatus: VoiceStatusSnapshot;
  roomCode: string | null;
  onCycleCamera: () => void;
  onCycleWeather: () => void;
  onTogglePitRequest?: () => void;
  onSelectPitTire?: (tire: TireId) => void;
  onToggleMute: () => void;
  onToggleVoiceMute: () => void;
  onOpenPause: () => void;
  onSwitchToSpectate: () => void;
  onEndQualifying?: () => void;
}

const CAM_LABELS: Record<PlayerCameraMode, string> = {
  chase: 'Chase',
  hood: 'Hood',
  far_chase: 'Wide',
};

function formatSessionClock(ms: number): string {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function RacingHud({
  trackId,
  raceLaps,
  sessionMode = 'race',
  qualifyingRemainingMs = 0,
  poleTimeMs = null,
  qualifiedGridPosition = null,
  racers,
  localRacer,
  raceElapsedMs,
  countdownSec,
  playerCameraMode,
  activeWeather,
  weatherSetting,
  weatherGripPct,
  pitRequested = false,
  pitTargetTire = 'soft',
  pitServiceProgress = 0,
  pitServiceRemainingMs = 0,
  inPitEntryZone = false,
  raceFlag = EMPTY_RACE_FLAG,
  audioMuted,
  voiceStatus,
  roomCode,
  onCycleCamera,
  onCycleWeather,
  onTogglePitRequest,
  onSelectPitTire,
  onToggleMute,
  onToggleVoiceMute,
  onOpenPause,
  onSwitchToSpectate,
  onEndQualifying,
}: RacingHudProps) {
  const [mapMode, setMapMode] = useState<MinimapViewMode>('full');
  const isQualifying = sessionMode === 'qualifying';

  // Keyboard shortcut [N] switches between Full Circuit map and rotating Corner Radar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (!e.repeat && e.code === 'KeyN') {
        setMapMode((prev) => (prev === 'full' ? 'radar' : 'full'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const track = getTrackDefinition(trackId);
  const bakedTrack = useMemo(() => getBakedTrack(trackId), [trackId]);
  const speedKmh = localRacer ? Math.round(localRacer.speed * 3.6) : 0;
  const gear = localRacer ? localRacer.gear : 1;
  const rpm = localRacer ? localRacer.rpm : 2100;
  const rpmRatio = Math.min(1, Math.max(0, (rpm - 1800) / 7700));
  const boostPct = localRacer ? Math.round(localRacer.boostCharge * 100) : 100;
  const tireLifePct = localRacer ? Math.round(localRacer.tireWear ?? 100) : 100;
  const damagePct = localRacer ? Math.round(localRacer.damage ?? 0) : 0;
  const chassisHealthPct = Math.max(0, 100 - damagePct);
  const fuelCapacity = localRacer && localRacer.fuelCapacity > 0 ? localRacer.fuelCapacity : 90;
  const fuelRemaining = localRacer ? Math.max(0, localRacer.fuel ?? fuelCapacity) : fuelCapacity;
  const fuelRatio = Math.min(1, Math.max(0, fuelRemaining / fuelCapacity));
  const fuelPct = Math.round(fuelRatio * 100);
  const fuelUnit = getFuelUnit(localRacer?.loadout.engine ?? 'v10_ers');
  const fuelPerLapEst = Math.max(0.5, localRacer?.fuelPerLapEst ?? 7);
  const fuelLapsLeft = fuelRemaining / fuelPerLapEst;
  const pitState = localRacer?.pitState ?? 'none';
  const fittedTireId: TireId = localRacer?.loadout.tires ?? 'soft';
  const fittedTireShort =
    PIT_TIRE_OPTIONS.find((opt) => opt.id === fittedTireId)?.short ??
    TIRE_SPECS[fittedTireId].name.toUpperCase();
  const targetTireOption =
    PIT_TIRE_OPTIONS.find((opt) => opt.id === pitTargetTire) ?? PIT_TIRE_OPTIONS[0];
  const totalSessionLaps = isQualifying ? QUALIFYING_LAPS : (raceLaps ?? track.laps);
  const raceLapsRemaining = Math.max(0, totalSessionLaps - Math.max(0, localRacer?.totalProgress ?? 0));
  const fuelStarved = fuelRemaining <= 0.05;
  const fuelCritical = fuelStarved || fuelRatio < 0.1 || (!isQualifying && fuelLapsLeft < 0.75);
  const fuelLow =
    fuelCritical ||
    fuelRatio < 0.22 ||
    (!isQualifying && fuelLapsLeft < Math.max(1.0, raceLapsRemaining - 0.15));
  const needsPitSoon = !isQualifying && (tireLifePct < 40 || damagePct > 30 || fuelLow);
  const showPitBanner =
    !isQualifying &&
    countdownSec === 0 &&
    (pitState !== 'none' ||
      pitRequested ||
      (inPitEntryZone && (tireLifePct < 55 || damagePct > 22 || fuelLow)));
  const lapCurrent = localRacer ? Math.min(localRacer.lap, totalSessionLaps) : 1;
  const currentLapMs = localRacer ? Math.max(0, raceElapsedMs - localRacer.currentLapStartMs) : 0;

  const upcomingCorner = useMemo(() => {
    if (!localRacer) return null;
    return getUpcomingCorner(trackId, localRacer.trackT);
  }, [trackId, localRacer]);

  // Nearest rivals ahead and behind on track relative to local player
  const nearbyRivals = useMemo(() => {
    if (!localRacer || racers.length < 2) return { ahead: null, behind: null };
    let ahead: { racer: RacerTelemetry; distM: number } | null = null;
    let behind: { racer: RacerTelemetry; distM: number } | null = null;

    for (const r of racers) {
      if (r.id === localRacer.id) continue;
      const distM = signedTrackDistanceMeters(localRacer.trackT, r.trackT, bakedTrack.totalLength);
      if (distM >= 0 && (!ahead || distM < ahead.distM)) {
        ahead = { racer: r, distM };
      } else if (distM < 0 && (!behind || Math.abs(distM) < Math.abs(behind.distM))) {
        behind = { racer: r, distM };
      }
    }
    return { ahead, behind };
  }, [localRacer, racers, bakedTrack.totalLength]);

  // SVG Tachometer arc geometry
  const arcRadius = 56;
  const arcCircumference = Math.PI * arcRadius; // semi-circle
  const dashOffset = arcCircumference * (1 - rpmRatio);

  const cornerBadgeClass =
    upcomingCorner?.corner.severity === 'hairpin'
      ? 'text-red-400'
      : upcomingCorner?.corner.severity === 'medium'
        ? 'text-amber-300'
        : 'text-stone-300';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Center Countdown Light Banner (only while counting down) */}
      {countdownSec > 0 && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 flex flex-col items-center">
          <div className="px-6 py-3 rounded bg-[#110D0E]/92 border border-orange-100/15 flex items-center gap-3">
            {[1, 2, 3].map((idx) => (
              <span
                key={idx}
                className="w-5 h-5 rounded-full border border-orange-100/20"
                style={{
                  backgroundColor: countdownSec >= idx ? '#EF4444' : '#261D1E',
                }}
              />
            ))}
            <span className="ml-2 font-display font-extrabold text-3xl text-stone-100 font-telemetry">
              {countdownSec}
            </span>
          </div>
        </div>
      )}

      {/* TOP-CENTER: Qualifying Session Clock & Pole Target Bar */}
      {isQualifying && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 px-4 py-2 rounded bg-[#110D0E]/92 border border-amber-500/35 flex items-center gap-4 text-xs"
          data-testid="hud-qualifying-banner"
        >
          <div className="flex items-center gap-1.5 font-display font-extrabold tracking-wider text-amber-400">
            <Timer className="w-3.5 h-3.5" />
            <span>QUALIFYING</span>
          </div>
          <span aria-hidden="true" className="text-stone-600">·</span>
          <span className="font-telemetry font-bold text-stone-100">
            {formatSessionClock(qualifyingRemainingMs)}
          </span>
          {poleTimeMs !== null && (
            <>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="text-stone-400">
                Pole{' '}
                <span className="font-telemetry font-semibold text-emerald-300">
                  {formatLapTime(poleTimeMs)}
                </span>
              </span>
            </>
          )}
        </div>
      )}

      {/* TOP-CENTER: Live Pit Lane & Pit Box Service Banner */}
      {showPitBanner && (
        <div
          className="fixed top-5 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded bg-[#110D0E]/94 border border-amber-500/45 flex flex-col items-center gap-2 text-xs min-w-[300px] pointer-events-auto"
          data-testid="hud-pit-banner"
        >
          {pitState === 'servicing' ? (
            <>
              <div className="w-full flex items-center justify-between gap-4">
                <div className="flex items-center gap-1.5 font-display font-extrabold tracking-wider text-amber-400">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>PIT BOX SERVICE</span>
                </div>
                <span className="font-telemetry font-bold text-sm text-white">
                  {(pitServiceRemainingMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="w-full h-2 bg-[#261D1E] rounded-sm overflow-hidden">
                <div
                  className="h-full origin-left bg-gradient-to-r from-[#EA580C] via-[#F59E0B] to-[#34D399]"
                  style={{ transform: `scaleX(${Math.min(1, Math.max(0.03, pitServiceProgress))})` }}
                />
              </div>
              <div className="w-full flex items-center justify-between text-[11px] text-stone-300 font-telemetry">
                <span>Fitting {targetTireOption.label}</span>
                <span>
                  Fuel {fuelRemaining.toFixed(1)}{fuelUnit} · Tires {tireLifePct}% · Hull {chassisHealthPct}%
                </span>
              </div>
              {onSelectPitTire && pitServiceProgress < 0.65 && (
                <div className="w-full flex items-center gap-1 pt-1 border-t border-orange-100/10">
                  {PIT_TIRE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectPitTire(opt.id);
                      }}
                      className={`flex-1 py-1 rounded text-[10px] font-telemetry font-bold cursor-pointer ${
                        pitTargetTire === opt.id
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-[#1D1517] text-stone-300 hover:bg-[#2B1F22]'
                      }`}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : pitState === 'entering' ? (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 font-display font-extrabold tracking-wider text-amber-400">
                <Wrench className="w-3.5 h-3.5" />
                <span>PIT ENTRY</span>
              </div>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="font-telemetry text-stone-200">LIMITER 72 KM/H</span>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="font-telemetry text-amber-300">{targetTireOption.label}</span>
            </div>
          ) : pitState === 'exiting' ? (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 font-display font-extrabold tracking-wider text-emerald-400">
                <Flag className="w-3.5 h-3.5" />
                <span>PIT EXIT</span>
              </div>
              <span aria-hidden="true" className="text-stone-600">·</span>
              <span className="font-telemetry text-stone-200">
                FRESH {fittedTireShort} · MERGING TO TRACK
              </span>
            </div>
          ) : pitRequested ? (
            <>
              <div className="w-full flex items-center justify-between gap-4">
                <div className="flex items-center gap-1.5 font-display font-extrabold tracking-wider text-amber-400">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>BOX THIS LAP</span>
                </div>
                {onTogglePitRequest && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onTogglePitRequest();
                    }}
                    className="px-2 py-0.5 rounded bg-[#23191B] hover:bg-[#312326] text-[10px] font-telemetry text-stone-300 cursor-pointer"
                  >
                    Cancel [B]
                  </button>
                )}
              </div>
              {onSelectPitTire && (
                <div className="w-full flex items-center gap-1">
                  {PIT_TIRE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectPitTire(opt.id);
                      }}
                      title={`${opt.label} — ${opt.hint}`}
                      className={`flex-1 py-1 px-1.5 rounded text-[10px] font-telemetry font-bold cursor-pointer ${
                        pitTargetTire === opt.id
                          ? 'bg-amber-500 text-stone-950'
                          : 'bg-[#1D1517] text-stone-300 hover:bg-[#2B1F22]'
                      }`}
                    >
                      {opt.short}
                    </button>
                  ))}
                </div>
              )}
              <div className="text-[10px] text-stone-400">
                Stay left at pit entry before start/finish · Auto-pits on entry
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <span className="font-display font-bold text-amber-300">
                PIT LANE OPEN LEFT
              </span>
              <span className="font-telemetry text-stone-300">
                Fuel {fuelRemaining.toFixed(1)}{fuelUnit} · Tires {tireLifePct}% · Hull {chassisHealthPct}%
              </span>
              {onTogglePitRequest && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onTogglePitRequest();
                  }}
                  className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 font-display font-bold text-[11px] cursor-pointer"
                >
                  Box [B]
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* TOP-LEFT: Motorsport Position & Timing Cluster + Live Qualifying Grid Tower */}
      <div className="fixed top-5 left-5 flex flex-col gap-2 w-[238px]">
        <div className="bg-[#110D0E]/88 border border-orange-100/14 rounded px-4 py-3">
          <div className="flex items-baseline justify-between gap-4">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold tracking-wider text-stone-400">
                {isQualifying ? 'GRID' : 'POS'}
              </span>
              <span
                className="font-display font-extrabold text-4xl leading-none text-amber-400 font-telemetry"
                data-testid="hud-position"
              >
                {localRacer ? localRacer.position : 1}
              </span>
              <span className="text-sm text-stone-400 font-telemetry">/{Math.max(1, racers.length)}</span>
            </div>

            <div className="text-right">
              <div className="text-[11px] font-semibold tracking-wider text-stone-400">
                {isQualifying ? 'HOT LAP' : 'LAP'}
              </div>
              <div className="font-display font-bold text-xl leading-none text-stone-100 font-telemetry">
                {lapCurrent}
                <span className="text-sm text-stone-400">/{totalSessionLaps}</span>
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-orange-100/10 flex items-center justify-between text-xs">
            <span className="text-stone-400 truncate pr-2">{track.name}</span>
            <span className="font-telemetry text-stone-100 font-semibold shrink-0">
              {formatLapTime(currentLapMs)}
            </span>
          </div>

          <div className="mt-1 flex items-center justify-between text-[11px] text-stone-400">
            <span>Best {formatLapTime(localRacer?.bestLapMs)}</span>
            <span className="font-telemetry text-amber-300/90">
              {isQualifying
                ? localRacer?.bestLapMs
                  ? localRacer.position === 1
                    ? 'POLE'
                    : formatGap(localRacer.gapToLeaderMs)
                  : 'NO TIME'
                : localRacer
                  ? formatGap(localRacer.gapToLeaderMs)
                  : 'LEADER'}
            </span>
          </div>

          {!isQualifying && qualifiedGridPosition !== null && raceElapsedMs < 7500 && (
            <div className="mt-1.5 pt-1.5 border-t border-orange-100/10 flex items-center justify-between text-[11px] text-stone-400">
              <span>Qualified Grid</span>
              <span className="font-telemetry font-semibold text-amber-300">
                Started P{qualifiedGridPosition}
              </span>
            </div>
          )}
        </div>

        {/* Live Motorsport Race Flag Board (Yellow / Blue / Checkered / Green) */}
        <RaceFlagBadge flagState={raceFlag} variant="hud" />

        {/* Live Provisional Qualifying Timing Tower */}
        {isQualifying && racers.length > 0 && (
          <div className="bg-[#110D0E]/86 border border-orange-100/14 rounded overflow-hidden">
            <div className="px-3 py-1.5 bg-[#161012] border-b border-orange-100/10 flex items-center justify-between text-[10px] text-stone-400">
              <span className="font-semibold tracking-wider">PROVISIONAL GRID</span>
              <span className="font-telemetry">FASTEST LAP</span>
            </div>
            <div className="divide-y divide-orange-100/8">
              {racers.map((r) => (
                <div
                  key={r.id}
                  className={`px-3 py-1 flex items-center justify-between text-[11px] ${
                    r.isLocal ? 'bg-orange-500/18 text-white font-semibold' : 'text-stone-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-telemetry w-5 text-stone-400">P{r.position}</span>
                    <span
                      className="w-1.5 h-3 rounded-xs shrink-0"
                      style={{ backgroundColor: r.loadout.primaryColor }}
                    />
                    <span className="font-telemetry truncate">{r.code}</span>
                  </div>
                  <span
                    className={`font-telemetry text-[11px] ${
                      r.position === 1 && r.bestLapMs ? 'text-emerald-300' : 'text-stone-300'
                    }`}
                  >
                    {r.bestLapMs ? formatLapTime(r.bestLapMs) : 'OUT LAP'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Compact Utility Square Controls */}
      <div className="fixed top-5 right-5 flex items-center gap-2 pointer-events-auto">
        {isQualifying && onEndQualifying && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onEndQualifying();
            }}
            data-testid="hud-lock-grid"
            className="h-10 px-3.5 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Lock Grid</span>
          </button>
        )}
        {roomCode && !isQualifying && (
          <span className="px-2.5 py-2 rounded bg-[#110D0E]/88 border border-orange-100/14 text-xs font-telemetry text-stone-300">
            Room {roomCode}
          </span>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleWeather();
          }}
          aria-label={`Weather: ${WEATHER_SPECS[activeWeather].label} (${weatherGripPct}% grip). Click to cycle weather`}
          title={`Weather: ${WEATHER_SPECS[activeWeather].label}${weatherSetting === 'dynamic' ? ' (Dynamic)' : ''} · Grip ${weatherGripPct}% [T]`}
          className="h-10 px-3 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          data-testid="hud-weather"
        >
          {activeWeather === 'rainy' ? (
            <CloudRain className="w-4 h-4 text-sky-400" />
          ) : activeWeather === 'overcast' ? (
            <Cloud className="w-4 h-4 text-stone-300" />
          ) : (
            <Sun className="w-4 h-4 text-amber-400" />
          )}
          <span>{WEATHER_SPECS[activeWeather].label}</span>
          <span className="font-telemetry text-[11px] text-stone-400">
            {weatherGripPct}%
          </span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onCycleCamera();
          }}
          aria-label={`Switch camera (${CAM_LABELS[playerCameraMode]})`}
          title={`Camera: ${CAM_LABELS[playerCameraMode]} [C]`}
          className="h-10 px-3 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
        >
          <Camera className="w-4 h-4 text-orange-400" />
          <span>{CAM_LABELS[playerCameraMode]}</span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onSwitchToSpectate();
          }}
          aria-label="Open Esports Broadcast Camera"
          title="Esports Broadcast Mode"
          className="h-10 w-10 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center justify-center cursor-pointer"
        >
          <Tv className="w-4 h-4" />
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={audioMuted ? 'Unmute game audio' : 'Mute game audio'}
          title="Audio [M]"
          className="h-10 w-10 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center justify-center cursor-pointer"
        >
          {audioMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onOpenPause();
          }}
          aria-label="Pause race"
          title="Pause [Esc]"
          className="h-10 w-10 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center justify-center cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* BOTTOM-LEFT: Dynamic SVG Track Mini-Map + Corner Callout + Voice Comms */}
      <div className="fixed bottom-5 left-5 flex flex-col gap-2 w-[224px]">
        <div
          className="rounded bg-[#110D0E]/90 border border-orange-100/15 overflow-hidden"
          data-testid="hud-minimap"
        >
          {/* Mini-Map Telemetry Header: Upcoming Corner + Mode Toggle */}
          <div className="px-2.5 py-1.5 border-b border-orange-100/10 flex items-center justify-between gap-2 bg-[#161012]">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-telemetry text-[10px] font-bold text-stone-400">
                {track.code}
              </span>
              {upcomingCorner && (
                <span
                  className={`flex items-center gap-1 font-telemetry text-[11px] font-bold ${cornerBadgeClass}`}
                  title={`Next corner: Turn ${upcomingCorner.corner.number} (${upcomingCorner.corner.direction === 'R' ? 'Right' : 'Left'})`}
                >
                  {upcomingCorner.corner.direction === 'R' ? (
                    <CornerUpRight className="w-3 h-3 shrink-0" />
                  ) : (
                    <CornerUpLeft className="w-3 h-3 shrink-0" />
                  )}
                  <span>T{upcomingCorner.corner.number}</span>
                  <span className="text-stone-400 font-normal">{upcomingCorner.distanceM}m</span>
                </span>
              )}
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setMapMode((prev) => (prev === 'full' ? 'radar' : 'full'));
              }}
              aria-label={mapMode === 'full' ? 'Switch to dynamic corner radar' : 'Switch to full circuit map'}
              title="Toggle Full Map / Corner Radar [N]"
              className="pointer-events-auto px-1.5 py-0.5 rounded bg-[#23191B] hover:bg-orange-500/25 border border-orange-100/12 text-[10px] font-telemetry text-stone-200 hover:text-amber-300 flex items-center gap-1 cursor-pointer shrink-0"
            >
              {mapMode === 'radar' ? (
                <>
                  <Compass className="w-3 h-3 text-amber-400" />
                  <span>RADAR</span>
                </>
              ) : (
                <>
                  <MapIcon className="w-3 h-3 text-orange-400" />
                  <span>FULL</span>
                </>
              )}
            </button>
          </div>

          {/* Dynamic SVG Circuit & Racer Positions */}
          <div className="px-2 py-1.5 flex items-center justify-center bg-[#0D0A0B]/70">
            <TrackMinimap
              trackId={trackId}
              racers={racers}
              focusedDriverId={localRacer?.id ?? null}
              width={206}
              height={146}
              mode={mapMode}
              showCorners
              showSectors
              showPositionTags
              yellowSector={raceFlag.flag === 'yellow' ? raceFlag.sector : null}
            />
          </div>

          {/* Relative Rival Proximity Footer */}
          <div className="px-2.5 py-1.5 border-t border-orange-100/10 flex items-center justify-between gap-2 text-[10px] font-telemetry bg-[#140F10]">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span className="text-emerald-400">▲</span>
              {nearbyRivals.ahead ? (
                <>
                  <span
                    className="w-1.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: nearbyRivals.ahead.racer.loadout.primaryColor }}
                  />
                  <span className="text-stone-200 font-bold">{nearbyRivals.ahead.racer.code}</span>
                  <span className="text-stone-400">+{Math.round(nearbyRivals.ahead.distM)}m</span>
                </>
              ) : (
                <span className="text-stone-500">CLEAR</span>
              )}
            </div>

            <div className="flex items-center gap-1.5 min-w-0 truncate">
              {nearbyRivals.behind ? (
                <>
                  <span className="text-stone-400">{Math.round(nearbyRivals.behind.distM)}m</span>
                  <span className="text-stone-200 font-bold">{nearbyRivals.behind.racer.code}</span>
                  <span
                    className="w-1.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: nearbyRivals.behind.racer.loadout.primaryColor }}
                  />
                </>
              ) : (
                <span className="text-stone-500">CLEAR</span>
              )}
              <span className="text-orange-400">▼</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleVoiceMute();
          }}
          aria-label={voiceStatus.muted ? 'Enable voice chat microphone' : 'Mute voice chat microphone'}
          className="pointer-events-auto px-3 py-2 rounded bg-[#110D0E]/88 hover:bg-[#22191B] border border-orange-100/15 flex items-center justify-between gap-3 text-xs cursor-pointer"
        >
          <span className="flex items-center gap-2 text-stone-200">
            {voiceStatus.muted ? (
              <MicOff className="w-3.5 h-3.5 text-stone-400" />
            ) : (
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>
              {voiceStatus.speaking
                ? 'Transmitting'
                : voiceStatus.muted
                  ? 'Voice Muted'
                  : voiceStatus.mode === 'ptt'
                    ? 'Hold [V] Talk'
                    : 'Open Mic'}
            </span>
          </span>
          <span className="w-10 h-1.5 rounded-sm bg-[#261D1E] overflow-hidden">
            <span
              className="block h-full bg-emerald-400 transition-transform duration-75 origin-left"
              style={{ transform: `scaleX(${voiceStatus.muted ? 0 : Math.max(0.08, voiceStatus.inputLevel)})` }}
            />
          </span>
        </button>
      </div>

      {/* BOTTOM-RIGHT: Sculpted Racing Tachometer, Speedometer, Gear & ERS Boost */}
      <div className="fixed bottom-5 right-5 bg-[#110D0E]/90 border border-orange-100/14 rounded px-4 py-3 w-[238px]">
        <div className="flex items-end justify-between">
          <div className="relative w-[132px] h-[74px]">
            <svg viewBox="0 0 132 74" className="w-full h-full overflow-visible">
              {/* Background RPM semi-arc */}
              <path
                d="M 10 66 A 56 56 0 0 1 122 66"
                fill="none"
                stroke="#261D1E"
                strokeWidth="8"
                strokeLinecap="butt"
              />
              {/* Active RPM arc (Gold -> Ember Orange -> Crimson Redline) */}
              <path
                d="M 10 66 A 56 56 0 0 1 122 66"
                fill="none"
                stroke={rpmRatio > 0.84 ? '#EF4444' : rpmRatio > 0.56 ? '#F97316' : '#F59E0B'}
                strokeWidth="8"
                strokeLinecap="butt"
                strokeDasharray={arcCircumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-x-0 bottom-0 text-center">
              <div
                className="font-display font-extrabold text-4xl leading-none text-stone-50 font-telemetry"
                data-testid="hud-speed"
              >
                {speedKmh}
              </div>
              <div className="text-[10px] tracking-widest text-stone-400 mt-0.5">KM/H</div>
            </div>
          </div>

          <div className="flex flex-col items-end pb-1">
            <span className="text-[10px] tracking-wider text-stone-400">GEAR</span>
            <span className="font-display font-extrabold text-3xl leading-none text-amber-400 font-telemetry">
              {gear}
            </span>
            <span className="mt-1 text-[11px] font-telemetry text-stone-400">
              {Math.round(rpm / 100) / 10}k
            </span>
          </div>
        </div>

        {/* ERS / Nitro Boost Bar */}
        <div className="mt-2.5 pt-2 border-t border-orange-100/10">
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-stone-400 font-medium">
              {localRacer?.isBoosting ? 'BOOST ACTIVE' : localRacer?.isDrifting ? 'DRIFT REGEN' : 'BOOST [SHIFT]'}
            </span>
            <span className="font-telemetry text-stone-200">{boostPct}%</span>
          </div>
          <div className="w-full h-2 bg-[#261D1E] rounded-sm overflow-hidden">
            <div
              className="h-full origin-left transition-transform duration-75"
              style={{
                transform: `scaleX(${boostPct / 100})`,
                background: localRacer?.isBoosting
                  ? 'linear-gradient(90deg, #DC2626 0%, #F97316 65%, #FDE68A 100%)'
                  : 'linear-gradient(90deg, #EA580C 0%, #F59E0B 100%)',
              }}
            />
          </div>
        </div>

        {/* Motorsport Segmented Fuel Gauge */}
        <div
          className="mt-2.5 pt-2 border-t border-orange-100/10"
          data-testid="hud-fuel-gauge"
        >
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span
              className={`flex items-center gap-1.5 font-medium ${
                fuelStarved
                  ? 'text-red-400 font-bold animate-pulse'
                  : fuelCritical
                    ? 'text-red-400 font-bold'
                    : fuelLow
                      ? 'text-amber-300 font-semibold'
                      : 'text-stone-300'
              }`}
            >
              <Fuel
                className={`w-3.5 h-3.5 ${
                  fuelCritical ? 'text-red-400' : fuelLow ? 'text-amber-400' : 'text-amber-400'
                }`}
              />
              <span>
                {fuelStarved
                  ? 'EMPTY · LIMP'
                  : fuelCritical
                    ? 'CRITICAL FUEL'
                    : fuelLow
                      ? 'LOW FUEL'
                      : fuelUnit === 'kWh'
                        ? 'ENERGY'
                        : 'FUEL'}
              </span>
            </span>
            <span
              className={`font-telemetry font-bold ${
                fuelCritical ? 'text-red-400' : fuelLow ? 'text-amber-300' : 'text-stone-100'
              }`}
              data-testid="hud-fuel-value"
            >
              {fuelRemaining.toFixed(1)} {fuelUnit}
            </span>
          </div>

          {/* 10-Segment Precision Fuel Bar with E / ½ / F Scale */}
          <div className="grid grid-cols-10 gap-0.5 h-2">
            {Array.from({ length: 10 }, (_, idx) => {
              const segStart = idx * 0.1;
              const segFill = Math.min(1, Math.max(0, (fuelRatio - segStart) / 0.1));
              const segColor =
                idx < 2
                  ? '#EF4444'
                  : idx < 4
                    ? '#F59E0B'
                    : '#10B981';
              return (
                <div
                  key={idx}
                  className="h-full bg-[#261D1E] rounded-[1px] overflow-hidden"
                >
                  <div
                    className="h-full origin-left transition-transform duration-100"
                    style={{
                      transform: `scaleX(${segFill})`,
                      backgroundColor: segColor,
                    }}
                  />
                </div>
              );
            })}
          </div>

          <div className="mt-1 flex items-center justify-between text-[9px] font-telemetry text-stone-400">
            <span className={fuelCritical ? 'text-red-400 font-bold' : ''}>E</span>
            <span className="text-stone-300">
              {fuelPct}% · ~{fuelLapsLeft.toFixed(1)} {fuelLapsLeft < 1.05 ? 'LAP' : 'LAPS'}
            </span>
            <span>F</span>
          </div>
        </div>

        {/* Tire Life, Chassis Health & Pit Box Trigger (Race Mode) */}
        {!isQualifying && (
          <div className="mt-2.5 pt-2 border-t border-orange-100/10 flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="text-stone-400 font-telemetry">TIRE · {fittedTireShort}</span>
                  <span
                    className={`font-telemetry font-bold ${
                      tireLifePct < 35
                        ? 'text-red-400'
                        : tireLifePct < 65
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                    data-testid="hud-tire-wear"
                  >
                    {tireLifePct}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#261D1E] rounded-sm overflow-hidden">
                  <div
                    className="h-full origin-left transition-transform duration-150"
                    style={{
                      transform: `scaleX(${tireLifePct / 100})`,
                      backgroundColor:
                        tireLifePct < 35 ? '#EF4444' : tireLifePct < 65 ? '#F59E0B' : '#10B981',
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="text-stone-400 font-telemetry">CHASSIS</span>
                  <span
                    className={`font-telemetry font-bold ${
                      chassisHealthPct < 55
                        ? 'text-red-400'
                        : chassisHealthPct < 80
                          ? 'text-amber-300'
                          : 'text-emerald-300'
                    }`}
                    data-testid="hud-chassis-health"
                  >
                    {chassisHealthPct}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#261D1E] rounded-sm overflow-hidden">
                  <div
                    className="h-full origin-left transition-transform duration-150"
                    style={{
                      transform: `scaleX(${chassisHealthPct / 100})`,
                      backgroundColor:
                        chassisHealthPct < 55 ? '#EF4444' : chassisHealthPct < 80 ? '#F59E0B' : '#10B981',
                    }}
                  />
                </div>
              </div>
            </div>

            {onTogglePitRequest && (
              <button
                type="button"
                tabIndex={-1}
                disabled={pitState !== 'none'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePitRequest();
                }}
                data-testid="hud-box-button"
                title="Request pit stop on main straight left lane [B]"
                className={`pointer-events-auto w-full py-1.5 px-2.5 rounded text-[11px] font-display font-bold flex items-center justify-between cursor-pointer transition-colors disabled:cursor-default ${
                  pitState !== 'none'
                    ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                    : pitRequested
                      ? 'bg-amber-500 text-stone-950'
                      : needsPitSoon
                        ? 'bg-[#2B1716] hover:bg-[#3A1E1C] border border-amber-500/60 text-amber-300'
                        : 'bg-[#1D1517] hover:bg-[#2A1E21] border border-orange-100/12 text-stone-200'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>
                    {pitState !== 'none'
                      ? pitState === 'servicing'
                        ? 'SERVICING IN BOX'
                        : 'IN PIT LANE'
                      : pitRequested
                        ? `BOXING · ${targetTireOption.short}`
                        : needsPitSoon
                          ? 'BOX RECOMMENDED'
                          : 'PIT STOP'}
                  </span>
                </span>
                <span className="font-telemetry text-[10px] opacity-80">
                  {pitState !== 'none'
                    ? `${localRacer?.pitStops ?? 0} STOP${(localRacer?.pitStops ?? 0) === 1 ? '' : 'S'}`
                    : '[B]'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
