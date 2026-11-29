import type {
  AeroId,
  BoostId,
  ChassisId,
  ComputedVehicleStats,
  EngineId,
  PaintFinish,
  SuspensionId,
  TireId,
  VehicleLoadout,
} from './types.ts';

export interface PartSpec<T extends string> {
  id: T;
  name: string;
  subtitle: string;
  modifiers: {
    maxSpeed?: number;
    acceleration?: number;
    braking?: number;
    turnRate?: number;
    lateralGrip?: number;
    offTrackGrip?: number;
    driftFactor?: number;
    downforce?: number;
    boostPower?: number;
    boostTopSpeedBonus?: number;
    boostDrainRate?: number;
    boostRechargeRate?: number;
    mass?: number;
  };
}

export const CHASSIS_SPECS: Record<ChassisId, PartSpec<ChassisId>> = {
  gt3: {
    id: 'gt3',
    name: 'Phoenix GT3-R',
    subtitle: 'Balanced endurance coupe with composed trail-braking',
    modifiers: {
      maxSpeed: 78,
      acceleration: 31,
      braking: 44,
      turnRate: 2.25,
      lateralGrip: 9.2,
      offTrackGrip: 0.62,
      driftFactor: 0.52,
      downforce: 0.45,
      mass: 1240,
    },
  },
  hypercar: {
    id: 'hypercar',
    name: 'Valkyrie LMH',
    subtitle: 'Low-drag Le Mans prototype built for terminal velocity',
    modifiers: {
      maxSpeed: 86,
      acceleration: 34,
      braking: 45,
      turnRate: 2.1,
      lateralGrip: 8.9,
      offTrackGrip: 0.5,
      driftFactor: 0.48,
      downforce: 0.6,
      mass: 1120,
    },
  },
  formula: {
    id: 'formula',
    name: 'Monoposto F-Zero',
    subtitle: 'Open-wheel ground-effect racer with razor turn-in',
    modifiers: {
      maxSpeed: 82,
      acceleration: 37,
      braking: 52,
      turnRate: 2.55,
      lateralGrip: 11.0,
      offTrackGrip: 0.42,
      driftFactor: 0.35,
      downforce: 0.82,
      mass: 798,
    },
  },
  rally: {
    id: 'rally',
    name: 'Stratos Evo X',
    subtitle: 'Wide-body AWD tarmac & gravel drift specialist',
    modifiers: {
      maxSpeed: 74,
      acceleration: 35,
      braking: 43,
      turnRate: 2.42,
      lateralGrip: 9.0,
      offTrackGrip: 0.88,
      driftFactor: 0.72,
      downforce: 0.32,
      mass: 1290,
    },
  },
};

export const ENGINE_SPECS: Record<EngineId, PartSpec<EngineId>> = {
  v8_na: {
    id: 'v8_na',
    name: '4.5L V8 Atmospheric',
    subtitle: 'Linear throttle response & balanced weight',
    modifiers: { maxSpeed: 0, acceleration: 0, mass: 0 },
  },
  v6_tt: {
    id: 'v6_tt',
    name: '3.2L Twin-Turbo V6',
    subtitle: 'High top-end surge on long straights',
    modifiers: { maxSpeed: 5.5, acceleration: 1.8, mass: 20 },
  },
  v10_ers: {
    id: 'v10_ers',
    name: 'Hybrid ERS V10',
    subtitle: 'Championship powertrain with rapid ERS recovery',
    modifiers: { maxSpeed: 4.0, acceleration: 3.6, boostRechargeRate: 0.04, mass: 35 },
  },
  ev_dual: {
    id: 'ev_dual',
    name: 'Tri-Motor Electric',
    subtitle: 'Instant peak torque off hairpins',
    modifiers: { maxSpeed: -2.0, acceleration: 6.2, braking: 3.5, mass: 80 },
  },
};

export const TIRE_SPECS: Record<TireId, PartSpec<TireId>> = {
  soft: {
    id: 'soft',
    name: 'Soft Slicks (Red)',
    subtitle: 'Peak cornering grip for qualifying pace',
    modifiers: { lateralGrip: 1.8, turnRate: 0.16, braking: 4.0, maxSpeed: -0.8 },
  },
  medium: {
    id: 'medium',
    name: 'Medium Endurance (Yellow)',
    subtitle: 'Consistent balance across all circuits',
    modifiers: { lateralGrip: 0.8, turnRate: 0.05, braking: 1.5, maxSpeed: 0.5 },
  },
  drift: {
    id: 'drift',
    name: 'Street Drift (Amber)',
    subtitle: 'Controlled rear slip angle for powerslides',
    modifiers: { lateralGrip: -0.9, driftFactor: 0.24, turnRate: 0.18, boostRechargeRate: 0.03 },
  },
  rally: {
    id: 'rally',
    name: 'All-Surface Gravel (Blue)',
    subtitle: 'Superior traction over curbs, snow, and sand',
    modifiers: { lateralGrip: 0.2, offTrackGrip: 0.22, braking: 2.0 },
  },
};

export const AERO_SPECS: Record<AeroId, PartSpec<AeroId>> = {
  low_drag: {
    id: 'low_drag',
    name: 'Low-Drag Monza Spec',
    subtitle: 'Trimmed wing for maximum straight-line speed',
    modifiers: { maxSpeed: 4.5, downforce: -0.18, lateralGrip: -0.6 },
  },
  balanced: {
    id: 'balanced',
    name: 'GT Wing Balanced',
    subtitle: 'All-round aerodynamic stability',
    modifiers: { maxSpeed: 0.5, downforce: 0.08, lateralGrip: 0.4 },
  },
  high_downforce: {
    id: 'high_downforce',
    name: 'High-Downforce Twin',
    subtitle: 'Glued to high-speed sweepers and chicanes',
    modifiers: { maxSpeed: -3.0, downforce: 0.34, lateralGrip: 1.5, braking: 3.5 },
  },
  active_drs: {
    id: 'active_drs',
    name: 'Active DRS Aero',
    subtitle: 'Stalls drag during boost for overtakes',
    modifiers: { maxSpeed: 1.5, downforce: 0.16, boostTopSpeedBonus: 4.5, lateralGrip: 0.7 },
  },
};

export const SUSPENSION_SPECS: Record<SuspensionId, PartSpec<SuspensionId>> = {
  stiff: {
    id: 'stiff',
    name: 'Carbon Track Stiff',
    subtitle: 'Crisp turn-in on smooth grand prix tarmac',
    modifiers: { turnRate: 0.15, lateralGrip: 0.7, offTrackGrip: -0.08 },
  },
  sport: {
    id: 'sport',
    name: 'Adaptive Sport',
    subtitle: 'Balanced kerb absorption and yaw precision',
    modifiers: { turnRate: 0.06, lateralGrip: 0.3, offTrackGrip: 0.04 },
  },
  compliant: {
    id: 'compliant',
    name: 'Long-Travel Rally',
    subtitle: 'Absorbs elevation crests and rough shoulders',
    modifiers: { turnRate: -0.04, offTrackGrip: 0.16, driftFactor: 0.08 },
  },
};

export const BOOST_SPECS: Record<BoostId, PartSpec<BoostId>> = {
  nitrous: {
    id: 'nitrous',
    name: 'Dual-Stage Nitrous',
    subtitle: 'Explosive straight-line acceleration burst',
    modifiers: {
      boostPower: 22,
      boostTopSpeedBonus: 14,
      boostDrainRate: 0.34,
      boostRechargeRate: 0.08,
    },
  },
  ers_hybrid: {
    id: 'ers_hybrid',
    name: 'MGU-K Hybrid ERS',
    subtitle: 'Sustained electric deployment with fast braking regen',
    modifiers: {
      boostPower: 16,
      boostTopSpeedBonus: 11,
      boostDrainRate: 0.22,
      boostRechargeRate: 0.14,
    },
  },
  overboost: {
    id: 'overboost',
    name: 'Turbo Overboost',
    subtitle: 'High top-speed surge for slipstream overtakes',
    modifiers: {
      boostPower: 18,
      boostTopSpeedBonus: 18,
      boostDrainRate: 0.28,
      boostRechargeRate: 0.1,
    },
  },
};

export const PAINT_SWATCHES = [
  { name: 'Phoenix Crimson', hex: '#DC2626' },
  { name: 'Ember Orange', hex: '#F97316' },
  { name: 'Molten Gold', hex: '#EAB308' },
  { name: 'Gulf Azure', hex: '#0EA5E9' },
  { name: 'British Green', hex: '#15803D' },
  { name: 'Arctic Pearl', hex: '#E2E8F0' },
  { name: 'Forged Carbon', hex: '#1C1917' },
  { name: 'Titanium Silver', hex: '#94A3B8' },
] as const;

export const ACCENT_SWATCHES = [
  { name: 'Molten Gold', hex: '#F59E0B' },
  { name: 'Ember Flare', hex: '#F97316' },
  { name: 'Signal Crimson', hex: '#EF4444' },
  { name: 'Track White', hex: '#F8FAFC' },
  { name: 'Cyan Pulse', hex: '#06B6D4' },
  { name: 'Obsidian', hex: '#110D0E' },
] as const;

export const FINISH_OPTIONS: Array<{ id: PaintFinish; name: string }> = [
  { id: 'metallic', name: 'Gloss Metallic' },
  { id: 'matte', name: 'Satin Matte' },
  { id: 'carbon', name: 'Exposed Carbon' },
];

export const DEFAULT_LOADOUT: VehicleLoadout = {
  chassis: 'hypercar',
  engine: 'v10_ers',
  tires: 'soft',
  aero: 'active_drs',
  suspension: 'sport',
  boost: 'ers_hybrid',
  primaryColor: '#DC2626',
  accentColor: '#F59E0B',
  finish: 'metallic',
  raceNumber: 7,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function computeVehicleStats(loadout: VehicleLoadout): ComputedVehicleStats {
  const c = CHASSIS_SPECS[loadout.chassis].modifiers;
  const e = ENGINE_SPECS[loadout.engine].modifiers;
  const t = TIRE_SPECS[loadout.tires].modifiers;
  const a = AERO_SPECS[loadout.aero].modifiers;
  const s = SUSPENSION_SPECS[loadout.suspension].modifiers;
  const b = BOOST_SPECS[loadout.boost].modifiers;

  const maxSpeed = clamp(
    (c.maxSpeed ?? 78) + (e.maxSpeed ?? 0) + (t.maxSpeed ?? 0) + (a.maxSpeed ?? 0),
    68,
    98,
  );
  const acceleration = clamp(
    (c.acceleration ?? 32) + (e.acceleration ?? 0) + (t.acceleration ?? 0),
    24,
    46,
  );
  const braking = clamp(
    (c.braking ?? 44) + (e.braking ?? 0) + (t.braking ?? 0) + (a.braking ?? 0),
    36,
    64,
  );
  const turnRate = clamp(
    (c.turnRate ?? 2.2) + (t.turnRate ?? 0) + (s.turnRate ?? 0),
    1.8,
    3.0,
  );
  const lateralGrip = clamp(
    (c.lateralGrip ?? 9.2) + (t.lateralGrip ?? 0) + (a.lateralGrip ?? 0) + (s.lateralGrip ?? 0),
    6.8,
    14.5,
  );
  const offTrackGrip = clamp(
    (c.offTrackGrip ?? 0.6) + (t.offTrackGrip ?? 0) + (s.offTrackGrip ?? 0),
    0.35,
    0.98,
  );
  const driftFactor = clamp(
    (c.driftFactor ?? 0.5) + (t.driftFactor ?? 0) + (s.driftFactor ?? 0),
    0.25,
    0.95,
  );
  const downforce = clamp((c.downforce ?? 0.45) + (a.downforce ?? 0), 0.15, 1.2);
  const boostPower = b.boostPower ?? 18;
  const boostTopSpeedBonus = (b.boostTopSpeedBonus ?? 12) + (a.boostTopSpeedBonus ?? 0);
  const boostDrainRate = b.boostDrainRate ?? 0.25;
  const boostRechargeRate =
    (b.boostRechargeRate ?? 0.1) + (e.boostRechargeRate ?? 0) + (t.boostRechargeRate ?? 0);
  const mass = (c.mass ?? 1200) + (e.mass ?? 0);

  return {
    maxSpeed,
    acceleration,
    braking,
    turnRate,
    lateralGrip,
    offTrackGrip,
    driftFactor,
    downforce,
    boostPower,
    boostTopSpeedBonus,
    boostDrainRate,
    boostRechargeRate,
    mass,
    ratings: {
      topSpeed: Math.round(clamp(((maxSpeed - 68) / 28) * 100, 18, 100)),
      acceleration: Math.round(clamp(((acceleration - 24) / 21) * 100, 18, 100)),
      handling: Math.round(
        clamp((((lateralGrip - 6.8) / 7.2) * 0.65 + ((turnRate - 1.8) / 1.1) * 0.35) * 100, 18, 100),
      ),
      braking: Math.round(clamp(((braking - 36) / 26) * 100, 18, 100)),
      boost: Math.round(
        clamp(
          (((boostPower + boostTopSpeedBonus - 25) / 20) * 0.6 + (boostRechargeRate / 0.2) * 0.4) *
            100,
          20,
          100,
        ),
      ),
    },
  };
}

export const AI_ROSTER: Array<{
  id: string;
  name: string;
  code: string;
  style: 'aggressive' | 'technician' | 'slipstream';
  loadout: VehicleLoadout;
}> = [
  {
    id: 'ai-verstappen',
    name: 'M. Lindqvist',
    code: 'LIN',
    style: 'aggressive',
    loadout: {
      chassis: 'formula',
      engine: 'v10_ers',
      tires: 'soft',
      aero: 'high_downforce',
      suspension: 'stiff',
      boost: 'ers_hybrid',
      primaryColor: '#0EA5E9',
      accentColor: '#F59E0B',
      finish: 'metallic',
      raceNumber: 1,
    },
  },
  {
    id: 'ai-rossi',
    name: 'L. Bellini',
    code: 'BEL',
    style: 'technician',
    loadout: {
      chassis: 'hypercar',
      engine: 'v6_tt',
      tires: 'medium',
      aero: 'active_drs',
      suspension: 'sport',
      boost: 'overboost',
      primaryColor: '#F97316',
      accentColor: '#F8FAFC',
      finish: 'metallic',
      raceNumber: 44,
    },
  },
  {
    id: 'ai-takahashi',
    name: 'K. Takahashi',
    code: 'TAK',
    style: 'slipstream',
    loadout: {
      chassis: 'gt3',
      engine: 'v8_na',
      tires: 'soft',
      aero: 'balanced',
      suspension: 'stiff',
      boost: 'nitrous',
      primaryColor: '#15803D',
      accentColor: '#84CC16',
      finish: 'matte',
      raceNumber: 23,
    },
  },
  {
    id: 'ai-moreau',
    name: 'C. Moreau',
    code: 'MOR',
    style: 'technician',
    loadout: {
      chassis: 'hypercar',
      engine: 'ev_dual',
      tires: 'medium',
      aero: 'low_drag',
      suspension: 'sport',
      boost: 'ers_hybrid',
      primaryColor: '#EAB308',
      accentColor: '#0F172A',
      finish: 'carbon',
      raceNumber: 16,
    },
  },
  {
    id: 'ai-solberg',
    name: 'A. Solberg',
    code: 'SOL',
    style: 'aggressive',
    loadout: {
      chassis: 'rally',
      engine: 'v6_tt',
      tires: 'rally',
      aero: 'balanced',
      suspension: 'compliant',
      boost: 'nitrous',
      primaryColor: '#E2E8F0',
      accentColor: '#EF4444',
      finish: 'metallic',
      raceNumber: 88,
    },
  },
];
