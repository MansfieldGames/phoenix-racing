import { getBakedTrack, type BakedTrack } from './tracks.ts';
import type {
  AeroId,
  BoostId,
  ChassisId,
  EngineId,
  RaceDurationId,
  SessionFormat,
  VehicleLoadout,
  WeatherSetting,
} from './types.ts';

export interface RaceDurationOption {
  id: RaceDurationId;
  label: string;
  shortLabel: string;
  laps: number;
  subtitle: string;
}

export const RACE_DURATION_OPTIONS: RaceDurationOption[] = [
  { id: 'sprint', label: 'Sprint', shortLabel: '3L', laps: 3, subtitle: '3 Laps' },
  { id: 'feature', label: 'Feature', shortLabel: '6L', laps: 6, subtitle: '6 Laps' },
  { id: 'grand_prix', label: 'Grand Prix', shortLabel: '10L', laps: 10, subtitle: '10 Laps' },
  { id: 'endurance', label: 'Endurance', shortLabel: '15L', laps: 15, subtitle: '15 Laps' },
];

export const FUEL_TANK_CAPACITY: Record<ChassisId, number> = {
  gt3: 100,
  hypercar: 90,
  formula: 80,
  rally: 75,
};

const CHASSIS_FUEL_FACTOR: Record<ChassisId, number> = {
  gt3: 1.0,
  hypercar: 1.04,
  formula: 0.94,
  rally: 0.98,
};

const ENGINE_FUEL_FACTOR: Record<EngineId, number> = {
  v8_na: 1.12,
  v6_tt: 0.96,
  v10_ers: 1.04,
  ev_dual: 0.78,
};

const AERO_FUEL_FACTOR: Record<AeroId, number> = {
  low_drag: 0.93,
  balanced: 1.0,
  active_drs: 0.98,
  high_downforce: 1.1,
};

const BOOST_FUEL_FACTOR: Record<BoostId, number> = {
  ers_hybrid: 0.95,
  overboost: 1.06,
  nitrous: 1.12,
};

const WEATHER_FUEL_FACTOR: Record<WeatherSetting, number> = {
  sunny: 1.0,
  overcast: 0.98,
  dynamic: 0.97,
  rainy: 0.91,
};

export const MIN_START_FUEL = 6; // Minimum safe fuel load to leave the garage

export interface FuelEstimate {
  trackId: string;
  trackLengthM: number;
  trackLengthKm: number;
  raceDuration: RaceDurationId;
  laps: number;
  estimatedRaceTimeMs: number;
  tankCapacity: number;
  unit: 'L' | 'kWh';
  fuelPerLap: number;
  baseRaceFuel: number;
  reserveFuel: number;
  totalRequiredFuel: number;
  recommendedFuel: number;
  recommendedFuelPct: number;
  qualifyingFuel: number;
  selectedFuel: number;
  selectedFuelPct: number;
  estimatedStintLaps: number;
  lapsMargin: number;
  pitStopsRequired: number;
  exceedsTankCapacity: boolean;
  fuelWeightKg: number;
}

export interface FuelPhysicsModifiers {
  accelMultiplier: number;
  brakingMultiplier: number;
  speedMultiplier: number;
  isStarved: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundHalf(v: number): number {
  return Math.round(v * 2) / 2;
}

export function getRaceDurationOption(id: RaceDurationId): RaceDurationOption {
  return RACE_DURATION_OPTIONS.find((opt) => opt.id === id) ?? RACE_DURATION_OPTIONS[0];
}

export function getRaceLapsForDuration(id: RaceDurationId, trackDefaultLaps = 3): number {
  if (id === 'sprint') return Math.max(3, trackDefaultLaps);
  return getRaceDurationOption(id).laps;
}

export function getFuelTankCapacity(chassis: ChassisId): number {
  return FUEL_TANK_CAPACITY[chassis] ?? 90;
}

export function getFuelUnit(engine: EngineId): 'L' | 'kWh' {
  return engine === 'ev_dual' ? 'kWh' : 'L';
}

export function getFuelConsumptionFactor(loadout: VehicleLoadout): number {
  return (
    (CHASSIS_FUEL_FACTOR[loadout.chassis] ?? 1) *
    (ENGINE_FUEL_FACTOR[loadout.engine] ?? 1) *
    (AERO_FUEL_FACTOR[loadout.aero] ?? 1) *
    (BOOST_FUEL_FACTOR[loadout.boost] ?? 1)
  );
}

/**
 * Estimates expected fuel burn per lap (L or kWh) combining circuit arc length and par lap duration.
 */
export function estimateFuelPerLap(
  track: BakedTrack,
  loadout: VehicleLoadout,
  weatherSetting: WeatherSetting = 'sunny',
): number {
  const lengthKm = Math.max(0.4, track.totalLength / 1000);
  const parLapSec = Math.max(15, track.def.parLapMs / 1000);

  // Calibrated to match stepVehiclePhysics live consumption (~6.0 - 8.8 L/lap across the 10 circuits)
  const distanceBased = lengthKm * 5.65;
  const timeBased = parLapSec * 0.188;
  const baseLapFuel = distanceBased * 0.55 + timeBased * 0.45;

  const mult = getFuelConsumptionFactor(loadout) * (WEATHER_FUEL_FACTOR[weatherSetting] ?? 1);
  return Math.round(baseLapFuel * mult * 100) / 100;
}

/**
 * Computes full fuel load strategy for a given circuit, loadout, race duration, and weather.
 */
export function estimateSessionFuel(params: {
  trackId: string;
  loadout: VehicleLoadout;
  raceDuration: RaceDurationId;
  weatherSetting: WeatherSetting;
  sessionFormat?: SessionFormat;
  selectedFuel?: number | null;
}): FuelEstimate {
  const bakedTrack = getBakedTrack(params.trackId);
  const laps = getRaceLapsForDuration(params.raceDuration, bakedTrack.def.laps);
  const tankCapacity = getFuelTankCapacity(params.loadout.chassis);
  const unit = getFuelUnit(params.loadout.engine);
  const fuelPerLap = estimateFuelPerLap(bakedTrack, params.loadout, params.weatherSetting);

  const baseRaceFuel = Math.round(fuelPerLap * laps * 10) / 10;
  // 0.5-lap reserve margin covers slipstream battles, boost deployment, and extra pace
  const reserveFuel = Math.round(fuelPerLap * 0.5 * 10) / 10;
  const totalRequiredFuel = Math.round((baseRaceFuel + reserveFuel) * 10) / 10;

  const recommendedFuel = clamp(roundHalf(totalRequiredFuel), MIN_START_FUEL, tankCapacity);
  const recommendedFuelPct = Math.round((recommendedFuel / tankCapacity) * 100);
  const qualifyingFuel = clamp(roundHalf(fuelPerLap * 2.45), MIN_START_FUEL, tankCapacity);

  const selectedFuel =
    typeof params.selectedFuel === 'number' && Number.isFinite(params.selectedFuel)
      ? clamp(roundHalf(params.selectedFuel), MIN_START_FUEL, tankCapacity)
      : recommendedFuel;
  const selectedFuelPct = Math.round((selectedFuel / tankCapacity) * 100);

  const estimatedStintLaps = Math.round((selectedFuel / Math.max(0.1, fuelPerLap)) * 10) / 10;
  const lapsMargin = Math.round((estimatedStintLaps - laps) * 10) / 10;

  const exceedsTankCapacity = totalRequiredFuel > tankCapacity;
  const deficitFuel = Math.max(0, baseRaceFuel - selectedFuel);
  const pitStopsRequired =
    deficitFuel <= 0.1
      ? 0
      : Math.max(1, Math.ceil((totalRequiredFuel - selectedFuel) / Math.max(10, tankCapacity * 0.85)));

  const densityKgPerUnit = params.loadout.engine === 'ev_dual' ? 0.35 : 0.75;
  const fuelWeightKg = Math.round(selectedFuel * densityKgPerUnit);

  return {
    trackId: params.trackId,
    trackLengthM: Math.round(bakedTrack.totalLength),
    trackLengthKm: Math.round((bakedTrack.totalLength / 1000) * 100) / 100,
    raceDuration: params.raceDuration,
    laps,
    estimatedRaceTimeMs: Math.round(laps * bakedTrack.def.parLapMs),
    tankCapacity,
    unit,
    fuelPerLap,
    baseRaceFuel,
    reserveFuel,
    totalRequiredFuel,
    recommendedFuel,
    recommendedFuelPct,
    qualifyingFuel,
    selectedFuel,
    selectedFuelPct,
    estimatedStintLaps,
    lapsMargin,
    pitStopsRequired,
    exceedsTankCapacity,
    fuelWeightKg,
  };
}

/**
 * Real-time fuel burn (L or kWh) during a physics substep.
 */
export function computeFuelBurnDelta(params: {
  loadout: VehicleLoadout;
  throttle: number;
  rpm: number;
  isBoosting: boolean;
  dt: number;
}): number {
  const mult = getFuelConsumptionFactor(params.loadout);
  const rpmNorm = clamp((params.rpm - 2000) / 7500, 0, 1);
  const rpmFactor = 0.84 + 0.32 * rpmNorm;
  const burnRatePerSec =
    (0.022 + 0.188 * clamp(params.throttle, 0, 1) + (params.isBoosting ? 0.085 : 0)) *
    rpmFactor *
    mult;
  return burnRatePerSec * Math.max(0, params.dt);
}

/**
 * Translates remaining fuel weight and starvation state into real physics multipliers.
 * Lighter fuel load slightly sharpens acceleration & braking; empty tank triggers limp mode.
 */
export function getFuelPhysicsModifiers(
  fuel: number,
  fuelCapacity: number,
  engine: EngineId,
): FuelPhysicsModifiers {
  if (fuel <= 0.001) {
    return {
      accelMultiplier: 0.3,
      brakingMultiplier: 0.96,
      speedMultiplier: 0.36,
      isStarved: true,
    };
  }
  const fillRatio = clamp(fuel / Math.max(1, fuelCapacity), 0, 1);
  // Heavier fuel load subtly reduces acceleration & braking (~3.5% between empty and full tank)
  const weightScale = engine === 'ev_dual' ? 0.015 : 0.036;
  return {
    accelMultiplier: 1 - fillRatio * weightScale,
    brakingMultiplier: 1 - fillRatio * (weightScale * 0.65),
    speedMultiplier: 1 - fillRatio * (weightScale * 0.25),
    isStarved: false,
  };
}

/**
 * Computes pit refueling target & duration bonus when stopping in the pit box.
 */
export function computePitRefuelTarget(
  racer: { fuel: number; fuelCapacity: number; fuelPerLapEst: number; lap: number },
  lapLimit: number,
): number {
  const remainingLaps = Math.max(1, lapLimit - racer.lap + 1);
  const neededForFinish = racer.fuelPerLapEst * (remainingLaps + 0.6);
  const target = clamp(Math.max(racer.fuel, roundHalf(neededForFinish)), racer.fuel, racer.fuelCapacity);
  return target;
}
