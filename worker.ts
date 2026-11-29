import { CHASSIS_SPECS, DEFAULT_LOADOUT } from './src/game/loadouts.ts';
import { sortLeaderboardEntries } from './src/game/physics.ts';
import { TRACKS } from './src/game/tracks.ts';
import type {
  AuthProvider,
  AuthUser,
  CloudSaveData,
  DriverCareerStats,
  EosConfigSummary,
  LeaderboardEntry,
  LinkedOAuthAccount,
  OAuthProviderSummary,
  RaceDurationId,
  SessionFormat,
  SocialOAuthProvider,
  VehicleLoadout,
  WeatherSetting,
} from './src/game/types.ts';
import {
  buildAllProviderSummaries,
  buildProviderAuthorizeUrl,
  countUserSignInMethods,
  exchangeProviderCodeAndProfile,
  getProviderCredentials,
  isSocialOAuthProvider,
  isValidAuthProvider,
  OAUTH_PROVIDER_SPECS,
  pickRemainingAuthProvider,
  resolveProviderRedirectUri,
  toLinkedOAuthAccount,
  type EnvRecord,
} from './src/server/oauthProviders.ts';

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface Env {
  ASSETS?: AssetsFetcher;
  DB?: D1DatabaseLike;
  EOS_CLIENT_ID?: string;
  EOS_CLIENT_SECRET?: string;
  EOS_DEPLOYMENT_ID?: string;
  EOS_REDIRECT_URI?: string;
  EOS_SCOPES?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_REDIRECT_URI?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_REDIRECT_URI?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  TWITCH_REDIRECT_URI?: string;
  SESSION_SECRET?: string;
  APP_URL?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
}

const SESSION_COOKIE = 'phx_session';
const OAUTH_STATE_COOKIE = 'phx_eos_state';
const SOCIAL_OAUTH_STATE_COOKIE = 'phx_oauth_state';
const LOCAL_VAULT_COOKIE = 'phx_local_vault';
const SESSION_TTL_SEC = 60 * 60 * 24 * 14; // 14 days
const OAUTH_STATE_TTL_SEC = 60 * 10; // 10 minutes

const EPIC_AUTHORIZE_URL = 'https://www.epicgames.com/id/authorize';
const EPIC_TOKEN_URL = 'https://api.epicgames.dev/epic/oauth/v2/token';
const EPIC_USERINFO_URL = 'https://api.epicgames.dev/epic/oauth/v2/userInfo';
const EPIC_ACCOUNTS_URL = 'https://api.epicgames.dev/epic/id/v2/accounts';

const EOS_SCOPE_ALIASES: Record<string, string> = {
  basic_profile: 'basic_profile',
  basicprofile: 'basic_profile',
  online_presence: 'presence',
  onlinepresence: 'presence',
  presence: 'presence',
  friends: 'friends_list',
  friends_list: 'friends_list',
  friendslist: 'friends_list',
  country: 'country',
  openid: 'openid',
};

const VALID_WEATHER = new Set<WeatherSetting>(['sunny', 'overcast', 'rainy', 'dynamic']);
const VALID_FORMATS = new Set<SessionFormat>(['qualifying_race', 'direct_race']);
const VALID_DURATIONS = new Set<RaceDurationId>(['sprint', 'feature', 'grand_prix', 'endurance']);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function normalizeEosScopes(raw: string | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of (raw ?? 'basic_profile').split(/[\s,]+/)) {
    const cleaned = token.trim().toLowerCase();
    if (!cleaned) continue;
    const mapped = EOS_SCOPE_ALIASES[cleaned] ?? cleaned;
    if (!seen.has(mapped)) {
      seen.add(mapped);
      out.push(mapped);
    }
  }
  return out.length > 0 ? out : ['basic_profile'];
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function buildCookieHeader(
  name: string,
  value: string,
  maxAgeSec: number,
  isHttps: boolean,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function getSigningSecret(env: Env): string {
  const secret = (env.SESSION_SECRET || env.EOS_CLIENT_SECRET || '').trim();
  if (secret) return secret;
  return 'phoenix-racing-unconfigured-dev-key';
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function signPayload(payload: unknown, secret: string): Promise<string> {
  const jsonBytes = encoder.encode(JSON.stringify(payload));
  const body = toBase64Url(jsonBytes);
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)));
  return `${body}.${toBase64Url(sig)}`;
}

async function verifyPayload<T>(token: string | undefined, secret: string): Promise<T | null> {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  const sigBytes = fromBase64Url(sigStr);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes as BufferSource,
    encoder.encode(body),
  );
  if (!valid) return null;

  const bodyBytes = fromBase64Url(body);
  if (!bodyBytes) return null;
  try {
    return JSON.parse(decoder.decode(bodyBytes)) as T;
  } catch {
    return null;
  }
}

async function hashPasswordPbkdf2(password: string, saltHex?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ?? randomHex(16);
  const keyMat = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: encoder.encode(salt),
      iterations: 100_000,
    },
    keyMat,
    256,
  );
  return { hash: toBase64Url(new Uint8Array(bits)), salt };
}

async function verifyPasswordPbkdf2(password: string, storedHash: string, salt: string): Promise<boolean> {
  const { hash } = await hashPasswordPbkdf2(password, salt);
  if (hash.length !== storedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) {
    diff |= hash.charCodeAt(i) ^ storedHash.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 24);
}

function sanitizeDriverCode(code: string | undefined, fallbackName: string): string {
  const candidate = (code ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (candidate.length >= 2) return candidate.slice(0, 3);
  const derived = fallbackName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return (derived || 'PHX').padEnd(3, 'X');
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

function sanitizeLoadout(raw: unknown): VehicleLoadout {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LOADOUT };
  const obj = raw as Partial<VehicleLoadout>;
  const validChassis = new Set(Object.keys(CHASSIS_SPECS));
  const validEngines = new Set(['v8_na', 'v6_tt', 'v10_ers', 'ev_dual']);
  const validTires = new Set(['soft', 'medium', 'drift', 'rally']);
  const validAero = new Set(['low_drag', 'balanced', 'high_downforce', 'active_drs']);
  const validSusp = new Set(['stiff', 'sport', 'compliant']);
  const validBoost = new Set(['nitrous', 'ers_hybrid', 'overboost']);
  const validFinish = new Set(['metallic', 'matte', 'carbon']);
  const hexColor = (val: unknown, fallback: string) =>
    typeof val === 'string' && /^#[0-9A-Fa-f]{6}$/.test(val) ? val : fallback;

  return {
    chassis: validChassis.has(String(obj.chassis))
      ? (obj.chassis as VehicleLoadout['chassis'])
      : DEFAULT_LOADOUT.chassis,
    engine: validEngines.has(String(obj.engine))
      ? (obj.engine as VehicleLoadout['engine'])
      : DEFAULT_LOADOUT.engine,
    tires: validTires.has(String(obj.tires))
      ? (obj.tires as VehicleLoadout['tires'])
      : DEFAULT_LOADOUT.tires,
    aero: validAero.has(String(obj.aero))
      ? (obj.aero as VehicleLoadout['aero'])
      : DEFAULT_LOADOUT.aero,
    suspension: validSusp.has(String(obj.suspension))
      ? (obj.suspension as VehicleLoadout['suspension'])
      : DEFAULT_LOADOUT.suspension,
    boost: validBoost.has(String(obj.boost))
      ? (obj.boost as VehicleLoadout['boost'])
      : DEFAULT_LOADOUT.boost,
    primaryColor: hexColor(obj.primaryColor, DEFAULT_LOADOUT.primaryColor),
    accentColor: hexColor(obj.accentColor, DEFAULT_LOADOUT.accentColor),
    finish: validFinish.has(String(obj.finish))
      ? (obj.finish as VehicleLoadout['finish'])
      : DEFAULT_LOADOUT.finish,
    raceNumber:
      typeof obj.raceNumber === 'number' && Number.isFinite(obj.raceNumber)
        ? Math.max(1, Math.min(99, Math.round(obj.raceNumber)))
        : DEFAULT_LOADOUT.raceNumber,
  };
}

function sanitizeCareerStats(raw: unknown): DriverCareerStats {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<DriverCareerStats>;
  const bestLapsByTrack: Record<string, number> = {};
  if (obj.bestLapsByTrack && typeof obj.bestLapsByTrack === 'object') {
    for (const [trackId, ms] of Object.entries(obj.bestLapsByTrack)) {
      if (
        TRACKS.some((t) => t.id === trackId) &&
        typeof ms === 'number' &&
        Number.isFinite(ms) &&
        ms >= 5000 &&
        ms <= 600_000
      ) {
        bestLapsByTrack[trackId] = Math.round(ms);
      }
    }
  }
  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100_000, Math.round(v))) : 0;
  return {
    races: nonNegInt(obj.races),
    wins: nonNegInt(obj.wins),
    podiums: nonNegInt(obj.podiums),
    totalLaps: nonNegInt(obj.totalLaps),
    bestLapsByTrack,
  };
}

function sanitizeCloudSaveInput(
  raw: Record<string, unknown>,
  existing: CloudSaveData | null,
): CloudSaveData {
  const trackCandidate = typeof raw.preferredTrackId === 'string' ? raw.preferredTrackId : '';
  const preferredTrackId = TRACKS.some((t) => t.id === trackCandidate)
    ? trackCandidate
    : existing?.preferredTrackId ?? TRACKS[0].id;
  const weatherSetting = VALID_WEATHER.has(raw.weatherSetting as WeatherSetting)
    ? (raw.weatherSetting as WeatherSetting)
    : existing?.weatherSetting ?? 'sunny';
  const sessionFormat = VALID_FORMATS.has(raw.sessionFormat as SessionFormat)
    ? (raw.sessionFormat as SessionFormat)
    : existing?.sessionFormat ?? 'qualifying_race';
  const raceDuration = VALID_DURATIONS.has(raw.raceDuration as RaceDurationId)
    ? (raw.raceDuration as RaceDurationId)
    : existing?.raceDuration ?? 'sprint';
  const autoFuel =
    typeof raw.autoFuel === 'boolean' ? raw.autoFuel : existing?.autoFuel ?? true;
  const manualFuelLevel =
    raw.manualFuelLevel === null
      ? null
      : typeof raw.manualFuelLevel === 'number' && Number.isFinite(raw.manualFuelLevel)
        ? Math.max(6, Math.min(120, Math.round(raw.manualFuelLevel * 2) / 2))
        : existing?.manualFuelLevel ?? null;

  const incomingCareer = raw.career ? sanitizeCareerStats(raw.career) : null;
  const prevCareer = existing?.career ?? {
    races: 0,
    wins: 0,
    podiums: 0,
    totalLaps: 0,
    bestLapsByTrack: {},
  };

  // Merge career monotonically so two devices never wipe personal bests or wins
  const mergedBestLaps: Record<string, number> = { ...prevCareer.bestLapsByTrack };
  if (incomingCareer) {
    for (const [tid, ms] of Object.entries(incomingCareer.bestLapsByTrack)) {
      if (mergedBestLaps[tid] === undefined || ms < mergedBestLaps[tid]) {
        mergedBestLaps[tid] = ms;
      }
    }
  }
  const career: DriverCareerStats = incomingCareer
    ? {
        races: Math.max(prevCareer.races, incomingCareer.races),
        wins: Math.max(prevCareer.wins, incomingCareer.wins),
        podiums: Math.max(prevCareer.podiums, incomingCareer.podiums),
        totalLaps: Math.max(prevCareer.totalLaps, incomingCareer.totalLaps),
        bestLapsByTrack: mergedBestLaps,
      }
    : prevCareer;

  return {
    loadout: raw.loadout ? sanitizeLoadout(raw.loadout) : existing?.loadout ?? { ...DEFAULT_LOADOUT },
    preferredTrackId,
    weatherSetting,
    sessionFormat,
    raceDuration,
    autoFuel,
    manualFuelLevel,
    career,
    updatedAt: new Date().toISOString(),
  };
}

function resolveRedirectUri(url: URL, env: Env): string {
  const override = (env.EOS_REDIRECT_URI ?? '').trim();
  if (override) return override;
  const appUrl = (env.APP_URL ?? '').trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl)) {
    return `${appUrl}/api/auth/epic/callback`;
  }
  return `${url.origin}/api/auth/epic/callback`;
}

function buildEosSummary(url: URL, env: Env): EosConfigSummary {
  const configured = Boolean((env.EOS_CLIENT_ID ?? '').trim() && (env.EOS_CLIENT_SECRET ?? '').trim());
  return {
    configured,
    deploymentIdConfigured: Boolean((env.EOS_DEPLOYMENT_ID ?? '').trim()),
    sandboxModeAvailable: !configured,
    redirectUri: resolveRedirectUri(url, env),
    scopes: normalizeEosScopes(env.EOS_SCOPES),
  };
}

function jsonResponse(data: unknown, status = 200, cookies: string[] = []): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  for (const c of cookies) {
    headers.append('Set-Cookie', c);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function redirectResponse(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location });
  for (const c of cookies) {
    headers.append('Set-Cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

interface SessionEnvelope {
  user: AuthUser;
  exp: number;
}

interface OAuthStateEnvelope {
  provider?: 'epic' | SocialOAuthProvider;
  state: string;
  mode: 'login' | 'register' | 'link';
  linkUserId?: string | null;
  redirectUri: string;
  exp: number;
}

interface LocalVaultAccount {
  id: string;
  email: string;
  displayName: string;
  driverCode: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
}

interface D1UserRow {
  id: string;
  email: string | null;
  display_name: string;
  driver_code: string;
  password_hash: string | null;
  password_salt: string | null;
  auth_provider: AuthProvider;
  epic_account_id: string | null;
  epic_display_name: string | null;
  epic_deployment_id: string | null;
  epic_linked_at: string | null;
  epic_sandbox_mode: number;
  loadout_json: string | null;
  preferred_track_id: string | null;
  created_at: string;
  last_login_at: string;
}

interface D1CloudSaveRow {
  user_id: string;
  loadout_json: string;
  preferred_track_id: string;
  weather_setting: string;
  session_format: string;
  race_duration: string;
  auto_fuel: number;
  manual_fuel_level: number | null;
  career_races: number;
  career_wins: number;
  career_podiums: number;
  total_laps_completed: number;
  best_laps_json: string;
  updated_at: string;
}

interface D1LeaderboardRow {
  id: string;
  user_id: string | null;
  player_name: string;
  code: string;
  track_id: string;
  best_lap_ms: number;
  total_time_ms: number;
  chassis: LeaderboardEntry['chassis'];
  engine: LeaderboardEntry['engine'];
  tires: LeaderboardEntry['tires'];
  auth_provider: AuthProvider | null;
  created_at: string;
}

interface D1OAuthAccountRow {
  provider: SocialOAuthProvider;
  provider_user_id: string;
  user_id: string;
  email: string | null;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
  sandbox_mode: number;
  linked_at: string;
}

function rowToAuthUser(
  row: D1UserRow,
  linkedAccounts?: Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>>,
): AuthUser {
  let loadout: VehicleLoadout | null = null;
  if (row.loadout_json) {
    try {
      loadout = sanitizeLoadout(JSON.parse(row.loadout_json));
    } catch {
      loadout = null;
    }
  }
  const hasLinked = linkedAccounts && Object.keys(linkedAccounts).length > 0;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    driverCode: row.driver_code,
    authProvider: isValidAuthProvider(row.auth_provider) ? row.auth_provider : 'local',
    hasPassword: Boolean(row.password_hash && row.password_salt),
    epicAccount: row.epic_account_id
      ? {
          accountId: row.epic_account_id,
          displayName: row.epic_display_name || row.display_name,
          deploymentId: row.epic_deployment_id,
          linkedAt: row.epic_linked_at || row.created_at,
          sandboxMode: Boolean(row.epic_sandbox_mode),
        }
      : null,
    ...(hasLinked ? { linkedAccounts } : {}),
    loadout,
    preferredTrackId: row.preferred_track_id,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

async function loadD1LinkedAccounts(
  db: D1DatabaseLike,
  userId: string,
): Promise<Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>>> {
  const out: Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>> = {};
  try {
    const { results } = await db
      .prepare('SELECT * FROM oauth_accounts WHERE user_id = ?')
      .bind(userId)
      .all<D1OAuthAccountRow>();
    for (const r of results) {
      if (isSocialOAuthProvider(r.provider)) {
        out[r.provider] = {
          provider: r.provider,
          providerUserId: r.provider_user_id,
          displayName: r.display_name,
          username: r.username,
          email: r.email,
          avatarUrl: r.avatar_url,
          linkedAt: r.linked_at,
          sandboxMode: Boolean(r.sandbox_mode),
        };
      }
    }
  } catch {
    // Gracefully handle pre-0002 D1 tables
  }
  return out;
}

async function hydrateD1User(db: D1DatabaseLike, row: D1UserRow): Promise<AuthUser> {
  const linked = await loadD1LinkedAccounts(db, row.id);
  return rowToAuthUser(row, linked);
}

async function upsertD1OAuthAccount(
  db: D1DatabaseLike,
  userId: string,
  account: LinkedOAuthAccount,
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO oauth_accounts (
          provider, provider_user_id, user_id, email, display_name,
          username, avatar_url, sandbox_mode, linked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(provider, provider_user_id) DO UPDATE SET
          user_id = excluded.user_id,
          email = COALESCE(excluded.email, oauth_accounts.email),
          display_name = excluded.display_name,
          username = COALESCE(excluded.username, oauth_accounts.username),
          avatar_url = COALESCE(excluded.avatar_url, oauth_accounts.avatar_url),
          sandbox_mode = excluded.sandbox_mode`,
      )
      .bind(
        account.provider,
        account.providerUserId,
        userId,
        account.email ?? null,
        account.displayName,
        account.username ?? null,
        account.avatarUrl ?? null,
        account.sandboxMode ? 1 : 0,
        account.linkedAt,
      )
      .run();
  } catch {
    // Gracefully ignore if table doesn't exist yet
  }
}

async function findD1OAuthRow(
  db: D1DatabaseLike,
  provider: SocialOAuthProvider,
  providerUserId: string,
): Promise<D1OAuthAccountRow | null> {
  try {
    return await db
      .prepare('SELECT * FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?')
      .bind(provider, providerUserId)
      .first<D1OAuthAccountRow>();
  } catch {
    return null;
  }
}

async function deleteD1OAuthAccount(
  db: D1DatabaseLike,
  userId: string,
  provider: SocialOAuthProvider,
): Promise<void> {
  try {
    await db
      .prepare('DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?')
      .bind(userId, provider)
      .run();
  } catch {
    // Ignore if pre-0002 schema
  }
}

function compactUserForCookie(user: AuthUser): AuthUser {
  const compactLinked: Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>> = {};
  if (user.linkedAccounts) {
    for (const [k, v] of Object.entries(user.linkedAccounts)) {
      if (v && isSocialOAuthProvider(k)) {
        compactLinked[k] = {
          provider: v.provider,
          providerUserId: v.providerUserId,
          displayName: v.displayName,
          username: v.username ?? null,
          email: v.email ?? null,
          linkedAt: v.linkedAt,
          sandboxMode: v.sandboxMode,
        };
      }
    }
  }
  return {
    ...user,
    ...(Object.keys(compactLinked).length > 0 ? { linkedAccounts: compactLinked } : {}),
  };
}

function rowToCloudSave(row: D1CloudSaveRow): CloudSaveData {
  let loadout = { ...DEFAULT_LOADOUT };
  try {
    loadout = sanitizeLoadout(JSON.parse(row.loadout_json));
  } catch {
    // Use default
  }
  let bestLapsByTrack: Record<string, number> = {};
  try {
    bestLapsByTrack = sanitizeCareerStats({
      bestLapsByTrack: JSON.parse(row.best_laps_json || '{}'),
    }).bestLapsByTrack;
  } catch {
    bestLapsByTrack = {};
  }
  return {
    loadout,
    preferredTrackId: TRACKS.some((t) => t.id === row.preferred_track_id)
      ? row.preferred_track_id
      : TRACKS[0].id,
    weatherSetting: VALID_WEATHER.has(row.weather_setting as WeatherSetting)
      ? (row.weather_setting as WeatherSetting)
      : 'sunny',
    sessionFormat: VALID_FORMATS.has(row.session_format as SessionFormat)
      ? (row.session_format as SessionFormat)
      : 'qualifying_race',
    raceDuration: VALID_DURATIONS.has(row.race_duration as RaceDurationId)
      ? (row.race_duration as RaceDurationId)
      : 'sprint',
    autoFuel: Boolean(row.auto_fuel),
    manualFuelLevel: row.manual_fuel_level,
    career: {
      races: row.career_races ?? 0,
      wins: row.career_wins ?? 0,
      podiums: row.career_podiums ?? 0,
      totalLaps: row.total_laps_completed ?? 0,
      bestLapsByTrack,
    },
    updatedAt: row.updated_at,
    storage: 'cloudflare-d1',
  };
}

async function upsertD1User(
  db: D1DatabaseLike,
  user: AuthUser,
  passwordHash: string | null,
  passwordSalt: string | null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO users (
        id, email, display_name, driver_code, password_hash, password_salt,
        auth_provider, epic_account_id, epic_display_name, epic_deployment_id,
        epic_linked_at, epic_sandbox_mode, loadout_json, preferred_track_id,
        created_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        email = COALESCE(excluded.email, users.email),
        display_name = excluded.display_name,
        driver_code = excluded.driver_code,
        password_hash = COALESCE(excluded.password_hash, users.password_hash),
        password_salt = COALESCE(excluded.password_salt, users.password_salt),
        auth_provider = excluded.auth_provider,
        epic_account_id = excluded.epic_account_id,
        epic_display_name = excluded.epic_display_name,
        epic_deployment_id = excluded.epic_deployment_id,
        epic_linked_at = excluded.epic_linked_at,
        epic_sandbox_mode = excluded.epic_sandbox_mode,
        loadout_json = COALESCE(excluded.loadout_json, users.loadout_json),
        preferred_track_id = COALESCE(excluded.preferred_track_id, users.preferred_track_id),
        last_login_at = excluded.last_login_at`,
    )
    .bind(
      user.id,
      user.email,
      user.displayName,
      user.driverCode,
      passwordHash,
      passwordSalt,
      user.authProvider,
      user.epicAccount?.accountId ?? null,
      user.epicAccount?.displayName ?? null,
      user.epicAccount?.deploymentId ?? null,
      user.epicAccount?.linkedAt ?? null,
      user.epicAccount?.sandboxMode ? 1 : 0,
      user.loadout ? JSON.stringify(user.loadout) : null,
      user.preferredTrackId,
      user.createdAt,
      user.lastLoginAt,
    )
    .run();
}

async function loadD1CloudSave(db: D1DatabaseLike, userId: string): Promise<CloudSaveData | null> {
  const row = await db
    .prepare('SELECT * FROM cloud_saves WHERE user_id = ?')
    .bind(userId)
    .first<D1CloudSaveRow>();
  return row ? rowToCloudSave(row) : null;
}

async function saveD1CloudSave(
  db: D1DatabaseLike,
  user: AuthUser,
  save: CloudSaveData,
): Promise<CloudSaveData> {
  // Ensure parent user row exists so FK constraint always succeeds even for legacy cookie sessions
  await upsertD1User(db, user, null, null);

  await db
    .prepare(
      `INSERT INTO cloud_saves (
        user_id, loadout_json, preferred_track_id, weather_setting, session_format,
        race_duration, auto_fuel, manual_fuel_level, career_races, career_wins,
        career_podiums, total_laps_completed, best_laps_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        loadout_json = excluded.loadout_json,
        preferred_track_id = excluded.preferred_track_id,
        weather_setting = excluded.weather_setting,
        session_format = excluded.session_format,
        race_duration = excluded.race_duration,
        auto_fuel = excluded.auto_fuel,
        manual_fuel_level = excluded.manual_fuel_level,
        career_races = excluded.career_races,
        career_wins = excluded.career_wins,
        career_podiums = excluded.career_podiums,
        total_laps_completed = excluded.total_laps_completed,
        best_laps_json = excluded.best_laps_json,
        updated_at = excluded.updated_at`,
    )
    .bind(
      user.id,
      JSON.stringify(save.loadout),
      save.preferredTrackId,
      save.weatherSetting,
      save.sessionFormat,
      save.raceDuration,
      save.autoFuel ? 1 : 0,
      save.manualFuelLevel,
      save.career.races,
      save.career.wins,
      save.career.podiums,
      save.career.totalLaps,
      JSON.stringify(save.career.bestLapsByTrack),
      save.updatedAt,
    )
    .run();

  return { ...save, storage: 'cloudflare-d1' };
}

function buildSeedLeaderboard(): LeaderboardEntry[] {
  const seedDrivers = [
    { name: 'M. Lindqvist', code: 'LIN', chassis: 'formula' as const, engine: 'v10_ers' as const, tires: 'soft' as const, pace: 0.96 },
    { name: 'L. Bellini', code: 'BEL', chassis: 'hypercar' as const, engine: 'v6_tt' as const, tires: 'soft' as const, pace: 0.985 },
    { name: 'K. Takahashi', code: 'TAK', chassis: 'gt3' as const, engine: 'v10_ers' as const, tires: 'medium' as const, pace: 1.01 },
    { name: 'C. Moreau', code: 'MOR', chassis: 'hypercar' as const, engine: 'ev_dual' as const, tires: 'soft' as const, pace: 1.035 },
    { name: 'A. Solberg', code: 'SOL', chassis: 'rally' as const, engine: 'v6_tt' as const, tires: 'rally' as const, pace: 1.06 },
  ];
  const entries: LeaderboardEntry[] = [];
  TRACKS.forEach((track, tIdx) => {
    seedDrivers.forEach((driver, dIdx) => {
      const jitter = ((tIdx * 7 + dIdx * 13) % 9) * 110;
      const bestLapMs = Math.round(track.parLapMs * driver.pace + jitter);
      entries.push({
        id: `seed-${track.id}-${dIdx}`,
        playerName: driver.name,
        code: driver.code,
        trackId: track.id,
        bestLapMs,
        totalTimeMs: bestLapMs * track.laps + 1850 + dIdx * 420,
        chassis: driver.chassis,
        engine: driver.engine,
        tires: driver.tires,
        createdAt: new Date(Date.now() - (dIdx + 1) * 3600_000 * 6).toISOString(),
      });
    });
  });
  return entries;
}

export async function handleApiRequest(
  request: Request,
  env: Env,
  fetchFn: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const isHttps = url.protocol === 'https:';
  const secret = getSigningSecret(env);
  const cookies = parseCookies(request.headers.get('Cookie'));
  const db = env.DB;

  const envRecord = env as unknown as EnvRecord;

  const readSessionUser = async (): Promise<AuthUser | null> => {
    const envl = await verifyPayload<SessionEnvelope>(cookies[SESSION_COOKIE], secret);
    if (!envl || envl.exp <= Date.now()) return null;
    if (db) {
      const row = await db
        .prepare('SELECT * FROM users WHERE id = ?')
        .bind(envl.user.id)
        .first<D1UserRow>();
      if (row) return hydrateD1User(db, row);
    }
    return envl.user;
  };

  const makeSessionCookie = async (user: AuthUser): Promise<string> => {
    const token = await signPayload(
      {
        user: compactUserForCookie(user),
        exp: Date.now() + SESSION_TTL_SEC * 1000,
      } satisfies SessionEnvelope,
      secret,
    );
    return buildCookieHeader(SESSION_COOKIE, token, SESSION_TTL_SEC, isHttps);
  };

  // ─── Store helpers ────────────────────────────────────────────────────────────

  interface D1StoreItemRow {
    id: string;
    name: string;
    description: string;
    category: string;
    rarity: string;
    price_coins: number;
    price_usd_cents: number;
    is_premium: number;
    sort_order: number;
    metadata_json: string;
  }

  interface D1InventoryRow {
    id: string;
    user_id: string;
    item_id: string;
    source: string;
    acquired_at: string;
  }

  interface D1PassTierRow {
    season_id: string;
    tier: number;
    xp_required: number;
    free_reward_json: string;
    premium_reward_json: string;
  }

  interface D1PassProgressRow {
    user_id: string;
    season_id: string;
    current_xp: number;
    tier_reached: number;
    is_premium: number;
    premium_purchased_at: string | null;
    claimed_free_tiers: string;
    claimed_premium_tiers: string;
    updated_at: string;
  }

  interface D1UserCoinsRow {
    coins: number;
    xp: number;
  }

  function mapStoreItem(r: D1StoreItemRow) {
    let metadata: Record<string, unknown> = {};
    try { metadata = JSON.parse(r.metadata_json); } catch { /* ignore */ }
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      category: r.category,
      rarity: r.rarity,
      priceCoins: r.price_coins,
      priceUsdCents: r.price_usd_cents,
      isPremium: Boolean(r.is_premium),
      sortOrder: r.sort_order,
      metadata,
    };
  }

  function mapPassTier(r: D1PassTierRow) {
    let free: unknown = {};
    let premium: unknown = {};
    try { free = JSON.parse(r.free_reward_json); } catch { /* ignore */ }
    try { premium = JSON.parse(r.premium_reward_json); } catch { /* ignore */ }
    return { tier: r.tier, xpRequired: r.xp_required, freeReward: free, premiumReward: premium };
  }

  function parseJsonArray(str: string): number[] {
    try { return JSON.parse(str) as number[]; } catch { return []; }
  }

  function mapPassProgress(r: D1PassProgressRow) {
    return {
      seasonId: r.season_id,
      currentXp: r.current_xp,
      tierReached: r.tier_reached,
      isPremium: Boolean(r.is_premium),
      claimedFreeTiers: parseJsonArray(r.claimed_free_tiers),
      claimedPremiumTiers: parseJsonArray(r.claimed_premium_tiers),
    };
  }

  async function getUserCoins(userId: string): Promise<{ coins: number; xp: number }> {
    if (!db) return { coins: 0, xp: 0 };
    const row = await db.prepare('SELECT coins, xp FROM users WHERE id = ?').bind(userId).first<D1UserCoinsRow>();
    return { coins: row?.coins ?? 0, xp: row?.xp ?? 0 };
  }

  async function addCoins(userId: string, delta: number, reason: string, meta: Record<string, unknown> = {}): Promise<number> {
    if (!db) return 0;
    const { coins } = await getUserCoins(userId);
    const newBalance = Math.max(0, coins + delta);
    await db.prepare('UPDATE users SET coins = ? WHERE id = ?').bind(newBalance, userId).run();
    await db.prepare('INSERT INTO coin_transactions (user_id, delta, balance, reason, meta_json) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, delta, newBalance, reason, JSON.stringify(meta)).run();
    return newBalance;
  }

  async function getOrCreatePassProgress(userId: string, seasonId = 'season_1'): Promise<D1PassProgressRow> {
    if (db) {
      const existing = await db.prepare('SELECT * FROM player_pass_progress WHERE user_id = ? AND season_id = ?')
        .bind(userId, seasonId).first<D1PassProgressRow>();
      if (existing) return existing;
      await db.prepare(`INSERT OR IGNORE INTO player_pass_progress (user_id, season_id) VALUES (?, ?)`)
        .bind(userId, seasonId).run();
      return { user_id: userId, season_id: seasonId, current_xp: 0, tier_reached: 0, is_premium: 0,
        premium_purchased_at: null, claimed_free_tiers: '[]', claimed_premium_tiers: '[]',
        updated_at: new Date().toISOString() };
    }
    return { user_id: userId, season_id: seasonId, current_xp: 0, tier_reached: 0, is_premium: 0,
      premium_purchased_at: null, claimed_free_tiers: '[]', claimed_premium_tiers: '[]',
      updated_at: new Date().toISOString() };
  }

  async function getPassTiers(seasonId = 'season_1'): Promise<D1PassTierRow[]> {
    if (!db) return [];
    const { results } = await db.prepare('SELECT * FROM racing_pass_tiers WHERE season_id = ? ORDER BY tier ASC')
      .bind(seasonId).all<D1PassTierRow>();
    return results;
  }

  async function computeNewTier(currentXp: number, tiers: D1PassTierRow[]): Promise<number> {
    let tier = 0;
    for (const t of tiers) {
      if (currentXp >= t.xp_required) tier = t.tier;
    }
    return tier;
  }

  // ─── /api/store (GET) ─────────────────────────────────────────────────────────
  if (pathname === '/api/store' && method === 'GET') {
    const user = await readSessionUser();
    if (!db) return jsonResponse({ items: [], inventory: [], coins: 0 });
    const { results: itemRows } = await db.prepare('SELECT * FROM store_items WHERE is_active = 1 ORDER BY sort_order ASC').all<D1StoreItemRow>();
    const items = itemRows.map(mapStoreItem);
    const { coins } = await getUserCoins(user?.id ?? '');
    let inventory: Array<{ itemId: string; source: string; acquiredAt: string }> = [];
    if (user) {
      const { results: invRows } = await db.prepare('SELECT * FROM player_inventory WHERE user_id = ?').bind(user.id).all<D1InventoryRow>();
      inventory = invRows.map((r) => ({ itemId: r.item_id, source: r.source, acquiredAt: r.acquired_at }));
    }
    return jsonResponse({ items, inventory, coins });
  }

  // ─── /api/store/items (GET) ───────────────────────────────────────────────────
  if (pathname === '/api/store/items' && method === 'GET') {
    if (!db) return jsonResponse({ items: [] });
    const { results } = await db.prepare('SELECT * FROM store_items WHERE is_active = 1 ORDER BY sort_order ASC').all<D1StoreItemRow>();
    return jsonResponse({ items: results.map(mapStoreItem) });
  }

  // ─── /api/store/purchase (POST) ──────────────────────────────────────────────
  if (pathname === '/api/store/purchase' && method === 'POST') {
    const user = await readSessionUser();
    if (!user) return jsonResponse({ error: 'Sign in to purchase items.' }, 401);
    if (!db) return jsonResponse({ error: 'Store requires Cloudflare D1.' }, 503);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const itemId = String(body.itemId ?? '');
    const currency = String(body.currency ?? 'coins') as 'coins' | 'usd';

    const item = await db.prepare('SELECT * FROM store_items WHERE id = ? AND is_active = 1').bind(itemId).first<D1StoreItemRow>();
    if (!item) return jsonResponse({ error: 'Item not found.' }, 404);

    // Check if already owned
    const owned = await db.prepare('SELECT id FROM player_inventory WHERE user_id = ? AND item_id = ?').bind(user.id, itemId).first();
    if (owned) return jsonResponse({ error: 'You already own this item.' }, 400);

    if (currency === 'coins') {
      if (item.price_coins <= 0) return jsonResponse({ error: 'This item is not available for Phoenix Coins.' }, 400);
      const { coins } = await getUserCoins(user.id);
      if (coins < item.price_coins) return jsonResponse({ error: `Insufficient Phoenix Coins. You need ${item.price_coins} but have ${coins}.` }, 400);
      const newCoins = await addCoins(user.id, -item.price_coins, 'store_purchase', { itemId });
      await db.prepare('INSERT OR IGNORE INTO player_inventory (user_id, item_id, source) VALUES (?, ?, ?)')
        .bind(user.id, itemId, 'purchase_coins').run();
      const { results: invRows } = await db.prepare('SELECT * FROM player_inventory WHERE user_id = ?').bind(user.id).all<D1InventoryRow>();
      return jsonResponse({ inventory: invRows.map((r) => ({ itemId: r.item_id, source: r.source, acquiredAt: r.acquired_at })), coins: newCoins });
    }

    // USD purchase — create Stripe Checkout Session
    if (item.price_usd_cents <= 0) return jsonResponse({ error: 'This item is not available for purchase with real money.' }, 400);
    const stripeKey = (env.STRIPE_SECRET_KEY ?? '').trim();
    if (!stripeKey) {
      return jsonResponse({ error: 'Stripe checkout is not configured on this server.' }, 503);
    }
    const origin = (env.APP_URL ?? '').trim().replace(/\/+$/, '') || url.origin;
    const params = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(item.price_usd_cents),
      'line_items[0][price_data][product_data][name]': `Phoenix Racing: ${item.name}`,
      'line_items[0][quantity]': '1',
      success_url: `${origin}/api/stripe/callback?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?stripe_status=cancelled`,
      'metadata[userId]': user.id,
      'metadata[kind]': 'store_item',
      'metadata[itemId]': item.id,
    });
    const stripeRes = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const stripeData = (await stripeRes.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!stripeRes.ok || !stripeData.url) {
      return jsonResponse({ error: stripeData.error?.message ?? 'Failed to create Stripe Checkout session.' }, 502);
    }
    return jsonResponse({ checkoutUrl: stripeData.url });
  }

  // ─── /api/pass (GET) ─────────────────────────────────────────────────────────
  if (pathname === '/api/pass' && method === 'GET') {
    const user = await readSessionUser();
    if (!user) return jsonResponse({ error: 'Sign in to view Racing Pass.' }, 401);
    if (!db) return jsonResponse({ tiers: [], progress: { seasonId: 'season_1', currentXp: 0, tierReached: 0, isPremium: false, claimedFreeTiers: [], claimedPremiumTiers: [] }, coins: 0 });
    const tierRows = await getPassTiers();
    const progressRow = await getOrCreatePassProgress(user.id);
    const { coins } = await getUserCoins(user.id);
    return jsonResponse({ tiers: tierRows.map(mapPassTier), progress: mapPassProgress(progressRow), coins });
  }

  // ─── /api/pass/activate (POST) ───────────────────────────────────────────────
  if (pathname === '/api/pass/activate' && method === 'POST') {
    const user = await readSessionUser();
    if (!user) return jsonResponse({ error: 'Sign in to activate the Racing Pass.' }, 401);
    if (!db) return jsonResponse({ error: 'Racing Pass requires Cloudflare D1.' }, 503);
    const progressRow = await getOrCreatePassProgress(user.id);
    if (progressRow.is_premium) return jsonResponse({ error: 'You already have the Premium Racing Pass.' }, 400);
    const stripeKey = (env.STRIPE_SECRET_KEY ?? '').trim();
    if (!stripeKey) {
      return jsonResponse({ error: 'Stripe checkout is not configured on this server.' }, 503);
    }
    const origin = (env.APP_URL ?? '').trim().replace(/\/+$/, '') || url.origin;
    const params = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': '999',
      'line_items[0][price_data][product_data][name]': 'Phoenix Racing: Season 1 Premium Racing Pass',
      'line_items[0][quantity]': '1',
      success_url: `${origin}/api/stripe/callback?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?stripe_status=cancelled`,
      'metadata[userId]': user.id,
      'metadata[kind]': 'racing_pass',
      'metadata[seasonId]': 'season_1',
    });
    const stripeRes = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const stripeData = (await stripeRes.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!stripeRes.ok || !stripeData.url) {
      return jsonResponse({ error: stripeData.error?.message ?? 'Failed to create Stripe Checkout session.' }, 502);
    }
    return jsonResponse({ success: false, checkoutUrl: stripeData.url });
  }

  // ─── /api/stripe/callback (GET) ──────────────────────────────────────────────
  if (pathname === '/api/stripe/callback' && method === 'GET') {
    const sessionId = url.searchParams.get('session_id');
    const stripeKey = (env.STRIPE_SECRET_KEY ?? '').trim();
    if (!sessionId || !stripeKey || !db) {
      return redirectResponse('/?stripe_status=error');
    }
    const stripeRes = await fetchFn(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    const session = (await stripeRes.json().catch(() => ({}))) as {
      payment_status?: string;
      metadata?: { userId?: string; kind?: string; itemId?: string; seasonId?: string };
    };
    if (!stripeRes.ok || session.payment_status !== 'paid' || !session.metadata?.userId) {
      return redirectResponse('/?stripe_status=unpaid');
    }
    const { userId, kind, itemId, seasonId } = session.metadata;
    if (kind === 'store_item' && itemId) {
      await db.prepare('INSERT OR IGNORE INTO player_inventory (user_id, item_id, source) VALUES (?, ?, ?)')
        .bind(userId, itemId, 'purchase_usd').run();
      return redirectResponse(`/?stripe_status=purchased&item=${encodeURIComponent(itemId)}`);
    }
    if (kind === 'racing_pass') {
      const targetSeason = seasonId || 'season_1';
      await getOrCreatePassProgress(userId, targetSeason);
      await db.prepare('UPDATE player_pass_progress SET is_premium = 1, premium_purchased_at = ?, updated_at = ? WHERE user_id = ? AND season_id = ?')
        .bind(new Date().toISOString(), new Date().toISOString(), userId, targetSeason).run();
      return redirectResponse('/?stripe_status=pass_activated');
    }
    return redirectResponse('/?stripe_status=ok');
  }

  // ─── /api/pass/claim/:tier (POST) ────────────────────────────────────────────
  const passClaimMatch = pathname.match(/^\/api\/pass\/claim\/(\d+)$/);
  if (passClaimMatch && method === 'POST') {
    const user = await readSessionUser();
    if (!user) return jsonResponse({ error: 'Sign in to claim rewards.' }, 401);
    if (!db) return jsonResponse({ error: 'Racing Pass requires Cloudflare D1.' }, 503);

    const tier = parseInt(passClaimMatch[1], 10);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const track = String(body.track ?? 'free') as 'free' | 'premium';

    const progressRow = await getOrCreatePassProgress(user.id);
    if (tier > progressRow.tier_reached) return jsonResponse({ error: `You haven't reached tier ${tier} yet.` }, 400);
    if (track === 'premium' && !progressRow.is_premium) return jsonResponse({ error: 'Premium Racing Pass required.' }, 403);

    const claimedKey = track === 'free' ? 'claimed_free_tiers' : 'claimed_premium_tiers';
    const claimed = parseJsonArray(progressRow[claimedKey]);
    if (claimed.includes(tier)) return jsonResponse({ error: 'Already claimed.' }, 400);

    // Look up the tier definition
    const tierRow = await db.prepare('SELECT * FROM racing_pass_tiers WHERE season_id = ? AND tier = ?')
      .bind('season_1', tier).first<D1PassTierRow>();
    if (!tierRow) return jsonResponse({ error: 'Tier not found.' }, 404);

    let rewardJson: unknown;
    try { rewardJson = JSON.parse(track === 'free' ? tierRow.free_reward_json : tierRow.premium_reward_json); } catch { rewardJson = {}; }
    const reward = rewardJson as { type?: string; coins?: number; item_id?: string };

    let newCoins = (await getUserCoins(user.id)).coins;

    if (reward.type === 'coins' && reward.coins) {
      newCoins = await addCoins(user.id, reward.coins, 'pass_reward', { tier, track });
    } else if (reward.type === 'item' && reward.item_id) {
      await db.prepare('INSERT OR IGNORE INTO player_inventory (user_id, item_id, source) VALUES (?, ?, ?)')
        .bind(user.id, reward.item_id, 'pass_reward').run();
    }

    const updatedClaimed = JSON.stringify([...claimed, tier].sort((a, b) => a - b));
    if (track === 'free') {
      await db.prepare('UPDATE player_pass_progress SET claimed_free_tiers = ?, updated_at = ? WHERE user_id = ? AND season_id = ?')
        .bind(updatedClaimed, new Date().toISOString(), user.id, 'season_1').run();
    } else {
      await db.prepare('UPDATE player_pass_progress SET claimed_premium_tiers = ?, updated_at = ? WHERE user_id = ? AND season_id = ?')
        .bind(updatedClaimed, new Date().toISOString(), user.id, 'season_1').run();
    }

    const { results: invRows } = await db.prepare('SELECT * FROM player_inventory WHERE user_id = ?').bind(user.id).all<D1InventoryRow>();
    return jsonResponse({ inventory: invRows.map((r) => ({ itemId: r.item_id, source: r.source, acquiredAt: r.acquired_at })), coins: newCoins });
  }

  // ─── /api/pass/award-xp (POST) ───────────────────────────────────────────────
  if (pathname === '/api/pass/award-xp' && method === 'POST') {
    const user = await readSessionUser();
    if (!user) return jsonResponse({ error: 'Sign in to earn XP.' }, 401);
    if (!db) return jsonResponse({ xpEarned: 0, coinsEarned: 0, newXp: 0, newCoins: 0, newTier: 0, tiersGained: [] });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const position = typeof body.position === 'number' ? Math.max(1, Math.round(body.position)) : 10;
    const totalRacers = typeof body.totalRacers === 'number' ? Math.max(1, Math.round(body.totalRacers)) : 10;
    const totalLaps = typeof body.totalLaps === 'number' ? Math.max(0, Math.round(body.totalLaps)) : 1;

    // XP formula: base 200 + position bonus (1st=600, top-50%=200, rest=0) + 50 per lap
    const positionBonus = position === 1 ? 600 : position <= Math.ceil(totalRacers / 2) ? 200 : 0;
    const xpEarned = 200 + positionBonus + totalLaps * 50;

    // Coins formula: 50 base + position bonus
    const coinPositionBonus = position === 1 ? 300 : position <= 3 ? 150 : position <= Math.ceil(totalRacers / 2) ? 50 : 0;
    const coinsEarned = 50 + coinPositionBonus;

    const progressRow = await getOrCreatePassProgress(user.id);
    const tierRows = await getPassTiers();
    const prevTier = progressRow.tier_reached;
    const newXp = progressRow.current_xp + xpEarned;
    const newTier = await computeNewTier(newXp, tierRows);

    await db.prepare('UPDATE player_pass_progress SET current_xp = ?, tier_reached = ?, updated_at = ? WHERE user_id = ? AND season_id = ?')
      .bind(newXp, newTier, new Date().toISOString(), user.id, 'season_1').run();
    await db.prepare('UPDATE users SET xp = xp + ? WHERE id = ?').bind(xpEarned, user.id).run();
    const newCoins = await addCoins(user.id, coinsEarned, 'race_finish', { position, totalRacers });

    // Return newly unlocked tier definitions so the client can show a "New Tier!" banner
    const tiersGained = tierRows.filter((t) => t.tier > prevTier && t.tier <= newTier).map(mapPassTier);
    return jsonResponse({ xpEarned, coinsEarned, newXp, newCoins, newTier, tiersGained });
  }

  // Health & Rooms
  if (pathname === '/api/health' && method === 'GET') {
    return jsonResponse({
      ok: true,
      runtime: 'cloudflare-workers',
      d1Connected: Boolean(db),
      tracks: TRACKS.length,
    });
  }
  if (pathname === '/api/rooms' && method === 'GET') {
    return jsonResponse({ rooms: [] });
  }

  // Cloud Saves (Cloudflare D1 backed)
  if (pathname === '/api/cloud-save' && method === 'GET') {
    const user = await readSessionUser();
    if (!user) {
      return jsonResponse({ error: 'Please sign in to access cloud saves.' }, 401);
    }
    if (db) {
      const save = await loadD1CloudSave(db, user.id);
      return jsonResponse({ save, storage: 'cloudflare-d1' });
    }
    return jsonResponse({ save: null, storage: 'session-cookie' });
  }

  if (pathname === '/api/cloud-save' && method === 'PUT') {
    const user = await readSessionUser();
    if (!user) {
      return jsonResponse({ error: 'Please sign in to save progress to the cloud.' }, 401);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (db) {
      const existing = await loadD1CloudSave(db, user.id);
      const nextSave = sanitizeCloudSaveInput(body, existing);
      const saved = await saveD1CloudSave(db, user, nextSave);
      // Mirror loadout + preferredTrackId on user profile row too
      const updatedUser: AuthUser = {
        ...user,
        loadout: saved.loadout,
        preferredTrackId: saved.preferredTrackId,
      };
      await upsertD1User(db, updatedUser, null, null);
      return jsonResponse({ save: saved, storage: 'cloudflare-d1' }, 200, [
        await makeSessionCookie(updatedUser),
      ]);
    }
    const fallbackSave = sanitizeCloudSaveInput(body, null);
    return jsonResponse({
      save: { ...fallbackSave, storage: 'session-cookie' },
      storage: 'session-cookie',
    });
  }

  // Persistent Global Leaderboard (Cloudflare D1 + Championship Seeds)
  if (pathname === '/api/leaderboard' && method === 'GET') {
    const trackId = url.searchParams.get('trackId') || 'all';
    let persisted: LeaderboardEntry[] = [];
    if (db) {
      const query =
        trackId === 'all'
          ? db.prepare('SELECT * FROM leaderboard_entries ORDER BY best_lap_ms ASC LIMIT 100')
          : db
              .prepare(
                'SELECT * FROM leaderboard_entries WHERE track_id = ? ORDER BY best_lap_ms ASC LIMIT 100',
              )
              .bind(trackId);
      const { results } = await query.all<D1LeaderboardRow>();
      persisted = results.map((r) => ({
        id: r.id,
        playerName: r.player_name,
        code: r.code,
        trackId: r.track_id,
        bestLapMs: r.best_lap_ms,
        totalTimeMs: r.total_time_ms,
        chassis: r.chassis,
        engine: r.engine,
        tires: r.tires,
        createdAt: r.created_at,
        ...(r.user_id ? { userId: r.user_id } : {}),
        ...(r.auth_provider ? { authProvider: r.auth_provider } : {}),
      }));
    }
    const seeds = buildSeedLeaderboard();
    const filteredSeeds = trackId === 'all' ? seeds : seeds.filter((e) => e.trackId === trackId);
    const merged = sortLeaderboardEntries([...persisted, ...filteredSeeds]);
    return jsonResponse({ entries: merged.slice(0, 50), total: merged.length });
  }

  if (pathname === '/api/leaderboard' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await readSessionUser();
    const trackId = String(body.trackId ?? '');
    const bestLapMs = Number(body.bestLapMs);
    const totalTimeMs = Number(body.totalTimeMs);
    if (!TRACKS.some((t) => t.id === trackId) || !Number.isFinite(bestLapMs) || !Number.isFinite(totalTimeMs)) {
      return jsonResponse({ error: 'Invalid leaderboard submission payload' }, 400);
    }
    const playerName = user?.displayName || sanitizeDisplayName(String(body.playerName ?? 'Phoenix Driver'));
    const entry: LeaderboardEntry = {
      id: `lb-${randomHex(6)}`,
      playerName,
      code: user?.driverCode || sanitizeDriverCode(String(body.code ?? ''), playerName),
      trackId,
      bestLapMs: Math.round(bestLapMs),
      totalTimeMs: Math.round(totalTimeMs),
      chassis: (body.chassis as LeaderboardEntry['chassis']) || 'hypercar',
      engine: (body.engine as LeaderboardEntry['engine']) || 'v10_ers',
      tires: (body.tires as LeaderboardEntry['tires']) || 'soft',
      createdAt: new Date().toISOString(),
      ...(user
        ? {
            userId: user.id,
            authProvider:
              user.authProvider === 'local' && user.epicAccount ? 'epic' : user.authProvider,
          }
        : {}),
    };

    let existingPersisted: LeaderboardEntry[] = [];
    if (db) {
      await db
        .prepare(
          `INSERT INTO leaderboard_entries (
            id, user_id, player_name, code, track_id, best_lap_ms, total_time_ms,
            chassis, engine, tires, auth_provider, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          entry.id,
          entry.userId ?? null,
          entry.playerName,
          entry.code,
          entry.trackId,
          entry.bestLapMs,
          entry.totalTimeMs,
          entry.chassis,
          entry.engine,
          entry.tires,
          entry.authProvider ?? null,
          entry.createdAt,
        )
        .run();

      const { results } = await db
        .prepare('SELECT * FROM leaderboard_entries WHERE track_id = ?')
        .bind(trackId)
        .all<D1LeaderboardRow>();
      existingPersisted = results.map((r) => ({
        id: r.id,
        playerName: r.player_name,
        code: r.code,
        trackId: r.track_id,
        bestLapMs: r.best_lap_ms,
        totalTimeMs: r.total_time_ms,
        chassis: r.chassis,
        engine: r.engine,
        tires: r.tires,
        createdAt: r.created_at,
      }));
    } else {
      existingPersisted = [entry];
    }

    const trackEntries = sortLeaderboardEntries([
      ...buildSeedLeaderboard().filter((e) => e.trackId === trackId),
      ...existingPersisted,
    ]);
    const rank = trackEntries.findIndex((e) => e.id === entry.id) + 1;
    return jsonResponse({ entry, rank }, 201);
  }

  // Auth: Session & OAuth Provider Config
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = await readSessionUser();
    return jsonResponse({
      user,
      eos: buildEosSummary(url, env),
      providers: buildAllProviderSummaries(url.origin, envRecord),
      d1Connected: Boolean(db),
    });
  }
  if (pathname === '/api/auth/providers' && method === 'GET') {
    return jsonResponse({
      eos: buildEosSummary(url, env),
      providers: buildAllProviderSummaries(url.origin, envRecord),
    });
  }
  if (pathname === '/api/auth/epic/config' && method === 'GET') {
    return jsonResponse(buildEosSummary(url, env));
  }

  // Auth: Local Register (D1-backed when DB bound, with signed cookie fallback)
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const displayName = sanitizeDisplayName(String(body.displayName ?? ''));
    if (!isValidEmail(email)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }
    if (password.length < 8) {
      return jsonResponse({ error: 'Password must be at least 8 characters long.' }, 400);
    }
    if (displayName.length < 2) {
      return jsonResponse({ error: 'Driver name must be at least 2 characters.' }, 400);
    }

    const { hash, salt } = await hashPasswordPbkdf2(password);
    const now = new Date().toISOString();
    const cleanLoadout = body.loadout ? sanitizeLoadout(body.loadout) : null;
    const user: AuthUser = {
      id: `usr_${randomHex(8)}`,
      email,
      displayName,
      driverCode: sanitizeDriverCode(typeof body.driverCode === 'string' ? body.driverCode : undefined, displayName),
      authProvider: 'local',
      hasPassword: true,
      epicAccount: null,
      loadout: cleanLoadout,
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };

    if (db) {
      const existing = await db
        .prepare('SELECT id FROM users WHERE email = ?')
        .bind(email)
        .first<{ id: string }>();
      if (existing) {
        return jsonResponse({ error: 'An account with this email already exists. Try signing in instead.' }, 409);
      }
      await upsertD1User(db, user, hash, salt);
      if (cleanLoadout) {
        const initSave = sanitizeCloudSaveInput({ loadout: cleanLoadout }, null);
        await saveD1CloudSave(db, user, initSave);
      }
      return jsonResponse({ user }, 201, [await makeSessionCookie(user)]);
    }

    const existingVault =
      (await verifyPayload<LocalVaultAccount[]>(cookies[LOCAL_VAULT_COOKIE], secret)) ?? [];
    if (existingVault.some((a) => a.email === email)) {
      return jsonResponse({ error: 'An account with this email already exists. Try signing in instead.' }, 409);
    }
    const nextVault: LocalVaultAccount[] = [
      ...existingVault.slice(-4),
      {
        id: user.id,
        email,
        displayName: user.displayName,
        driverCode: user.driverCode,
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: now,
      },
    ];
    const vaultToken = await signPayload(nextVault, secret);
    const sessionCookie = await makeSessionCookie(user);
    const vaultCookie = buildCookieHeader(LOCAL_VAULT_COOKIE, vaultToken, SESSION_TTL_SEC * 4, isHttps);
    return jsonResponse({ user }, 201, [sessionCookie, vaultCookie]);
  }

  // Auth: Local Login
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!email || !password) {
      return jsonResponse({ error: 'Email and password are required.' }, 400);
    }

    if (db) {
      const row = await db
        .prepare('SELECT * FROM users WHERE email = ?')
        .bind(email)
        .first<D1UserRow>();
      if (!row) {
        return jsonResponse({ error: 'Invalid email or password.' }, 401);
      }
      if (!row.password_hash || !row.password_salt) {
        return jsonResponse(
          { error: 'This account uses OAuth sign-in without a local password. Sign in with your linked provider.' },
          401,
        );
      }
      if (!(await verifyPasswordPbkdf2(password, row.password_hash, row.password_salt))) {
        return jsonResponse({ error: 'Invalid email or password.' }, 401);
      }
      const now = new Date().toISOString();
      await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(now, row.id).run();
      const user = { ...(await hydrateD1User(db, row)), lastLoginAt: now };
      return jsonResponse({ user }, 200, [await makeSessionCookie(user)]);
    }

    const vault =
      (await verifyPayload<LocalVaultAccount[]>(cookies[LOCAL_VAULT_COOKIE], secret)) ?? [];
    const matched = vault.find((a) => a.email === email);
    if (!matched || !(await verifyPasswordPbkdf2(password, matched.passwordHash, matched.passwordSalt))) {
      return jsonResponse({ error: 'Invalid email or password.' }, 401);
    }

    const user: AuthUser = {
      id: matched.id,
      email: matched.email,
      displayName: matched.displayName,
      driverCode: matched.driverCode,
      authProvider: 'local',
      hasPassword: true,
      epicAccount: null,
      loadout: null,
      preferredTrackId: null,
      createdAt: matched.createdAt,
      lastLoginAt: new Date().toISOString(),
    };
    return jsonResponse({ user }, 200, [await makeSessionCookie(user)]);
  }

  // Auth: Logout
  if (pathname === '/api/auth/logout' && method === 'POST') {
    return jsonResponse({ ok: true }, 200, [
      buildCookieHeader(SESSION_COOKIE, '', 0, isHttps),
    ]);
  }

  // Auth: Profile Update
  if (pathname === '/api/auth/profile' && method === 'PATCH') {
    const current = await readSessionUser();
    if (!current) {
      return jsonResponse({ error: 'Please sign in to update your driver profile.' }, 401);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nextName =
      typeof body.displayName === 'string' && sanitizeDisplayName(body.displayName).length >= 2
        ? sanitizeDisplayName(body.displayName)
        : current.displayName;
    const nextCode =
      typeof body.driverCode === 'string'
        ? sanitizeDriverCode(body.driverCode, nextName)
        : current.driverCode;
    const updated: AuthUser = {
      ...current,
      displayName: nextName,
      driverCode: nextCode,
      loadout: body.loadout ? sanitizeLoadout(body.loadout) : current.loadout,
      preferredTrackId:
        typeof body.preferredTrackId === 'string' &&
        TRACKS.some((t) => t.id === body.preferredTrackId)
          ? body.preferredTrackId
          : current.preferredTrackId,
    };
    if (db) {
      await upsertD1User(db, updated, null, null);
    }
    return jsonResponse({ user: updated }, 200, [await makeSessionCookie(updated)]);
  }

  // Auth: Epic Online Services (EOS) OAuth 2.0 Start
  if (pathname === '/api/auth/epic/start' && method === 'GET') {
    const clientId = (env.EOS_CLIENT_ID ?? '').trim();
    const clientSecret = (env.EOS_CLIENT_SECRET ?? '').trim();
    const rawMode = url.searchParams.get('mode') ?? 'login';
    const mode: 'login' | 'register' | 'link' =
      rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
    const wantsJson = url.searchParams.get('format') === 'json';

    if (!clientId || !clientSecret) {
      if (wantsJson) {
        return jsonResponse({ configured: false, sandboxModeAvailable: true, error: 'EOS credentials not configured.' }, 503);
      }
      return redirectResponse(`/?auth_eos=sandbox&mode=${encodeURIComponent(mode)}`);
    }

    const redirectUri = resolveRedirectUri(url, env);
    const scopes = normalizeEosScopes(env.EOS_SCOPES);
    const state = randomHex(24);
    const stateCookieToken = await signPayload(
      { state, mode, redirectUri, exp: Date.now() + OAUTH_STATE_TTL_SEC * 1000 } satisfies OAuthStateEnvelope,
      secret,
    );
    const stateCookie = buildCookieHeader(OAUTH_STATE_COOKIE, stateCookieToken, OAUTH_STATE_TTL_SEC, isHttps);

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      scope: scopes.join(' '),
      redirect_uri: redirectUri,
      state,
    });
    const authorizeUrl = `${EPIC_AUTHORIZE_URL}?${params.toString()}`;

    if (wantsJson) {
      return jsonResponse({ configured: true, authorizeUrl, state, mode }, 200, [stateCookie]);
    }
    return redirectResponse(authorizeUrl, [stateCookie]);
  }

  // Auth: Epic Online Services (EOS) OAuth 2.0 Callback
  if (pathname === '/api/auth/epic/callback' && method === 'GET') {
    const clearStateCookie = buildCookieHeader(OAUTH_STATE_COOKIE, '', 0, isHttps);
    const errorParam = url.searchParams.get('error');
    if (errorParam) {
      const desc = url.searchParams.get('error_description') || `Epic sign-in cancelled (${errorParam}).`;
      return redirectResponse(`/?auth_error=${encodeURIComponent(desc)}`, [clearStateCookie]);
    }

    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const pending = await verifyPayload<OAuthStateEnvelope>(cookies[OAUTH_STATE_COOKIE], secret);

    if (!pending || pending.exp <= Date.now() || !state || pending.state !== state) {
      return redirectResponse(
        '/?auth_error=' + encodeURIComponent('Epic sign-in session expired or failed state verification. Please try again.'),
        [clearStateCookie],
      );
    }

    const clientId = (env.EOS_CLIENT_ID ?? '').trim();
    const clientSecret = (env.EOS_CLIENT_SECRET ?? '').trim();
    const deploymentId = (env.EOS_DEPLOYMENT_ID ?? '').trim();
    if (!code || !clientId || !clientSecret) {
      return redirectResponse(
        '/?auth_error=' + encodeURIComponent('Missing Epic authorization code or server EOS credentials.'),
        [clearStateCookie],
      );
    }

    const basicAuth = btoa(`${clientId}:${clientSecret}`);
    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: pending.redirectUri,
    });
    if (deploymentId) {
      tokenBody.set('deployment_id', deploymentId);
    }

    const tokenResp = await fetchFn(EPIC_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: tokenBody.toString(),
    });

    if (!tokenResp.ok) {
      return redirectResponse(
        '/?auth_error=' + encodeURIComponent(`Epic token exchange failed (HTTP ${tokenResp.status}). Check EOS client settings.`),
        [clearStateCookie],
      );
    }

    const tokenJson = (await tokenResp.json()) as {
      access_token?: string;
      account_id?: string;
      deployment_id?: string;
    };
    const accessToken = tokenJson.access_token ?? '';
    let accountId = tokenJson.account_id ?? '';
    let displayName = '';

    if (accessToken) {
      try {
        const infoResp = await fetchFn(EPIC_USERINFO_URL, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (infoResp.ok) {
          const info = (await infoResp.json()) as {
            sub?: string;
            preferred_username?: string;
            displayName?: string;
            name?: string;
          };
          if (!accountId && info.sub) accountId = info.sub;
          displayName = info.preferred_username || info.displayName || info.name || '';
        }
      } catch {
        // Fallback below
      }

      if (!displayName && accountId) {
        try {
          const acctResp = await fetchFn(
            `${EPIC_ACCOUNTS_URL}?accountId=${encodeURIComponent(accountId)}`,
            { headers: { Authorization: `Bearer ${accessToken}` } },
          );
          if (acctResp.ok) {
            const accounts = (await acctResp.json()) as Array<{
              accountId?: string;
              displayName?: string;
              dn?: string;
            }>;
            const match = Array.isArray(accounts)
              ? accounts.find((a) => a.accountId === accountId) ?? accounts[0]
              : undefined;
            displayName = match?.displayName || match?.dn || '';
          }
        } catch {
          // Keep fallback name
        }
      }
    }

    if (!accountId) {
      return redirectResponse(
        '/?auth_error=' + encodeURIComponent('Epic Online Services did not return an account identifier.'),
        [clearStateCookie],
      );
    }

    const resolvedName = sanitizeDisplayName(displayName || `Epic_${accountId.slice(0, 6).toUpperCase()}`);
    const now = new Date().toISOString();
    const existingSession = await readSessionUser();
    const existingD1Epic = db
      ? await db
          .prepare('SELECT * FROM users WHERE epic_account_id = ?')
          .bind(accountId)
          .first<D1UserRow>()
      : null;

    if (pending.mode === 'link' && existingSession && existingD1Epic && existingD1Epic.id !== existingSession.id) {
      return redirectResponse(
        '/?auth_error=' + encodeURIComponent('This Epic Games account is already linked to another Phoenix Racing driver.'),
        [clearStateCookie],
      );
    }

    const user: AuthUser =
      pending.mode === 'link' && existingSession
        ? {
            ...existingSession,
            epicAccount: {
              accountId,
              displayName: resolvedName,
              deploymentId: tokenJson.deployment_id || deploymentId || null,
              linkedAt: existingSession.epicAccount?.linkedAt ?? now,
              sandboxMode: false,
            },
            lastLoginAt: now,
          }
        : existingD1Epic
          ? {
              ...(await hydrateD1User(db!, existingD1Epic)),
              epicAccount: {
                accountId,
                displayName: resolvedName,
                deploymentId: tokenJson.deployment_id || deploymentId || null,
                linkedAt: existingD1Epic.epic_linked_at ?? now,
                sandboxMode: false,
              },
              lastLoginAt: now,
            }
          : {
              id: `eos_${accountId}`,
              email: null,
              displayName: resolvedName,
              driverCode: sanitizeDriverCode(undefined, resolvedName),
              authProvider: 'epic',
              hasPassword: false,
              epicAccount: {
                accountId,
                displayName: resolvedName,
                deploymentId: tokenJson.deployment_id || deploymentId || null,
                linkedAt: now,
                sandboxMode: false,
              },
              loadout: null,
              preferredTrackId: null,
              createdAt: now,
              lastLoginAt: now,
            };

    if (db) {
      await upsertD1User(db, user, null, null);
    }

    const statusFlag = pending.mode === 'link' ? 'epic_linked' : 'epic_connected';
    return redirectResponse(`/?auth_status=${statusFlag}`, [
      clearStateCookie,
      await makeSessionCookie(user),
    ]);
  }

  // Auth: EOS Unlink
  if (pathname === '/api/auth/epic/unlink' && method === 'POST') {
    const current = await readSessionUser();
    if (!current) {
      return jsonResponse({ error: 'Please sign in first.' }, 401);
    }
    if (countUserSignInMethods(current) <= 1) {
      return jsonResponse(
        { error: 'Cannot unlink Epic Online Services because it is your only sign-in method.' },
        400,
      );
    }
    const nextUserBase: AuthUser = { ...current, epicAccount: null };
    const updated: AuthUser = {
      ...nextUserBase,
      authProvider:
        current.authProvider === 'epic' ? pickRemainingAuthProvider(nextUserBase) : current.authProvider,
    };
    if (db) {
      await upsertD1User(db, updated, null, null);
    }
    return jsonResponse({ user: updated }, 200, [await makeSessionCookie(updated)]);
  }

  // Auth: EOS Sandbox (only allowed when live EOS credentials are NOT configured)
  if (pathname === '/api/auth/epic/sandbox' && method === 'POST') {
    if ((env.EOS_CLIENT_ID ?? '').trim() && (env.EOS_CLIENT_SECRET ?? '').trim()) {
      return jsonResponse(
        { error: 'EOS Sandbox mode is disabled because live Epic Online Services credentials are configured.' },
        403,
      );
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const displayName = sanitizeDisplayName(String(body.displayName ?? ''));
    if (displayName.length < 2) {
      return jsonResponse({ error: 'Enter an Epic Display Name (at least 2 characters).' }, 400);
    }
    const accountId = randomHex(16);
    const now = new Date().toISOString();
    const user: AuthUser = {
      id: `eos_${accountId}`,
      email: null,
      displayName,
      driverCode: sanitizeDriverCode(undefined, displayName),
      authProvider: 'epic',
      hasPassword: false,
      epicAccount: {
        accountId,
        displayName,
        deploymentId: (env.EOS_DEPLOYMENT_ID ?? '').trim() || 'sandbox-phoenix-eos',
        linkedAt: now,
        sandboxMode: true,
      },
      loadout: body.loadout ? sanitizeLoadout(body.loadout) : null,
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };
    if (db) {
      await upsertD1User(db, user, null, null);
    }
    return jsonResponse({ user }, 200, [await makeSessionCookie(user)]);
  }

  // Auth: Google, Discord, GitHub, and Twitch OAuth 2.0 (HMAC-signed stateless cookies + D1)
  const socialMatch = pathname.match(
    /^\/api\/auth\/(google|discord|github|twitch)\/(start|callback|sandbox|unlink)$/,
  );
  if (socialMatch) {
    const provider = socialMatch[1] as SocialOAuthProvider;
    const action = socialMatch[2] as 'start' | 'callback' | 'sandbox' | 'unlink';
    const spec = OAUTH_PROVIDER_SPECS[provider];
    const { clientId, clientSecret } = getProviderCredentials(provider, envRecord);
    const configured = Boolean(clientId && clientSecret);

    if (action === 'start' && method === 'GET') {
      const rawMode = url.searchParams.get('mode') ?? 'login';
      const mode: 'login' | 'register' | 'link' =
        rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
      const wantsJson = url.searchParams.get('format') === 'json';
      const existingSession = await readSessionUser();

      if (mode === 'link' && !existingSession) {
        if (wantsJson) {
          return jsonResponse({ error: `Sign in first before linking your ${spec.label} account.` }, 401);
        }
        return redirectResponse(
          '/?auth_error=' + encodeURIComponent(`Sign in first before linking ${spec.label}.`),
        );
      }

      if (!configured) {
        if (wantsJson) {
          return jsonResponse(
            {
              configured: false,
              sandboxModeAvailable: true,
              error: `${spec.label} OAuth credentials (${spec.clientIdKey} / ${spec.clientSecretKey}) are not configured.`,
            },
            503,
          );
        }
        return redirectResponse(`/?auth_oauth=${provider}&mode=${encodeURIComponent(mode)}`);
      }

      const redirectUri = resolveProviderRedirectUri(provider, url.origin, envRecord);
      const state = randomHex(24);
      const stateToken = await signPayload(
        {
          provider,
          state,
          mode,
          linkUserId: mode === 'link' ? (existingSession?.id ?? null) : null,
          redirectUri,
          exp: Date.now() + OAUTH_STATE_TTL_SEC * 1000,
        } satisfies OAuthStateEnvelope,
        secret,
      );
      const stateCookie = buildCookieHeader(
        SOCIAL_OAUTH_STATE_COOKIE,
        stateToken,
        OAUTH_STATE_TTL_SEC,
        isHttps,
      );
      const authorizeUrl = buildProviderAuthorizeUrl(provider, clientId, redirectUri, state);
      if (wantsJson) {
        return jsonResponse({ configured: true, provider, authorizeUrl, state, mode }, 200, [
          stateCookie,
        ]);
      }
      return redirectResponse(authorizeUrl, [stateCookie]);
    }

    if (action === 'callback' && method === 'GET') {
      const clearStateCookie = buildCookieHeader(SOCIAL_OAUTH_STATE_COOKIE, '', 0, isHttps);
      const errorParam = url.searchParams.get('error');
      if (errorParam) {
        const desc =
          url.searchParams.get('error_description') || `${spec.label} sign-in cancelled (${errorParam}).`;
        return redirectResponse(`/?auth_error=${encodeURIComponent(desc)}`, [clearStateCookie]);
      }

      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      const pending = await verifyPayload<OAuthStateEnvelope>(
        cookies[SOCIAL_OAUTH_STATE_COOKIE],
        secret,
      );

      if (
        !pending ||
        pending.provider !== provider ||
        pending.exp <= Date.now() ||
        !state ||
        pending.state !== state
      ) {
        return redirectResponse(
          '/?auth_error=' +
            encodeURIComponent(`${spec.label} sign-in session expired or failed HMAC state verification.`),
          [clearStateCookie],
        );
      }

      if (!code || !configured) {
        return redirectResponse(
          '/?auth_error=' +
            encodeURIComponent(`Missing ${spec.label} authorization code or server OAuth credentials.`),
          [clearStateCookie],
        );
      }

      try {
        const profile = await exchangeProviderCodeAndProfile({
          provider,
          code,
          clientId,
          clientSecret,
          redirectUri: pending.redirectUri,
          fetchFn,
        });
        const resolvedName =
          sanitizeDisplayName(profile.displayName) ||
          `${spec.label}_${profile.providerUserId.slice(0, 6)}`;
        const now = new Date().toISOString();
        const existingSession = await readSessionUser();
        const existingOAuthRow = db
          ? await findD1OAuthRow(db, provider, profile.providerUserId)
          : null;

        if (
          pending.mode === 'link' &&
          existingSession &&
          existingOAuthRow &&
          existingOAuthRow.user_id !== existingSession.id
        ) {
          return redirectResponse(
            '/?auth_error=' +
              encodeURIComponent(`This ${spec.label} account is already linked to another Phoenix Racing driver.`),
            [clearStateCookie],
          );
        }

        let user: AuthUser | null = null;
        let linkedEntry = toLinkedOAuthAccount(profile, resolvedName, now, false);

        if (pending.mode === 'link' && existingSession) {
          const prevLinkedAt = existingSession.linkedAccounts?.[provider]?.linkedAt ?? now;
          linkedEntry = toLinkedOAuthAccount(profile, resolvedName, prevLinkedAt, false);
          user = {
            ...existingSession,
            linkedAccounts: {
              ...(existingSession.linkedAccounts ?? {}),
              [provider]: linkedEntry,
            },
            lastLoginAt: now,
          };
        } else if (db && existingOAuthRow) {
          const userRow = await db
            .prepare('SELECT * FROM users WHERE id = ?')
            .bind(existingOAuthRow.user_id)
            .first<D1UserRow>();
          if (userRow) {
            const hydrated = await hydrateD1User(db, userRow);
            linkedEntry = toLinkedOAuthAccount(
              profile,
              resolvedName,
              existingOAuthRow.linked_at || now,
              false,
            );
            user = {
              ...hydrated,
              linkedAccounts: {
                ...(hydrated.linkedAccounts ?? {}),
                [provider]: linkedEntry,
              },
              lastLoginAt: now,
            };
          }
        } else if (db && profile.email && profile.emailVerified) {
          const byEmail = await db
            .prepare('SELECT * FROM users WHERE email = ?')
            .bind(profile.email)
            .first<D1UserRow>();
          if (byEmail) {
            const hydrated = await hydrateD1User(db, byEmail);
            user = {
              ...hydrated,
              linkedAccounts: {
                ...(hydrated.linkedAccounts ?? {}),
                [provider]: linkedEntry,
              },
              lastLoginAt: now,
            };
          }
        }

        if (!user) {
          // Guard against UNIQUE(email) collision if an unverified email matches an existing local user
          let assignableEmail: string | null = profile.email ?? null;
          if (db && assignableEmail) {
            const clash = await db
              .prepare('SELECT id FROM users WHERE email = ?')
              .bind(assignableEmail)
              .first<{ id: string }>();
            if (clash) assignableEmail = null;
          }
          user = {
            id: `${provider}_${profile.providerUserId.slice(0, 48)}`,
            email: assignableEmail,
            displayName: resolvedName,
            driverCode: sanitizeDriverCode(undefined, resolvedName),
            authProvider: provider,
            hasPassword: false,
            epicAccount: null,
            linkedAccounts: { [provider]: linkedEntry },
            loadout: null,
            preferredTrackId: null,
            createdAt: now,
            lastLoginAt: now,
          };
        }

        if (db) {
          await upsertD1User(db, user, null, null);
          await upsertD1OAuthAccount(db, user.id, linkedEntry);
        }

        const statusFlag =
          pending.mode === 'link' ? `${provider}_linked` : `${provider}_connected`;
        return redirectResponse(`/?auth_status=${statusFlag}`, [
          clearStateCookie,
          await makeSessionCookie(user),
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `${spec.label} sign-in failed.`;
        return redirectResponse(`/?auth_error=${encodeURIComponent(msg)}`, [clearStateCookie]);
      }
    }

    if (action === 'sandbox' && method === 'POST') {
      if (configured) {
        return jsonResponse(
          {
            error: `${spec.label} Sandbox mode is disabled because live ${spec.label} OAuth credentials are configured.`,
          },
          403,
        );
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const displayName = sanitizeDisplayName(String(body.displayName ?? ''));
      if (displayName.length < 2) {
        return jsonResponse(
          { error: `Enter a ${spec.label} Display Name (at least 2 characters).` },
          400,
        );
      }
      const rawMode = String(body.mode ?? 'login');
      const mode: 'login' | 'register' | 'link' =
        rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
      const existingSession = await readSessionUser();
      if (mode === 'link' && !existingSession) {
        return jsonResponse(
          { error: `Please sign in first before linking ${spec.label}.` },
          401,
        );
      }

      const now = new Date().toISOString();
      const rawCustomId = typeof body.providerUserId === 'string' ? body.providerUserId.trim() : '';
      const providerUserId = rawCustomId || `sbx_${randomHex(10)}`;
      const email =
        typeof body.email === 'string' && isValidEmail(body.email.trim().toLowerCase())
          ? body.email.trim().toLowerCase()
          : null;
      const username =
        typeof body.username === 'string' && body.username.trim()
          ? body.username.trim().slice(0, 32)
          : displayName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || null;
      const linkedEntry: LinkedOAuthAccount = {
        provider,
        providerUserId,
        displayName,
        username,
        email,
        avatarUrl: null,
        linkedAt: now,
        sandboxMode: true,
      };

      let user: AuthUser;
      if (mode === 'link' && existingSession) {
        user = {
          ...existingSession,
          linkedAccounts: {
            ...(existingSession.linkedAccounts ?? {}),
            [provider]: linkedEntry,
          },
          lastLoginAt: now,
        };
      } else {
        user = {
          id: `${provider}_${providerUserId}`,
          email,
          displayName,
          driverCode: sanitizeDriverCode(undefined, displayName),
          authProvider: provider,
          hasPassword: false,
          epicAccount: null,
          linkedAccounts: { [provider]: linkedEntry },
          loadout: body.loadout ? sanitizeLoadout(body.loadout) : null,
          preferredTrackId: null,
          createdAt: now,
          lastLoginAt: now,
        };
      }

      if (db) {
        await upsertD1User(db, user, null, null);
        await upsertD1OAuthAccount(db, user.id, linkedEntry);
      }
      return jsonResponse({ user }, 200, [await makeSessionCookie(user)]);
    }

    if (action === 'unlink' && method === 'POST') {
      const current = await readSessionUser();
      if (!current) {
        return jsonResponse({ error: 'Please sign in first.' }, 401);
      }
      if (!current.linkedAccounts?.[provider]) {
        return jsonResponse({ user: current }, 200);
      }
      if (countUserSignInMethods(current) <= 1) {
        return jsonResponse(
          { error: `Cannot unlink ${spec.label} because it is your only sign-in method.` },
          400,
        );
      }
      const nextLinked = { ...(current.linkedAccounts ?? {}) };
      delete nextLinked[provider];
      const nextBase: AuthUser = {
        ...current,
        linkedAccounts: Object.keys(nextLinked).length > 0 ? nextLinked : undefined,
      };
      const updated: AuthUser = {
        ...nextBase,
        authProvider:
          current.authProvider === provider ? pickRemainingAuthProvider(nextBase) : current.authProvider,
      };
      if (db) {
        await deleteD1OAuthAccount(db, current.id, provider);
        await upsertD1User(db, updated, null, null);
      }
      return jsonResponse({ user: updated }, 200, [await makeSessionCookie(updated)]);
    }
  }

  return jsonResponse({ error: 'Not found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
