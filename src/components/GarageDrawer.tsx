import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Cloud,
  CloudRain,
  CloudSun,
  Flag,
  Fuel,
  Maximize2,
  Map as MapIcon,
  Palette,
  Play,
  RotateCcw,
  Sliders,
  Sun,
  Timer,
} from './Icons';
import {
  estimateFuelPerLap,
  estimateSessionFuel,
  MIN_START_FUEL,
  RACE_DURATION_OPTIONS,
} from '../game/fuel';
import {
  ACCENT_SWATCHES,
  AERO_SPECS,
  BOOST_SPECS,
  CHASSIS_SPECS,
  computeVehicleStats,
  ENGINE_SPECS,
  FINISH_OPTIONS,
  isChassisPassLocked,
  PAINT_SWATCHES,
  SUSPENSION_SPECS,
  TIRE_SPECS,
} from '../game/loadouts';
import { formatLapTime } from '../game/physics';
import { getTrackLoadingArt } from '../game/trackLoadingArt';
import { getBakedTrack, getTrackDefinition, TRACKS } from '../game/tracks';
import type {
  AeroId,
  BoostId,
  ChassisId,
  EngineId,
  RaceDurationId,
  SessionFormat,
  SuspensionId,
  TireId,
  VehicleLoadout,
  WeatherSetting,
} from '../game/types';
import {
  getEffectiveWeatherGrip,
  WEATHER_SETTING_OPTIONS,
  WEATHER_SPECS,
} from '../game/weather';
import TrackArtBackdrop from './TrackArtBackdrop';
import TrackMinimap from './TrackMinimap';

interface GarageDrawerProps {
  loadout: VehicleLoadout;
  onChangeLoadout: (next: VehicleLoadout) => void;
  trackId: string;
  onSelectTrack: (trackId: string) => void;
  weatherSetting: WeatherSetting;
  onChangeWeather: (next: WeatherSetting) => void;
  sessionFormat: SessionFormat;
  onChangeSessionFormat: (next: SessionFormat) => void;
  raceDuration: RaceDurationId;
  onChangeRaceDuration: (next: RaceDurationId) => void;
  sessionFuelLevel: number;
  autoFuelEnabled: boolean;
  onChangeFuelLevel: (fuel: number) => void;
  onToggleAutoFuel: (enabled: boolean) => void;
  onPreviewTrackLoading: (trackId: string) => void;
  onLaunchRace: () => void;
  onClose: () => void;
  hasRacingPass?: boolean;
  onOpenPass?: () => void;
}

type GarageTab = 'performance' | 'livery' | 'tracks';

function formatEstimatedDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function GarageDrawer({
  loadout,
  onChangeLoadout,
  trackId,
  onSelectTrack,
  weatherSetting,
  onChangeWeather,
  sessionFormat,
  onChangeSessionFormat,
  raceDuration,
  onChangeRaceDuration,
  sessionFuelLevel,
  autoFuelEnabled,
  onChangeFuelLevel,
  onToggleAutoFuel,
  onPreviewTrackLoading,
  onLaunchRace,
  onClose,
  hasRacingPass = false,
  onOpenPass,
}: GarageDrawerProps) {
  const [tab, setTab] = useState<GarageTab>('performance');
  const [trackSearch, setTrackSearch] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | 'Club' | 'Pro' | 'Elite'>('all');
  const stats = computeVehicleStats(loadout);
  const currentTrack = getTrackDefinition(trackId);
  const currentArt = getTrackLoadingArt(trackId);
  const previewWeatherSpec =
    weatherSetting === 'dynamic' ? WEATHER_SPECS.overcast : WEATHER_SPECS[weatherSetting];
  const effectiveTrackGripPct = Math.round(
    currentTrack.gripMultiplier *
      getEffectiveWeatherGrip(previewWeatherSpec, loadout.tires) *
      100,
  );
  const fuelEstimate = estimateSessionFuel({
    trackId,
    loadout,
    raceDuration,
    weatherSetting,
    sessionFormat,
    selectedFuel: autoFuelEnabled ? null : sessionFuelLevel,
  });
  const totalWetMassKg = stats.mass + fuelEstimate.fuelWeightKg;
  const recommendedRatioPct = Math.min(
    100,
    Math.max(0, (fuelEstimate.recommendedFuel / fuelEstimate.tankCapacity) * 100),
  );
  const selectedRatioPct = Math.min(
    100,
    Math.max(0, (fuelEstimate.selectedFuel / fuelEstimate.tankCapacity) * 100),
  );

  const statBars = [
    { label: 'Top Speed', value: stats.ratings.topSpeed, readout: `${Math.round(stats.maxSpeed * 3.6)} km/h` },
    { label: 'Acceleration', value: stats.ratings.acceleration, readout: `${stats.acceleration.toFixed(1)} m/s²` },
    { label: 'Handling', value: stats.ratings.handling, readout: `${stats.lateralGrip.toFixed(1)} G` },
    { label: 'Braking', value: stats.ratings.braking, readout: `${stats.braking.toFixed(0)} m/s²` },
    { label: 'Boost / ERS', value: stats.ratings.boost, readout: `+${Math.round(stats.boostTopSpeedBonus * 3.6)} km/h` },
  ];

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col lg:flex-row justify-between">
      {/* Top-Left Back & Live Vehicle Summary Badge (leaves center-left 3D turntable unobstructed) */}
      <div className="p-5 flex flex-col justify-between pointer-events-none lg:max-w-md">
        <div className="flex items-center gap-3 pointer-events-auto">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded bg-[#110D0E]/92 hover:bg-[#22191B] border border-orange-100/15 text-xs font-medium text-stone-200 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="px-3.5 py-2 rounded bg-[#110D0E]/88 border border-orange-100/14 text-xs text-stone-300">
            <span className="font-display font-bold text-stone-100">
              {CHASSIS_SPECS[loadout.chassis].name}
            </span>
            <span className="mx-2 text-stone-500">·</span>
            <span>{currentTrack.name}</span>
          </div>
        </div>

        {/* Live Calculated Performance Stats Card (bottom-left) */}
        <div className="hidden lg:block bg-[#110D0E]/90 border border-orange-100/14 rounded p-4 w-[310px] pointer-events-auto">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="font-display font-bold text-sm text-stone-100">
              Physics Telemetry Spec
            </h2>
            <span className="font-telemetry text-xs text-stone-400" title={`Dry ${stats.mass} kg + Fuel ${fuelEstimate.fuelWeightKg} kg`}>
              {totalWetMassKg} kg
            </span>
          </div>
          <div className="space-y-2.5">
            {statBars.map((s) => (
              <div key={s.label}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-stone-300">{s.label}</span>
                  <span className="font-telemetry text-stone-200">{s.readout}</span>
                </div>
                <div className="w-full h-1.5 bg-[#261D1E] rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#DC2626] via-[#F97316] to-[#F59E0B] origin-left transition-transform duration-150"
                    style={{ transform: `scaleX(${s.value / 100})` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 pt-2.5 border-t border-orange-100/10 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-stone-400">
                Surface ({weatherSetting === 'dynamic' ? 'Dynamic' : previewWeatherSpec.label})
              </span>
              <span className="font-telemetry font-bold text-amber-300">
                {effectiveTrackGripPct}% Effective Grip
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-stone-400 flex items-center gap-1">
                <Fuel className="w-3 h-3 text-amber-400" />
                <span>Next Session Fuel</span>
              </span>
              <span className="font-telemetry font-bold text-stone-100">
                {fuelEstimate.selectedFuel.toFixed(1)} {fuelEstimate.unit}{' '}
                <span className={autoFuelEnabled ? 'text-emerald-400' : 'text-amber-400'}>
                  ({autoFuelEnabled ? 'AUTO' : 'MAN'})
                </span>
              </span>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-stone-400">
            Drag anywhere on the 3D showroom to inspect aero, wheels, and wet/dry reflections.
          </p>
        </div>
      </div>

      {/* Right Paddock Configurator Panel */}
      <aside
        aria-label="Vehicle loadout and track selector"
        className="w-full lg:w-[480px] h-[62vh] lg:h-full bg-[#100C0D]/95 border-t lg:border-t-0 lg:border-l border-orange-100/14 flex flex-col pointer-events-auto"
      >
        {/* Tab Bar */}
        <div className="px-5 pt-4 pb-3 border-b border-orange-100/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#1B1415] rounded" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'performance'}
              onClick={() => setTab('performance')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                tab === 'performance'
                  ? 'bg-amber-500 text-stone-950 font-semibold'
                  : 'text-stone-300 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Loadout</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'livery'}
              onClick={() => setTab('livery')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                tab === 'livery'
                  ? 'bg-amber-500 text-stone-950 font-semibold'
                  : 'text-stone-300 hover:text-white'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Livery</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tracks'}
              onClick={() => setTab('tracks')}
              className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                tab === 'tracks'
                  ? 'bg-amber-500 text-stone-950 font-semibold'
                  : 'text-stone-300 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>{TRACKS.length} Circuits</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onLaunchRace}
            className="px-4 py-2 rounded bg-gradient-to-r from-[#C81E1E] via-[#DC2626] to-[#D9480F] hover:from-[#DC2626] hover:via-[#EA580C] hover:to-[#F97316] text-white font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{sessionFormat === 'qualifying_race' ? 'Start Qualifying' : 'Launch Race'}</span>
          </button>
        </div>

        {/* Scrollable Configurator Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {tab === 'performance' && (
            <>
              {/* Chassis Selector */}
              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2">Chassis Architecture</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(CHASSIS_SPECS) as ChassisId[]).map((cid) => {
                    const spec = CHASSIS_SPECS[cid];
                    const active = loadout.chassis === cid;
                    const locked = !hasRacingPass && isChassisPassLocked(cid);
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            onOpenPass?.();
                            return;
                          }
                          onChangeLoadout({ ...loadout, chassis: cid });
                        }}
                        className={`p-3 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/16 border-orange-500 text-white'
                            : locked
                              ? 'bg-[#151011] border-purple-500/25 text-stone-400 hover:border-purple-400/50'
                              : 'bg-[#1A1415] border-orange-100/10 text-stone-200 hover:border-orange-200/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="font-display font-bold text-sm">{spec.name}</div>
                          {locked && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/40 text-[9px] font-semibold text-purple-300 whitespace-nowrap">
                              🔒 Racing Pass
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-400 mt-0.5 leading-snug">
                          {spec.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Powertrain / Engine */}
              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2">Powertrain</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(ENGINE_SPECS) as EngineId[]).map((eid) => {
                    const spec = ENGINE_SPECS[eid];
                    const active = loadout.engine === eid;
                    return (
                      <button
                        key={eid}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, engine: eid })}
                        className={`p-2.5 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/16 border-orange-500 text-white'
                            : 'bg-[#1A1415] border-orange-100/10 text-stone-200 hover:border-orange-200/25'
                        }`}
                      >
                        <div className="font-medium text-xs">{spec.name}</div>
                        <div className="text-[11px] text-stone-400 mt-0.5">{spec.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Tire Compound */}
              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2">Tire Compound</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(TIRE_SPECS) as TireId[]).map((tid) => {
                    const spec = TIRE_SPECS[tid];
                    const active = loadout.tires === tid;
                    return (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, tires: tid })}
                        className={`p-2.5 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/16 border-orange-500 text-white'
                            : 'bg-[#1A1415] border-orange-100/10 text-stone-200 hover:border-orange-200/25'
                        }`}
                      >
                        <div className="font-medium text-xs">{spec.name}</div>
                        <div className="text-[11px] text-stone-400 mt-0.5">{spec.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Aerodynamics */}
              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2">Aerodynamics Package</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(AERO_SPECS) as AeroId[]).map((aid) => {
                    const spec = AERO_SPECS[aid];
                    const active = loadout.aero === aid;
                    return (
                      <button
                        key={aid}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, aero: aid })}
                        className={`p-2.5 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/16 border-orange-500 text-white'
                            : 'bg-[#1A1415] border-orange-100/10 text-stone-200 hover:border-orange-200/25'
                        }`}
                      >
                        <div className="font-medium text-xs">{spec.name}</div>
                        <div className="text-[11px] text-stone-400 mt-0.5">{spec.subtitle}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Suspension & Boost */}
              <section className="grid grid-cols-2 gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-stone-400 mb-2">Suspension</h3>
                  <div className="space-y-1.5">
                    {(Object.keys(SUSPENSION_SPECS) as SuspensionId[]).map((sid) => {
                      const spec = SUSPENSION_SPECS[sid];
                      const active = loadout.suspension === sid;
                      return (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => onChangeLoadout({ ...loadout, suspension: sid })}
                          className={`w-full p-2 rounded border text-left text-xs cursor-pointer ${
                            active
                              ? 'bg-orange-500/16 border-orange-500 text-white font-medium'
                              : 'bg-[#1A1415] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                          }`}
                        >
                          {spec.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-stone-400 mb-2">Boost System</h3>
                  <div className="space-y-1.5">
                    {(Object.keys(BOOST_SPECS) as BoostId[]).map((bid) => {
                      const spec = BOOST_SPECS[bid];
                      const active = loadout.boost === bid;
                      return (
                        <button
                          key={bid}
                          type="button"
                          onClick={() => onChangeLoadout({ ...loadout, boost: bid })}
                          className={`w-full p-2 rounded border text-left text-xs cursor-pointer ${
                            active
                              ? 'bg-orange-500/16 border-orange-500 text-white font-medium'
                              : 'bg-[#1A1415] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                          }`}
                        >
                          {spec.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Fuel Consumption Estimator & Auto-Recommended Session Fuel */}
              <section
                className="p-3.5 rounded bg-[#181213] border border-orange-500/30 space-y-3"
                data-testid="garage-fuel-estimator"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Fuel className="w-4 h-4 text-amber-400 shrink-0" />
                    <div>
                      <h3 className="font-display font-bold text-xs text-white leading-tight">
                        Fuel Consumption Estimator
                      </h3>
                      <p className="text-[10px] text-stone-400">
                        {currentTrack.name} · {fuelEstimate.trackLengthKm.toFixed(2)} km ·{' '}
                        {fuelEstimate.laps} Laps (~{formatEstimatedDuration(fuelEstimate.estimatedRaceTimeMs)})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="garage-auto-fuel-toggle"
                    onClick={() => onToggleAutoFuel(!autoFuelEnabled)}
                    className={`px-2 py-1 rounded text-[10px] font-telemetry font-bold cursor-pointer transition-colors shrink-0 ${
                      autoFuelEnabled
                        ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                        : 'bg-[#261D1E] border border-amber-400/35 text-amber-300 hover:bg-[#322628]'
                    }`}
                  >
                    {autoFuelEnabled ? 'AUTO · REC' : 'MANUAL'}
                  </button>
                </div>

                {/* Race Duration Selector */}
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Race duration">
                  {RACE_DURATION_OPTIONS.map((opt) => {
                    const active = raceDuration === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`garage-duration-${opt.id}`}
                        onClick={() => onChangeRaceDuration(opt.id)}
                        className={`px-2 py-1.5 rounded border text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-500 border-amber-400 text-stone-950 font-semibold'
                            : 'bg-[#120E0F] border-orange-100/12 text-stone-300 hover:border-orange-200/30'
                        }`}
                      >
                        <div className="text-[11px] font-display font-bold leading-none">
                          {opt.label}
                        </div>
                        <div
                          className={`text-[9px] font-telemetry mt-0.5 leading-none ${
                            active ? 'text-stone-900' : 'text-stone-400'
                          }`}
                        >
                          {opt.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Calculated Burn / Target / Session Fuel Stats */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded bg-[#110D0E] border border-orange-100/10">
                    <div className="text-[10px] text-stone-400">Est. Burn</div>
                    <div
                      className="font-telemetry font-bold text-xs text-stone-100 mt-0.5"
                      data-testid="garage-fuel-per-lap"
                    >
                      {fuelEstimate.fuelPerLap.toFixed(1)} {fuelEstimate.unit}/lap
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#110D0E] border border-orange-100/10">
                    <div className="text-[10px] text-stone-400">Recommended</div>
                    <div
                      className="font-telemetry font-bold text-xs text-amber-300 mt-0.5"
                      data-testid="garage-fuel-recommended"
                    >
                      {fuelEstimate.recommendedFuel.toFixed(1)} {fuelEstimate.unit}
                    </div>
                  </div>
                  <div className="p-2 rounded bg-[#110D0E] border border-orange-100/10">
                    <div className="text-[10px] text-stone-400">Fuel Mass</div>
                    <div className="font-telemetry font-bold text-xs text-stone-100 mt-0.5">
                      +{fuelEstimate.fuelWeightKg} kg
                    </div>
                  </div>
                </div>

                {/* Fuel Tank Bar + Manual Override Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-stone-300 font-medium">
                      Session Starting Load
                    </span>
                    <span className="font-telemetry font-bold text-white" data-testid="garage-fuel-selected">
                      {fuelEstimate.selectedFuel.toFixed(1)} / {fuelEstimate.tankCapacity}{' '}
                      {fuelEstimate.unit} ({fuelEstimate.selectedFuelPct}%)
                    </span>
                  </div>

                  {/* Tank Bar with Recommended Target Tick */}
                  <div className="relative w-full h-2.5 bg-[#0D0A0B] rounded-sm overflow-hidden border border-orange-100/12">
                    <div
                      className="h-full origin-left transition-transform duration-150"
                      style={{
                        transform: `scaleX(${selectedRatioPct / 100})`,
                        background:
                          fuelEstimate.pitStopsRequired > 0
                            ? 'linear-gradient(90deg, #DC2626 0%, #F59E0B 100%)'
                            : 'linear-gradient(90deg, #EA580C 0%, #F59E0B 60%, #10B981 100%)',
                      }}
                    />
                    <div
                      title={`Recommended: ${fuelEstimate.recommendedFuel.toFixed(1)} ${fuelEstimate.unit}`}
                      className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                      style={{ left: `${recommendedRatioPct}%` }}
                    />
                  </div>

                  <input
                    type="range"
                    aria-label="Starting fuel load"
                    min={MIN_START_FUEL}
                    max={fuelEstimate.tankCapacity}
                    step={0.5}
                    value={fuelEstimate.selectedFuel}
                    onChange={(e) => onChangeFuelLevel(Number(e.target.value))}
                    className="w-full accent-amber-500 cursor-pointer h-1.5"
                  />

                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span
                      className={
                        fuelEstimate.pitStopsRequired > 0
                          ? 'text-amber-300 font-medium'
                          : 'text-emerald-300 font-medium'
                      }
                    >
                      {fuelEstimate.exceedsTankCapacity
                        ? `Max tank (${fuelEstimate.estimatedStintLaps.toFixed(1)}L stint) · ${fuelEstimate.pitStopsRequired} Pit Refuel Req.`
                        : fuelEstimate.pitStopsRequired > 0
                          ? `Stint ~${fuelEstimate.estimatedStintLaps.toFixed(1)} laps · ${fuelEstimate.pitStopsRequired} Pit Refuel Req.`
                          : `Stint ~${fuelEstimate.estimatedStintLaps.toFixed(1)} laps · 0 Stops (+${Math.max(0, fuelEstimate.lapsMargin).toFixed(1)}L margin)`}
                    </span>

                    {!autoFuelEnabled && (
                      <button
                        type="button"
                        onClick={() => onToggleAutoFuel(true)}
                        className="text-amber-400 hover:text-amber-300 flex items-center gap-1 font-medium cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Auto-Set</span>
                      </button>
                    )}
                  </div>

                  {sessionFormat === 'qualifying_race' && (
                    <div className="text-[10px] text-stone-400 pt-1 border-t border-orange-100/8 flex items-center justify-between">
                      <span>Qualifying Auto-Trim (2 Laps)</span>
                      <span className="font-telemetry text-stone-300">
                        {fuelEstimate.qualifyingFuel.toFixed(1)} {fuelEstimate.unit}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          {tab === 'livery' && (
            <>
              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2.5">Primary Chassis Paint</h3>
                <div className="grid grid-cols-4 gap-2">
                  {PAINT_SWATCHES.map((swatch) => {
                    const active = loadout.primaryColor === swatch.hex;
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, primaryColor: swatch.hex })}
                        className={`p-2 rounded border flex flex-col items-center gap-1.5 cursor-pointer ${
                          active ? 'border-orange-500 bg-orange-500/14' : 'border-orange-100/10 bg-[#1A1415] hover:border-orange-200/25'
                        }`}
                      >
                        <span
                          className="w-7 h-7 rounded-full border border-white/25 flex items-center justify-center"
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-stone-950" />}
                        </span>
                        <span className="text-[11px] text-stone-300 truncate max-w-full">
                          {swatch.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2.5">Aero &amp; Racing Stripe Accent</h3>
                <div className="grid grid-cols-3 gap-2">
                  {ACCENT_SWATCHES.map((swatch) => {
                    const active = loadout.accentColor === swatch.hex;
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, accentColor: swatch.hex })}
                        className={`px-3 py-2 rounded border flex items-center gap-2 cursor-pointer ${
                          active ? 'border-orange-500 bg-orange-500/14 text-white' : 'border-orange-100/10 bg-[#1A1415] text-stone-300'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded-full border border-white/20 shrink-0"
                          style={{ backgroundColor: swatch.hex }}
                        />
                        <span className="text-xs truncate">{swatch.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <h3 className="text-xs font-semibold text-stone-400 mb-2.5">Surface Paint Finish</h3>
                <div className="grid grid-cols-3 gap-2">
                  {FINISH_OPTIONS.map((opt) => {
                    const active = loadout.finish === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeLoadout({ ...loadout, finish: opt.id })}
                        className={`py-2.5 px-3 rounded border text-xs font-medium cursor-pointer ${
                          active
                            ? 'bg-orange-500/16 border-orange-500 text-white'
                            : 'bg-[#1A1415] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                        }`}
                      >
                        {opt.name}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section>
                <label
                  htmlFor="race-number-input"
                  className="block text-xs font-semibold text-stone-400 mb-2"
                >
                  Championship Race Number (1–99)
                </label>
                <input
                  id="race-number-input"
                  type="number"
                  min={1}
                  max={99}
                  value={loadout.raceNumber}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(99, Number(e.target.value) || 1));
                    onChangeLoadout({ ...loadout, raceNumber: val });
                  }}
                  className="w-28 px-3 py-2 rounded bg-[#1A1415] border border-orange-100/15 font-telemetry text-base text-white focus:outline-none focus:border-orange-500"
                />
              </section>
            </>
          )}

          {tab === 'tracks' && (
            <div className="space-y-3">
              {/* Featured Selected Circuit Loading Screen Preview Banner */}
              <div className="relative rounded overflow-hidden border border-orange-500/40 bg-[#0D0A0B]">
                <div className="aspect-[16/8.5] w-full relative">
                  <TrackArtBackdrop trackId={trackId} className="w-full h-full" />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(11,9,10,0.12) 0%, rgba(11,9,10,0.45) 55%, rgba(11,9,10,0.95) 100%)',
                    }}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-3 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] text-amber-400 font-telemetry">
                        {currentTrack.code} · {currentArt.weatherLabel}
                      </div>
                      <div className="font-display font-extrabold text-base text-white truncate">
                        {currentTrack.name}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPreviewTrackLoading(trackId)}
                      className="px-2.5 py-1.5 rounded bg-[#140F10]/90 hover:bg-[#261C1E] border border-orange-100/20 text-[11px] font-medium text-stone-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Maximize2 className="w-3 h-3 text-amber-400" />
                      <span>Preview Loading Screen</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Weather & Track Surface Selector */}
              <div className="p-3 rounded bg-[#181213] border border-orange-100/12">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-stone-200">Weather Conditions</span>
                  <span className="font-telemetry text-[11px] text-amber-300">
                    {weatherSetting === 'dynamic'
                      ? 'Auto-Shifting Forecast'
                      : `${effectiveTrackGripPct}% Tire Grip`}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {WEATHER_SETTING_OPTIONS.map((opt) => {
                    const active = weatherSetting === opt.id;
                    const Icon =
                      opt.id === 'sunny'
                        ? Sun
                        : opt.id === 'overcast'
                          ? Cloud
                          : opt.id === 'rainy'
                            ? CloudRain
                            : CloudSun;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeWeather(opt.id)}
                        className={`px-2 py-2 rounded border text-center flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/20 border-orange-500 text-white'
                            : 'bg-[#120E0F] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-amber-400' : 'text-stone-400'}`} />
                        <span className="text-[11px] font-medium leading-none">{opt.label}</span>
                        <span className="text-[9px] font-telemetry text-stone-400 leading-none">
                          {opt.gripHint}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Event Session Format Selector */}
              <div className="p-3 rounded bg-[#181213] border border-orange-100/12">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-stone-200">Event Format</span>
                  <span className="text-[11px] text-stone-400">
                    {sessionFormat === 'qualifying_race'
                      ? '2-Lap Qualifying sets grid'
                      : 'Skip straight to race grid'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeSessionFormat('qualifying_race')}
                    className={`px-3 py-2 rounded border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      sessionFormat === 'qualifying_race'
                        ? 'bg-orange-500/20 border-orange-500 text-white'
                        : 'bg-[#120E0F] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                    }`}
                  >
                    <Timer className="w-3.5 h-3.5 text-amber-400" />
                    <span>Qualifying + Race</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSessionFormat('direct_race')}
                    className={`px-3 py-2 rounded border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      sessionFormat === 'direct_race'
                        ? 'bg-orange-500/20 border-orange-500 text-white'
                        : 'bg-[#120E0F] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5 text-orange-400" />
                    <span>Direct Race</span>
                  </button>
                </div>
              </div>

              {/* Race Duration & Fuel Target Selector (synced with Fuel Estimator) */}
              <div className="p-3 rounded bg-[#181213] border border-orange-100/12">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-stone-200 flex items-center gap-1.5">
                    <Fuel className="w-3.5 h-3.5 text-amber-400" />
                    <span>Race Distance &amp; Auto-Fuel</span>
                  </span>
                  <span className="font-telemetry text-[11px] text-amber-300">
                    {fuelEstimate.selectedFuel.toFixed(1)} {fuelEstimate.unit}{' '}
                    {autoFuelEnabled ? '(Auto)' : '(Manual)'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {RACE_DURATION_OPTIONS.map((opt) => {
                    const active = raceDuration === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangeRaceDuration(opt.id)}
                        className={`px-2 py-1.5 rounded border text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-orange-500/20 border-orange-500 text-white'
                            : 'bg-[#120E0F] border-orange-100/10 text-stone-300 hover:border-orange-200/25'
                        }`}
                      >
                        <div className="text-[11px] font-medium leading-none">{opt.label}</div>
                        <div className="text-[9px] font-telemetry text-stone-400 mt-0.5 leading-none">
                          {opt.subtitle}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-stone-400 pt-1">
                <span>Select any of {TRACKS.length} global circuits</span>
                <span className="font-telemetry">
                  {fuelEstimate.laps} Laps · Length &amp; Fuel/Lap
                </span>
              </div>

              {/* Quick Circuit Search & Difficulty Filter */}
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="text"
                  value={trackSearch}
                  onChange={(e) => setTrackSearch(e.target.value)}
                  placeholder="Search circuits, countries, or biomes..."
                  aria-label="Search circuits"
                  className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded bg-[#0D0A0B] border border-orange-100/15 text-xs text-white placeholder:text-stone-500 focus:outline-none focus:border-orange-500"
                />
                <div className="flex items-center gap-1">
                  {(['all', 'Club', 'Pro', 'Elite'] as const).map((diff) => {
                    const active = difficultyFilter === diff;
                    return (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => setDifficultyFilter(diff)}
                        className={`px-2 py-1.5 rounded text-[10px] font-telemetry font-bold cursor-pointer transition-colors ${
                          active
                            ? 'bg-amber-500 text-stone-950'
                            : 'bg-[#181213] border border-orange-100/12 text-stone-300 hover:text-white'
                        }`}
                      >
                        {diff === 'all' ? 'ALL' : diff.toUpperCase()}
                      </button>
                    );
                  })}
                </div>
              </div>

              {TRACKS.filter((t) => {
                if (difficultyFilter !== 'all' && t.difficulty !== difficultyFilter) return false;
                const q = trackSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  t.name.toLowerCase().includes(q) ||
                  t.country.toLowerCase().includes(q) ||
                  t.code.toLowerCase().includes(q) ||
                  t.biome.replace('_', ' ').toLowerCase().includes(q)
                );
              }).map((t) => {
                const active = t.id === trackId;
                const locked = !hasRacingPass && t.index > TRACKS.length - 15;
                const baked = getBakedTrack(t.id);
                const trackKm = (baked.totalLength / 1000).toFixed(2);
                const lapFuel = estimateFuelPerLap(baked, loadout, weatherSetting);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        onOpenPass?.();
                        return;
                      }
                      onSelectTrack(t.id);
                    }}
                    className={`w-full p-2.5 rounded border flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-orange-500/15 border-orange-500 text-white'
                        : locked
                          ? 'bg-[#151011] border-purple-500/25 text-stone-400 hover:border-purple-400/50'
                          : 'bg-[#1A1415] border-orange-100/10 text-stone-200 hover:border-orange-200/25'
                    }`}
                  >
                    <div className="shrink-0 w-[76px] h-[48px] rounded overflow-hidden border border-orange-100/12 bg-[#0D0A0B]">
                      <TrackArtBackdrop trackId={t.id} className="w-full h-full" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-telemetry text-xs text-stone-400">
                          {String(t.index).padStart(2, '0')}.
                        </span>
                        <span className="font-display font-bold text-sm truncate">{t.name}</span>
                        {locked && (
                          <span className="ml-auto px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-500/40 text-[9px] font-semibold text-purple-300 whitespace-nowrap">
                            🔒 Racing Pass
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-stone-400">
                        <span>{t.country}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-telemetry">{trackKm} km</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-telemetry text-amber-300/90">
                          {lapFuel.toFixed(1)} {fuelEstimate.unit}/lap
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-telemetry">Par {formatLapTime(t.parLapMs)}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-400 line-clamp-1">{t.description}</p>
                    </div>
                    <div className="shrink-0 bg-[#0D0A0B] rounded p-1 border border-orange-100/10">
                      <TrackMinimap
                        trackId={t.id}
                        width={54}
                        height={42}
                        strokeColor={active ? '#F97316' : t.palette.accentHex}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
