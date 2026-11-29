import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Play, SkipForward, X } from './Icons';
import { CHASSIS_SPECS } from '../game/loadouts';
import { formatLapTime } from '../game/physics';
import { getTrackLoadingArt } from '../game/trackLoadingArt';
import { getTrackDefinition, TRACKS } from '../game/tracks';
import type { VehicleLoadout, WeatherSetting } from '../game/types';
import { getEffectiveWeatherGrip, WEATHER_SPECS } from '../game/weather';
import TrackArtBackdrop from './TrackArtBackdrop';
import TrackMinimap from './TrackMinimap';

import { QUALIFYING_LAPS } from '../game/qualifying';

interface TrackLoadingScreenProps {
  trackId: string;
  loadout: VehicleLoadout;
  weatherSetting?: WeatherSetting;
  startingGridPosition?: number | null;
  mode: 'qualifying' | 'race' | 'broadcast' | 'preview';
  durationMs?: number;
  onComplete: () => void;
  onSelectTrack?: (nextTrackId: string) => void;
  onLaunchRace?: () => void;
}

export default function TrackLoadingScreen({
  trackId,
  loadout,
  weatherSetting = 'sunny',
  startingGridPosition = null,
  mode,
  durationMs = 1550,
  onComplete,
  onSelectTrack,
  onLaunchRace,
}: TrackLoadingScreenProps) {
  const [progress, setProgress] = useState(mode === 'preview' ? 1 : 0);
  const [zoomActive, setZoomActive] = useState(false);

  const track = getTrackDefinition(trackId);
  const art = getTrackLoadingArt(trackId);
  const chassis = CHASSIS_SPECS[loadout.chassis];

  // Trigger subtle cinematic scale settle after mount
  useEffect(() => {
    const id = requestAnimationFrame(() => setZoomActive(true));
    return () => cancelAnimationFrame(id);
  }, [trackId]);

  // Smooth loading progress bar for race / broadcast launch
  useEffect(() => {
    if (mode === 'preview') {
      setProgress(1);
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const ratio = Math.min(1, (now - start) / durationMs);
      // Smooth ease-out progression
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgress(eased);
      if (ratio >= 1) {
        onComplete();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, durationMs, onComplete, trackId]);

  // Keyboard shortcuts: Space/Enter skips loading; Left/Right cycles tracks in preview mode; Esc closes preview
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode === 'preview') {
        if (e.code === 'Escape') {
          e.preventDefault();
          onComplete();
        } else if ((e.code === 'ArrowRight' || e.code === 'KeyD') && onSelectTrack) {
          e.preventDefault();
          const idx = TRACKS.findIndex((t) => t.id === trackId);
          onSelectTrack(TRACKS[(idx + 1) % TRACKS.length].id);
        } else if ((e.code === 'ArrowLeft' || e.code === 'KeyA') && onSelectTrack) {
          e.preventDefault();
          const idx = TRACKS.findIndex((t) => t.id === trackId);
          onSelectTrack(TRACKS[(idx - 1 + TRACKS.length) % TRACKS.length].id);
        }
      } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        onComplete();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onComplete, onSelectTrack, trackId]);

  const handleStepTrack = (delta: number) => {
    if (!onSelectTrack) return;
    const idx = TRACKS.findIndex((t) => t.id === trackId);
    const next = TRACKS[(idx + delta + TRACKS.length) % TRACKS.length];
    setZoomActive(false);
    onSelectTrack(next.id);
  };

  const weatherPreview =
    weatherSetting === 'dynamic' ? WEATHER_SPECS.overcast : WEATHER_SPECS[weatherSetting];
  const gripPercent = Math.round(
    track.gripMultiplier * getEffectiveWeatherGrip(weatherPreview, loadout.tires) * 100,
  );
  const progressPct = Math.round(progress * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B090A] select-none overflow-hidden flex flex-col justify-between"
      role="status"
      aria-live="polite"
      aria-label={`Loading ${track.name}`}
    >
      {/* Full-bleed atmospheric circuit loading artwork */}
      <div className="absolute inset-0">
        <TrackArtBackdrop
          trackId={trackId}
          animate={zoomActive}
          className="w-full h-full"
        />
        {/* Measured multi-stop scrim preserving high-contrast foreground typography */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(11,9,10,0.78) 0%, rgba(11,9,10,0.18) 38%, rgba(11,9,10,0.52) 68%, rgba(11,9,10,0.96) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(11,9,10,0.72) 0%, rgba(11,9,10,0.12) 50%, rgba(11,9,10,0.55) 100%)',
          }}
        />
      </div>

      {/* Top Bar: Phoenix Racing Emblem Kicker & Controls */}
      <header className="relative z-10 px-6 sm:px-10 pt-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-stone-300">
          <span className="inline-flex items-center gap-1.5 font-display font-extrabold tracking-wider text-stone-100">
            <Flame className="w-4 h-4 text-orange-500" />
            <span>PHOENIX RACING</span>
          </span>
          <span aria-hidden="true" className="text-stone-500">·</span>
          <span className="text-amber-400 font-medium">
            {mode === 'broadcast'
              ? 'Phoenix World Series Broadcast'
              : mode === 'preview'
                ? `Circuit ${String(track.index).padStart(2, '0')} of 10`
                : mode === 'qualifying'
                  ? 'Qualifying Hot-Lap Session'
                  : startingGridPosition != null
                    ? `Race Grid Start — Qualified P${startingGridPosition}`
                    : 'Pre-Grid Circuit Briefing'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {mode === 'preview' ? (
            <>
              <button
                type="button"
                onClick={() => handleStepTrack(-1)}
                aria-label="Previous circuit"
                className="h-9 px-3 rounded bg-[#140F10]/90 hover:bg-[#261C1E] border border-orange-100/15 text-xs text-stone-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => handleStepTrack(1)}
                aria-label="Next circuit"
                className="h-9 px-3 rounded bg-[#140F10]/90 hover:bg-[#261C1E] border border-orange-100/15 text-xs text-stone-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
              {onLaunchRace && (
                <button
                  type="button"
                  onClick={onLaunchRace}
                  className="h-9 px-4 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Race Circuit</span>
                </button>
              )}
              <button
                type="button"
                onClick={onComplete}
                aria-label="Close circuit preview"
                className="h-9 w-9 rounded bg-[#140F10]/90 hover:bg-[#261C1E] border border-orange-100/15 text-stone-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onComplete}
              className="h-9 px-3.5 rounded bg-[#140F10]/88 hover:bg-[#261C1E] border border-orange-100/15 text-xs font-medium text-stone-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>Skip</span>
              <SkipForward className="w-3.5 h-3.5 text-amber-400" />
            </button>
          )}
        </div>
      </header>

      {/* Bottom Briefing & Telemetry Section */}
      <footer className="relative z-10 px-6 sm:px-10 pb-7 flex flex-col gap-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          {/* Left: Track Title, Atmosphere Metadata & Driver Strategy */}
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-300 mb-2">
              <span className="font-telemetry font-bold text-amber-400">
                {String(track.index).padStart(2, '0')} / {track.code}
              </span>
              <span aria-hidden="true" className="text-stone-500">·</span>
              <span>{track.country}</span>
              <span aria-hidden="true" className="text-stone-500">·</span>
              <span>{track.difficulty} Class</span>
              <span aria-hidden="true" className="text-stone-500">·</span>
              <span>{art.weatherLabel}</span>
              <span aria-hidden="true" className="text-stone-500">·</span>
              <span className="font-telemetry">{art.surfaceTempC}°C Track</span>
            </div>

            <h1 className="font-display font-extrabold text-4xl sm:text-5xl text-stone-50 tracking-tight leading-none">
              {track.name}
            </h1>

            <p className="mt-2.5 text-sm sm:text-base text-stone-200 leading-relaxed">
              {art.tagline}
            </p>

            <div className="mt-4 pt-3 border-t border-orange-100/15 flex flex-col sm:flex-row sm:items-baseline gap-1.5 sm:gap-3 text-xs">
              <span className="font-display font-bold tracking-wider text-orange-400 shrink-0">
                RACE ENGINEER
              </span>
              <span className="text-stone-300 leading-relaxed">{art.strategyTip}</span>
            </div>
          </div>

          {/* Right: Circuit Minimap & Quantitative Spec Strip */}
          <div className="flex items-end gap-5 shrink-0">
            <div className="grid grid-cols-3 gap-4 text-right">
              <div>
                <div className="text-[11px] text-stone-400">Par Lap</div>
                <div className="font-telemetry font-bold text-base text-amber-400 mt-0.5">
                  {formatLapTime(track.parLapMs)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-400">Tarmac Grip</div>
                <div className="font-telemetry font-bold text-base text-stone-100 mt-0.5">
                  {gripPercent}%
                </div>
              </div>
              <div>
                <div className="text-[11px] text-stone-400">
                  {mode === 'qualifying' ? 'Session' : 'Distance'}
                </div>
                <div className="font-telemetry font-bold text-base text-stone-100 mt-0.5">
                  {mode === 'qualifying' ? `${QUALIFYING_LAPS} Hot Laps` : `${track.laps} Laps`}
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded bg-[#110D0E]/88 border border-orange-100/15">
              <TrackMinimap
                trackId={track.id}
                width={132}
                height={96}
                strokeColor="#F97316"
              />
            </div>
          </div>
        </div>

        {/* Bottom Progress & Loadout Summary Line */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-stone-400">
            <span>
              {mode === 'broadcast'
                ? 'Syncing 5 broadcast cameras and live timing telemetry'
                : mode === 'preview'
                  ? `Equipped: ${chassis.name} · Use Left/Right arrows to browse all ${TRACKS.length} circuits`
                  : mode === 'qualifying'
                    ? `Clearing track for ${chassis.name} qualifying run — set fastest lap for Pole Position`
                    : startingGridPosition != null
                      ? `Staging ${chassis.name} in Starting Grid Slot P${startingGridPosition}...`
                      : `Staging ${chassis.name} on starting grid...`}
            </span>
            <span className="font-telemetry text-amber-400 font-semibold">
              {mode === 'preview' ? 'READY' : `${progressPct}%`}
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#23191B] rounded-xs overflow-hidden">
            <div
              className="h-full origin-left"
              style={{
                transform: `scaleX(${progress})`,
                background: 'linear-gradient(90deg, #DC2626 0%, #F97316 62%, #FBBF24 100%)',
              }}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
