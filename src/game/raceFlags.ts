import { signedTrackDistanceMeters } from './trackAnalysis.ts';
import type { RaceFlagState, RaceFlagType, RacerTelemetry } from './types.ts';

export const EMPTY_RACE_FLAG: RaceFlagState = {
  flag: 'none',
  label: '',
  detail: '',
  sector: null,
  subjectCode: null,
  distanceM: null,
};

const FLAG_PRIORITY: Record<RaceFlagType, number> = {
  none: 0,
  green: 1,
  blue: 2,
  yellow: 3,
  checkered: 4,
};

export interface EvaluateRaceFlagParams {
  racers: RacerTelemetry[];
  focusRacer: RacerTelemetry | null;
  trackLength: number;
  raceElapsedMs: number;
  isRacing: boolean;
  isQualifying?: boolean;
  qualifyingRemainingMs?: number;
}

/**
 * Evaluates the instantaneous motorsport race flag state for the focused driver
 * based on live track conditions:
 * 1. Checkered Flag — leader or focused driver has finished, or qualifying clock expired.
 * 2. Yellow Flag — hazard ahead (slow/stopped/off-track/spinning car within 340m or same sector).
 * 3. Blue Flag — lapping faster car approaching behind (within 165m), or flying-lap car in qualifying.
 * 4. Green Flag — race launch immediately after lights out.
 */
export function evaluateRaceFlag(params: EvaluateRaceFlagParams): RaceFlagState {
  const {
    racers,
    focusRacer,
    trackLength,
    raceElapsedMs,
    isRacing,
    isQualifying = false,
    qualifyingRemainingMs,
  } = params;

  if (racers.length === 0) return EMPTY_RACE_FLAG;

  // 1. CHECKERED FLAG (highest priority)
  const finishedLeader = racers.find((r) => r.finished && r.position === 1) ?? racers.find((r) => r.finished);
  if (focusRacer?.finished) {
    return {
      flag: 'checkered',
      label: 'CHECKERED FLAG',
      detail: isQualifying
        ? `Session Complete · Provisional P${focusRacer.position}`
        : `Race Complete · Finished P${focusRacer.position}`,
      sector: null,
      subjectCode: focusRacer.code,
      distanceM: null,
    };
  }
  if (!isQualifying && finishedLeader) {
    return {
      flag: 'checkered',
      label: 'CHECKERED FLAG',
      detail: `Final Lap · ${finishedLeader.code} Crossed Finish`,
      sector: null,
      subjectCode: finishedLeader.code,
      distanceM: null,
    };
  }
  if (isQualifying && typeof qualifyingRemainingMs === 'number' && qualifyingRemainingMs <= 0 && isRacing) {
    return {
      flag: 'checkered',
      label: 'CHECKERED FLAG',
      detail: 'Qualifying Clock Expired · Complete Lap',
      sector: null,
      subjectCode: null,
      distanceM: null,
    };
  }

  if (!isRacing) return EMPTY_RACE_FLAG;

  // 2. YELLOW FLAG (on-track hazard detection after initial standing start launch)
  if (raceElapsedMs > 2800) {
    let bestHazard: {
      racer: RacerTelemetry;
      distM: number;
      reason: 'Off-Track' | 'Slow Car' | 'Spin Hazard';
    } | null = null;

    for (const r of racers) {
      if (r.finished || r.pitState !== 'none') continue;
      if (focusRacer && r.id === focusRacer.id) continue;

      const isOffTrack = !r.onTrack;
      const isSlow = r.speed < 18;
      const isSpinning = r.slipRatio > 0.72 && r.speed < 34;
      if (!isOffTrack && !isSlow && !isSpinning) continue;

      const reason: 'Off-Track' | 'Slow Car' | 'Spin Hazard' = isOffTrack
        ? 'Off-Track'
        : isSpinning
          ? 'Spin Hazard'
          : 'Slow Car';

      if (focusRacer) {
        const signedM = signedTrackDistanceMeters(focusRacer.trackT, r.trackT, trackLength);
        const inFrontWindow = signedM > 4 && signedM <= 340;
        const inSameSector = r.sector === focusRacer.sector && signedM >= -40;
        if (!inFrontWindow && !inSameSector) continue;

        const metricDist = signedM >= 0 ? signedM : Math.abs(signedM) + 260;
        if (!bestHazard || metricDist < bestHazard.distM) {
          bestHazard = { racer: r, distM: Math.max(0, signedM), reason };
        }
      } else {
        bestHazard = { racer: r, distM: 0, reason };
        break;
      }
    }

    if (bestHazard) {
      const roundedDist = Math.round(bestHazard.distM);
      const distText = roundedDist > 5 ? ` · ${roundedDist}m ahead` : '';
      return {
        flag: 'yellow',
        label: 'YELLOW FLAG',
        detail: `Sector ${bestHazard.racer.sector} · ${bestHazard.reason} (${bestHazard.racer.code})${distText}`,
        sector: bestHazard.racer.sector,
        subjectCode: bestHazard.racer.code,
        distanceM: roundedDist > 0 ? roundedDist : null,
      };
    }

    // Local off-track recovery caution if the focused driver themselves spun off at slow speed
    if (
      focusRacer &&
      focusRacer.pitState === 'none' &&
      !focusRacer.onTrack &&
      focusRacer.speed < 20
    ) {
      return {
        flag: 'yellow',
        label: 'YELLOW FLAG',
        detail: `Sector ${focusRacer.sector} · Off-Track Recovery · Rejoin Safely`,
        sector: focusRacer.sector,
        subjectCode: focusRacer.code,
        distanceM: null,
      };
    }
  }

  // 3. BLUE FLAG (being lapped by a faster leader, or yielding on a slow lap in qualifying)
  if (
    focusRacer &&
    focusRacer.pitState === 'none' &&
    !focusRacer.finished &&
    raceElapsedMs > 3500
  ) {
    let closestLapping: { racer: RacerTelemetry; distBehindM: number } | null = null;

    for (const r of racers) {
      if (r.id === focusRacer.id || r.finished || r.pitState !== 'none') continue;

      const signedM = signedTrackDistanceMeters(focusRacer.trackT, r.trackT, trackLength);
      // Must be physically behind the focused car and approaching within 165m
      if (signedM >= -3 || signedM < -165) continue;
      const distBehindM = Math.abs(signedM);

      if (!isQualifying) {
        const isLapping =
          r.position < focusRacer.position &&
          (r.lap > focusRacer.lap || r.totalProgress - focusRacer.totalProgress >= 0.45);
        if (!isLapping) continue;

        if (!closestLapping || distBehindM < closestLapping.distBehindM) {
          closestLapping = { racer: r, distBehindM };
        }
      } else {
        // In qualifying, warn if the player is slow and a faster car on a flying lap is closing behind
        const fasterOnHotLap = r.speed > focusRacer.speed + 10 && focusRacer.speed < 50 && distBehindM <= 130;
        if (!fasterOnHotLap) continue;

        if (!closestLapping || distBehindM < closestLapping.distBehindM) {
          closestLapping = { racer: r, distBehindM };
        }
      }
    }

    if (closestLapping) {
      const distRounded = Math.round(closestLapping.distBehindM);
      return {
        flag: 'blue',
        label: 'BLUE FLAG',
        detail: isQualifying
          ? `Faster Car on Hot Lap · ${closestLapping.racer.code} (${distRounded}m)`
          : `Yield to Faster Car · P${closestLapping.racer.position} ${closestLapping.racer.code} (${distRounded}m)`,
        sector: focusRacer.sector,
        subjectCode: closestLapping.racer.code,
        distanceM: distRounded,
      };
    }
  }

  // 4. GREEN FLAG (brief lights-out confirmation)
  if (raceElapsedMs > 0 && raceElapsedMs < 2400) {
    return {
      flag: 'green',
      label: 'GREEN FLAG',
      detail: isQualifying ? 'Pit Lane Open · Qualifying Live' : 'Track Clear · Race Underway',
      sector: null,
      subjectCode: null,
      distanceM: null,
    };
  }

  return EMPTY_RACE_FLAG;
}

export interface RaceFlagController {
  update: (
    raw: RaceFlagState,
    dt: number,
  ) => { state: RaceFlagState; justChangedTo: RaceFlagType | null };
  reset: () => void;
}

/**
 * Stateful smoothing wrapper that prevents 1-frame flag flicker, enforces minimum display hold
 * for yellow/blue warnings, and flashes a brief Green Flag ("Track Clear") after a Yellow clears.
 */
export function createRaceFlagController(): RaceFlagController {
  let current: RaceFlagState = EMPTY_RACE_FLAG;
  let holdRemainingSec = 0;
  let greenClearSec = 0;

  return {
    reset() {
      current = EMPTY_RACE_FLAG;
      holdRemainingSec = 0;
      greenClearSec = 0;
    },
    update(raw: RaceFlagState, dt: number) {
      const prevFlag = current.flag;
      holdRemainingSec = Math.max(0, holdRemainingSec - dt);
      greenClearSec = Math.max(0, greenClearSec - dt);

      const rawPrio = FLAG_PRIORITY[raw.flag];
      const curPrio = FLAG_PRIORITY[current.flag];

      if (raw.flag === 'checkered') {
        current = raw;
        holdRemainingSec = 0;
        greenClearSec = 0;
      } else if (rawPrio > curPrio) {
        // Immediately escalate to higher-priority flag
        current = raw;
        holdRemainingSec = raw.flag === 'yellow' || raw.flag === 'blue' ? 1.2 : 0;
        greenClearSec = 0;
      } else if (raw.flag === current.flag && raw.flag !== 'none') {
        // Refresh detail/distance continuously while same flag remains active
        current = raw;
        if (raw.flag === 'yellow' || raw.flag === 'blue') {
          holdRemainingSec = Math.max(holdRemainingSec, 0.45);
        }
      } else if (rawPrio < curPrio) {
        if (holdRemainingSec > 0) {
          // Keep current warning active briefly to avoid rapid flickering
        } else if (current.flag === 'yellow' && raw.flag === 'none') {
          // Hazard cleared: show crisp motorsport Green Flag confirmation for 2.0s
          greenClearSec = 2.0;
          current = {
            flag: 'green',
            label: 'GREEN FLAG',
            detail: 'Track Clear · Caution Ended',
            sector: null,
            subjectCode: null,
            distanceM: null,
          };
        } else if (current.flag === 'green' && greenClearSec > 0 && raw.flag === 'none') {
          // Keep post-caution green flag visible until timer elapses
        } else {
          current = raw;
        }
      }

      const justChangedTo =
        current.flag !== prevFlag && current.flag !== 'none' ? current.flag : null;

      return { state: current, justChangedTo };
    },
  };
}
