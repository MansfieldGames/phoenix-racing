import { computeVehicleStats } from './loadouts.ts';
import { createInitialRacer } from './physics.ts';
import { sampleTrackAt, type BakedTrack } from './tracks.ts';
import type {
  AiDriverStyle,
  QualifyingGridEntry,
  QualifyingSummary,
  RacerTelemetry,
  VehicleLoadout,
} from './types.ts';
import {
  getEffectiveWeatherGrip,
  WEATHER_SPECS,
  type WeatherPhysicsProfile,
} from './weather.ts';

export const QUALIFYING_LAPS = 2;
export const QUALIFYING_DURATION_MS = 120_000;

/**
 * Generates a realistic, deterministic AI qualifying benchmark lap time (ms)
 * calibrated to the circuit's par lap, AI vehicle specs, driver skill, and weather grip.
 */
export function generateAiQualifyingLapMs(
  track: BakedTrack,
  loadout: VehicleLoadout,
  skill: number,
  weather: WeatherPhysicsProfile = WEATHER_SPECS.sunny,
  seedOffset = 0,
): number {
  const stats = computeVehicleStats(loadout);
  const weatherGrip = getEffectiveWeatherGrip(weather, loadout.tires);

  // Normalize vehicle pace around reference GT3 speed (82 m/s) and handling (7.2)
  const speedPace = (82 - stats.maxSpeed) * 145;
  const gripPace = (7.2 - stats.lateralGrip) * 280;
  // Higher skill => faster qualifying lap
  const skillDelta = (0.93 - skill) * 16_000;
  // Wet track slows qualifying laps realistically (e.g. +10%..+16% in heavy rain)
  const weatherFactor = 1 + Math.max(0, 1 - weatherGrip) * 0.42;
  // Small deterministic spread so rivals form a tight motorsport grid
  const spread = ((seedOffset * 417) % 900) - 420;

  const raw = (track.def.parLapMs + speedPace + gripPace + skillDelta + spread) * weatherFactor;
  return Math.round(Math.max(track.def.parLapMs * 0.84, raw));
}

/**
 * Spawns an AI driver on a staggered rolling-start slot around the circuit for Qualifying,
 * pre-seeded with a realistic qualifying benchmark lap time that can be improved live on track.
 */
export function createQualifyingAiRacer(params: {
  id: string;
  name: string;
  code: string;
  aiStyle: AiDriverStyle;
  loadout: VehicleLoadout;
  track: BakedTrack;
  aiIndex: number;
  totalAi: number;
  skill: number;
  weather: WeatherPhysicsProfile;
}): RacerTelemetry {
  const base = createInitialRacer({
    id: params.id,
    name: params.name,
    code: params.code,
    isAi: true,
    isLocal: false,
    aiStyle: params.aiStyle,
    loadout: params.loadout,
    track: params.track,
    gridIndex: params.aiIndex + 1,
  });

  // Stagger AI evenly around t = 0.20 .. 0.86 so the start straight stays clear for the player
  const t = (0.2 + (params.aiIndex / Math.max(1, params.totalAi)) * 0.66) % 1;
  const pt = sampleTrackAt(params.track, t);
  const heading = Math.atan2(pt.tx, pt.tz);
  const rollingSpeed = 34;

  const benchmarkMs = generateAiQualifyingLapMs(
    params.track,
    params.loadout,
    params.skill,
    params.weather,
    params.aiIndex + 1,
  );

  return {
    ...base,
    x: pt.x,
    y: pt.y,
    z: pt.z,
    vx: Math.sin(heading) * rollingSpeed,
    vz: Math.cos(heading) * rollingSpeed,
    heading,
    speed: rollingSpeed,
    trackT: t,
    lateralOffset: 0,
    totalProgress: t,
    bestLapMs: benchmarkMs,
    lastLapMs: benchmarkMs,
    currentLapStartMs: 0,
  };
}

/**
 * Sorts racers in place by fastest qualifying lap time (ascending).
 * Drivers who have set a timed lap always rank ahead of untimed drivers.
 * Updates each racer's `position` (1..N) and `gapToLeaderMs` (delta to Pole time).
 */
export function sortQualifyingStandings(racers: RacerTelemetry[]): RacerTelemetry[] {
  const ordered = [...racers].sort((a, b) => {
    const aHas = a.bestLapMs !== null && a.bestLapMs > 0;
    const bHas = b.bestLapMs !== null && b.bestLapMs > 0;
    if (aHas && bHas) {
      if (a.bestLapMs! !== b.bestLapMs!) {
        return a.bestLapMs! - b.bestLapMs!;
      }
      return a.id.localeCompare(b.id);
    }
    if (aHas) return -1;
    if (bHas) return 1;
    return b.totalProgress - a.totalProgress;
  });

  const poleTimeMs =
    ordered[0] && ordered[0].bestLapMs !== null && ordered[0].bestLapMs > 0
      ? ordered[0].bestLapMs
      : null;

  ordered.forEach((r, idx) => {
    r.position = idx + 1;
    if (poleTimeMs !== null && r.bestLapMs !== null && r.bestLapMs > 0) {
      r.gapToLeaderMs = idx === 0 ? 0 : Math.max(0, Math.round(r.bestLapMs - poleTimeMs));
    } else {
      r.gapToLeaderMs = 0;
    }
  });

  return ordered;
}

/**
 * Builds the official Qualifying Results & Starting Grid summary at session conclusion.
 */
export function buildQualifyingSummary(
  track: BakedTrack,
  racers: RacerTelemetry[],
  sessionElapsedMs: number,
): QualifyingSummary {
  const sorted = sortQualifyingStandings(racers);
  const poleTimeMs =
    sorted[0] && sorted[0].bestLapMs !== null && sorted[0].bestLapMs > 0
      ? sorted[0].bestLapMs
      : null;

  const grid: QualifyingGridEntry[] = sorted.map((r, idx) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    gridPosition: idx + 1,
    bestLapMs: r.bestLapMs,
    gapToPoleMs:
      poleTimeMs !== null && r.bestLapMs !== null && r.bestLapMs > 0
        ? idx === 0
          ? 0
          : Math.max(0, Math.round(r.bestLapMs - poleTimeMs))
        : null,
    chassis: r.loadout.chassis,
    primaryColor: r.loadout.primaryColor,
    isLocal: r.isLocal,
    isAi: r.isAi,
  }));

  const localEntry = grid.find((g) => g.isLocal) ?? grid[grid.length - 1];

  return {
    trackId: track.def.id,
    trackName: track.def.name,
    sessionElapsedMs,
    playerGridPosition: localEntry ? localEntry.gridPosition : sorted.length,
    totalRacers: grid.length,
    playerBestLapMs: localEntry ? localEntry.bestLapMs : null,
    poleTimeMs,
    gapToPoleMs: localEntry ? localEntry.gapToPoleMs : null,
    gridOrder: grid.map((g) => g.id),
    grid,
  };
}

/**
 * Resolves the starting grid slot index (0-based) for a given driver ID
 * based on an optional qualifying `gridOrder` array.
 */
export function resolveGridIndex(
  driverId: string,
  fallbackIndex: number,
  gridOrder: string[] | null,
): number {
  if (!gridOrder || gridOrder.length === 0) return fallbackIndex;
  const idx = gridOrder.indexOf(driverId);
  return idx >= 0 ? idx : fallbackIndex;
}
