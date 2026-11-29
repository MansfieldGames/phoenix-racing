export type AppScreen =
  | 'title'
  | 'garage'
  | 'hub'
  | 'qualifying'
  | 'qualifying_results'
  | 'playing'
  | 'spectating'
  | 'paused'
  | 'gameover'
  | 'replay';

export type SessionFormat = 'qualifying_race' | 'direct_race';
export type RaceDurationId = 'sprint' | 'feature' | 'grand_prix' | 'endurance';

export type ChassisId =
  | 'gt3'
  | 'hypercar'
  | 'formula'
  | 'rally'
  | 'gt3_evo'
  | 'gt3_cup'
  | 'gt3_v8'
  | 'gt3_track'
  | 'gt3_endurance'
  | 'gt3_street'
  | 'hyper_obsidian'
  | 'hyper_solaris'
  | 'hyper_v12'
  | 'hyper_aero'
  | 'hyper_lmp1'
  | 'hyper_gt'
  | 'formula_v10'
  | 'formula_e'
  | 'formula_indy'
  | 'formula_junior'
  | 'rally_groupb'
  | 'rally_wrc'
  | 'rally_dakar'
  | 'rally_cross'
  | 'rally_safari';
export type EngineId = 'v8_na' | 'v6_tt' | 'v10_ers' | 'ev_dual';
export type TireId = 'soft' | 'medium' | 'drift' | 'rally';
export type AeroId = 'low_drag' | 'balanced' | 'high_downforce' | 'active_drs';
export type SuspensionId = 'stiff' | 'sport' | 'compliant';
export type BoostId = 'nitrous' | 'ers_hybrid' | 'overboost';
export type PaintFinish = 'metallic' | 'matte' | 'carbon';

export interface VehicleLoadout {
  chassis: ChassisId;
  engine: EngineId;
  tires: TireId;
  aero: AeroId;
  suspension: SuspensionId;
  boost: BoostId;
  primaryColor: string;
  accentColor: string;
  finish: PaintFinish;
  raceNumber: number;
}

export interface ComputedVehicleStats {
  // Physics parameters
  maxSpeed: number; // m/s (e.g. 72 - 96 m/s => 260 - 345 km/h)
  acceleration: number; // m/s^2
  braking: number; // m/s^2
  turnRate: number; // rad/s base
  lateralGrip: number; // lateral friction coefficient
  offTrackGrip: number; // off-track retention (0-1)
  driftFactor: number; // slip control during drift
  downforce: number; // speed-linked cornering stability
  boostPower: number; // extra m/s^2 while boosting
  boostTopSpeedBonus: number; // extra m/s while boosting
  boostDrainRate: number; // fraction per sec
  boostRechargeRate: number; // fraction per sec
  mass: number; // kg

  // Normalized 0-100 display ratings
  ratings: {
    topSpeed: number;
    acceleration: number;
    handling: number;
    braking: number;
    boost: number;
  };
}

export type TrackBiome =
  | 'parkland'
  | 'midnight_city'
  | 'canyon'
  | 'glacier'
  | 'coastal'
  | 'desert'
  | 'alpine'
  | 'rainforest'
  | 'industrial'
  | 'stadium';

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
}

export interface TrackDefinition {
  id: string;
  index: number;
  name: string;
  country: string;
  code: string; // 3-letter broadcast code e.g. MNZ
  biome: TrackBiome;
  difficulty: 'Club' | 'Pro' | 'Elite';
  laps: number;
  roadWidth: number;
  gripMultiplier: number;
  parLapMs: number;
  description: string;
  palette: {
    skyTop: string;
    skyHorizon: string;
    fogColor: string;
    fogDensity: number;
    sunColor: string;
    sunIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    groundColor: string;
    asphaltTint: string;
    curbPrimary: string;
    curbSecondary: string;
    barrierPrimary: string;
    barrierAccent: string;
    accentHex: string;
  };
  controlPoints: TrackControlPoint[];
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. 1 (left)
  drift: boolean;
  boost: boolean;
}

export type AiDriverStyle = 'aggressive' | 'technician' | 'slipstream';

export type PitState = 'none' | 'entering' | 'servicing' | 'exiting';

export type RaceFlagType = 'none' | 'green' | 'yellow' | 'blue' | 'checkered';

export interface RaceFlagState {
  flag: RaceFlagType;
  label: string;
  detail: string;
  sector: 1 | 2 | 3 | null;
  subjectCode: string | null;
  distanceM: number | null;
}

export interface RacerTelemetry {
  id: string;
  name: string;
  code: string; // 3-char broadcast tag
  isAi: boolean;
  isLocal: boolean;
  aiStyle?: AiDriverStyle;
  loadout: VehicleLoadout;

  // Spatial physics state
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number; // radians, 0 = +Z, Math.PI/2 = +X
  angularVel: number;
  speed: number; // m/s
  steerAngle: number; // visual wheel steer angle
  wheelSpin: number;
  bodyRoll: number;
  bodyPitch: number;

  // Vehicle mechanics
  throttle: number;
  brake: number;
  rpm: number; // 1800..9500
  gear: number; // 1..7
  boostCharge: number; // 0..1
  isBoosting: boolean;
  isDrifting: boolean;
  slipRatio: number; // 0..1
  onTrack: boolean;

  // Tire wear, fuel load, chassis damage & pit strategy
  tireWear: number; // 100 = fresh, 0 = completely worn
  fuel: number; // remaining fuel in tank (Liters or kWh)
  fuelCapacity: number; // max tank capacity (Liters or kWh)
  fuelPerLapEst: number; // expected fuel consumption per lap on active circuit
  damage: number; // 0 = pristine, 100 = heavy minor damage
  pitState: PitState;
  pitStops: number;
  totalPitTimeMs: number;

  // Track progression
  trackT: number; // 0..1 normalized along spline
  lateralOffset: number; // signed distance from track centerline
  lap: number; // 1-based current lap
  totalProgress: number; // lap - 1 + trackT (monotonically increasing for sorting)
  sector: 1 | 2 | 3;
  sectorTimesMs: [number | null, number | null, number | null];
  currentLapStartMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  finished: boolean;
  finishTimeMs: number | null;
  position: number; // 1-based live rank
  gapToLeaderMs: number;
}

export type PlayerCameraMode = 'chase' | 'hood' | 'far_chase';
export type BroadcastCameraMode =
  | 'tv_crane'
  | 'chase'
  | 'onboard'
  | 'heli'
  | 'trackside'
  | 'orbit';

export type WeatherCondition = 'sunny' | 'overcast' | 'rainy';
export type WeatherSetting = WeatherCondition | 'dynamic';

export type ReplayPlaybackSpeed = 0.25 | 0.5 | 1 | 2 | 4;

export interface ReplayDriverMeta {
  id: string;
  name: string;
  code: string;
  isAi: boolean;
  isLocal: boolean;
  loadout: VehicleLoadout;
}

export interface ReplayRacerSample {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  bodyRoll: number;
  bodyPitch: number;
  throttle: number;
  brake: number;
  rpm: number;
  gear: number;
  boostCharge: number;
  isBoosting: boolean;
  isDrifting: boolean;
  slipRatio: number;
  onTrack: boolean;
  trackT: number;
  lateralOffset: number;
  lap: number;
  totalProgress: number;
  sector: 1 | 2 | 3;
  sectorTimesMs: [number | null, number | null, number | null];
  bestLapMs: number | null;
  lastLapMs: number | null;
  finished: boolean;
  finishTimeMs: number | null;
  position: number;
  gapToLeaderMs: number;
}

export interface ReplayFrame {
  timeMs: number;
  racers: ReplayRacerSample[];
}

export interface ReplayLapMarker {
  lap: number;
  timeMs: number;
}

export interface RaceReplayData {
  trackId: string;
  trackName: string;
  totalLaps: number;
  durationMs: number;
  capturedAt: number;
  localDriverId: string;
  drivers: ReplayDriverMeta[];
  frames: ReplayFrame[];
  lapMarkers: ReplayLapMarker[];
}

export type SocialOAuthProvider = 'google' | 'discord' | 'github' | 'twitch';
export type AuthProvider = 'local' | 'epic' | SocialOAuthProvider;

export interface EpicAccountProfile {
  accountId: string;
  displayName: string;
  deploymentId: string | null;
  linkedAt: string;
  sandboxMode: boolean;
}

export interface LinkedOAuthAccount {
  provider: SocialOAuthProvider;
  providerUserId: string;
  displayName: string;
  username?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  linkedAt: string;
  sandboxMode: boolean;
}

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  driverCode: string;
  authProvider: AuthProvider;
  hasPassword: boolean;
  epicAccount: EpicAccountProfile | null;
  linkedAccounts?: Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>>;
  loadout: VehicleLoadout | null;
  preferredTrackId: string | null;
  createdAt: string;
  lastLoginAt: string;
}

export interface OAuthProviderSummary {
  provider: SocialOAuthProvider;
  label: string;
  configured: boolean;
  sandboxModeAvailable: boolean;
  redirectUri: string;
  scopes: string[];
}

export interface EosConfigSummary {
  configured: boolean;
  deploymentIdConfigured: boolean;
  sandboxModeAvailable: boolean;
  redirectUri: string;
  scopes: string[];
}

export interface DriverCareerStats {
  races: number;
  wins: number;
  podiums: number;
  totalLaps: number;
  bestLapsByTrack: Record<string, number>;
  xp?: number;
  coins?: number;
}

// ─── Store & Racing Pass ───────────────────────────────────────────────────────

export type StoreItemCategory = 'livery' | 'chassis_skin' | 'badge' | 'track' | 'performance';
export type StoreItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface StoreItem {
  id: string;
  name: string;
  description: string;
  category: StoreItemCategory;
  rarity: StoreItemRarity;
  priceCoins: number;
  priceUsdCents: number;
  isPremium: boolean;
  sortOrder: number;
  metadata: Record<string, unknown>;
}

export type PurchaseSource = 'purchase_coins' | 'purchase_usd' | 'pass_reward' | 'admin';

export interface PlayerInventoryEntry {
  itemId: string;
  source: PurchaseSource;
  acquiredAt: string;
}

export type PassReward =
  | { type: 'coins'; coins: number; label: string }
  | { type: 'item'; item_id: string; label: string };

export interface PassTier {
  tier: number;
  xpRequired: number;
  freeReward: PassReward;
  premiumReward: PassReward;
}

export interface PlayerPassProgress {
  seasonId: string;
  currentXp: number;
  tierReached: number;
  isPremium: boolean;
  claimedFreeTiers: number[];
  claimedPremiumTiers: number[];
}

export interface StorePageData {
  items: StoreItem[];
  inventory: PlayerInventoryEntry[];
  coins: number;
}

export interface PassPageData {
  tiers: PassTier[];
  progress: PlayerPassProgress;
  coins: number;
}

export interface AwardXpResult {
  xpEarned: number;
  coinsEarned: number;
  newXp: number;
  newCoins: number;
  newTier: number;
  tiersGained: PassTier[];
}

export interface CloudSaveData {
  loadout: VehicleLoadout;
  preferredTrackId: string;
  weatherSetting: WeatherSetting;
  sessionFormat: SessionFormat;
  raceDuration: RaceDurationId;
  autoFuel: boolean;
  manualFuelLevel: number | null;
  career: DriverCareerStats;
  updatedAt: string;
  storage?: 'cloudflare-d1' | 'local-file' | 'session-cookie';
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  code: string;
  trackId: string;
  bestLapMs: number;
  totalTimeMs: number;
  chassis: ChassisId;
  engine: EngineId;
  tires: TireId;
  createdAt: string;
  userId?: string;
  authProvider?: AuthProvider;
}

export interface RoomSummary {
  id: string;
  name: string;
  trackId: string;
  phase: 'lobby' | 'countdown' | 'racing' | 'finished';
  racerCount: number;
  spectatorCount: number;
  maxRacers: number;
  aiFill: boolean;
  isOfficialBroadcast: boolean;
}

export interface RoomParticipant {
  id: string;
  name: string;
  code: string;
  role: 'racer' | 'spectator';
  loadout: VehicleLoadout;
  ready: boolean;
  micActive: boolean;
  speaking: boolean;
}

export interface RoomStatePayload {
  room: RoomSummary;
  participants: RoomParticipant[];
  raceElapsedMs: number;
  countdownSec: number;
  racers: RacerTelemetry[];
}

export interface QualifyingGridEntry {
  id: string;
  name: string;
  code: string;
  gridPosition: number; // 1-based starting grid slot
  bestLapMs: number | null;
  gapToPoleMs: number | null;
  chassis: ChassisId;
  primaryColor: string;
  isLocal: boolean;
  isAi: boolean;
}

export interface QualifyingSummary {
  trackId: string;
  trackName: string;
  sessionElapsedMs: number;
  playerGridPosition: number;
  totalRacers: number;
  playerBestLapMs: number | null;
  poleTimeMs: number | null;
  gapToPoleMs: number | null;
  gridOrder: string[]; // Ordered driver IDs from P1 to PN
  grid: QualifyingGridEntry[];
}

export interface RaceFinishSummary {
  trackId: string;
  trackName: string;
  position: number;
  qualifiedGridPosition?: number | null;
  pitStops?: number;
  totalPitTimeMs?: number;
  finishTire?: TireId;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number;
  sectorTimesMs: [number | null, number | null, number | null];
  standings: Array<{
    id: string;
    name: string;
    code: string;
    position: number;
    bestLapMs: number | null;
    finishTimeMs: number | null;
    gapToLeaderMs: number;
    chassis: ChassisId;
    primaryColor: string;
    isLocal: boolean;
  }>;
  leaderboardSubmitted: boolean;
  leaderboardRank: number | null;
}

// Client -> Server WebSocket messages
export type ClientWsMessage =
  | { type: 'hello'; name: string; code: string; loadout: VehicleLoadout }
  | { type: 'rooms:list' }
  | {
      type: 'room:create';
      name: string;
      trackId: string;
      aiFill: boolean;
      role: 'racer' | 'spectator';
    }
  | { type: 'room:join'; roomId: string; role: 'racer' | 'spectator' }
  | { type: 'room:leave' }
  | { type: 'room:update_track'; trackId: string }
  | { type: 'room:toggle_ai'; aiFill: boolean }
  | { type: 'room:ready'; ready: boolean }
  | { type: 'room:start' }
  | { type: 'player:loadout'; loadout: VehicleLoadout; name: string; code: string }
  | {
      type: 'player:telemetry';
      telemetry: Omit<RacerTelemetry, 'position' | 'gapToLeaderMs' | 'isLocal'>;
    }
  | { type: 'voice:state'; micActive: boolean; speaking: boolean }
  | { type: 'rtc:offer'; targetId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; targetId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; targetId: string; candidate: RTCIceCandidateInit };

// Server -> Client WebSocket messages
export type ServerWsMessage =
  | { type: 'welcome'; clientId: string; rooms: RoomSummary[] }
  | { type: 'rooms:update'; rooms: RoomSummary[] }
  | { type: 'room:state'; payload: RoomStatePayload }
  | { type: 'race:tick'; raceElapsedMs: number; countdownSec: number; phase: RoomSummary['phase']; racers: RacerTelemetry[] }
  | { type: 'voice:update'; participantId: string; micActive: boolean; speaking: boolean }
  | { type: 'rtc:offer'; fromId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; fromId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; fromId: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string };
