import type { TireId, WeatherCondition, WeatherSetting } from './types.ts';

export interface WeatherPhysicsProfile {
  condition: WeatherCondition;
  gripMultiplier: number;
  brakingMultiplier: number;
  accelTractionMultiplier: number;
  rollingDragMultiplier: number;
  driftSlipBoost: number;
  wetness: number; // 0 (bone dry) .. 1 (soaked)
}

export interface WeatherSpec extends WeatherPhysicsProfile {
  label: string;
  shortLabel: string;
  summary: string;
  rainIntensity: number; // 0..1
  fogDensityMultiplier: number;
  sunIntensityMultiplier: number;
  hemiIntensityMultiplier: number;
  exposure: number;
  skyTintHex: string;
  skyTintWeight: number;
  fogTintHex: string;
  fogTintWeight: number;
  rimLightHex: string;
  rimIntensity: number;
}

export const WEATHER_SPECS: Record<WeatherCondition, WeatherSpec> = {
  sunny: {
    condition: 'sunny',
    label: 'Sunny',
    shortLabel: 'DRY',
    summary: 'Warm dry tarmac · Peak lateral grip & crisp braking',
    gripMultiplier: 1.0,
    brakingMultiplier: 1.0,
    accelTractionMultiplier: 1.0,
    rollingDragMultiplier: 1.0,
    driftSlipBoost: 1.0,
    wetness: 0.0,
    rainIntensity: 0.0,
    fogDensityMultiplier: 0.92,
    sunIntensityMultiplier: 1.12,
    hemiIntensityMultiplier: 1.0,
    exposure: 1.14,
    skyTintHex: '#FFF7ED',
    skyTintWeight: 0.06,
    fogTintHex: '#FDE68A',
    fogTintWeight: 0.04,
    rimLightHex: '#F59E0B',
    rimIntensity: 0.58,
  },
  overcast: {
    condition: 'overcast',
    label: 'Overcast',
    shortLabel: 'CLOUDY',
    summary: 'Cool cloud deck · Slightly reduced grip & soft mist',
    gripMultiplier: 0.93,
    brakingMultiplier: 0.95,
    accelTractionMultiplier: 0.97,
    rollingDragMultiplier: 1.04,
    driftSlipBoost: 1.09,
    wetness: 0.28,
    rainIntensity: 0.0,
    fogDensityMultiplier: 1.5,
    sunIntensityMultiplier: 0.52,
    hemiIntensityMultiplier: 1.18,
    exposure: 1.03,
    skyTintHex: '#64748B',
    skyTintWeight: 0.55,
    fogTintHex: '#64748B',
    fogTintWeight: 0.52,
    rimLightHex: '#94A3B8',
    rimIntensity: 0.48,
  },
  rainy: {
    condition: 'rainy',
    label: 'Rainy',
    shortLabel: 'WET',
    summary: 'Soaked reflective asphalt · Low grip, longer braking & spray',
    gripMultiplier: 0.76,
    brakingMultiplier: 0.8,
    accelTractionMultiplier: 0.88,
    rollingDragMultiplier: 1.16,
    driftSlipBoost: 1.3,
    wetness: 1.0,
    rainIntensity: 1.0,
    fogDensityMultiplier: 2.25,
    sunIntensityMultiplier: 0.34,
    hemiIntensityMultiplier: 0.95,
    exposure: 0.94,
    skyTintHex: '#1E293B',
    skyTintWeight: 0.76,
    fogTintHex: '#334155',
    fogTintWeight: 0.74,
    rimLightHex: '#38BDF8',
    rimIntensity: 0.75,
  },
};

export const WEATHER_SETTING_OPTIONS: Array<{
  id: WeatherSetting;
  label: string;
  shortLabel: string;
  gripHint: string;
}> = [
  { id: 'sunny', label: 'Sunny', shortLabel: 'Sunny', gripHint: '100% Grip' },
  { id: 'overcast', label: 'Overcast', shortLabel: 'Overcast', gripHint: '93% Grip' },
  { id: 'rainy', label: 'Rainy', shortLabel: 'Rainy', gripHint: '76% Grip' },
  { id: 'dynamic', label: 'Dynamic', shortLabel: 'Dynamic', gripHint: 'Live Shift' },
];

export const WEATHER_CYCLE_ORDER: WeatherSetting[] = ['sunny', 'overcast', 'rainy', 'dynamic'];

export function pickRandomWeather(): WeatherSetting {
  return WEATHER_CYCLE_ORDER[Math.floor(Math.random() * WEATHER_CYCLE_ORDER.length)];
}

const DYNAMIC_PHASE_SEQUENCE: WeatherCondition[] = ['sunny', 'overcast', 'rainy', 'overcast'];
const DYNAMIC_PHASE_DURATION_MS = 32000; // Shifts cleanly every 32 seconds during a race

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Computes effective tire wet-grip multiplier.
 * Rally and Medium compounds resist wet tarmac loss better than pure dry Soft slicks.
 */
export function getEffectiveWeatherGrip(
  weather: WeatherPhysicsProfile,
  tireId: TireId,
): number {
  const dryLoss = Math.max(0, 1 - weather.gripMultiplier);
  if (dryLoss <= 0) return weather.gripMultiplier;

  const wetRecovery =
    tireId === 'rally' ? 0.38 : tireId === 'medium' ? 0.16 : tireId === 'drift' ? 0.08 : 0.0;
  return 1 - dryLoss * (1 - wetRecovery);
}

/**
 * Resolves the active weather physics & visual parameters for a fixed or dynamic weather setting.
 * When `setting === 'dynamic'`, weather smoothly transitions between sunny -> overcast -> rainy -> overcast.
 */
export function resolveWeatherState(
  setting: WeatherSetting,
  elapsedMs: number,
): WeatherSpec {
  if (setting !== 'dynamic') {
    return WEATHER_SPECS[setting];
  }

  const cycleCount = DYNAMIC_PHASE_SEQUENCE.length;
  const totalCycleMs = DYNAMIC_PHASE_DURATION_MS * cycleCount;
  const wrappedMs = ((elapsedMs % totalCycleMs) + totalCycleMs) % totalCycleMs;
  const phaseFloat = wrappedMs / DYNAMIC_PHASE_DURATION_MS;
  const phaseIndex = Math.floor(phaseFloat) % cycleCount;
  const phaseLocalT = phaseFloat - Math.floor(phaseFloat);

  const fromCond = DYNAMIC_PHASE_SEQUENCE[phaseIndex];
  const toCond = DYNAMIC_PHASE_SEQUENCE[(phaseIndex + 1) % cycleCount];
  const fromSpec = WEATHER_SPECS[fromCond];
  const toSpec = WEATHER_SPECS[toCond];

  // Hold each condition steady for 65% of the phase, then blend smoothly across the last 35%
  const blendRaw = phaseLocalT <= 0.65 ? 0 : (phaseLocalT - 0.65) / 0.35;
  const blend = smoothstep(blendRaw);

  const condition: WeatherCondition = blend >= 0.5 ? toCond : fromCond;
  const dominant = blend >= 0.5 ? toSpec : fromSpec;

  return {
    condition,
    label: dominant.label,
    shortLabel: dominant.shortLabel,
    summary: dominant.summary,
    gripMultiplier: lerp(fromSpec.gripMultiplier, toSpec.gripMultiplier, blend),
    brakingMultiplier: lerp(fromSpec.brakingMultiplier, toSpec.brakingMultiplier, blend),
    accelTractionMultiplier: lerp(
      fromSpec.accelTractionMultiplier,
      toSpec.accelTractionMultiplier,
      blend,
    ),
    rollingDragMultiplier: lerp(
      fromSpec.rollingDragMultiplier,
      toSpec.rollingDragMultiplier,
      blend,
    ),
    driftSlipBoost: lerp(fromSpec.driftSlipBoost, toSpec.driftSlipBoost, blend),
    wetness: lerp(fromSpec.wetness, toSpec.wetness, blend),
    rainIntensity: lerp(fromSpec.rainIntensity, toSpec.rainIntensity, blend),
    fogDensityMultiplier: lerp(fromSpec.fogDensityMultiplier, toSpec.fogDensityMultiplier, blend),
    sunIntensityMultiplier: lerp(
      fromSpec.sunIntensityMultiplier,
      toSpec.sunIntensityMultiplier,
      blend,
    ),
    hemiIntensityMultiplier: lerp(
      fromSpec.hemiIntensityMultiplier,
      toSpec.hemiIntensityMultiplier,
      blend,
    ),
    exposure: lerp(fromSpec.exposure, toSpec.exposure, blend),
    skyTintHex: dominant.skyTintHex,
    skyTintWeight: lerp(fromSpec.skyTintWeight, toSpec.skyTintWeight, blend),
    fogTintHex: dominant.fogTintHex,
    fogTintWeight: lerp(fromSpec.fogTintWeight, toSpec.fogTintWeight, blend),
    rimLightHex: dominant.rimLightHex,
    rimIntensity: lerp(fromSpec.rimIntensity, toSpec.rimIntensity, blend),
  };
}
