import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  Pause,
  Play,
  Radio,
  RotateCcw,
  RotateCw,
  SkipBack,
  Volume2,
  VolumeX,
} from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { formatGap, formatLapTime } from '../game/physics';
import { EMPTY_RACE_FLAG } from '../game/raceFlags';
import { BROADCAST_CAMERA_PRESETS, REPLAY_SPEED_OPTIONS } from '../game/replay';
import { getTrackDefinition } from '../game/tracks';
import type {
  BroadcastCameraMode,
  RaceFlagState,
  RaceReplayData,
  RacerTelemetry,
  ReplayPlaybackSpeed,
} from '../game/types';
import RaceFlagBadge from './RaceFlagBadge';
import TrackMinimap from './TrackMinimap';

interface ReplayHudProps {
  replayData: RaceReplayData;
  racers: RacerTelemetry[];
  focusedRacer: RacerTelemetry | null;
  replayTimeMs: number;
  raceFlag?: RaceFlagState;
  isPlaying: boolean;
  playbackSpeed: ReplayPlaybackSpeed;
  broadcastCameraMode: BroadcastCameraMode;
  autoDirector: boolean;
  autoDirectorReason: string | null;
  audioMuted: boolean;
  onTogglePlay: () => void;
  onSeek: (timeMs: number) => void;
  onStepBy: (deltaMs: number) => void;
  onRestartReplay: () => void;
  onChangeSpeed: (speed: ReplayPlaybackSpeed) => void;
  onSelectCamera: (mode: BroadcastCameraMode) => void;
  onToggleAutoDirector: () => void;
  onSelectDriver: (driverId: string) => void;
  onToggleMute: () => void;
  onBackToResults: () => void;
}

const TIRE_BADGE_LETTER: Record<string, { letter: string; color: string }> = {
  soft: { letter: 'S', color: '#EF4444' },
  medium: { letter: 'M', color: '#EAB308' },
  drift: { letter: 'D', color: '#F97316' },
  rally: { letter: 'R', color: '#38BDF8' },
};

export default function ReplayHud({
  replayData,
  racers,
  focusedRacer,
  replayTimeMs,
  raceFlag = EMPTY_RACE_FLAG,
  isPlaying,
  playbackSpeed,
  broadcastCameraMode,
  autoDirector,
  autoDirectorReason,
  audioMuted,
  onTogglePlay,
  onSeek,
  onStepBy,
  onRestartReplay,
  onChangeSpeed,
  onSelectCamera,
  onToggleAutoDirector,
  onSelectDriver,
  onToggleMute,
  onBackToResults,
}: ReplayHudProps) {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [showTower, setShowTower] = useState(true);
  const [showMap, setShowMap] = useState(true);

  const track = getTrackDefinition(replayData.trackId);
  const leader = racers[0];
  const currentLap = leader ? Math.min(leader.lap, track.laps) : 1;
  const durationMs = Math.max(1, replayData.durationMs);
  const progressPct = Math.min(100, Math.max(0, (replayTimeMs / durationMs) * 100));

  // Replay keyboard shortcuts: Space play/pause, Left/Right skip, H cinema mode, 1-6 switch driver, Esc return to results
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        onTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        onStepBy(-3000);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        onStepBy(3000);
      } else if (e.code === 'KeyH') {
        setDockCollapsed((v) => !v);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        onBackToResults();
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (racers[idx]) {
          onSelectDriver(racers[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [racers, onTogglePlay, onStepBy, onSelectDriver, onBackToResults]);

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* TOP BAR: Compact Replay Broadcast Header */}
      <div className="fixed top-4 left-4 right-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0 pointer-events-auto">
          <div className="bg-[#110D0E]/92 border border-orange-100/15 rounded px-3.5 py-2 flex items-center gap-3">
            <span className="px-1.5 py-0.5 rounded-sm bg-gradient-to-r from-[#C81E1E] to-[#EA580C] text-[10px] font-display font-bold tracking-wider text-white flex items-center gap-1">
              <Film className="w-3 h-3" />
              <span>REPLAY</span>
            </span>
            <span className="font-display font-bold text-sm text-stone-100 whitespace-nowrap">
              {track.name} ({track.code})
            </span>
            <span className="text-stone-500 text-xs" aria-hidden="true">·</span>
            <span className="text-xs font-telemetry text-amber-400 whitespace-nowrap">
              LAP {currentLap}/{track.laps}
            </span>
            <span className="hidden sm:inline text-stone-500 text-xs" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-xs font-telemetry text-stone-200 whitespace-nowrap">
              {formatLapTime(replayTimeMs)} <span className="text-stone-500">/ {formatLapTime(durationMs)}</span>
            </span>
            <span className="hidden md:inline text-[11px] font-telemetry text-orange-300 bg-orange-500/15 border border-orange-400/30 px-1.5 py-0.5 rounded-xs">
              {playbackSpeed}x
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
            onClick={() => setShowMap((v) => !v)}
            className="h-9 px-3 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-xs text-stone-200 cursor-pointer whitespace-nowrap"
          >
            {showMap ? 'Hide Map' : 'Show Map'}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={audioMuted ? 'Unmute replay audio' : 'Mute replay audio'}
            className="h-9 w-9 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-stone-200 flex items-center justify-center cursor-pointer"
          >
            {audioMuted ? <VolumeX className="w-4 h-4 text-red-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onBackToResults}
            className="h-9 px-3.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Results</span>
          </button>
        </div>
      </div>

      {/* LEFT TIMING TOWER (Interactive Driver Focus Switcher) */}
      {showTower && (
        <aside
          aria-label="Replay race timing tower"
          className="fixed top-16 left-4 w-[244px] bg-[#110D0E]/90 border border-orange-100/14 rounded overflow-hidden pointer-events-auto"
        >
          <div className="px-3 py-2 border-b border-orange-100/10 flex items-center justify-between text-[11px] font-semibold tracking-wider text-stone-400">
            <span>REPLAY ORDER</span>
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
                    isSelected ? 'bg-orange-500/22 text-white' : 'hover:bg-white/5 text-stone-200'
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
                      {r.isLocal ? `${r.name} ★` : r.name}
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

      {/* TOP-RIGHT MINIMAP */}
      {showMap && (
        <div className="fixed top-16 right-4 p-2 rounded bg-[#110D0E]/88 border border-orange-100/14">
          <TrackMinimap
            trackId={replayData.trackId}
            racers={racers}
            focusedDriverId={focusedRacer?.id ?? null}
            width={156}
            height={120}
            yellowSector={raceFlag.flag === 'yellow' ? raceFlag.sector : null}
          />
        </div>
      )}

      {/* COLLAPSIBLE UNIFIED BOTTOM REPLAY DIRECTOR DOCK */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[min(960px,95vw)] flex flex-col items-center pointer-events-auto transition-transform duration-200"
        style={{ transform: dockCollapsed ? 'translateY(calc(100% - 26px))' : 'translateY(0)' }}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          aria-label={dockCollapsed ? 'Show replay controls' : 'Hide replay controls'}
          className="px-3.5 py-1 rounded-t bg-[#110D0E]/94 border border-b-0 border-orange-100/15 text-[11px] font-medium text-stone-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Show Replay Controls [H]' : 'Hide Replay Controls [H]'}</span>
        </button>

        <div className="w-full bg-[#110D0E]/94 border border-orange-100/15 rounded p-3 flex flex-col gap-2.5">
          {/* Focused Driver Telemetry Row */}
          {focusedRacer && (
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-orange-100/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2 h-8 rounded-xs shrink-0"
                  style={{ backgroundColor: focusedRacer.loadout.primaryColor }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-display font-bold text-sm text-white truncate">
                      P{focusedRacer.position} {focusedRacer.name}
                    </span>
                    <span className="text-[11px] text-stone-400 whitespace-nowrap">
                      #{focusedRacer.loadout.raceNumber} · {CHASSIS_SPECS[focusedRacer.loadout.chassis].name}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-telemetry text-stone-400">
                    <span>S1 {formatLapTime(focusedRacer.sectorTimesMs[0])}</span>
                    <span>S2 {formatLapTime(focusedRacer.sectorTimesMs[1])}</span>
                    <span>Best {formatLapTime(focusedRacer.bestLapMs)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <div className="text-right">
                  <div className="text-[10px] text-stone-400">SPEED</div>
                  <div className="font-display font-bold text-lg text-white font-telemetry leading-none">
                    {Math.round(focusedRacer.speed * 3.6)}{' '}
                    <span className="text-[11px] font-normal text-stone-400">km/h</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-stone-400">GEAR</div>
                  <div className="font-display font-bold text-lg text-amber-400 font-telemetry leading-none">
                    {focusedRacer.gear}
                  </div>
                </div>
                <div className="flex flex-col gap-1 w-24">
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-6 text-stone-400">THR</span>
                    <div className="flex-1 h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-emerald-400 origin-left"
                        style={{ transform: `scaleX(${focusedRacer.throttle})` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-6 text-stone-400">BRK</span>
                    <div className="flex-1 h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                      <div
                        className="h-full bg-red-500 origin-left"
                        style={{ transform: `scaleX(${focusedRacer.brake})` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-telemetry">
                    <span className="w-6 text-stone-400">ERS</span>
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

          {/* Timeline Scrubber + Lap Markers */}
          <div className="flex flex-col gap-1.5">
            <div className="relative h-6 flex items-center">
              <div className="w-full h-2 rounded-full bg-[#241A1C] overflow-hidden relative">
                <div
                  className="h-full bg-gradient-to-r from-[#C81E1E] via-[#EA580C] to-[#FBBF24]"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              {/* Lap Tick Indicators */}
              {replayData.lapMarkers.map((marker) => {
                const leftPct = Math.min(99, Math.max(0, (marker.timeMs / durationMs) * 100));
                return (
                  <span
                    key={marker.lap}
                    aria-hidden="true"
                    style={{ left: `${leftPct}%` }}
                    className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3.5 rounded-xs bg-amber-400/90 border border-[#110D0E] z-10"
                  />
                );
              })}
              <input
                type="range"
                min={0}
                max={durationMs}
                step={50}
                value={Math.round(replayTimeMs)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Replay timeline scrubber"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
              />
            </div>

            {/* Quick Lap Jump Buttons & Time Readout */}
            <div className="flex items-center justify-between gap-2 text-[11px] font-telemetry">
              <div className="flex items-center gap-1.5 flex-wrap">
                {replayData.lapMarkers.map((marker) => (
                  <button
                    key={marker.lap}
                    type="button"
                    onClick={() => onSeek(marker.timeMs)}
                    className="px-2 py-0.5 rounded bg-[#1C1416] hover:bg-[#2A1F21] border border-orange-100/12 text-stone-300 hover:text-amber-300 cursor-pointer"
                  >
                    {marker.lap === 1 ? 'Start' : `Lap ${marker.lap}`}
                  </button>
                ))}
              </div>
              <span className="text-stone-400">
                {formatLapTime(replayTimeMs)} / {formatLapTime(durationMs)}
              </span>
            </div>
          </div>

          {/* Transport, Playback Speed, and Broadcast Camera Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            {/* Transport + Speed */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onRestartReplay}
                aria-label="Restart replay from beginning"
                title="Restart Replay"
                className="h-8 w-8 rounded bg-[#1D1617] hover:bg-[#2A1F21] border border-orange-100/12 text-stone-200 flex items-center justify-center cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onStepBy(-5000)}
                aria-label="Rewind 5 seconds"
                title="-5s"
                className="h-8 px-2 rounded bg-[#1D1617] hover:bg-[#2A1F21] border border-orange-100/12 text-stone-200 text-[11px] font-telemetry flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>5s</span>
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                className="h-8 px-3.5 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStepBy(5000)}
                aria-label="Skip forward 5 seconds"
                title="+5s"
                className="h-8 px-2 rounded bg-[#1D1617] hover:bg-[#2A1F21] border border-orange-100/12 text-stone-200 text-[11px] font-telemetry flex items-center gap-1 cursor-pointer"
              >
                <span>5s</span>
                <RotateCw className="w-3 h-3" />
              </button>

              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-orange-100/10">
                {REPLAY_SPEED_OPTIONS.map((spd) => {
                  const active = playbackSpeed === spd;
                  return (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => onChangeSpeed(spd)}
                      className={`h-7 px-2 rounded text-[11px] font-telemetry cursor-pointer transition-colors ${
                        active
                          ? 'bg-orange-500/25 border border-orange-400/60 text-amber-300 font-bold'
                          : 'bg-[#1A1315] text-stone-400 hover:text-stone-200 hover:bg-[#261D1F]'
                      }`}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Broadcast Camera Switcher + Auto-Director */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-stone-400 mr-0.5 flex items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-orange-400" />
              </span>
              {BROADCAST_CAMERA_PRESETS.map((preset) => {
                const active = broadcastCameraMode === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectCamera(preset.id)}
                    className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-stone-950 font-semibold'
                        : 'bg-[#1D1617] text-stone-300 hover:bg-[#2A1F21]'
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onToggleAutoDirector}
                className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                  autoDirector
                    ? 'bg-orange-500/20 border border-orange-400/50 text-amber-300'
                    : 'bg-[#1D1617] border border-orange-100/10 text-stone-300 hover:bg-[#2A1F21]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Auto</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
