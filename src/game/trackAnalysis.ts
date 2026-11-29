import { getBakedTrack, type BakedTrack } from './tracks.ts';

export type CornerSeverity = 'fast' | 'medium' | 'hairpin';
export type CornerDirection = 'L' | 'R';

export interface TrackCorner {
  number: number; // 1-based in race travel order from Start/Finish (t = 0.05)
  t: number; // apex normalized spline param [0, 1)
  entryT: number; // start of corner zone [0, 1)
  exitT: number; // end of corner zone [0, 1)
  x: number;
  z: number;
  nx: number;
  nz: number;
  direction: CornerDirection;
  severity: CornerSeverity;
  peakCurvature: number;
}

export interface CornerSegment {
  severity: Exclude<CornerSeverity, 'fast'>;
  sampleIndices: number[];
}

export interface TrackAnalysis {
  trackId: string;
  corners: TrackCorner[];
  cornerSegments: CornerSegment[];
}

const START_LINE_T = 0.05;
const analysisCache = new Map<string, TrackAnalysis>();

function wrapT(t: number): number {
  return ((t % 1) + 1) % 1;
}

/**
 * Signed forward distance in [0, 1) from fromT to toT along the closed loop.
 */
export function forwardDeltaT(fromT: number, toT: number): number {
  return ((toT - fromT) % 1 + 1) % 1;
}

/**
 * Shortest signed track distance in meters between two normalized track positions.
 * Positive means targetT is ahead of originT; negative means behind.
 */
export function signedTrackDistanceMeters(
  originT: number,
  targetT: number,
  totalLength: number,
): number {
  let dt = targetT - originT;
  if (dt > 0.5) dt -= 1;
  if (dt < -0.5) dt += 1;
  return dt * totalLength;
}

function classifySeverity(absCurvature: number): CornerSeverity {
  if (absCurvature >= 0.0155) return 'hairpin';
  if (absCurvature >= 0.009) return 'medium';
  return 'fast';
}

/**
 * Extracts numbered corners, apex coordinates, and high-curvature braking arcs
 * from a baked closed-loop track spline.
 */
export function analyzeTrackCorners(track: BakedTrack): TrackAnalysis {
  const cached = analysisCache.get(track.def.id);
  if (cached) return cached;

  const samples = track.samples;
  const n = samples.length;
  const smoothWindow = 5;

  // Compute smoothed signed curvature to ignore micro-spline jitter
  const smoothed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -smoothWindow; k <= smoothWindow; k++) {
      sum += samples[(i + k + n) % n].curvature;
    }
    smoothed[i] = sum / (smoothWindow * 2 + 1);
  }

  // Find local peaks of |smoothed curvature| above corner threshold
  const minPeakThreshold = 0.0055;
  const minPeakSpacing = Math.max(12, Math.floor(n / 18));

  interface RawPeak {
    idx: number;
    t: number;
    signedCurv: number;
    absCurv: number;
  }

  const candidates: RawPeak[] = [];
  for (let i = 0; i < n; i++) {
    const val = Math.abs(smoothed[i]);
    if (val < minPeakThreshold) continue;
    const prev = Math.abs(smoothed[(i - 1 + n) % n]);
    const next = Math.abs(smoothed[(i + 1) % n]);
    if (val >= prev && val >= next) {
      candidates.push({
        idx: i,
        t: samples[i].t,
        signedCurv: smoothed[i],
        absCurv: val,
      });
    }
  }

  // Greedy non-maximum suppression so adjacent peaks in the same bend merge cleanly
  candidates.sort((a, b) => b.absCurv - a.absCurv);
  const selected: RawPeak[] = [];
  for (const cand of candidates) {
    const tooClose = selected.some((existing) => {
      const diff = Math.abs(existing.idx - cand.idx);
      const circularDiff = Math.min(diff, n - diff);
      return circularDiff < minPeakSpacing;
    });
    if (!tooClose) {
      selected.push(cand);
    }
    if (selected.length >= 10) break;
  }

  // Sort selected peaks in race order starting after the start/finish line (t = 0.05)
  selected.sort((a, b) => forwardDeltaT(START_LINE_T, a.t) - forwardDeltaT(START_LINE_T, b.t));

  const corners: TrackCorner[] = selected.map((peak, i) => {
    const s = samples[peak.idx];
    const spanT = peak.absCurv >= 0.0155 ? 0.028 : 0.022;
    return {
      number: i + 1,
      t: s.t,
      entryT: wrapT(s.t - spanT),
      exitT: wrapT(s.t + spanT),
      x: s.x,
      z: s.z,
      nx: s.nx,
      nz: s.nz,
      direction: peak.signedCurv >= 0 ? 'R' : 'L',
      severity: classifySeverity(peak.absCurv),
      peakCurvature: peak.absCurv,
    };
  });

  // Extract contiguous medium & hairpin corner arc segments for visual color-coding on the SVG track
  const cornerSegments: CornerSegment[] = [];
  const step = 2;
  let currentSeg: CornerSegment | null = null;

  for (let i = 0; i <= n; i += step) {
    const idx = i % n;
    const absCurv = Math.abs(smoothed[idx]);
    const sev = absCurv >= 0.014 ? 'hairpin' : absCurv >= 0.0078 ? 'medium' : null;

    if (sev) {
      if (!currentSeg || currentSeg.severity !== sev) {
        if (currentSeg && currentSeg.sampleIndices.length >= 2) {
          cornerSegments.push(currentSeg);
        }
        currentSeg = { severity: sev, sampleIndices: [idx] };
      } else {
        currentSeg.sampleIndices.push(idx);
      }
    } else if (currentSeg) {
      if (currentSeg.sampleIndices.length >= 2) {
        cornerSegments.push(currentSeg);
      }
      currentSeg = null;
    }
  }
  if (currentSeg && currentSeg.sampleIndices.length >= 2) {
    cornerSegments.push(currentSeg);
  }

  const result: TrackAnalysis = {
    trackId: track.def.id,
    corners,
    cornerSegments,
  };
  analysisCache.set(track.def.id, result);
  return result;
}

export function getTrackAnalysis(trackId: string): TrackAnalysis {
  return analyzeTrackCorners(getBakedTrack(trackId));
}

export interface UpcomingCornerInfo {
  corner: TrackCorner;
  distanceM: number;
}

/**
 * Finds the next approaching corner ahead of `trackT` and its distance in meters.
 */
export function getUpcomingCorner(
  trackId: string,
  trackT: number,
): UpcomingCornerInfo | null {
  const baked = getBakedTrack(trackId);
  const { corners } = analyzeTrackCorners(baked);
  if (corners.length === 0) return null;

  let bestCorner = corners[0];
  let bestDeltaT = Infinity;

  for (const c of corners) {
    const dt = forwardDeltaT(trackT, c.t);
    if (dt > 0.002 && dt < bestDeltaT) {
      bestDeltaT = dt;
      bestCorner = c;
    }
  }

  if (!Number.isFinite(bestDeltaT)) {
    bestDeltaT = forwardDeltaT(trackT, corners[0].t);
  }

  return {
    corner: bestCorner,
    distanceM: Math.round(bestDeltaT * baked.totalLength),
  };
}
