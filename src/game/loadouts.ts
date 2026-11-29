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
  gt3_evo: {
    id: 'gt3_evo',
    name: 'Apex GT3 Evo',
    subtitle: 'Updated aero-package GT3 with sharper front-end bite',
    modifiers: { maxSpeed: 80, acceleration: 32, braking: 45, turnRate: 2.3, lateralGrip: 9.4, offTrackGrip: 0.6, driftFactor: 0.5, downforce: 0.5, mass: 1225 },
  },
  gt3_cup: {
    id: 'gt3_cup',
    name: 'Carrera Cup RS',
    subtitle: 'Pure mechanical grip flat-six track cup racer',
    modifiers: { maxSpeed: 77, acceleration: 32, braking: 46, turnRate: 2.32, lateralGrip: 9.5, offTrackGrip: 0.62, driftFactor: 0.54, downforce: 0.42, mass: 1210 },
  },
  gt3_v8: {
    id: 'gt3_v8',
    name: 'Vantage V8 GT3',
    subtitle: 'Front-mid V8 grand tourer with relentless straight-line pull',
    modifiers: { maxSpeed: 81, acceleration: 31, braking: 43, turnRate: 2.18, lateralGrip: 9.0, offTrackGrip: 0.6, driftFactor: 0.56, downforce: 0.44, mass: 1265 },
  },
  gt3_track: {
    id: 'gt3_track',
    name: 'Huracán Super Trofeo',
    subtitle: 'Naturally aspirated V10 cup car built for fast sweepers',
    modifiers: { maxSpeed: 82, acceleration: 33, braking: 45, turnRate: 2.26, lateralGrip: 9.3, offTrackGrip: 0.58, driftFactor: 0.5, downforce: 0.48, mass: 1230 },
  },
  gt3_endurance: {
    id: 'gt3_endurance',
    name: 'Le Mans GTE Pro',
    subtitle: '24-hour endurance spec with ultra-stable braking',
    modifiers: { maxSpeed: 79, acceleration: 31, braking: 47, turnRate: 2.22, lateralGrip: 9.3, offTrackGrip: 0.64, driftFactor: 0.49, downforce: 0.48, mass: 1245 },
  },
  gt3_street: {
    id: 'gt3_street',
    name: 'Solaris GT-S',
    subtitle: 'Lightweight carbon-tub club racer with lively rear balance',
    modifiers: { maxSpeed: 78, acceleration: 33, braking: 44, turnRate: 2.34, lateralGrip: 9.1, offTrackGrip: 0.61, driftFactor: 0.58, downforce: 0.4, mass: 1180 },
  },
  hyper_obsidian: {
    id: 'hyper_obsidian',
    name: 'Obsidian AMR-1',
    subtitle: 'Track-only V12 hypercar with extreme Venturi downforce',
    modifiers: { maxSpeed: 88, acceleration: 35, braking: 47, turnRate: 2.18, lateralGrip: 9.4, offTrackGrip: 0.46, driftFactor: 0.44, downforce: 0.72, mass: 1080 },
  },
  hyper_solaris: {
    id: 'hyper_solaris',
    name: 'Solaris Hyper-E',
    subtitle: 'Quad-motor electric hypercar with instant torque vectoring',
    modifiers: { maxSpeed: 85, acceleration: 38, braking: 46, turnRate: 2.15, lateralGrip: 9.1, offTrackGrip: 0.52, driftFactor: 0.46, downforce: 0.62, mass: 1180 },
  },
  hyper_v12: {
    id: 'hyper_v12',
    name: 'Monza V12 Prototype',
    subtitle: 'Screaming 9,500 RPM V12 prototype built for Monza',
    modifiers: { maxSpeed: 89, acceleration: 34, braking: 45, turnRate: 2.08, lateralGrip: 8.8, offTrackGrip: 0.48, driftFactor: 0.49, downforce: 0.58, mass: 1110 },
  },
  hyper_aero: {
    id: 'hyper_aero',
    name: 'Zephyr Wing-X',
    subtitle: 'Active-aero ground-effect hypercar for high-speed corners',
    modifiers: { maxSpeed: 84, acceleration: 35, braking: 48, turnRate: 2.24, lateralGrip: 9.7, offTrackGrip: 0.47, driftFactor: 0.42, downforce: 0.75, mass: 1095 },
  },
  hyper_lmp1: {
    id: 'hyper_lmp1',
    name: 'Chronos LMP1-H',
    subtitle: 'Hybrid-boost endurance prototype with razor precision',
    modifiers: { maxSpeed: 87, acceleration: 36, braking: 49, turnRate: 2.22, lateralGrip: 9.6, offTrackGrip: 0.45, driftFactor: 0.41, downforce: 0.7, mass: 1040 },
  },
  hyper_gt: {
    id: 'hyper_gt',
    name: 'Nemesis GT-One',
    subtitle: 'Long-tail homologation special built for 350+ km/h straights',
    modifiers: { maxSpeed: 91, acceleration: 33, braking: 44, turnRate: 2.04, lateralGrip: 8.7, offTrackGrip: 0.49, driftFactor: 0.5, downforce: 0.55, mass: 1135 },
  },
  formula_v10: {
    id: 'formula_v10',
    name: 'Scuderia V10 Classic',
    subtitle: 'Featherweight 2000s-era V10 single-seater',
    modifiers: { maxSpeed: 84, acceleration: 38, braking: 53, turnRate: 2.6, lateralGrip: 11.2, offTrackGrip: 0.4, driftFactor: 0.34, downforce: 0.84, mass: 760 },
  },
  formula_e: {
    id: 'formula_e',
    name: 'Volt-E Gen4',
    subtitle: 'All-wheel-drive electric open-wheeler with street-circuit agility',
    modifiers: { maxSpeed: 79, acceleration: 39, braking: 50, turnRate: 2.62, lateralGrip: 10.6, offTrackGrip: 0.46, driftFactor: 0.38, downforce: 0.74, mass: 840 },
  },
  formula_indy: {
    id: 'formula_indy',
    name: 'Oval-X Dallara',
    subtitle: 'Low-drag superspeedway open-wheel rocket',
    modifiers: { maxSpeed: 88, acceleration: 35, braking: 49, turnRate: 2.42, lateralGrip: 10.4, offTrackGrip: 0.41, driftFactor: 0.36, downforce: 0.76, mass: 815 },
  },
  formula_junior: {
    id: 'formula_junior',
    name: 'Apex F3000',
    subtitle: 'Forgiving junior single-seater ideal for close wheel-to-wheel battles',
    modifiers: { maxSpeed: 78, acceleration: 35, braking: 50, turnRate: 2.52, lateralGrip: 10.5, offTrackGrip: 0.45, driftFactor: 0.4, downforce: 0.72, mass: 780 },
  },
  rally_groupb: {
    id: 'rally_groupb',
    name: 'Delta S4 Group B',
    subtitle: 'Twincharged 80s monster with ferocious mid-range punch',
    modifiers: { maxSpeed: 76, acceleration: 37, braking: 42, turnRate: 2.4, lateralGrip: 8.5, offTrackGrip: 0.9, driftFactor: 0.76, downforce: 0.32, mass: 1120 },
  },
  rally_wrc: {
    id: 'rally_wrc',
    name: 'Impreza WRC-22',
    subtitle: 'Modern hybrid rally1 machine with pinpoint gravel rotation',
    modifiers: { maxSpeed: 75, acceleration: 36, braking: 45, turnRate: 2.44, lateralGrip: 8.9, offTrackGrip: 0.92, driftFactor: 0.7, downforce: 0.4, mass: 1210 },
  },
  rally_dakar: {
    id: 'rally_dakar',
    name: 'Nomad Dakar Raid',
    subtitle: 'Long-travel desert raid runner that ignores off-track rough',
    modifiers: { maxSpeed: 73, acceleration: 34, braking: 41, turnRate: 2.28, lateralGrip: 8.2, offTrackGrip: 0.96, driftFactor: 0.74, downforce: 0.28, mass: 1320 },
  },
  rally_cross: {
    id: 'rally_cross',
    name: 'RX-700 Supercar',
    subtitle: '600hp rallycross launcher built for explosive starts & hairpins',
    modifiers: { maxSpeed: 74, acceleration: 39, braking: 44, turnRate: 2.46, lateralGrip: 8.8, offTrackGrip: 0.87, driftFactor: 0.75, downforce: 0.36, mass: 1185 },
  },
  rally_safari: {
    id: 'rally_safari',
    name: 'Safari 911 Dakar',
    subtitle: 'Lifted all-terrain coupe blending GT3 poise with rally grip',
    modifiers: { maxSpeed: 77, acceleration: 34, braking: 44, turnRate: 2.35, lateralGrip: 8.9, offTrackGrip: 0.85, driftFactor: 0.66, downforce: 0.38, mass: 1230 },
  },
};

export function getChassisArchetype(chassis: ChassisId): 'gt3' | 'hypercar' | 'formula' | 'rally' {
  if (chassis.startsWith('hyper')) return 'hypercar';
  if (chassis.startsWith('formula')) return 'formula';
  if (chassis.startsWith('rally')) return 'rally';
  return 'gt3';
}

export function isChassisPassLocked(chassis: ChassisId): boolean {
  const arch = getChassisArchetype(chassis);
  return arch === 'formula' || arch === 'rally';
}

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
