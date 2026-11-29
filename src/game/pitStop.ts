import { computePitRefuelTarget } from './fuel.ts';
import { sampleTrackAt, type BakedTrack } from './tracks.ts';
import type { RacerTelemetry, TireId } from './types.ts';

// Normalized spline positions for the pit lane along the main straight (start/finish is t = 0.05)
export const PIT_ENTRY_START_T = 0.945;
export const PIT_ENTRY_END_T = 0.018;
export const PIT_BOX_T = 0.022;
export const PIT_EXIT_T = 0.078;
export const PIT_LIMITER_SPEED = 20; // m/s (~72 km/h pit lane limiter)

export interface PitServiceTracker {
  targetTire: TireId;
  serviceDurationMs: number;
  serviceElapsedMs: number;
  entryElapsedMs: number;
  initialDamage: number;
  initialTireWear: number;
  initialFuel: number;
  targetFuel: number;
  completedStop: boolean;
}

export interface ConditionPhysicsModifiers {
  gripMultiplier: number;
  brakingMultiplier: number;
  speedMultiplier: number;
  accelMultiplier: number;
}

/**
 * Relative tire degradation rates per compound (soft slicks grip hardest but degrade quickest).
 */
export const TIRE_COMPOUND_WEAR_RATE: Record<TireId, number> = {
  soft: 1.38,
  medium: 0.84,
  drift: 0.98,
  rally: 0.78,
};

export const PIT_TIRE_OPTIONS: Array<{ id: TireId; short: string; label: string; hint: string }> = [
  { id: 'soft', short: 'SOFT', label: 'Soft Slick', hint: 'Peak dry grip' },
  { id: 'medium', short: 'MED', label: 'Medium', hint: 'Balanced wear' },
  { id: 'drift', short: 'DRFT', label: 'Drift Spec', hint: 'Slide control' },
  { id: 'rally', short: 'WET', label: 'Rally / Wet', hint: 'Rain & gravel' },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

/**
 * Circular signed delta from `fromT` to `toT` in [-0.5, 0.5).
 */
export function circularTDelta(fromT: number, toT: number): number {
  let d = (toT - fromT) % 1;
  if (d >= 0.5) d -= 1;
  if (d < -0.5) d += 1;
  return d;
}

/**
 * Checks whether a car is currently inside the pit-entry capture window before the pit box.
 */
export function isInPitEntryWindow(trackT: number): boolean {
  return trackT >= PIT_ENTRY_START_T || trackT <= PIT_ENTRY_END_T;
}

/**
 * Returns the lateral offset (left side of main straight, opposite grandstand) for the pit lane.
 */
export function getPitLaneLateralOffset(track: BakedTrack): number {
  return -(track.def.roadWidth * 0.5 + 1.85);
}

/**
 * Computes pit box stationary service time (ms):
 * 2.5s base quick 4-wheel tyre change + up to 2.5s for minor chassis/aero damage repairs
 * + optional refueling overhead when adding substantial fuel.
 */
export function computePitServiceDurationMs(damage: number, fuelToAdd = 0): number {
  const clampedDmg = clamp(damage, 0, 100);
  const baseTyreChangeMs = 2500;
  const repairTimeMs = Math.round(clampedDmg * 25);
  const refuelTimeMs = Math.round(Math.max(0, fuelToAdd) * 22);
  return baseTyreChangeMs + repairTimeMs + refuelTimeMs;
}

/**
 * Translates tire wear (100 fresh -> 0 worn) and minor vehicle damage (0 pristine -> 100 damaged)
 * into real physics multipliers affecting lap pace and cornering grip.
 */
export function getConditionModifiers(tireWear: number, damage: number): ConditionPhysicsModifiers {
  const wearLife = clamp(tireWear, 0, 100) / 100; // 1.0 fresh -> 0.0 dead
  const dmg = clamp(damage, 0, 100) / 100; // 0.0 clean -> 1.0 heavy minor damage

  // Tires hold near-peak grip until ~70% life, then lose grip progressively down to 0.72x
  const tireDrop = wearLife >= 0.7 ? (1 - wearLife) * 0.14 : 0.042 + ((0.7 - wearLife) / 0.7) * 0.24;
  const gripMultiplier = clamp((1 - tireDrop) * (1 - dmg * 0.1), 0.66, 1.0);
  const brakingMultiplier = clamp((1 - tireDrop * 0.75) * (1 - dmg * 0.08), 0.72, 1.0);
  const speedMultiplier = clamp(1 - dmg * 0.14 - (1 - wearLife) * 0.03, 0.82, 1.0);
  const accelMultiplier = clamp(1 - dmg * 0.12 - tireDrop * 0.35, 0.78, 1.0);

  return {
    gripMultiplier,
    brakingMultiplier,
    speedMultiplier,
    accelMultiplier,
  };
}

/**
 * Computes incremental tire wear during a physics substep (returns percentage points lost).
 */
export function computeTireWearDelta(params: {
  tireId: TireId;
  speed: number;
  slipRatio: number;
  isDrifting: boolean;
  onTrack: boolean;
  dt: number;
}): number {
  if (params.speed < 4) return 0;
  const speedFactor = clamp(params.speed / 72, 0.1, 1.35);
  const slipFactor = 1 + params.slipRatio * 2.1 + (params.isDrifting ? 0.95 : 0);
  const offTrackFactor = params.onTrack ? 1.0 : 1.45;
  // Tuned so softs lose ~20-26% per lap on a 38s circuit (making 1-stop vs no-stop genuinely strategic)
  const basePerSec = 0.42;
  return basePerSec * TIRE_COMPOUND_WEAR_RATE[params.tireId] * speedFactor * slipFactor * offTrackFactor * params.dt;
}

/**
 * Computes minor vehicle damage from a wall or car-to-car impact speed (m/s).
 */
export function computeImpactDamage(impactSpeedMs: number): number {
  if (impactSpeedMs <= 5.5) return 0;
  return clamp((impactSpeedMs - 5.5) * 0.72, 0, 24);
}

/**
 * Creates a fresh PitServiceTracker when a car enters the pit lane.
 */
export function createPitServiceTracker(
  racer: RacerTelemetry,
  targetTire: TireId,
  lapLimit = 3,
): PitServiceTracker {
  const targetFuel = computePitRefuelTarget(racer, lapLimit);
  const fuelToAdd = Math.max(0, targetFuel - racer.fuel);
  return {
    targetTire,
    serviceDurationMs: computePitServiceDurationMs(racer.damage, fuelToAdd),
    serviceElapsedMs: 0,
    entryElapsedMs: 0,
    initialDamage: racer.damage,
    initialTireWear: racer.tireWear,
    initialFuel: racer.fuel,
    targetFuel,
    completedStop: false,
  };
}

/**
 * Advances a car through the 3-stage pit stop sequence (`entering` -> `servicing` -> `exiting` -> `none`).
 * Updates world coordinates, smooth lateral guidance into the pit box, animated repair/tyre swap,
 * lap counter across the start/finish line on exit, and cumulative pit stop time.
 */
export function stepPitStopSequence(
  racer: RacerTelemetry,
  tracker: PitServiceTracker,
  track: BakedTrack,
  dt: number,
  raceElapsedMs: number,
  lapLimit: number,
): { racer: RacerTelemetry; tracker: PitServiceTracker; justStartedService: boolean; justFinishedService: boolean } {
  const pitLateral = getPitLaneLateralOffset(track);
  let nextState = racer.pitState;
  let trackT = racer.trackT;
  let lateralOffset = racer.lateralOffset;
  let speed = racer.speed;
  let tireWear = racer.tireWear;
  let fuel = racer.fuel;
  let damage = racer.damage;
  let boostCharge = racer.boostCharge;
  let loadout = racer.loadout;
  let pitStops = racer.pitStops;
  let totalPitTimeMs = racer.totalPitTimeMs + dt * 1000;
  let justStartedService = false;
  let justFinishedService = false;

  const nextTracker: PitServiceTracker = { ...tracker };
  const prevT = racer.trackT;

  if (nextState === 'entering') {
    nextTracker.entryElapsedMs += dt * 1000;
    const distToBoxT = circularTDelta(trackT, PIT_BOX_T);
    const distMeters = distToBoxT * track.totalLength;

    // Guide smoothly onto the left pit lane apron & decelerate to pit limiter speed
    lateralOffset += (pitLateral - lateralOffset) * (1 - Math.exp(-5.5 * dt));
    const targetSpeed = distMeters < 22 ? Math.max(4, distMeters * 0.9) : PIT_LIMITER_SPEED;
    speed += (targetSpeed - speed) * (1 - Math.exp(-7 * dt));

    const advanceT = (speed * dt) / track.totalLength;
    if (distMeters <= 1.2 || advanceT >= distToBoxT) {
      trackT = PIT_BOX_T;
      lateralOffset = pitLateral;
      speed = 0;
      nextState = 'servicing';
      justStartedService = true;
    } else {
      trackT = ((trackT + advanceT) % 1 + 1) % 1;
    }
  } else if (nextState === 'servicing') {
    speed = 0;
    trackT = PIT_BOX_T;
    lateralOffset = pitLateral;
    nextTracker.serviceElapsedMs += dt * 1000;
    const ratio = clamp(nextTracker.serviceElapsedMs / Math.max(1, nextTracker.serviceDurationMs), 0, 1);

    // Smoothly visualize repairs, refueling & fresh rubber installation across the stop
    tireWear = nextTracker.initialTireWear + (100 - nextTracker.initialTireWear) * ratio;
    fuel = nextTracker.initialFuel + (nextTracker.targetFuel - nextTracker.initialFuel) * ratio;
    damage = nextTracker.initialDamage * (1 - ratio);
    boostCharge = Math.min(1, boostCharge + dt * 0.55);

    if (ratio >= 1) {
      tireWear = 100;
      fuel = nextTracker.targetFuel;
      damage = 0;
      boostCharge = 1;
      if (loadout.tires !== nextTracker.targetTire) {
        loadout = { ...loadout, tires: nextTracker.targetTire };
      }
      if (!nextTracker.completedStop) {
        pitStops += 1;
        nextTracker.completedStop = true;
      }
      nextState = 'exiting';
      justFinishedService = true;
    }
  } else if (nextState === 'exiting') {
    const distToExitT = circularTDelta(trackT, PIT_EXIT_T);
    const distMeters = distToExitT * track.totalLength;

    // Accelerate cleanly out of the box up to 34 m/s and merge smoothly back onto the left racing line
    const targetExitSpeed = 34;
    speed += (targetExitSpeed - speed) * (1 - Math.exp(-4.5 * dt));
    const mergeRatio = clamp(1 - distMeters / (Math.max(1, circularTDelta(PIT_BOX_T, PIT_EXIT_T) * track.totalLength)), 0, 1);
    const targetMergeLateral = pitLateral + (-(track.def.roadWidth * 0.24) - pitLateral) * mergeRatio;
    lateralOffset += (targetMergeLateral - lateralOffset) * (1 - Math.exp(-6 * dt));

    const advanceT = (speed * dt) / track.totalLength;
    if (distMeters <= 1.5 || advanceT >= distToExitT) {
      trackT = PIT_EXIT_T;
      nextState = 'none';
    } else {
      trackT = ((trackT + advanceT) % 1 + 1) % 1;
    }
  }

  const pt = sampleTrackAt(track, trackT);
  const heading = normalizeAngle(Math.atan2(pt.tx, pt.tz));
  const x = pt.x + pt.nx * lateralOffset;
  const y = pt.y;
  const z = pt.z + pt.nz * lateralOffset;
  const vx = Math.sin(heading) * speed;
  const vz = Math.cos(heading) * speed;

  // Handle start/finish line crossing cleanly while exiting the pit lane (t = 0.05 sits between PIT_BOX_T and PIT_EXIT_T)
  const START_LINE_T = 0.05;
  const shiftedPrev = ((prevT - START_LINE_T) + 1) % 1;
  const shiftedCurr = ((trackT - START_LINE_T) + 1) % 1;

  let lap = racer.lap;
  let currentLapStartMs = racer.currentLapStartMs;
  let lastLapMs = racer.lastLapMs;
  let bestLapMs = racer.bestLapMs;
  let finished = racer.finished;
  let finishTimeMs = racer.finishTimeMs;
  const sectorTimesMs: [number | null, number | null, number | null] = [...racer.sectorTimesMs];

  if (shiftedPrev > 0.82 && shiftedCurr < 0.18 && raceElapsedMs > 4000) {
    const lapTime = Math.max(5000, raceElapsedMs - currentLapStartMs);
    const s1 = sectorTimesMs[0] ?? lapTime * 0.33;
    const s2 = sectorTimesMs[1] ?? lapTime * 0.33;
    sectorTimesMs[2] = Math.max(1000, lapTime - s1 - s2);
    lastLapMs = lapTime;
    if (bestLapMs === null || lapTime < bestLapMs) {
      bestLapMs = lapTime;
    }
    currentLapStartMs = raceElapsedMs;
    if (!finished && lap >= lapLimit) {
      finished = true;
      finishTimeMs = raceElapsedMs;
    } else {
      lap += 1;
    }
  }

  const totalProgress = (finished ? lapLimit + 1 : lap - 1) + shiftedCurr;

  return {
    racer: {
      ...racer,
      x,
      y,
      z,
      vx,
      vz,
      heading,
      angularVel: 0,
      speed,
      steerAngle: 0,
      wheelSpin: racer.wheelSpin + (speed / 0.38) * dt,
      bodyRoll: 0,
      bodyPitch: nextState === 'servicing' ? 0 : nextState === 'exiting' ? -0.02 : 0.02,
      throttle: nextState === 'exiting' ? 0.65 : nextState === 'entering' ? 0.18 : 0,
      brake: nextState === 'servicing' ? 1 : 0,
      rpm: nextState === 'servicing' ? 2400 : Math.round(2800 + (speed / 36) * 4200),
      gear: nextState === 'servicing' ? 1 : speed > 22 ? 2 : 1,
      boostCharge,
      isBoosting: false,
      isDrifting: false,
      slipRatio: 0,
      onTrack: true,
      loadout,
      tireWear,
      fuel,
      damage,
      pitState: nextState,
      pitStops,
      totalPitTimeMs,
      trackT,
      lateralOffset,
      lap,
      totalProgress,
      sector: shiftedCurr < 0.333 ? 1 : shiftedCurr < 0.666 ? 2 : 3,
      sectorTimesMs,
      currentLapStartMs,
      lastLapMs,
      bestLapMs,
      finished,
      finishTimeMs,
    },
    tracker: nextTracker,
    justStartedService,
    justFinishedService,
  };
}
