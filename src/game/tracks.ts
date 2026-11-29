import { EXTRA_TRACKS } from './extraTracks.ts';
import type { TrackControlPoint, TrackDefinition } from './types.ts';

export interface SampledTrackPoint {
  t: number; // 0..1
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  tz: number; // unit tangent z
  nx: number; // unit right normal x (in XZ plane)
  nz: number; // unit right normal z
  curvature: number; // signed horizontal curvature for AI braking
  distance: number; // cumulative arc length from t=0
}

export interface BakedTrack {
  def: TrackDefinition;
  samples: SampledTrackPoint[];
  totalLength: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const TRACKS: TrackDefinition[] = [
  {
    id: 'monza-strada',
    index: 1,
    name: 'Monza Strada',
    country: 'Italy',
    code: 'MNZ',
    biome: 'parkland',
    difficulty: 'Club',
    laps: 3,
    roadWidth: 20,
    gripMultiplier: 1.04,
    parLapMs: 36500,
    description: 'High-speed temple of slipstream straights linked by sweeping parabolic curves.',
    palette: {
      skyTop: '#2563EB',
      skyHorizon: '#BAE6FD',
      fogColor: '#C7E2F4',
      fogDensity: 0.0014,
      sunColor: '#FFF5DC',
      sunIntensity: 2.2,
      hemiSky: '#93C5FD',
      hemiGround: '#3F6212',
      hemiIntensity: 0.9,
      groundColor: '#365314',
      asphaltTint: '#2A2E37',
      curbPrimary: '#DC2626',
      curbSecondary: '#F8FAFC',
      barrierPrimary: '#CBD5E1',
      barrierAccent: '#DC2626',
      accentHex: '#EF4444',
    },
    controlPoints: [
      { x: 0, y: 0, z: -120 },
      { x: 0, y: 0, z: 10 },
      { x: 0, y: 0, z: 145 },
      { x: 45, y: 2, z: 225 },
      { x: 145, y: 4, z: 235 },
      { x: 225, y: 3, z: 165 },
      { x: 205, y: 1, z: 65 },
      { x: 135, y: 0, z: 15 },
      { x: 175, y: 2, z: -85 },
      { x: 165, y: 2, z: -185 },
      { x: 75, y: 0, z: -220 },
      { x: 5, y: 0, z: -190 },
    ],
  },
  {
    id: 'kyoto-midnight',
    index: 2,
    name: 'Kyoto Midnight',
    country: 'Japan',
    code: 'KYO',
    biome: 'midnight_city',
    difficulty: 'Pro',
    laps: 3,
    roadWidth: 18,
    gripMultiplier: 1.0,
    parLapMs: 39200,
    description: 'Elevated expressway loop under sodium streetlamps with technical S-bends.',
    palette: {
      skyTop: '#080C1B',
      skyHorizon: '#1E293B',
      fogColor: '#111827',
      fogDensity: 0.0022,
      sunColor: '#FDBA74',
      sunIntensity: 1.45,
      hemiSky: '#38BDF8',
      hemiGround: '#1E1B4B',
      hemiIntensity: 0.78,
      groundColor: '#0F172A',
      asphaltTint: '#1F242E',
      curbPrimary: '#F59E0B',
      curbSecondary: '#1E293B',
      barrierPrimary: '#334155',
      barrierAccent: '#F59E0B',
      accentHex: '#F59E0B',
    },
    controlPoints: [
      { x: 0, y: 0, z: -115 },
      { x: 0, y: 0, z: 15 },
      { x: 0, y: 1, z: 130 },
      { x: 65, y: 4, z: 195 },
      { x: 150, y: 6, z: 165 },
      { x: 130, y: 4, z: 75 },
      { x: 215, y: 2, z: 20 },
      { x: 230, y: 1, z: -95 },
      { x: 155, y: 3, z: -165 },
      { x: 115, y: 2, z: -90 },
      { x: 55, y: 0, z: -185 },
      { x: 5, y: 0, z: -175 },
    ],
  },
  {
    id: 'red-rock-canyon',
    index: 3,
    name: 'Red Rock Canyon',
    country: 'USA',
    code: 'RRC',
    biome: 'canyon',
    difficulty: 'Club',
    laps: 3,
    roadWidth: 21,
    gripMultiplier: 0.98,
    parLapMs: 38000,
    description: 'Golden-hour sandstone switchbacks carving across sweeping desert mesas.',
    palette: {
      skyTop: '#1D4ED8',
      skyHorizon: '#FDBA74',
      fogColor: '#E9A978',
      fogDensity: 0.0015,
      sunColor: '#FED7AA',
      sunIntensity: 2.35,
      hemiSky: '#FDE68A',
      hemiGround: '#7C2D12',
      hemiIntensity: 0.88,
      groundColor: '#9A3412',
      asphaltTint: '#322E2C',
      curbPrimary: '#F97316',
      curbSecondary: '#FEF3C7',
      barrierPrimary: '#78350F',
      barrierAccent: '#F97316',
      accentHex: '#F97316',
    },
    controlPoints: [
      { x: 0, y: 0, z: -120 },
      { x: 0, y: 0, z: 15 },
      { x: 10, y: 2, z: 155 },
      { x: 95, y: 7, z: 230 },
      { x: 205, y: 9, z: 200 },
      { x: 255, y: 6, z: 95 },
      { x: 185, y: 3, z: 10 },
      { x: 235, y: 4, z: -105 },
      { x: 175, y: 2, z: -200 },
      { x: 75, y: 0, z: -205 },
      { x: 10, y: 0, z: -180 },
    ],
  },
  {
    id: 'nordic-glacier',
    index: 4,
    name: 'Nordic Glacier',
    country: 'Norway',
    code: 'NGL',
    biome: 'glacier',
    difficulty: 'Elite',
    laps: 3,
    roadWidth: 18.5,
    gripMultiplier: 0.86,
    parLapMs: 41500,
    description: 'Low-grip alpine ice pass rewarding smooth throttle modulation and controlled slides.',
    palette: {
      skyTop: '#0F172A',
      skyHorizon: '#7DD3FC',
      fogColor: '#B8D8EB',
      fogDensity: 0.0018,
      sunColor: '#E0F2FE',
      sunIntensity: 1.9,
      hemiSky: '#BAE6FD',
      hemiGround: '#475569',
      hemiIntensity: 1.0,
      groundColor: '#CBD5E1',
      asphaltTint: '#334155',
      curbPrimary: '#0284C7',
      curbSecondary: '#F8FAFC',
      barrierPrimary: '#94A3B8',
      barrierAccent: '#38BDF8',
      accentHex: '#38BDF8',
    },
    controlPoints: [
      { x: 0, y: 0, z: -115 },
      { x: 0, y: 0, z: 15 },
      { x: 0, y: 2, z: 130 },
      { x: -55, y: 6, z: 210 },
      { x: -165, y: 8, z: 205 },
      { x: -225, y: 5, z: 110 },
      { x: -155, y: 3, z: 25 },
      { x: -215, y: 4, z: -80 },
      { x: -165, y: 2, z: -185 },
      { x: -65, y: 0, z: -200 },
      { x: -5, y: 0, z: -175 },
    ],
  },
  {
    id: 'azure-coast',
    index: 5,
    name: 'Azure Coast',
    country: 'Monaco',
    code: 'AZC',
    biome: 'coastal',
    difficulty: 'Pro',
    laps: 3,
    roadWidth: 16.5,
    gripMultiplier: 1.06,
    parLapMs: 39800,
    description: 'Precision Mediterranean harbor street circuit lined with tight barrier chicanes.',
    palette: {
      skyTop: '#0369A1',
      skyHorizon: '#E0F2FE',
      fogColor: '#C8E6F5',
      fogDensity: 0.0013,
      sunColor: '#FFFBEB',
      sunIntensity: 2.3,
      hemiSky: '#7DD3FC',
      hemiGround: '#0284C7',
      hemiIntensity: 0.95,
      groundColor: '#0369A1',
      asphaltTint: '#2E3440',
      curbPrimary: '#E11D48',
      curbSecondary: '#F8FAFC',
      barrierPrimary: '#E2E8F0',
      barrierAccent: '#0EA5E9',
      accentHex: '#0EA5E9',
    },
    controlPoints: [
      { x: 0, y: 0, z: -105 },
      { x: 0, y: 0, z: 20 },
      { x: 0, y: 1, z: 130 },
      { x: 45, y: 4, z: 195 },
      { x: 120, y: 6, z: 185 },
      { x: 160, y: 3, z: 120 },
      { x: 105, y: 1, z: 50 },
      { x: 170, y: 1, z: -20 },
      { x: 180, y: 0, z: -115 },
      { x: 115, y: 0, z: -180 },
      { x: 35, y: 0, z: -175 },
    ],
  },
  {
    id: 'sahara-dunes',
    index: 6,
    name: 'Sahara Dunes',
    country: 'Morocco',
    code: 'SAH',
    biome: 'desert',
    difficulty: 'Club',
    laps: 3,
    roadWidth: 22,
    gripMultiplier: 0.93,
    parLapMs: 37400,
    description: 'Wide-open desert oasis circuit with long drift sweepers and dune crests.',
    palette: {
      skyTop: '#0C4A6E',
      skyHorizon: '#FDE68A',
      fogColor: '#ECC78D',
      fogDensity: 0.0016,
      sunColor: '#FEF08A',
      sunIntensity: 2.35,
      hemiSky: '#FEF3C7',
      hemiGround: '#B45309',
      hemiIntensity: 0.9,
      groundColor: '#C28A48',
      asphaltTint: '#3A3530',
      curbPrimary: '#D97706',
      curbSecondary: '#FEF3C7',
      barrierPrimary: '#B45309',
      barrierAccent: '#FDE047',
      accentHex: '#EAB308',
    },
    controlPoints: [
      { x: 0, y: 0, z: -125 },
      { x: 0, y: 0, z: 15 },
      { x: 0, y: 1, z: 160 },
      { x: 75, y: 4, z: 245 },
      { x: 190, y: 5, z: 230 },
      { x: 245, y: 3, z: 135 },
      { x: 225, y: 2, z: 0 },
      { x: 245, y: 3, z: -125 },
      { x: 165, y: 2, z: -225 },
      { x: 55, y: 0, z: -215 },
      { x: 5, y: 0, z: -180 },
    ],
  },
  {
    id: 'alpenring-gp',
    index: 7,
    name: 'Alpenring GP',
    country: 'Austria',
    code: 'ALP',
    biome: 'alpine',
    difficulty: 'Pro',
    laps: 3,
    roadWidth: 19,
    gripMultiplier: 1.03,
    parLapMs: 38600,
    description: 'Dramatic mountain elevation rollercoaster through sunlit pine valleys.',
    palette: {
      skyTop: '#1E40AF',
      skyHorizon: '#BFDBFE',
      fogColor: '#C7DCF5',
      fogDensity: 0.0014,
      sunColor: '#FFF7ED',
      sunIntensity: 2.15,
      hemiSky: '#93C5FD',
      hemiGround: '#166534',
      hemiIntensity: 0.92,
      groundColor: '#275933',
      asphaltTint: '#2A2F38',
      curbPrimary: '#EF4444',
      curbSecondary: '#FFFFFF',
      barrierPrimary: '#CBD5E1',
      barrierAccent: '#EF4444',
      accentHex: '#22C55E',
    },
    controlPoints: [
      { x: 0, y: 0, z: -115 },
      { x: 0, y: 0, z: 20 },
      { x: 5, y: 3, z: 145 },
      { x: -65, y: 11, z: 220 },
      { x: -160, y: 14, z: 185 },
      { x: -185, y: 9, z: 85 },
      { x: -105, y: 5, z: 20 },
      { x: -175, y: 7, z: -85 },
      { x: -130, y: 4, z: -190 },
      { x: -35, y: 0, z: -195 },
    ],
  },
  {
    id: 'emerald-rainforest',
    index: 8,
    name: 'Emerald Rainforest',
    country: 'Brazil',
    code: 'EMR',
    biome: 'rainforest',
    difficulty: 'Pro',
    laps: 3,
    roadWidth: 18.5,
    gripMultiplier: 0.95,
    parLapMs: 40400,
    description: 'Flowing double-apex infield curves threading a humid tropical canopy.',
    palette: {
      skyTop: '#0F766E',
      skyHorizon: '#99F6E4',
      fogColor: '#7FB9B2',
      fogDensity: 0.0021,
      sunColor: '#FEF9C3',
      sunIntensity: 1.95,
      hemiSky: '#99F6E4',
      hemiGround: '#14532D',
      hemiIntensity: 0.95,
      groundColor: '#14532D',
      asphaltTint: '#252B31',
      curbPrimary: '#16A34A',
      curbSecondary: '#FACC15',
      barrierPrimary: '#334155',
      barrierAccent: '#22C55E',
      accentHex: '#10B981',
    },
    controlPoints: [
      { x: 0, y: 0, z: -115 },
      { x: 0, y: 0, z: 20 },
      { x: 0, y: 1, z: 135 },
      { x: 75, y: 4, z: 215 },
      { x: 165, y: 5, z: 175 },
      { x: 145, y: 2, z: 85 },
      { x: 85, y: 1, z: 45 },
      { x: 195, y: 3, z: -30 },
      { x: 195, y: 2, z: -145 },
      { x: 105, y: 0, z: -205 },
      { x: 20, y: 0, z: -185 },
    ],
  },
  {
    id: 'harbor-foundry',
    index: 9,
    name: 'Harbor Foundry',
    country: 'Germany',
    code: 'HBF',
    biome: 'industrial',
    difficulty: 'Elite',
    laps: 3,
    roadWidth: 17.5,
    gripMultiplier: 1.01,
    parLapMs: 41200,
    description: 'Floodlit container dockyard sprint packed with heavy braking hairpins.',
    palette: {
      skyTop: '#090D16',
      skyHorizon: '#273449',
      fogColor: '#182234',
      fogDensity: 0.0023,
      sunColor: '#93C5FD',
      sunIntensity: 1.5,
      hemiSky: '#60A5FA',
      hemiGround: '#1E293B',
      hemiIntensity: 0.8,
      groundColor: '#1A202C',
      asphaltTint: '#20252E',
      curbPrimary: '#06B6D4',
      curbSecondary: '#E2E8F0',
      barrierPrimary: '#475569',
      barrierAccent: '#06B6D4',
      accentHex: '#06B6D4',
    },
    controlPoints: [
      { x: 0, y: 0, z: -115 },
      { x: 0, y: 0, z: 20 },
      { x: 0, y: 0, z: 140 },
      { x: 75, y: 0, z: 195 },
      { x: 165, y: 1, z: 190 },
      { x: 185, y: 1, z: 110 },
      { x: 115, y: 0, z: 75 },
      { x: 115, y: 0, z: -15 },
      { x: 215, y: 1, z: -45 },
      { x: 215, y: 0, z: -165 },
      { x: 110, y: 0, z: -195 },
      { x: 25, y: 0, z: -185 },
    ],
  },
  {
    id: 'apex-grand-prix',
    index: 10,
    name: 'Phoenix Grand Prix',
    country: 'Championship',
    code: 'PHX',
    biome: 'stadium',
    difficulty: 'Elite',
    laps: 3,
    roadWidth: 20.5,
    gripMultiplier: 1.08,
    parLapMs: 42800,
    description: 'The flagship Phoenix World Series stadium arena combining high-speed esses, crests, and DRS zones.',
    palette: {
      skyTop: '#160B0D',
      skyHorizon: '#7C2D12',
      fogColor: '#2A1412',
      fogDensity: 0.0017,
      sunColor: '#FDE68A',
      sunIntensity: 1.95,
      hemiSky: '#FDBA74',
      hemiGround: '#291512',
      hemiIntensity: 0.88,
      groundColor: '#1C1414',
      asphaltTint: '#262121',
      curbPrimary: '#DC2626',
      curbSecondary: '#FDE68A',
      barrierPrimary: '#3B2F2F',
      barrierAccent: '#F97316',
      accentHex: '#F97316',
    },
    controlPoints: [
      { x: 0, y: 0, z: -135 },
      { x: 0, y: 0, z: 15 },
      { x: 0, y: 0, z: 165 },
      { x: 65, y: 4, z: 245 },
      { x: 165, y: 7, z: 245 },
      { x: 240, y: 5, z: 170 },
      { x: 195, y: 2, z: 75 },
      { x: 115, y: 1, z: 40 },
      { x: 205, y: 4, z: -45 },
      { x: 245, y: 3, z: -155 },
      { x: 160, y: 1, z: -240 },
      { x: 55, y: 0, z: -225 },
      { x: 5, y: 0, z: -195 },
    ],
  },
  ...EXTRA_TRACKS,
];

export function getTrackDefinition(trackId: string): TrackDefinition {
  return TRACKS.find((t) => t.id === trackId) ?? TRACKS[0];
}

// Pure Catmull-Rom closed loop evaluation (zero Three.js dependency for server & node:test)
function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function evalClosedSpline(points: TrackControlPoint[], t: number): TrackControlPoint {
  const n = points.length;
  const wrapped = ((t % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i1 = Math.floor(scaled) % n;
  const u = scaled - Math.floor(scaled);
  const i0 = (i1 - 1 + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;

  const p0 = points[i0];
  const p1 = points[i1];
  const p2 = points[i2];
  const p3 = points[i3];

  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, u),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, u),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, u),
  };
}

const bakedTrackCache = new Map<string, BakedTrack>();

export function getBakedTrack(trackId: string, sampleCount = 320): BakedTrack {
  const key = `${trackId}:${sampleCount}`;
  const cached = bakedTrackCache.get(key);
  if (cached) return cached;

  const def = getTrackDefinition(trackId);
  const rawPts: TrackControlPoint[] = [];
  for (let i = 0; i < sampleCount; i++) {
    rawPts.push(evalClosedSpline(def.controlPoints, i / sampleCount));
  }

  let totalLength = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const distances: number[] = [0];
  for (let i = 1; i < sampleCount; i++) {
    const a = rawPts[i - 1];
    const b = rawPts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    totalLength += d;
    distances.push(totalLength);
  }
  // closing segment
  const last = rawPts[sampleCount - 1];
  const first = rawPts[0];
  totalLength += Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);

  const samples: SampledTrackPoint[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPts[(i - 1 + sampleCount) % sampleCount];
    const curr = rawPts[i];
    const next = rawPts[(i + 1) % sampleCount];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const tz = dz / len;

    // Horizontal right normal perpendicular to tangent (tx, tz)
    const hLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / hLen;
    const nz = tx / hLen;

    // Approximate horizontal curvature via angle change between incoming and outgoing vectors
    const inX = curr.x - prev.x;
    const inZ = curr.z - prev.z;
    const outX = next.x - curr.x;
    const outZ = next.z - curr.z;
    const cross = inX * outZ - inZ * outX;
    const dot = inX * outX + inZ * outZ;
    const angleDiff = Math.atan2(cross, dot);
    const segLen = Math.hypot(outX, outZ) || 1;
    const curvature = angleDiff / segLen;

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.z < minZ) minZ = curr.z;
    if (curr.z > maxZ) maxZ = curr.z;

    samples.push({
      t: i / sampleCount,
      x: curr.x,
      y: curr.y,
      z: curr.z,
      tx,
      ty,
      tz,
      nx,
      nz,
      curvature,
      distance: distances[i],
    });
  }

  const baked: BakedTrack = {
    def,
    samples,
    totalLength,
    minX,
    maxX,
    minZ,
    maxZ,
  };
  bakedTrackCache.set(key, baked);
  return baked;
}

export function sampleTrackAt(track: BakedTrack, t: number): SampledTrackPoint {
  const n = track.samples.length;
  const wrapped = ((t % 1) + 1) % 1;
  const exact = wrapped * n;
  const i0 = Math.floor(exact) % n;
  const i1 = (i0 + 1) % n;
  const f = exact - Math.floor(exact);
  const a = track.samples[i0];
  const b = track.samples[i1];

  const tx = a.tx + (b.tx - a.tx) * f;
  const ty = a.ty + (b.ty - a.ty) * f;
  const tz = a.tz + (b.tz - a.tz) * f;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  const utx = tx / tLen;
  const uty = ty / tLen;
  const utz = tz / tLen;
  const hLen = Math.hypot(utx, utz) || 1;

  return {
    t: wrapped,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    tx: utx,
    ty: uty,
    tz: utz,
    nx: -utz / hLen,
    nz: utx / hLen,
    curvature: a.curvature + (b.curvature - a.curvature) * f,
    distance: a.distance + (b.distance - a.distance) * f,
  };
}

export interface TrackProjection {
  t: number;
  point: SampledTrackPoint;
  lateralOffset: number; // signed distance along right normal
  distanceSq: number;
}

export function projectPointToTrack(
  track: BakedTrack,
  x: number,
  z: number,
  hintT?: number,
): TrackProjection {
  const n = track.samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintT !== undefined) {
    const centerIdx = Math.floor((((hintT % 1) + 1) % 1) * n);
    const window = 24;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (centerIdx + offset + n) % n;
      const s = track.samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
  }

  // Fallback global search if hint was far away
  if (bestDistSq > 900) {
    for (let i = 0; i < n; i++) {
      const s = track.samples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  const s = track.samples[bestIdx];
  const dx = x - s.x;
  const dz = z - s.z;
  // Refine t along tangent
  const along = dx * s.tx + dz * s.tz;
  const segLen = track.totalLength / n;
  const refinedT = (((bestIdx + along / Math.max(segLen, 0.1)) / n) % 1 + 1) % 1;
  const point = sampleTrackAt(track, refinedT);
  const rdx = x - point.x;
  const rdz = z - point.z;
  const lateralOffset = rdx * point.nx + rdz * point.nz;

  return {
    t: refinedT,
    point,
    lateralOffset,
    distanceSq: rdx * rdx + rdz * rdz,
  };
}

export function getStartGridSlot(
  track: BakedTrack,
  gridIndex: number,
): { x: number; y: number; z: number; heading: number; t: number; lateralOffset: number } {
  // Staggered 2-wide motorsport start grid just behind start line (t = 0.04)
  const row = Math.floor(gridIndex / 2);
  const col = gridIndex % 2;
  const distBehind = 10 + row * 9.5;
  const tOffset = distBehind / track.totalLength;
  const startT = ((0.05 - tOffset) % 1 + 1) % 1;
  const pt = sampleTrackAt(track, startT);
  const lateral = (col === 0 ? -1 : 1) * Math.min(3.4, track.def.roadWidth * 0.2);
  const heading = Math.atan2(pt.tx, pt.tz);

  return {
    x: pt.x + pt.nx * lateral,
    y: pt.y,
    z: pt.z + pt.nz * lateral,
    heading,
    t: startT,
    lateralOffset: lateral,
  };
}
