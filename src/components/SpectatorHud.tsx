import { useEffect, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Mic,
  MicOff,
  Play,
  Radio,
  Volume2,
  VolumeX,
  X,
} from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { formatGap, formatLapTime } from '../game/physics';
import { EMPTY_RACE_FLAG } from '../game/raceFlags';
import { BROADCAST_CAMERA_PRESETS } from '../game/replay';
import { getTrackDefinition } from '../game/tracks';
import type { BroadcastCameraMode, RaceFlagState, RacerTelemetry } from '../game/types';
import type { VoiceStatusSnapshot } from '../net/voiceChat';
import RaceFlagBadge from './RaceFlagBadge';
import TrackMinimap from './TrackMinimap';

interface SpectatorHudProps {
  trackId: string;
  racers: RacerTelemetry[];
  focusedRacer: RacerTelemetry | null;
  raceElapsedMs: number;
  raceFlag?: RaceFlagState;
  broadcastCameraMode: BroadcastCameraMode;
  autoDirector: boolean;
  autoDirectorReason: string | null;
  audioMuted: boolean;
  voiceStatus: VoiceStatusSnapshot;
  roomName: string;
  onSelectCamera: (mode: BroadcastCameraMode) => void;
  onToggleAutoDirector: () => void;
  onSelectDriver: (driverId: string) => void;
  onToggleMute: () => void;
  onToggleVoiceMute: () => void;
  onJoinRace: () => void;
  onExitBroadcast: () => void;
}

const CAMERA_PRESETS = BROADCAST_CAMERA_PRESETS.map((p) => ({
  id: p.id,
  label: p.shortLabel,
}));

const TIRE_BADGE_LETTER: Record<string, { letter: string; color: string }> = {
  soft: { letter: 'S', color: '#EF4444' },
  medium: { letter: 'M', color: '#EAB308' },
  drift: { letter: 'D', color: '#F97316' },
  rally: { letter: 'R', color: '#38BDF8' },
};

export default function SpectatorHud({
  trackId,
  racers,
  focusedRacer,
  raceElapsedMs,
  raceFlag = EMPTY_RACE_FLAG,
  broadcastCameraMode,
  autoDirector,
  autoDirectorReason,
  audioMuted,
  voiceStatus,
  roomName,
  onSelectCamera,
  onToggleAutoDirector,
  onSelectDriver,
  onToggleMute,
  onToggleVoiceMute,
  onJoinRace,
  onExitBroadcast,
}: SpectatorHudProps) {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showTower, setShowTower] = useState(true);
  const [showMap, setShowMap] = useState(true);

  const track = getTrackDefinition(trackId);
  const leader = racers[0];
  const currentLap = leader ? Math.min(leader.lap, track.laps) : 1;

  // Keyboard shortcuts for Esports Directors: H toggles clean feed, 1-6 switch drivers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'KeyH') {
        setDockCollapsed((v) => !v);
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (racers[idx]) {
          onSelectDriver(racers[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [racers, onSelectDriver]);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* TOP BAR: Compact Esports World Feed Header */}
      <div className="fixed top-4 left-4 right-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0 pointer-events-auto">
          <div className="bg-[#110D0E]/92 border border-orange-100/14 rounded px-3.5 py-2 flex items-center gap-3">
            <span className="px-1.5 py-0.5 rounded-sm bg-red-600 text-[10px] font-display font-bold tracking-wider text-white">
              LIVE
            </span>
            <span className="font-display font-bold text-sm text-stone-100 whitespace-nowrap">
              {roomName}
            </span>
            <span className="text-stone-500 text-xs" aria-hidden="true">·</span>
            <span className="text-xs text-stone-300 whitespace-nowrap">
              {track.name} ({track.code})
            </span>
            <span className="text-stone-500 text-xs" aria-hidden="true">·</span>
            <span className="text-xs font-telemetry text-amber-400 whitespace-nowrap">
              LAP {currentLap}/{track.laps}
            </span>
            <span className="hidden md:inline text-xs font-telemetry text-stone-400 whitespace-nowrap">
              {formatLapTime(raceElapsedMs)}
            </span>
          </div>
          <RaceFlagBadge flagState={raceFlag} variant="compact" />
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => setShowTower((v) => !v)}
            aria-label={showTower ? 'Hide timing tower' : 'Show timing tower'}
            className="h-9 px-3 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-xs text-stone-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {showTower ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>Tower</span>
          </button>

          <button
            type="button"
            onClick={onToggleVoiceMute}
            aria-label={voiceStatus.muted ? 'Enable caster voice mic' : 'Mute caster voice mic'}
            className="h-9 px-3 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-xs text-stone-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {voiceStatus.muted ? (
              <MicOff className="w-3.5 h-3.5 text-stone-400" />
            ) : (
              <Mic className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>Comms</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={audioMuted ? 'Unmute broadcast audio' : 'Mute broadcast audio'}
            className="h-9 w-9 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center justify-center cursor-pointer"
          >
            {audioMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onJoinRace}
            className="h-9 px-3.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Drive Grid</span>
          </button>

          <button
            type="button"
            onClick={onExitBroadcast}
            aria-label="Exit spectator broadcast"
            className="h-9 w-9 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-stone-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* LEFT TIMING TOWER (Interactive Driver Switcher) */}
      {showTower && (
        <aside
          aria-label="Live race timing tower"
          className="fixed top-16 left-4 w-[244px] bg-[#110D0E]/90 border border-orange-100/14 rounded overflow-hidden pointer-events-auto"
        >
          <div className="px-3 py-2 border-b border-orange-100/10 flex items-center justify-between text-[11px] font-semibold tracking-wider text-stone-400">
            <span>TIMING TOWER</span>
            <span>INTERVAL</span>
          </div>
          <div className="divide-y divide-orange-100/8">
            {racers.map((r) => {
              const isSelected = focusedRacer?.id === r.id;
              const tire = TIRE_BADGE_LETTER[r.loadout.tires] ?? TIRE_BADGE_LETTER.soft;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectDriver(r.id)}
                  className={`w-full px-3 py-2 flex items-center justify-between text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-orange-500/20 text-white' : 'hover:bg-white/5 text-stone-200'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 font-telemetry text-xs font-bold text-amber-400/90">
                      {r.position}
                    </span>
                    <span
                      className="w-1.5 h-4 rounded-xs shrink-0"
                      style={{ backgroundColor: r.loadout.primaryColor }}
                    />
                    <span className="font-display font-bold text-xs tracking-wide">
                      {r.code}
                    </span>
                    <span className="text-[11px] text-stone-400 truncate max-w-[78px]">
                      {r.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="text-[10px] font-telemetry font-bold"
                      style={{ color: tire.color }}
                      title={`Tire compound: ${r.loadout.tires}`}
                    >
                      {tire.letter}
                    </span>
                    <span className="font-telemetry text-[11px] text-stone-300 w-14 text-right">
                      {r.position === 1 ? 'LEAD' : formatGap(r.gapToLeaderMs)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          {autoDirector && autoDirectorReason && (
            <div className="px-3 py-1.5 bg-[#1B1314] border-t border-orange-100/10 text-[11px] text-amber-300 truncate">
              Director: {autoDirectorReason}
            </div>
          )}
        </aside>
      )}

      {/* TOP-RIGHT BELOW BAR: Compact Broadcast Minimap */}
      {showMap && (
        <div className="fixed top-16 right-4 p-2 rounded bg-[#110D0E]/88 border border-orange-100/14">
          <TrackMinimap
            trackId={trackId}
            racers={racers}
            focusedDriverId={focusedRacer?.id ?? null}
            width={156}
            height={120}
            yellowSector={raceFlag.flag === 'yellow' ? raceFlag.sector : null}
          />
        </div>
      )}

      {/* COLLAPSIBLE BOTTOM ESPORTS DIRECTOR DOCK */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[min(920px,94vw)] flex flex-col items-center pointer-events-auto transition-transform duration-200"
        style={{ transform: dockCollapsed ? 'translateY(calc(100% - 26px))' : 'translateY(0)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-label={dockCollapsed ? 'Show broadcast controls' : 'Hide broadcast controls'}
          className="px-3.5 py-1 rounded-t bg-[#110D0E]/94 border border-b-0 border-orange-100/15 text-[11px] font-medium text-stone-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Show Director Dock [H]' : 'Hide Director Dock [H]'}</span>
        </button>

        <div className="w-full bg-[#110D0E]/94 border border-orange-100/15 rounded p-3 flex flex-col gap-3">
          {/* Focused Driver Live Telemetry Strip */}
          {focusedRacer && (
            <div className="flex flex-wrap items-center justify-between gap-4 pb-2.5 border-b border-orange-100/10">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="w-2.5 h-9 rounded-xs shrink-0"
                  style={{ backgroundColor: focusedRacer.loadout.primaryColor }}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display font-bold text-base text-white">
                      P{focusedRacer.position} {focusedRacer.name}
                    </span>
                    <span className="text-xs text-stone-400">
                      #{focusedRacer.loadout.raceNumber} · {CHASSIS_SPECS[focusedRacer.loadout.chassis].name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-telemetry text-stone-400 mt-0.5">
                    <span>S1 {formatLapTime(focusedRacer.sectorTimesMs[0])}</span>
                    <span>S2 {formatLapTime(focusedRacer.sectorTimesMs[1])}</span>
                    <span>Best {formatLapTime(focusedRacer.bestLapMs)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-5">
                <div className="text-right">
                  <div className="text-[10px] text-stone-400">SPEED</div>
                  <div className="font-display font-bold text-xl text-white font-telemetry leading-none">
                    {Math.round(focusedRacer.speed * 3.6)} <span className="text-xs font-normal text-stone-400">km/h</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-stone-400">GEAR</div>
                  <div className="font-display font-bold text-xl text-amber-400 font-telemetry leading-none">
                    {focusedRacer.gear}
                  </div>
                </div>

                {/* Live Throttle / Brake / ERS Bars */}
                <div className="flex flex-col gap-1 w-28">
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-7 text-stone-400">THR</span>
                    <div className="flex-1 h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 origin-left"
                        style={{ transform: `scaleX(${focusedRacer.throttle})` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-7 text-stone-400">BRK</span>
                    <div className="flex-1 h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-red-500 origin-left"
                        style={{ transform: `scaleX(${focusedRacer.brake})` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-7 text-stone-400">ERS</span>
                    <div className="flex-1 h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-orange-400 origin-left"
                        style={{ transform: `scaleX(${focusedRacer.boostCharge})` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Broadcast Camera Switcher & Auto-Director Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-stone-400 mr-1 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-orange-400" />
                Camera
              </span>
              {CAMERA_PRESETS.map((preset) => {
                const active = broadcastCameraMode === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectCamera(preset.id)}
                    className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-stone-950 font-semibold'
                        : 'bg-[#1D1617] text-stone-300 hover:bg-[#2A1F21]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleAutoDirector}
                className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  autoDirector
                    ? 'bg-orange-500/20 border border-orange-400/50 text-amber-300'
                    : 'bg-[#1D1617] border border-orange-100/10 text-stone-300 hover:bg-[#2A1F21]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Auto-Director {autoDirector ? 'On' : 'Off'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMap((v) => !v)}
                className="px-3 py-1.5 rounded text-xs font-medium bg-[#1D1617] border border-orange-100/10 text-stone-300 hover:bg-[#2A1F21] cursor-pointer whitespace-nowrap"
              >
                {showMap ? 'Hide Map' : 'Show Map'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
