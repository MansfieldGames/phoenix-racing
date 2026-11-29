import type {
  BroadcastCameraMode,
  RaceReplayData,
  RacerTelemetry,
  ReplayDriverMeta,
  ReplayFrame,
  ReplayLapMarker,
  ReplayPlaybackSpeed,
  ReplayRacerSample,
} from './types.ts';

export const REPLAY_SAMPLE_INTERVAL_MS = 66; // ~15 Hz smooth capture
export const REPLAY_MAX_FRAMES = 4500; // ~5 minutes max full-grid capture

export const REPLAY_SPEED_OPTIONS: ReplayPlaybackSpeed[] = [0.25, 0.5, 1, 2, 4];

export const BROADCAST_CAMERA_PRESETS: Array<{
  id: BroadcastCameraMode;
  label: string;
  shortLabel: string;
}> = [
  { id: 'tv_crane', label: 'TV Crane', shortLabel: 'TV Crane' },
  { id: 'chase', label: 'Chase Cam', shortLabel: 'Chase' },
  { id: 'onboard', label: 'Onboard', shortLabel: 'Onboard' },
  { id: 'heli', label: 'Heli Cam', shortLabel: 'Heli' },
  { id: 'trackside', label: 'Trackside Low', shortLabel: 'Trackside' },
  { id: 'orbit', label: '360° Orbit', shortLabel: 'Orbit' },
];

export function lerpNumber(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Interpolates two angles in radians along the shortest arc across -PI / +PI.
 */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Interpolates a normalized circular track parameter in [0, 1) across the 1 -> 0 wrap.
 */
export function lerpUnitWrap(a: number, b: number, t: number): number {
  let diff = b - a;
  if (diff > 0.5) diff -= 1;
  if (diff < -0.5) diff += 1;
  let result = a + diff * t;
  if (result < 0) result += 1;
  if (result >= 1) result -= 1;
  return result;
}

function toSample(r: RacerTelemetry): ReplayRacerSample {
  return {
    id: r.id,
    x: r.x,
    y: r.y,
    z: r.z,
    heading: r.heading,
    speed: r.speed,
    steerAngle: r.steerAngle,
    wheelSpin: r.wheelSpin,
    bodyRoll: r.bodyRoll,
    bodyPitch: r.bodyPitch,
    throttle: r.throttle,
    brake: r.brake,
    rpm: r.rpm,
    gear: r.gear,
    boostCharge: r.boostCharge,
    isBoosting: r.isBoosting,
    isDrifting: r.isDrifting,
    slipRatio: r.slipRatio,
    onTrack: r.onTrack,
    trackT: r.trackT,
    lateralOffset: r.lateralOffset,
    lap: r.lap,
    totalProgress: r.totalProgress,
    sector: r.sector,
    sectorTimesMs: [r.sectorTimesMs[0], r.sectorTimesMs[1], r.sectorTimesMs[2]],
    bestLapMs: r.bestLapMs,
    lastLapMs: r.lastLapMs,
    finished: r.finished,
    finishTimeMs: r.finishTimeMs,
    position: r.position,
    gapToLeaderMs: r.gapToLeaderMs,
  };
}

export class RaceReplayRecorder {
  private trackId = '';
  private trackName = '';
  private totalLaps = 3;
  private localDriverId = 'local-player';
  private driversMap = new Map<string, ReplayDriverMeta>();
  private frames: ReplayFrame[] = [];
  private lapMarkers: ReplayLapMarker[] = [];
  private lastSampleTimeMs = -Infinity;
  private lastLocalLap = 0;

  reset(trackId: string, trackName: string, totalLaps: number, initialRacers: RacerTelemetry[]): void {
    this.trackId = trackId;
    this.trackName = trackName;
    this.totalLaps = totalLaps;
    this.driversMap.clear();
    this.frames = [];
    this.lapMarkers = [];
    this.lastSampleTimeMs = -Infinity;
    this.lastLocalLap = 1;

    const local = initialRacers.find((r) => r.isLocal) ?? initialRacers[0];
    this.localDriverId = local?.id ?? 'local-player';

    for (const r of initialRacers) {
      this.registerDriver(r);
    }

    if (initialRacers.length > 0) {
      this.lapMarkers.push({ lap: 1, timeMs: 0 });
      this.capture(0, initialRacers, true);
    }
  }

  private registerDriver(r: RacerTelemetry): void {
    if (!this.driversMap.has(r.id)) {
      this.driversMap.set(r.id, {
        id: r.id,
        name: r.name,
        code: r.code,
        isAi: r.isAi,
        isLocal: r.isLocal,
        loadout: { ...r.loadout },
      });
    }
  }

  capture(timeMs: number, racers: RacerTelemetry[], force = false): void {
    if (racers.length === 0) return;
    const clampedTime = Math.max(0, Math.round(timeMs));

    if (!force) {
      if (this.frames.length >= REPLAY_MAX_FRAMES) return;
      if (clampedTime - this.lastSampleTimeMs < REPLAY_SAMPLE_INTERVAL_MS) return;
    }

    for (const r of racers) {
      this.registerDriver(r);
    }

    // Track local driver lap transitions for timeline jump markers
    const local = racers.find((r) => r.id === this.localDriverId) ?? racers.find((r) => r.isLocal);
    if (local && local.lap > this.lastLocalLap && local.lap <= this.totalLaps) {
      this.lastLocalLap = local.lap;
      this.lapMarkers.push({ lap: local.lap, timeMs: clampedTime });
    }

    // Avoid duplicate timestamps when force-capturing right after a regular sample
    const lastFrame = this.frames[this.frames.length - 1];
    if (lastFrame && clampedTime <= lastFrame.timeMs) {
      this.frames[this.frames.length - 1] = {
        timeMs: lastFrame.timeMs,
        racers: racers.map(toSample),
      };
      return;
    }

    // If capped on force finish, replace final frame so checkered flag is always preserved
    if (this.frames.length >= REPLAY_MAX_FRAMES) {
      this.frames[this.frames.length - 1] = {
        timeMs: clampedTime,
        racers: racers.map(toSample),
      };
    } else {
      this.frames.push({
        timeMs: clampedTime,
        racers: racers.map(toSample),
      });
    }
    this.lastSampleTimeMs = clampedTime;
  }

  finalize(finalTimeMs: number, racers: RacerTelemetry[]): RaceReplayData | null {
    if (racers.length > 0) {
      this.capture(finalTimeMs, racers, true);
    }
    if (this.frames.length < 2) {
      return null;
    }
    const durationMs = Math.max(
      this.frames[this.frames.length - 1].timeMs,
      Math.round(finalTimeMs),
    );
    return {
      trackId: this.trackId,
      trackName: this.trackName,
      totalLaps: this.totalLaps,
      durationMs,
      capturedAt: Date.now(),
      localDriverId: this.localDriverId,
      drivers: Array.from(this.driversMap.values()),
      frames: this.frames.slice(),
      lapMarkers: this.lapMarkers.slice(),
    };
  }
}

function hydrateRacer(
  meta: ReplayDriverMeta,
  a: ReplayRacerSample,
  b: ReplayRacerSample | null,
  alpha: number,
): RacerTelemetry {
  const t = b ? alpha : 0;
  const x = b ? lerpNumber(a.x, b.x, t) : a.x;
  const y = b ? lerpNumber(a.y, b.y, t) : a.y;
  const z = b ? lerpNumber(a.z, b.z, t) : a.z;
  const heading = b ? lerpAngle(a.heading, b.heading, t) : a.heading;
  const speed = b ? lerpNumber(a.speed, b.speed, t) : a.speed;
  const steerAngle = b ? lerpNumber(a.steerAngle, b.steerAngle, t) : a.steerAngle;
  const wheelSpin = b ? lerpNumber(a.wheelSpin, b.wheelSpin, t) : a.wheelSpin;
  const bodyRoll = b ? lerpNumber(a.bodyRoll, b.bodyRoll, t) : a.bodyRoll;
  const bodyPitch = b ? lerpNumber(a.bodyPitch, b.bodyPitch, t) : a.bodyPitch;
  const throttle = b ? lerpNumber(a.throttle, b.throttle, t) : a.throttle;
  const brake = b ? lerpNumber(a.brake, b.brake, t) : a.brake;
  const rpm = b ? lerpNumber(a.rpm, b.rpm, t) : a.rpm;
  const boostCharge = b ? lerpNumber(a.boostCharge, b.boostCharge, t) : a.boostCharge;
  const slipRatio = b ? lerpNumber(a.slipRatio, b.slipRatio, t) : a.slipRatio;
  const trackT = b ? lerpUnitWrap(a.trackT, b.trackT, t) : a.trackT;
  const lateralOffset = b ? lerpNumber(a.lateralOffset, b.lateralOffset, t) : a.lateralOffset;
  const totalProgress = b ? lerpNumber(a.totalProgress, b.totalProgress, t) : a.totalProgress;
  const gapToLeaderMs = b ? lerpNumber(a.gapToLeaderMs, b.gapToLeaderMs, t) : a.gapToLeaderMs;

  const snap = b && t >= 0.5 ? b : a;

  return {
    id: meta.id,
    name: meta.name,
    code: meta.code,
    isAi: meta.isAi,
    isLocal: meta.isLocal,
    loadout: meta.loadout,
    x,
    y,
    z,
    vx: Math.sin(heading) * speed,
    vz: Math.cos(heading) * speed,
    heading,
    angularVel: 0,
    speed,
    steerAngle,
    wheelSpin,
    bodyRoll,
    bodyPitch,
    throttle,
    brake,
    rpm,
    gear: snap.gear,
    boostCharge,
    isBoosting: snap.isBoosting,
    isDrifting: snap.isDrifting,
    slipRatio,
    onTrack: snap.onTrack,
    tireWear: 100,
    fuel: 60,
    fuelCapacity: 90,
    fuelPerLapEst: 7,
    damage: 0,
    pitState: 'none',
    pitStops: 0,
    totalPitTimeMs: 0,
    trackT,
    lateralOffset,
    lap: snap.lap,
    totalProgress,
    sector: snap.sector,
    sectorTimesMs: snap.sectorTimesMs,
    currentLapStartMs: 0,
    lastLapMs: snap.lastLapMs,
    bestLapMs: snap.bestLapMs,
    finished: snap.finished,
    finishTimeMs: snap.finishTimeMs,
    position: snap.position,
    gapToLeaderMs,
  };
}

/**
 * Samples interpolated full-grid RacerTelemetry at an arbitrary replay timestamp.
 */
export function sampleReplayAtTime(
  replay: RaceReplayData,
  timeMs: number,
  driverLookup?: Map<string, ReplayDriverMeta>,
): RacerTelemetry[] {
  const { frames } = replay;
  if (frames.length === 0) return [];

  const metaMap =
    driverLookup ?? new Map<string, ReplayDriverMeta>(replay.drivers.map((d) => [d.id, d]));

  const clampedTime = Math.max(0, Math.min(timeMs, replay.durationMs));

  // Binary search for frameA with frameA.timeMs <= clampedTime
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].timeMs <= clampedTime) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const frameA = frames[lo];
  const frameB = lo + 1 < frames.length ? frames[lo + 1] : null;
  const span = frameB ? Math.max(1, frameB.timeMs - frameA.timeMs) : 1;
  const alpha = frameB ? Math.max(0, Math.min(1, (clampedTime - frameA.timeMs) / span)) : 0;

  const sampleBById = frameB
    ? new Map<string, ReplayRacerSample>(frameB.racers.map((r) => [r.id, r]))
    : null;

  const racers: RacerTelemetry[] = [];
  for (const sampleA of frameA.racers) {
    const meta = metaMap.get(sampleA.id);
    if (!meta) continue;
    const sampleB = sampleBById?.get(sampleA.id) ?? null;
    racers.push(hydrateRacer(meta, sampleA, sampleB, alpha));
  }

  racers.sort((a, b) => a.position - b.position);
  return racers;
}
