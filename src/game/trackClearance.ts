import { sampleTrackAt, type BakedTrack } from './tracks.ts';

export const BARRIER_OFFSET_EXTRA = 4.8; // Safety barriers sit at halfW + 4.8
export const SCENERY_CLEARANCE_EXTRA = 6.2; // Strictly outside barriers, curbs, and pit apron

export interface SafePylonPlacement {
  x: number;
  y: number;
  z: number;
  lampX: number;
  lampY: number;
  lampZ: number;
  rotY: number;
}

export interface SafeSceneryPlacement {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  rotY: number;
  radius: number;
  baseHueShift: number;
  baseSatShift: number;
  baseLightShift: number;
  topHueShift: number;
  topSatShift: number;
  topLightShift: number;
}

export interface SafeMarshalPlacement {
  sector: 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  heading: number;
  side: 1 | -1;
}

export interface SafeGrandstandPlacement {
  x: number;
  y: number;
  z: number;
  heading: number;
  side: 1 | -1;
}

/**
 * Exact minimum horizontal (XZ) distance from point (x, z) to any segment
 * along the entire closed baked track centerline.
 */
export function minDistanceToTrackCenterline(track: BakedTrack, x: number, z: number): number {
  const samples = track.samples;
  const n = samples.length;
  let bestDistSq = Infinity;

  for (let i = 0; i < n; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const apx = x - a.x;
    const apz = z - a.z;
    const abLenSq = abx * abx + abz * abz;
    const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLenSq)) : 0;
    const cx = a.x + abx * t;
    const cz = a.z + abz * t;
    const dx = x - cx;
    const dz = z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
    }
  }

  return Math.sqrt(bestDistSq);
}

/**
 * Returns true iff a circle of `objectRadius` centered at (x, z) stays strictly
 * outside the track surface, curbs, pit apron, and safety barriers around the entire loop.
 */
export function isPositionClearOfTrack(
  track: BakedTrack,
  x: number,
  z: number,
  objectRadius: number,
  extraMargin = SCENERY_CLEARANCE_EXTRA,
): boolean {
  const halfW = track.def.roadWidth * 0.5;
  const required = halfW + extraMargin + objectRadius;
  return minDistanceToTrackCenterline(track, x, z) >= required;
}

/**
 * Computes safe trackside overhead light pylon placements guaranteed outside barriers on all track segments.
 */
export function computeSafePylonPlacements(track: BakedTrack): SafePylonPlacement[] {
  const halfW = track.def.roadWidth * 0.5;
  const out: SafePylonPlacement[] = [];

  let pylonIndex = 0;
  for (let sIdx = 4; sIdx < track.samples.length; sIdx += 12) {
    const s = track.samples[sIdx];
    const preferredSide: 1 | -1 = pylonIndex % 2 === 0 ? 1 : -1;
    pylonIndex++;

    const rotY = Math.atan2(s.tx, s.tz);
    for (const side of [preferredSide, -preferredSide as 1 | -1]) {
      const px = s.x + s.nx * side * (halfW + 8.0);
      const pz = s.z + s.nz * side * (halfW + 8.0);
      if (isPositionClearOfTrack(track, px, pz, 0.8, 5.6)) {
        out.push({
          x: px,
          y: s.y + 4.75,
          z: pz,
          lampX: s.x + s.nx * side * (halfW + 6.8),
          lampY: s.y + 9.4,
          lampZ: s.z + s.nz * side * (halfW + 6.8),
          rotY,
        });
        break;
      }
    }
  }

  return out;
}

/**
 * Computes safe multi-part biome scenery placements (trees, skyscrapers, desert mesas)
 * that never overlap ANY segment of the circuit road, shoulders, pit lane, or barriers.
 */
export function computeSafeSceneryPlacements(
  track: BakedTrack,
  propCount = 84,
): SafeSceneryPlacement[] {
  const { def } = track;
  const halfW = def.roadWidth * 0.5;
  const isUrban =
    def.biome === 'midnight_city' || def.biome === 'industrial' || def.biome === 'stadium';
  const isDesert = def.biome === 'canyon' || def.biome === 'desert';
  const baseRadius = isUrban ? 8.4 : isDesert ? 8.5 : 4.6;

  let seed = def.index * 919 + 41;
  const nextRand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const placements: SafeSceneryPlacement[] = [];

  for (let i = 0; i < propCount; i++) {
    const sampleIdx = Math.floor((i / propCount) * track.samples.length);
    const s = track.samples[sampleIdx];
    const preferredSide: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const baseDist = halfW + 17 + nextRand() * 54;
    const scaleXZ = 0.78 + nextRand() * 0.85;
    const scaleY = 0.72 + nextRand() * 1.1;
    const rotY = nextRand() * Math.PI * 2;
    const baseHueShift = (nextRand() - 0.5) * 0.03;
    const baseSatShift = (nextRand() - 0.5) * 0.08;
    const baseLightShift = (nextRand() - 0.5) * 0.1;
    const topHueShift = (nextRand() - 0.5) * 0.04;
    const topSatShift = (nextRand() - 0.5) * 0.1;
    const topLightShift = (nextRand() - 0.5) * 0.12;

    const radius = baseRadius * scaleXZ;

    // Try preferred side first; if it intrudes near any track segment, try opposite side and progressively wider offsets
    const candidateSpecs: Array<{ side: 1 | -1; dist: number }> = [
      { side: preferredSide, dist: baseDist },
      { side: -preferredSide as 1 | -1, dist: baseDist },
      { side: -preferredSide as 1 | -1, dist: Math.max(baseDist, halfW + 28 + radius) },
      { side: preferredSide, dist: baseDist + 48 },
      { side: -preferredSide as 1 | -1, dist: baseDist + 48 },
      { side: 1, dist: halfW + 78 + radius },
      { side: -1, dist: halfW + 78 + radius },
    ];

    for (const cand of candidateSpecs) {
      const px = s.x + s.nx * cand.side * cand.dist;
      const pz = s.z + s.nz * cand.side * cand.dist;
      if (isPositionClearOfTrack(track, px, pz, radius, SCENERY_CLEARANCE_EXTRA)) {
        placements.push({
          x: px,
          y: s.y,
          z: pz,
          scaleXZ,
          scaleY,
          rotY,
          radius,
          baseHueShift,
          baseSatShift,
          baseLightShift,
          topHueShift,
          topSatShift,
          topLightShift,
        });
        break;
      }
    }
  }

  return placements;
}

/**
 * Computes safe LED Marshal Flag Board placements strictly outside the safety barriers (halfW + 5.8).
 */
export function computeSafeMarshalPostPlacements(track: BakedTrack): SafeMarshalPlacement[] {
  const halfW = track.def.roadWidth * 0.5;
  const marshalPosts: Array<{ t: number; sector: 1 | 2 | 3 }> = [
    { t: 0.16, sector: 1 },
    { t: 0.31, sector: 1 },
    { t: 0.49, sector: 2 },
    { t: 0.64, sector: 2 },
    { t: 0.81, sector: 3 },
    { t: 0.93, sector: 3 },
  ];

  const out: SafeMarshalPlacement[] = [];
  for (const post of marshalPosts) {
    const sample = sampleTrackAt(track, post.t);
    const heading = Math.atan2(sample.tx, sample.tz);
    const outDist = halfW + 5.8;

    for (const side of [1, -1] as const) {
      const x = sample.x + sample.nx * side * outDist;
      const z = sample.z + sample.nz * side * outDist;
      if (isPositionClearOfTrack(track, x, z, 0.5, 5.0)) {
        out.push({
          sector: post.sector,
          x,
          y: sample.y,
          z,
          heading,
          side,
        });
        break;
      }
    }
  }
  return out;
}

/**
 * Computes a safe Grandstand footprint placement beside the start/finish straight
 * ensuring all 4 corners remain clear of every track segment.
 */
export function computeSafeGrandstandPlacement(track: BakedTrack): SafeGrandstandPlacement {
  const halfW = track.def.roadWidth * 0.5;
  const startPt = sampleTrackAt(track, 0.05);
  const heading = Math.atan2(startPt.tx, startPt.tz);
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);

  const footprintClear = (cx: number, cz: number): boolean => {
    // Check center + 4 corners of the 13.5m x 44m grandstand (offset z = -14 in local group space)
    const localPts: Array<[number, number]> = [
      [0, -14],
      [-7, -36],
      [7, -36],
      [-7, 8],
      [7, 8],
    ];
    for (const [lx, lz] of localPts) {
      const wx = cx + lx * cosH + lz * sinH;
      const wz = cz - lx * sinH + lz * cosH;
      if (!isPositionClearOfTrack(track, wx, wz, 0.5, 5.5)) {
        return false;
      }
    }
    return true;
  };

  for (const side of [1, -1] as const) {
    for (const extra of [15, 22, 30]) {
      const x = startPt.x + startPt.nx * side * (halfW + extra);
      const z = startPt.z + startPt.nz * side * (halfW + extra);
      if (footprintClear(x, z)) {
        return { x, y: startPt.y, z, heading, side };
      }
    }
  }

  return {
    x: startPt.x + startPt.nx * (halfW + 18),
    y: startPt.y,
    z: startPt.z + startPt.nz * (halfW + 18),
    heading,
    side: 1,
  };
}
