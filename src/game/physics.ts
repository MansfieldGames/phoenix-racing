import {
  computeFuelBurnDelta,
  estimateFuelPerLap,
  getFuelPhysicsModifiers,
  getFuelTankCapacity,
} from './fuel.ts';
import { computeVehicleStats } from './loadouts.ts';
import {
  computeImpactDamage,
  computeTireWearDelta,
  getConditionModifiers,
} from './pitStop.ts';
import {
  getStartGridSlot,
  projectPointToTrack,
  sampleTrackAt,
  type BakedTrack,
} from './tracks.ts';
import type {
  AiDriverStyle,
  ControlInput,
  LeaderboardEntry,
  RacerTelemetry,
  VehicleLoadout,
} from './types.ts';
import {
  getEffectiveWeatherGrip,
  WEATHER_SPECS,
  type WeatherPhysicsProfile,
} from './weather.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function createInitialRacer(params: {
  id: string;
  name: string;
  code: string;
  isAi: boolean;
  isLocal: boolean;
  aiStyle?: AiDriverStyle;
  loadout: VehicleLoadout;
  track: BakedTrack;
  gridIndex: number;
  initialFuel?: number;
  fuelPerLapEst?: number;
}): RacerTelemetry {
  const slot = getStartGridSlot(params.track, params.gridIndex);
  const fuelCapacity = getFuelTankCapacity(params.loadout.chassis);
  const fuelPerLapEst = params.fuelPerLapEst ?? estimateFuelPerLap(params.track, params.loadout);
  const defaultFuel = clamp(Math.round((fuelPerLapEst * (params.track.def.laps + 0.5)) * 2) / 2, 6, fuelCapacity);
  const fuel =
    typeof params.initialFuel === 'number' && Number.isFinite(params.initialFuel)
      ? clamp(params.initialFuel, 0, fuelCapacity)
      : defaultFuel;
  return {
    id: params.id,
    name: params.name,
    code: params.code,
    isAi: params.isAi,
    isLocal: params.isLocal,
    aiStyle: params.aiStyle,
    loadout: params.loadout,
    x: slot.x,
    y: slot.y,
    z: slot.z,
    vx: 0,
    vz: 0,
    heading: slot.heading,
    angularVel: 0,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    throttle: 0,
    brake: 0,
    rpm: 2100,
    gear: 1,
    boostCharge: 1.0,
    isBoosting: false,
    isDrifting: false,
    slipRatio: 0,
    onTrack: true,
    tireWear: 100,
    fuel,
    fuelCapacity,
    fuelPerLapEst,
    damage: 0,
    pitState: 'none',
    pitStops: 0,
    totalPitTimeMs: 0,
    trackT: slot.t,
    lateralOffset: slot.lateralOffset,
    lap: 1,
    totalProgress: slot.t > 0.5 ? slot.t - 1 : slot.t,
    sector: 1,
    sectorTimesMs: [null, null, null],
    currentLapStartMs: 0,
    lastLapMs: null,
    bestLapMs: null,
    finished: false,
    finishTimeMs: null,
    position: params.gridIndex + 1,
    gapToLeaderMs: 0,
  };
}

export function computeGearAndRpm(
  speed: number,
  maxSpeed: number,
  throttle: number,
  isBoosting: boolean,
): { gear: number; rpm: number } {
  const ratio = clamp(speed / Math.max(maxSpeed, 1), 0, 1.25);
  const gearThresholds = [0, 0.16, 0.31, 0.47, 0.64, 0.81, 0.96, 1.3];
  let gear = 1;
  for (let g = 1; g <= 7; g++) {
    if (ratio >= gearThresholds[g - 1]) {
      gear = g;
    }
  }
  const low = gearThresholds[gear - 1];
  const high = gearThresholds[gear];
  const gearPos = clamp((ratio - low) / Math.max(high - low, 0.05), 0, 1);
  const baseRpm = 2200 + gearPos * 6800 + (isBoosting ? 500 : 0);
  const rpm = Math.round(clamp(baseRpm + throttle * 350, 1900, 9600));
  return { gear, rpm };
}

export function stepVehiclePhysics(
  racer: RacerTelemetry,
  input: ControlInput,
  track: BakedTrack,
  rawDt: number,
  raceElapsedMs: number,
  weather: WeatherPhysicsProfile = WEATHER_SPECS.sunny,
  lapLimit: number = track.def.laps,
  enableWearAndDamage = true,
): RacerTelemetry {
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
  const stats = computeVehicleStats(racer.loadout);
  const weatherGrip = getEffectiveWeatherGrip(weather, racer.loadout.tires);
  const condMods = enableWearAndDamage
    ? getConditionModifiers(racer.tireWear, racer.damage)
    : { gripMultiplier: 1, brakingMultiplier: 1, speedMultiplier: 1, accelMultiplier: 1 };
  const fuelCapacity = racer.fuelCapacity > 0 ? racer.fuelCapacity : getFuelTankCapacity(racer.loadout.chassis);
  const currentFuel = Number.isFinite(racer.fuel) ? racer.fuel : fuelCapacity;
  const fuelMods = getFuelPhysicsModifiers(currentFuel, fuelCapacity, racer.loadout.engine);

  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const steer = clamp(input.steer, -1, 1);

  const fwdX = Math.sin(racer.heading);
  const fwdZ = Math.cos(racer.heading);
  const rightX = Math.cos(racer.heading);
  const rightZ = -Math.sin(racer.heading);

  // Decompose current velocity into local forward and lateral components
  let vForward = racer.vx * fwdX + racer.vz * fwdZ;
  let vLateral = racer.vx * rightX + racer.vz * rightZ;

  // Boost / ERS management (unavailable when fuel tank is dry)
  const wantsBoost = !fuelMods.isStarved && input.boost && racer.boostCharge > 0.04 && throttle > 0.15;
  let boostCharge = racer.boostCharge;
  if (wantsBoost) {
    boostCharge = Math.max(0, boostCharge - stats.boostDrainRate * dt);
  } else {
    const regenMultiplier = racer.isDrifting ? 1.85 : brake > 0.25 ? 1.55 : 1.0;
    boostCharge = Math.min(1, boostCharge + stats.boostRechargeRate * regenMultiplier * dt);
  }

  // Track surface, weather & tire-condition grip check
  const halfRoad = track.def.roadWidth * 0.5;
  const onTrack = Math.abs(racer.lateralOffset) <= halfRoad + 1.2;
  const surfaceGrip =
    track.def.gripMultiplier *
    weatherGrip *
    condMods.gripMultiplier *
    (onTrack ? 1.0 : stats.offTrackGrip);

  // Longitudinal forces (acceleration, braking, reverse, aerodynamic drag, off-track & wet hydrodynamic drag)
  const effectiveMaxSpeed =
    (stats.maxSpeed + (wantsBoost ? stats.boostTopSpeedBonus : 0)) *
    condMods.speedMultiplier *
    fuelMods.speedMultiplier *
    (onTrack ? 1.0 : 0.72 + stats.offTrackGrip * 0.22);

  if (throttle > 0) {
    const speedFactor = 1 - clamp(vForward / (effectiveMaxSpeed * 1.15), 0, 0.88);
    const accel =
      (stats.acceleration *
        weather.accelTractionMultiplier *
        condMods.accelMultiplier *
        fuelMods.accelMultiplier *
        (0.45 + 0.55 * speedFactor) +
        (wantsBoost ? stats.boostPower : 0)) *
      throttle;
    vForward += accel * dt;
  }

  if (brake > 0) {
    if (vForward > 1.5) {
      const effectiveBraking =
        stats.braking *
        weather.brakingMultiplier *
        condMods.brakingMultiplier *
        fuelMods.brakingMultiplier *
        (0.6 + 0.4 * weatherGrip);
      vForward = Math.max(0, vForward - effectiveBraking * brake * dt);
    } else {
      // Reverse gear
      vForward = Math.max(-18, vForward - 18 * brake * dt);
    }
  }

  // Natural rolling resistance + quadratic aero drag (standing water adds hydrodynamic drag)
  const rollingDrag =
    (onTrack ? 2.2 * weather.rollingDragMultiplier : 9.5 * (1.15 - stats.offTrackGrip * 0.6));
  const aeroDrag = 0.0024 * vForward * Math.abs(vForward);
  if (Math.abs(vForward) > 0.05) {
    const sign = Math.sign(vForward);
    vForward -= sign * rollingDrag * dt;
    vForward -= aeroDrag * dt;
    if (Math.sign(vForward) !== sign && throttle === 0 && brake === 0) {
      vForward = 0;
    }
  } else if (throttle === 0 && brake === 0) {
    vForward = 0;
  }

  vForward = clamp(vForward, -18, effectiveMaxSpeed * 1.08);

  // Steering & Drift dynamics
  const speedAbs = Math.abs(vForward);
  const speedRatio = clamp(speedAbs / stats.maxSpeed, 0, 1);
  const isDrifting = input.drift && speedAbs > 18 && Math.abs(steer) > 0.15;

  // Steering sensitivity scales smoothly with speed & available surface grip
  const steerSpeedEnvelope =
    clamp(speedAbs / 9, 0, 1) * (1 - speedRatio * (0.36 - stats.downforce * 0.12));
  const driftTurnBoost = isDrifting ? 1.28 + stats.driftFactor * 0.24 : 1.0;
  const wetSteeringFactor = 0.86 + 0.14 * weatherGrip;
  const reverseFlip = vForward >= -0.5 ? 1 : -1;
  const targetYawRate =
    steer * stats.turnRate * steerSpeedEnvelope * driftTurnBoost * wetSteeringFactor * reverseFlip;

  const yawResponse = (isDrifting ? 6.5 : 10.5) * (1 - weather.wetness * 0.18);
  const angularVel = racer.angularVel + (targetYawRate - racer.angularVel) * (1 - Math.exp(-yawResponse * dt));
  let heading = normalizeAngle(racer.heading + angularVel * dt);

  // Lateral tire friction (lower while drifting or on wet rain-soaked asphalt)
  const downforceGripBonus = 1 + stats.downforce * speedRatio * 0.45;
  const lateralGripCoeff =
    stats.lateralGrip *
    surfaceGrip *
    downforceGripBonus *
    (isDrifting ? 0.34 + (1 - stats.driftFactor) * 0.22 : 1.0);

  // Transfer part of lateral slip into forward stability when exiting turns
  vLateral *= Math.exp(-lateralGripCoeff * dt);

  // During drift (or wet high-speed cornering), centripetal kick-out creates authentic rear slip feel
  if (isDrifting) {
    vLateral += -steer * speedAbs * 0.18 * stats.driftFactor * weather.driftSlipBoost * dt;
  } else if (weather.wetness > 0.35 && speedAbs > 24 && Math.abs(steer) > 0.35) {
    vLateral += -steer * speedAbs * 0.065 * weather.wetness * dt;
  }

  // Reconstruct world velocity
  const newFwdX = Math.sin(heading);
  const newFwdZ = Math.cos(heading);
  const newRightX = Math.cos(heading);
  const newRightZ = -Math.sin(heading);

  let vx = newFwdX * vForward + newRightX * vLateral;
  let vz = newFwdZ * vForward + newRightZ * vLateral;

  let x = racer.x + vx * dt;
  let z = racer.z + vz * dt;

  // Project onto track spline for elevation, barriers, and lap progression
  const prevT = racer.trackT;
  let proj = projectPointToTrack(track, x, z, prevT);
  const barrierLimit = halfRoad + 4.2;

  let damage = racer.damage;
  if (Math.abs(proj.lateralOffset) > barrierLimit) {
    const sign = Math.sign(proj.lateralOffset);
    const clampedOffset = sign * barrierLimit;
    x = proj.point.x + proj.point.nx * clampedOffset;
    z = proj.point.z + proj.point.nz * clampedOffset;

    // Damp outward velocity component & nudge heading softly back toward track tangent
    const outwardSpeed = vx * proj.point.nx * sign + vz * proj.point.nz * sign;
    if (outwardSpeed > 0) {
      if (enableWearAndDamage) {
        damage = clamp(damage + computeImpactDamage(outwardSpeed), 0, 100);
      }
      vx -= proj.point.nx * sign * outwardSpeed * 1.25;
      vz -= proj.point.nz * sign * outwardSpeed * 1.25;
    }
    vx *= 0.86;
    vz *= 0.86;

    const trackHeading = Math.atan2(proj.point.tx, proj.point.tz);
    const headingErr = normalizeAngle(trackHeading - heading);
    heading = normalizeAngle(heading + headingErr * 0.18);
    proj = projectPointToTrack(track, x, z, proj.t);
  }

  const speed = Math.hypot(vx, vz);
  const y = proj.point.y;

  // Lap & Sector detection (start/finish line sits at t = 0.05)
  const START_LINE_T = 0.05;
  const shiftedPrev = ((prevT - START_LINE_T) + 1) % 1;
  const shiftedCurr = ((proj.t - START_LINE_T) + 1) % 1;

  let lap = racer.lap;
  let currentLapStartMs = racer.currentLapStartMs;
  let lastLapMs = racer.lastLapMs;
  let bestLapMs = racer.bestLapMs;
  let finished = racer.finished;
  let finishTimeMs = racer.finishTimeMs;
  const sectorTimesMs: [number | null, number | null, number | null] = [...racer.sectorTimesMs];

  // Crossing forward over start/finish line: shiftedPrev > 0.82 && shiftedCurr < 0.18
  if (shiftedPrev > 0.82 && shiftedCurr < 0.18 && raceElapsedMs > 4000) {
    const lapTime = Math.max(5000, raceElapsedMs - currentLapStartMs);
    // Record sector 3 split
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

  // Sector splits (S1: 0..0.333, S2: 0.333..0.666, S3: 0.666..1.0)
  let sector: 1 | 2 | 3 = 1;
  if (shiftedCurr < 0.333) {
    sector = 1;
  } else if (shiftedCurr < 0.666) {
    sector = 2;
    if (racer.sector === 1 && raceElapsedMs > currentLapStartMs + 1000) {
      sectorTimesMs[0] = raceElapsedMs - currentLapStartMs;
    }
  } else {
    sector = 3;
    if (racer.sector === 2 && raceElapsedMs > currentLapStartMs + 2000) {
      const s1 = sectorTimesMs[0] ?? 0;
      sectorTimesMs[1] = Math.max(1000, raceElapsedMs - currentLapStartMs - s1);
    }
  }

  // Monotonic progress for position sorting (handles cars behind start line before lap 1 start)
  const behindLineAtStart = lap === 1 && shiftedCurr > 0.85 && raceElapsedMs < 8000;
  const lapProgress = behindLineAtStart ? shiftedCurr - 1 : shiftedCurr;
  const totalProgress = (finished ? lapLimit + 1 : lap - 1) + lapProgress;

  const { gear, rpm } = computeGearAndRpm(speed, stats.maxSpeed, throttle, wantsBoost);
  const slipRatio = clamp(Math.abs(vLateral) / Math.max(speed, 6), 0, 1);

  const tireWear = enableWearAndDamage
    ? clamp(
        racer.tireWear -
          computeTireWearDelta({
            tireId: racer.loadout.tires,
            speed,
            slipRatio,
            isDrifting,
            onTrack,
            dt,
          }),
        0,
        100,
      )
    : racer.tireWear;

  const fuelBurn = computeFuelBurnDelta({
    loadout: racer.loadout,
    throttle,
    rpm,
    isBoosting: wantsBoost,
    dt,
  });
  const fuel = clamp(currentFuel - fuelBurn, 0, fuelCapacity);

  // Smooth visual feedback values
  const targetSteerAngle = steer * 0.48;
  const steerAngle = racer.steerAngle + (targetSteerAngle - racer.steerAngle) * (1 - Math.exp(-14 * dt));
  const targetRoll = clamp(-angularVel * speedRatio * 0.12, -0.14, 0.14);
  const bodyRoll = racer.bodyRoll + (targetRoll - racer.bodyRoll) * (1 - Math.exp(-10 * dt));
  const targetPitch = clamp((brake * 0.045) - (throttle * 0.03 + (wantsBoost ? 0.025 : 0)), -0.07, 0.07);
  const bodyPitch = racer.bodyPitch + (targetPitch - racer.bodyPitch) * (1 - Math.exp(-10 * dt));

  return {
    ...racer,
    x,
    y,
    z,
    vx,
    vz,
    heading,
    angularVel,
    speed,
    steerAngle,
    wheelSpin: racer.wheelSpin + (vForward / 0.38) * dt,
    bodyRoll,
    bodyPitch,
    throttle,
    brake,
    rpm,
    gear,
    boostCharge,
    isBoosting: wantsBoost,
    isDrifting,
    slipRatio,
    onTrack,
    tireWear,
    fuel,
    fuelCapacity,
    damage,
    trackT: proj.t,
    lateralOffset: proj.lateralOffset,
    lap,
    totalProgress,
    sector,
    sectorTimesMs,
    currentLapStartMs,
    lastLapMs,
    bestLapMs,
    finished,
    finishTimeMs,
  };
}

export function resolveCarCollisions(racers: RacerTelemetry[], enableDamage = true): void {
  const minDist = 3.1;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      // Cars inside the pit lane are ghosted from on-track traffic collisions
      if (a.pitState !== 'none' || b.pitState !== 'none') continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.0001 && dSq < minDistSq) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = (minDist - d) * 0.52;

        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;
        if (velAlongNormal < 0) {
          if (enableDamage) {
            const impactDmg = computeImpactDamage(-velAlongNormal) * 0.65;
            if (impactDmg > 0) {
              a.damage = clamp(a.damage + impactDmg, 0, 100);
              b.damage = clamp(b.damage + impactDmg, 0, 100);
            }
          }
          const impulse = -velAlongNormal * 0.55;
          a.vx -= nx * impulse;
          a.vz -= nz * impulse;
          b.vx += nx * impulse;
          b.vz += nz * impulse;
        }
      }
    }
  }
}

export function updateStandings(racers: RacerTelemetry[], trackLength: number): void {
  const sorted = [...racers].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.totalProgress - a.totalProgress;
  });

  const leader = sorted[0];
  sorted.forEach((r, idx) => {
    r.position = idx + 1;
    if (idx === 0 || !leader) {
      r.gapToLeaderMs = 0;
    } else if (r.finished && leader.finished && r.finishTimeMs && leader.finishTimeMs) {
      r.gapToLeaderMs = Math.max(0, r.finishTimeMs - leader.finishTimeMs);
    } else {
      const progressDiff = Math.max(0, leader.totalProgress - r.totalProgress);
      const distGap = progressDiff * trackLength;
      const refSpeed = Math.max(r.speed, 38);
      r.gapToLeaderMs = Math.round((distGap / refSpeed) * 1000);
    }
  });
}

// 3 genuinely distinct AI driving policies for competitive grid & esports broadcast action
export function computeAiInput(
  racer: RacerTelemetry,
  allRacers: RacerTelemetry[],
  track: BakedTrack,
  skillScale = 0.94,
  weather: WeatherPhysicsProfile = WEATHER_SPECS.sunny,
): ControlInput {
  const style: AiDriverStyle = racer.aiStyle ?? 'technician';
  const lookAheadMeters =
    style === 'aggressive' ? 22 : style === 'slipstream' ? 28 : 26;
  const lookAheadT = (racer.trackT + lookAheadMeters / track.totalLength) % 1;
  const farLookAheadT = (racer.trackT + (56 + weather.wetness * 14) / track.totalLength) % 1;

  const targetPt = sampleTrackAt(track, lookAheadT);
  const farPt = sampleTrackAt(track, farLookAheadT);

  // Preferred racing line offset by archetype
  let desiredOffset = 0;
  if (style === 'technician') {
    // Hug the inside apex of upcoming corners
    desiredOffset = clamp(-farPt.curvature * 140, -track.def.roadWidth * 0.28, track.def.roadWidth * 0.28);
  } else if (style === 'aggressive') {
    // Wide entry, late dive
    desiredOffset = clamp(targetPt.curvature * 110, -track.def.roadWidth * 0.3, track.def.roadWidth * 0.3);
  } else {
    // Slipstream hunter: align behind closest car ahead if within 35m, then pull out to overtake
    let slipTarget: RacerTelemetry | null = null;
    let bestAhead = 38;
    for (const other of allRacers) {
      if (other.id === racer.id) continue;
      const dtAhead = ((other.trackT - racer.trackT) + 1) % 1;
      const distAhead = dtAhead * track.totalLength;
      if (distAhead > 4 && distAhead < bestAhead) {
        bestAhead = distAhead;
        slipTarget = other;
      }
    }
    if (slipTarget) {
      if (bestAhead > 14) {
        desiredOffset = slipTarget.lateralOffset;
      } else {
        desiredOffset = slipTarget.lateralOffset > 0 ? -4.2 : 4.2;
      }
    }
  }

  // Overtake avoidance so AI doesn't pile into car directly ahead
  for (const other of allRacers) {
    if (other.id === racer.id) continue;
    const dx = other.x - racer.x;
    const dz = other.z - racer.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 10 && dist > 0.1) {
      const side = other.lateralOffset - racer.lateralOffset;
      desiredOffset += side >= 0 ? -3.2 : 3.2;
    }
  }

  const maxOffset = track.def.roadWidth * 0.36;
  desiredOffset = clamp(desiredOffset, -maxOffset, maxOffset);

  const aimX = targetPt.x + targetPt.nx * desiredOffset;
  const aimZ = targetPt.z + targetPt.nz * desiredOffset;
  const desiredHeading = Math.atan2(aimX - racer.x, aimZ - racer.z);
  const headingErr = normalizeAngle(desiredHeading - racer.heading);

  const steer = clamp(headingErr * 2.1, -1, 1);

  // Cornering speed target based on upcoming curvature & live weather grip
  const maxCurvature = Math.max(Math.abs(targetPt.curvature), Math.abs(farPt.curvature));
  const stats = computeVehicleStats(racer.loadout);
  const weatherGrip = getEffectiveWeatherGrip(weather, racer.loadout.tires);
  const cornerSpeedLimit =
    maxCurvature > 0.008
      ? clamp(
          (1.05 / (maxCurvature * 1.45 + 0.012)) * track.def.gripMultiplier * weatherGrip,
          24,
          stats.maxSpeed,
        )
      : stats.maxSpeed * (0.94 + 0.06 * weatherGrip);

  const targetSpeed = cornerSpeedLimit * skillScale;
  let throttle = 1.0;
  let brake = 0.0;

  if (racer.speed > targetSpeed + 4) {
    throttle = 0.12;
    brake = clamp((racer.speed - targetSpeed) / 18, 0.2, 0.9);
  } else if (racer.speed > targetSpeed) {
    throttle = 0.55;
  }

  // Use boost on straight sections when aligned (less aggressively in heavy rain)
  const onStraight = maxCurvature < 0.0055 && Math.abs(headingErr) < 0.14;
  const boost =
    onStraight &&
    racer.boostCharge > (style === 'aggressive' ? 0.35 : 0.58) + weather.wetness * 0.15 &&
    throttle > 0.8;

  const drift =
    Math.abs(headingErr) > 0.42 &&
    racer.speed > 34 &&
    style === 'aggressive' &&
    weather.wetness < 0.7;

  return { throttle, brake, steer, drift, boost };
}

export function sortLeaderboardEntries(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (a.bestLapMs !== b.bestLapMs) return a.bestLapMs - b.bestLapMs;
    return a.totalTimeMs - b.totalTimeMs;
  });
}

export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return '--:--.---';
  }
  const totalSec = ms / 1000;
  const minutes = Math.floor(totalSec / 60);
  const seconds = Math.floor(totalSec % 60);
  const millis = Math.floor(ms % 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatGap(ms: number): string {
  if (ms <= 0) return 'LEADER';
  return `+${(ms / 1000).toFixed(2)}s`;
}
