import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { DEFAULT_LOADOUT } from '../game/loadouts.ts';
import { TRACKS } from '../game/tracks.ts';
import type {
  AuthProvider,
  AuthUser,
  EosConfigSummary,
  EpicAccountProfile,
  LinkedOAuthAccount,
  SocialOAuthProvider,
  VehicleLoadout,
} from '../game/types.ts';
import {
  buildAllProviderSummaries,
  buildProviderAuthorizeUrl,
  countUserSignInMethods,
  exchangeProviderCodeAndProfile,
  getProviderCredentials,
  isSocialOAuthProvider,
  OAUTH_PROVIDER_SPECS,
  pickRemainingAuthProvider,
  resolveProviderRedirectUri,
  toLinkedOAuthAccount,
  type EnvRecord,
} from './oauthProviders.ts';

export const SESSION_COOKIE_NAME = 'phx_session';
export const OAUTH_STATE_COOKIE_NAME = 'phx_oauth_state';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const OAUTH_STATE_TTL_MS = 1000 * 60 * 10; // 10 minutes

const EPIC_AUTHORIZE_URL = 'https://www.epicgames.com/id/authorize';
const EPIC_TOKEN_URL = 'https://api.epicgames.dev/epic/oauth/v2/token';
const EPIC_USERINFO_URL = 'https://api.epicgames.dev/epic/oauth/v2/userInfo';
const EPIC_ACCOUNTS_URL = 'https://api.epicgames.dev/epic/id/v2/accounts';

export interface StoredUserRecord {
  id: string;
  email: string | null;
  displayName: string;
  driverCode: string;
  passwordHash: string | null;
  passwordSalt: string | null;
  authProvider: AuthProvider;
  epicAccount: EpicAccountProfile | null;
  linkedAccounts?: Partial<Record<SocialOAuthProvider, LinkedOAuthAccount>>;
  loadout: VehicleLoadout | null;
  preferredTrackId: string | null;
  createdAt: string;
  lastLoginAt: string;
}

interface HmacSessionEnvelope {
  sid: string;
  user: AuthUser;
  exp: number;
}

interface HmacOAuthStateEnvelope {
  provider: SocialOAuthProvider;
  state: string;
  mode: 'login' | 'register' | 'link';
  linkUserId: string | null;
  redirectUri: string;
  exp: number;
}

function resolveNodeSigningSecret(env: NodeJS.ProcessEnv): string {
  return (
    (env.SESSION_SECRET || env.EOS_CLIENT_SECRET || '').trim() ||
    'phoenix-racing-local-dev-hmac-secret'
  );
}

export function signHmacCookieSync(payload: unknown, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyHmacCookieSync<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(sigStr, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as T;
  } catch {
    return null;
  }
}

interface StoredSessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface PendingEpicOAuthState {
  mode: 'login' | 'register' | 'link';
  linkUserId: string | null;
  redirectUri: string;
  createdAt: number;
}

export interface EosEnvConfig {
  clientId: string;
  clientSecret: string;
  deploymentId: string;
  sandboxId: string;
  redirectUriOverride: string;
  scopes: string[];
  allowSandbox: boolean;
  appUrl: string;
}

export class AuthError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

export function sanitizeDisplayName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 24);
}

export function sanitizeDriverCode(code: string | undefined, fallbackName: string): string {
  const candidate = (code ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (candidate.length >= 2) {
    return candidate.slice(0, 3);
  }
  const derived = fallbackName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return (derived || 'PHX').padEnd(3, 'X');
}

export function sanitizeLoadout(raw: unknown): VehicleLoadout | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<VehicleLoadout>;
  const validChassis = new Set(['gt3', 'hypercar', 'formula', 'rally']);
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

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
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

export function toPublicUser(record: StoredUserRecord): AuthUser {
  const hasLinked = record.linkedAccounts && Object.keys(record.linkedAccounts).length > 0;
  return {
    id: record.id,
    email: record.email,
    displayName: record.displayName,
    driverCode: record.driverCode,
    authProvider: record.authProvider,
    hasPassword: Boolean(record.passwordHash && record.passwordSalt),
    epicAccount: record.epicAccount ? { ...record.epicAccount } : null,
    ...(hasLinked ? { linkedAccounts: { ...record.linkedAccounts } } : {}),
    loadout: record.loadout ? { ...record.loadout } : null,
    preferredTrackId: record.preferredTrackId,
    createdAt: record.createdAt,
    lastLoginAt: record.lastLoginAt,
  };
}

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

export function normalizeEosScopes(rawScopes: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of rawScopes.split(/[\s,]+/)) {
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

export function resolveEosEnvConfig(env: NodeJS.ProcessEnv = process.env): EosEnvConfig {
  const clientId = (env.EOS_CLIENT_ID ?? '').trim();
  const clientSecret = (env.EOS_CLIENT_SECRET ?? '').trim();
  const deploymentId = (env.EOS_DEPLOYMENT_ID ?? '').trim();
  const sandboxId = (env.EOS_SANDBOX_ID ?? '').trim();
  const redirectUriOverride = (env.EOS_REDIRECT_URI ?? '').trim();
  const rawScopes = (env.EOS_SCOPES ?? 'basic_profile').trim();
  const scopes = normalizeEosScopes(rawScopes);
  const rawAppUrl = (env.APP_URL ?? '').trim();
  const appUrl =
    rawAppUrl && rawAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(rawAppUrl)
      ? rawAppUrl.replace(/\/+$/, '')
      : '';

  const isLiveConfigured = Boolean(clientId && clientSecret);
  const isProd = env.NODE_ENV === 'production';
  const allowSandbox = !isLiveConfigured && (!isProd || env.EOS_ALLOW_SANDBOX === 'true');

  return {
    clientId,
    clientSecret,
    deploymentId,
    sandboxId,
    redirectUriOverride,
    scopes: scopes.length > 0 ? scopes : ['basic_profile'],
    allowSandbox,
    appUrl,
  };
}

export function buildRedirectUri(req: Request, config: EosEnvConfig): string {
  if (config.redirectUriOverride) return config.redirectUriOverride;
  if (config.appUrl) return `${config.appUrl}/api/auth/epic/callback`;
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string'
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'http';
  const host = req.get('host') || `localhost:${process.env.PORT || 3000}`;
  return `${proto}://${host}/api/auth/epic/callback`;
}

export function buildEosConfigSummary(req: Request, config: EosEnvConfig): EosConfigSummary {
  return {
    configured: Boolean(config.clientId && config.clientSecret),
    deploymentIdConfigured: Boolean(config.deploymentId),
    sandboxModeAvailable: config.allowSandbox,
    redirectUri: buildRedirectUri(req, config),
    scopes: config.scopes,
  };
}

export function generateSandboxEpicAccountId(displayName: string, requestedId?: string): string {
  const cleaned = (requestedId ?? '').trim().toLowerCase().replace(/[^a-f0-9]/g, '');
  if (cleaned.length >= 16) {
    return cleaned.slice(0, 32).padEnd(32, '0');
  }
  return crypto
    .createHash('sha256')
    .update(`phoenix-racing-eos-sandbox:${displayName.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
}

// ---------------------------------------------------------------------------
// Persistent JSON-Backed Auth & Session Store
// ---------------------------------------------------------------------------
export class AuthStore {
  private readonly usersFile: string;
  private readonly sessionsFile: string;
  private readonly dataDir: string;
  private users: Map<string, StoredUserRecord> = new Map();
  private sessions: Map<string, StoredSessionRecord> = new Map();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.usersFile = path.join(dataDir, 'users.json');
    this.sessionsFile = path.join(dataDir, 'sessions.json');
    this.load();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private load(): void {
    try {
      this.ensureDir();
      if (fs.existsSync(this.usersFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.usersFile, 'utf-8'));
        if (Array.isArray(parsed)) {
          for (const rec of parsed) {
            if (rec && typeof rec.id === 'string') {
              this.users.set(rec.id, rec as StoredUserRecord);
            }
          }
        }
      }
      if (fs.existsSync(this.sessionsFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.sessionsFile, 'utf-8'));
        if (Array.isArray(parsed)) {
          const now = Date.now();
          for (const sess of parsed) {
            if (
              sess &&
              typeof sess.token === 'string' &&
              typeof sess.userId === 'string' &&
              Date.parse(sess.expiresAt) > now &&
              this.users.has(sess.userId)
            ) {
              this.sessions.set(sess.token, sess as StoredSessionRecord);
            }
          }
        }
      }
    } catch (err) {
      console.warn('Could not load auth store, starting fresh:', err);
    }
  }

  private saveUsers(): void {
    try {
      this.ensureDir();
      fs.writeFileSync(
        this.usersFile,
        JSON.stringify(Array.from(this.users.values()), null, 2),
        'utf-8',
      );
    } catch (err) {
      console.warn('Could not persist users store:', err);
    }
  }

  private saveSessions(): void {
    try {
      this.ensureDir();
      fs.writeFileSync(
        this.sessionsFile,
        JSON.stringify(Array.from(this.sessions.values()), null, 2),
        'utf-8',
      );
    } catch (err) {
      console.warn('Could not persist sessions store:', err);
    }
  }

  public findById(userId: string): StoredUserRecord | null {
    return this.users.get(userId) ?? null;
  }

  public findByEmail(email: string): StoredUserRecord | null {
    const normalized = normalizeEmail(email);
    for (const user of this.users.values()) {
      if (user.email === normalized) return user;
    }
    return null;
  }

  public findByEpicAccountId(accountId: string): StoredUserRecord | null {
    const target = accountId.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (user.epicAccount?.accountId.toLowerCase() === target) {
        return user;
      }
    }
    return null;
  }

  public findBySocialProvider(
    provider: SocialOAuthProvider,
    providerUserId: string,
  ): StoredUserRecord | null {
    for (const user of this.users.values()) {
      if (user.linkedAccounts?.[provider]?.providerUserId === providerUserId) {
        return user;
      }
    }
    return null;
  }

  public authenticateOrLinkSocialAccount(input: {
    provider: SocialOAuthProvider;
    providerUserId: string;
    displayName: string;
    username?: string | null;
    email?: string | null;
    emailVerified?: boolean;
    avatarUrl?: string | null;
    sandboxMode: boolean;
    mode: 'login' | 'register' | 'link';
    linkUserId?: string | null;
    loadout?: unknown;
  }): AuthUser {
    const spec = OAUTH_PROVIDER_SPECS[input.provider];
    const providerUserId = input.providerUserId.trim();
    if (!providerUserId) {
      throw new AuthError(`${spec.label} did not return a valid account identifier.`, 502);
    }
    const cleanName =
      sanitizeDisplayName(input.displayName || `${spec.label} Driver`) || `${spec.label} Driver`;
    const now = new Date().toISOString();
    const existingByProvider = this.findBySocialProvider(input.provider, providerUserId);

    const makeLinked = (linkedAt: string): LinkedOAuthAccount => ({
      provider: input.provider,
      providerUserId,
      displayName: cleanName,
      username: input.username ?? null,
      email: input.email ?? null,
      avatarUrl: input.avatarUrl ?? null,
      linkedAt,
      sandboxMode: input.sandboxMode,
    });

    if (input.mode === 'link') {
      if (!input.linkUserId) {
        throw new AuthError(`You must be signed in to link a ${spec.label} account.`, 401);
      }
      const targetUser = this.findById(input.linkUserId);
      if (!targetUser) {
        throw new AuthError('Signed-in account not found.', 404);
      }
      if (existingByProvider && existingByProvider.id !== targetUser.id) {
        throw new AuthError(
          `This ${spec.label} account is already linked to another Phoenix Racing driver profile.`,
          409,
        );
      }
      const prevLinkedAt = targetUser.linkedAccounts?.[input.provider]?.linkedAt ?? now;
      targetUser.linkedAccounts = {
        ...(targetUser.linkedAccounts ?? {}),
        [input.provider]: makeLinked(prevLinkedAt),
      };
      targetUser.lastLoginAt = now;
      this.saveUsers();
      return toPublicUser(targetUser);
    }

    if (existingByProvider) {
      const prevLinkedAt = existingByProvider.linkedAccounts?.[input.provider]?.linkedAt ?? now;
      existingByProvider.linkedAccounts = {
        ...(existingByProvider.linkedAccounts ?? {}),
        [input.provider]: makeLinked(prevLinkedAt),
      };
      existingByProvider.lastLoginAt = now;
      this.saveUsers();
      return toPublicUser(existingByProvider);
    }

    if (input.email && input.emailVerified) {
      const byEmail = this.findByEmail(input.email);
      if (byEmail) {
        byEmail.linkedAccounts = {
          ...(byEmail.linkedAccounts ?? {}),
          [input.provider]: makeLinked(now),
        };
        byEmail.lastLoginAt = now;
        this.saveUsers();
        return toPublicUser(byEmail);
      }
    }

    const emailConflict = input.email ? this.findByEmail(input.email) : null;
    const record: StoredUserRecord = {
      id: `${input.provider}_${providerUserId.slice(0, 48)}`,
      email: emailConflict ? null : (input.email ?? null),
      displayName: cleanName,
      driverCode: sanitizeDriverCode(undefined, cleanName),
      passwordHash: null,
      passwordSalt: null,
      authProvider: input.provider,
      epicAccount: null,
      linkedAccounts: { [input.provider]: makeLinked(now) },
      loadout: sanitizeLoadout(input.loadout),
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };

    this.users.set(record.id, record);
    this.saveUsers();
    return toPublicUser(record);
  }

  public unlinkSocialAccount(userId: string, provider: SocialOAuthProvider): AuthUser {
    const user = this.findById(userId);
    if (!user) {
      throw new AuthError('Account not found.', 404);
    }
    if (!user.linkedAccounts?.[provider]) {
      return toPublicUser(user);
    }
    if (countUserSignInMethods(toPublicUser(user)) <= 1) {
      throw new AuthError(
        `Cannot unlink ${OAUTH_PROVIDER_SPECS[provider].label} because it is your only sign-in method.`,
        400,
      );
    }
    const nextLinked = { ...(user.linkedAccounts ?? {}) };
    delete nextLinked[provider];
    user.linkedAccounts = Object.keys(nextLinked).length > 0 ? nextLinked : undefined;
    if (user.authProvider === provider) {
      user.authProvider = pickRemainingAuthProvider(toPublicUser(user));
    }
    this.saveUsers();
    return toPublicUser(user);
  }

  public registerLocal(input: {
    email: string;
    password: string;
    displayName: string;
    driverCode?: string;
    loadout?: unknown;
  }): AuthUser {
    const email = normalizeEmail(input.email ?? '');
    if (!isValidEmail(email)) {
      throw new AuthError('Please enter a valid email address.', 400);
    }
    const password = String(input.password ?? '');
    if (password.length < 8) {
      throw new AuthError('Password must be at least 8 characters long.', 400);
    }
    if (password.length > 128) {
      throw new AuthError('Password must be 128 characters or fewer.', 400);
    }
    const displayName = sanitizeDisplayName(input.displayName ?? '');
    if (displayName.length < 2) {
      throw new AuthError('Driver name must be at least 2 characters.', 400);
    }
    if (this.findByEmail(email)) {
      throw new AuthError('An account with this email already exists. Try signing in instead.', 409);
    }

    const now = new Date().toISOString();
    const { hash, salt } = hashPassword(password);
    const record: StoredUserRecord = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email,
      displayName,
      driverCode: sanitizeDriverCode(input.driverCode, displayName),
      passwordHash: hash,
      passwordSalt: salt,
      authProvider: 'local',
      epicAccount: null,
      loadout: sanitizeLoadout(input.loadout),
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };

    this.users.set(record.id, record);
    this.saveUsers();
    return toPublicUser(record);
  }

  public loginLocal(input: { email: string; password: string }): AuthUser {
    const email = normalizeEmail(input.email ?? '');
    const password = String(input.password ?? '');
    if (!email || !password) {
      throw new AuthError('Email and password are required.', 400);
    }

    const user = this.findByEmail(email);
    if (!user) {
      throw new AuthError('Invalid email or password.', 401);
    }
    if (!user.passwordHash || !user.passwordSalt) {
      throw new AuthError(
        'This account is linked to Epic Online Services without a local password. Sign in with Epic Games.',
        401,
      );
    }
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      throw new AuthError('Invalid email or password.', 401);
    }

    user.lastLoginAt = new Date().toISOString();
    this.saveUsers();
    return toPublicUser(user);
  }

  public authenticateOrLinkEpicAccount(input: {
    accountId: string;
    displayName: string;
    deploymentId: string | null;
    sandboxMode: boolean;
    mode: 'login' | 'register' | 'link';
    linkUserId?: string | null;
    loadout?: unknown;
  }): AuthUser {
    const accountId = input.accountId.trim();
    if (!accountId) {
      throw new AuthError('Epic Online Services did not return a valid Account ID.', 502);
    }
    const cleanName = sanitizeDisplayName(input.displayName || 'Epic Driver') || 'Epic Driver';
    const now = new Date().toISOString();
    const existingByEpic = this.findByEpicAccountId(accountId);

    if (input.mode === 'link') {
      if (!input.linkUserId) {
        throw new AuthError('You must be signed in to link an Epic Online Services account.', 401);
      }
      const targetUser = this.findById(input.linkUserId);
      if (!targetUser) {
        throw new AuthError('Signed-in account not found.', 404);
      }
      if (existingByEpic && existingByEpic.id !== targetUser.id) {
        throw new AuthError(
          'This Epic Games account is already linked to another Phoenix Racing driver profile.',
          409,
        );
      }
      targetUser.epicAccount = {
        accountId,
        displayName: cleanName,
        deploymentId: input.deploymentId,
        linkedAt: targetUser.epicAccount?.linkedAt ?? now,
        sandboxMode: input.sandboxMode,
      };
      targetUser.lastLoginAt = now;
      this.saveUsers();
      return toPublicUser(targetUser);
    }

    if (existingByEpic) {
      existingByEpic.epicAccount = {
        accountId,
        displayName: cleanName,
        deploymentId: input.deploymentId,
        linkedAt: existingByEpic.epicAccount?.linkedAt ?? now,
        sandboxMode: input.sandboxMode,
      };
      existingByEpic.lastLoginAt = now;
      this.saveUsers();
      return toPublicUser(existingByEpic);
    }

    const record: StoredUserRecord = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email: null,
      displayName: cleanName,
      driverCode: sanitizeDriverCode(undefined, cleanName),
      passwordHash: null,
      passwordSalt: null,
      authProvider: 'epic',
      epicAccount: {
        accountId,
        displayName: cleanName,
        deploymentId: input.deploymentId,
        linkedAt: now,
        sandboxMode: input.sandboxMode,
      },
      loadout: sanitizeLoadout(input.loadout),
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };

    this.users.set(record.id, record);
    this.saveUsers();
    return toPublicUser(record);
  }

  public unlinkEpicAccount(userId: string): AuthUser {
    const user = this.findById(userId);
    if (!user) {
      throw new AuthError('Account not found.', 404);
    }
    if (!user.epicAccount) {
      return toPublicUser(user);
    }
    if (countUserSignInMethods(toPublicUser(user)) <= 1) {
      throw new AuthError(
        'Cannot unlink Epic Online Services because no other sign-in method is set for this account.',
        400,
      );
    }
    user.epicAccount = null;
    if (user.authProvider === 'epic') {
      user.authProvider = pickRemainingAuthProvider(toPublicUser(user));
    }
    this.saveUsers();
    return toPublicUser(user);
  }

  public updateProfile(
    userId: string,
    patch: {
      displayName?: string;
      driverCode?: string;
      loadout?: unknown;
      preferredTrackId?: string;
    },
  ): AuthUser {
    const user = this.findById(userId);
    if (!user) {
      throw new AuthError('Account not found.', 404);
    }

    if (typeof patch.displayName === 'string') {
      const clean = sanitizeDisplayName(patch.displayName);
      if (clean.length < 2) {
        throw new AuthError('Driver name must be at least 2 characters.', 400);
      }
      user.displayName = clean;
      if (patch.driverCode === undefined) {
        user.driverCode = sanitizeDriverCode(user.driverCode, clean);
      }
    }

    if (typeof patch.driverCode === 'string') {
      user.driverCode = sanitizeDriverCode(patch.driverCode, user.displayName);
    }

    if (patch.loadout !== undefined) {
      const cleanLoadout = sanitizeLoadout(patch.loadout);
      if (cleanLoadout) {
        user.loadout = cleanLoadout;
      }
    }

    if (typeof patch.preferredTrackId === 'string') {
      if (TRACKS.some((t) => t.id === patch.preferredTrackId)) {
        user.preferredTrackId = patch.preferredTrackId;
      }
    }

    this.saveUsers();
    return toPublicUser(user);
  }

  public createSession(userId: string): StoredSessionRecord {
    const now = Date.now();
    const token = crypto.randomBytes(32).toString('hex');
    const session: StoredSessionRecord = {
      token,
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    };
    this.sessions.set(token, session);
    this.saveSessions();
    return session;
  }

  public getUserBySessionToken(token: string | undefined): AuthUser | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= Date.now()) {
      this.sessions.delete(token);
      this.saveSessions();
      return null;
    }
    const user = this.users.get(session.userId);
    if (!user) {
      this.sessions.delete(token);
      this.saveSessions();
      return null;
    }
    return toPublicUser(user);
  }

  public deleteSession(token: string | undefined): void {
    if (!token) return;
    if (this.sessions.delete(token)) {
      this.saveSessions();
    }
  }
}

// ---------------------------------------------------------------------------
// Express Auth & Epic Online Services Router
// ---------------------------------------------------------------------------
export interface AuthRouterBundle {
  router: Router;
  store: AuthStore;
  getAuthenticatedUser: (req: Request) => AuthUser | null;
}

export function createAuthRouter(options: {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}): AuthRouterBundle {
  const store = new AuthStore(options.dataDir);
  const env = options.env ?? process.env;
  const fetchFn = options.fetchImpl ?? fetch;
  const pendingStates = new Map<string, PendingEpicOAuthState>();
  const signingSecret = resolveNodeSigningSecret(env);
  const revokedSessionIds = new Set<string>();

  function getRequestOrigin(req: Request): string {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      typeof forwardedProto === 'string'
        ? forwardedProto.split(',')[0].trim()
        : req.protocol || 'http';
    const host = req.get('host') || `localhost:${process.env.PORT || 3000}`;
    return `${proto}://${host}`;
  }

  function pruneExpiredStates(): void {
    const cutoff = Date.now() - OAUTH_STATE_TTL_MS;
    for (const [key, item] of pendingStates.entries()) {
      if (item.createdAt < cutoff) {
        pendingStates.delete(key);
      }
    }
  }

  function isSecureRequest(req: Request): boolean {
    const forwarded = req.headers['x-forwarded-proto'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0].trim() === 'https';
    }
    return req.secure;
  }

  function buildCookieStr(req: Request, name: string, value: string, maxAgeSec: number): string {
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${maxAgeSec}`,
    ];
    if (isSecureRequest(req)) {
      parts.push('Secure');
    }
    return parts.join('; ');
  }

  function setSessionCookie(req: Request, res: Response, token: string, user?: AuthUser): void {
    const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
    const cookieVal = user
      ? signHmacCookieSync(
          { sid: token, user, exp: Date.now() + SESSION_TTL_MS } satisfies HmacSessionEnvelope,
          signingSecret,
        )
      : token;
    res.setHeader('Set-Cookie', buildCookieStr(req, SESSION_COOKIE_NAME, cookieVal, maxAgeSec));
  }

  function clearSessionCookie(req: Request, res: Response): void {
    res.setHeader('Set-Cookie', buildCookieStr(req, SESSION_COOKIE_NAME, '', 0));
  }

  function getAuthenticatedUser(req: Request): AuthUser | null {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[SESSION_COOKIE_NAME];
    if (!rawCookie) return null;
    const hmacEnv = verifyHmacCookieSync<HmacSessionEnvelope>(rawCookie, signingSecret);
    if (hmacEnv) {
      if (hmacEnv.exp <= Date.now() || revokedSessionIds.has(hmacEnv.sid)) return null;
      const fresh = store.findById(hmacEnv.user.id);
      return fresh ? toPublicUser(fresh) : hmacEnv.user;
    }
    return store.getUserBySessionToken(rawCookie);
  }

  function handleError(res: Response, err: unknown): void {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error('Auth route error:', err);
    res.status(500).json({ error: 'Authentication service encountered an unexpected error.' });
  }

  const router = express.Router();

  // Session & OAuth providers config discovery
  router.get('/me', (req, res) => {
    const eosConfig = resolveEosEnvConfig(env);
    const user = getAuthenticatedUser(req);
    const allowSocialSandbox = env.NODE_ENV !== 'production';
    res.json({
      user,
      eos: buildEosConfigSummary(req, eosConfig),
      providers: buildAllProviderSummaries(
        getRequestOrigin(req),
        env as EnvRecord,
        allowSocialSandbox,
      ),
    });
  });

  router.get('/providers', (req, res) => {
    const eosConfig = resolveEosEnvConfig(env);
    const allowSocialSandbox = env.NODE_ENV !== 'production';
    res.json({
      eos: buildEosConfigSummary(req, eosConfig),
      providers: buildAllProviderSummaries(
        getRequestOrigin(req),
        env as EnvRecord,
        allowSocialSandbox,
      ),
    });
  });

  router.get('/epic/config', (req, res) => {
    const eosConfig = resolveEosEnvConfig(env);
    res.json(buildEosConfigSummary(req, eosConfig));
  });

  // Local Email/Password Registration
  router.post('/register', (req, res) => {
    try {
      const body = req.body ?? {};
      const user = store.registerLocal({
        email: String(body.email ?? ''),
        password: String(body.password ?? ''),
        displayName: String(body.displayName ?? ''),
        driverCode: typeof body.driverCode === 'string' ? body.driverCode : undefined,
        loadout: body.loadout,
      });
      const session = store.createSession(user.id);
      setSessionCookie(req, res, session.token, user);
      res.status(201).json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Local Email/Password Login
  router.post('/login', (req, res) => {
    try {
      const body = req.body ?? {};
      const user = store.loginLocal({
        email: String(body.email ?? ''),
        password: String(body.password ?? ''),
      });
      const session = store.createSession(user.id);
      setSessionCookie(req, res, session.token, user);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Logout
  router.post('/logout', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[SESSION_COOKIE_NAME];
    const hmacEnv = verifyHmacCookieSync<HmacSessionEnvelope>(rawCookie, signingSecret);
    if (hmacEnv) {
      revokedSessionIds.add(hmacEnv.sid);
      store.deleteSession(hmacEnv.sid);
    } else {
      store.deleteSession(rawCookie);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Update Signed-in Driver Profile & Cloud Garage Loadout
  router.patch('/profile', (req, res) => {
    try {
      const current = getAuthenticatedUser(req);
      if (!current) {
        throw new AuthError('Please sign in to update your driver profile.', 401);
      }
      const body = req.body ?? {};
      const updated = store.updateProfile(current.id, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        driverCode: typeof body.driverCode === 'string' ? body.driverCode : undefined,
        loadout: body.loadout,
        preferredTrackId:
          typeof body.preferredTrackId === 'string' ? body.preferredTrackId : undefined,
      });
      const cookies = parseCookies(req.headers.cookie);
      const hmacEnv = verifyHmacCookieSync<HmacSessionEnvelope>(
        cookies[SESSION_COOKIE_NAME],
        signingSecret,
      );
      if (hmacEnv) {
        setSessionCookie(req, res, hmacEnv.sid, updated);
      }
      res.json({ user: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Epic Online Services (EOS) OAuth 2.0 Start
  router.get('/epic/start', (req, res) => {
    pruneExpiredStates();
    const eosConfig = resolveEosEnvConfig(env);
    const rawMode = String(req.query.mode ?? 'login');
    const mode: 'login' | 'register' | 'link' =
      rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
    const wantsJson = req.query.format === 'json';

    const currentUser = getAuthenticatedUser(req);
    if (mode === 'link' && !currentUser) {
      if (wantsJson) {
        res.status(401).json({ error: 'Sign in first before linking an Epic Online Services account.' });
      } else {
        res.redirect('/?auth_error=' + encodeURIComponent('Sign in first before linking an Epic account.'));
      }
      return;
    }

    if (!eosConfig.clientId || !eosConfig.clientSecret) {
      const payload = {
        configured: false,
        sandboxModeAvailable: eosConfig.allowSandbox,
        error:
          'Epic Online Services OAuth credentials (EOS_CLIENT_ID / EOS_CLIENT_SECRET) are not configured on this server.',
      };
      if (wantsJson) {
        res.status(503).json(payload);
      } else {
        res.redirect(`/?auth_eos=sandbox&mode=${encodeURIComponent(mode)}`);
      }
      return;
    }

    const redirectUri = buildRedirectUri(req, eosConfig);
    const state = crypto.randomBytes(24).toString('hex');
    pendingStates.set(state, {
      mode,
      linkUserId: mode === 'link' ? (currentUser?.id ?? null) : null,
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: eosConfig.clientId,
      response_type: 'code',
      scope: eosConfig.scopes.join(' '),
      redirect_uri: redirectUri,
      state,
    });
    const authorizeUrl = `${EPIC_AUTHORIZE_URL}?${params.toString()}`;

    if (wantsJson) {
      res.json({ configured: true, authorizeUrl, state, mode });
      return;
    }
    res.redirect(authorizeUrl);
  });

  // Epic Online Services (EOS) OAuth 2.0 Callback
  router.get('/epic/callback', async (req, res) => {
    pruneExpiredStates();
    const eosConfig = resolveEosEnvConfig(env);
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    if (errorParam) {
      const msg = errorDesc || `Epic Online Services authorization cancelled (${errorParam}).`;
      res.redirect(`/?auth_error=${encodeURIComponent(msg)}`);
      return;
    }

    const pending = state ? pendingStates.get(state) : undefined;
    if (state) pendingStates.delete(state);

    if (!pending || Date.now() - pending.createdAt > OAUTH_STATE_TTL_MS) {
      res.redirect(
        '/?auth_error=' +
          encodeURIComponent('Epic sign-in session expired or failed state verification. Please try again.'),
      );
      return;
    }

    if (!code || !eosConfig.clientId || !eosConfig.clientSecret) {
      res.redirect(
        '/?auth_error=' +
          encodeURIComponent('Missing Epic authorization code or server EOS credentials.'),
      );
      return;
    }

    try {
      const basicAuth = Buffer.from(`${eosConfig.clientId}:${eosConfig.clientSecret}`).toString(
        'base64',
      );
      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
      });
      if (eosConfig.deploymentId) {
        tokenBody.set('deployment_id', eosConfig.deploymentId);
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
        const errText = await tokenResp.text().catch(() => '');
        console.warn('EOS token exchange failed:', tokenResp.status, errText);
        res.redirect(
          '/?auth_error=' +
            encodeURIComponent(`Epic token exchange failed (HTTP ${tokenResp.status}). Check EOS client settings.`),
        );
        return;
      }

      const tokenJson = (await tokenResp.json()) as {
        access_token?: string;
        account_id?: string;
        deployment_id?: string;
      };
      const accessToken = tokenJson.access_token ?? '';
      let accountId = tokenJson.account_id ?? '';
      let displayName = '';

      // Primary profile lookup: OIDC userInfo
      if (accessToken) {
        try {
          const infoResp = await fetchFn(EPIC_USERINFO_URL, {
            method: 'GET',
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
          // Fall through to Epic Accounts v2 lookup
        }

        // Secondary profile lookup: EOS Accounts v2
        if (!displayName && accountId) {
          try {
            const acctResp = await fetchFn(
              `${EPIC_ACCOUNTS_URL}?accountId=${encodeURIComponent(accountId)}`,
              {
                method: 'GET',
                headers: { Authorization: `Bearer ${accessToken}` },
              },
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
            // Keep fallback display name
          }
        }
      }

      if (!accountId) {
        res.redirect(
          '/?auth_error=' +
            encodeURIComponent('Epic Online Services did not return an account identifier.'),
        );
        return;
      }

      const resolvedName = displayName || `Epic_${accountId.slice(0, 6).toUpperCase()}`;
      const user = store.authenticateOrLinkEpicAccount({
        accountId,
        displayName: resolvedName,
        deploymentId: tokenJson.deployment_id || eosConfig.deploymentId || null,
        sandboxMode: false,
        mode: pending.mode,
        linkUserId: pending.linkUserId,
      });

      const session = store.createSession(user.id);
      setSessionCookie(req, res, session.token, user);

      const statusFlag = pending.mode === 'link' ? 'epic_linked' : 'epic_connected';
      res.redirect(`/?auth_status=${statusFlag}`);
    } catch (err) {
      const msg =
        err instanceof AuthError
          ? err.message
          : 'Unable to complete Epic Online Services sign-in.';
      res.redirect(`/?auth_error=${encodeURIComponent(msg)}`);
    }
  });

  // Epic Online Services Dev Sandbox Flow (strictly disabled when live EOS credentials are active)
  router.post('/epic/sandbox', (req, res) => {
    try {
      const eosConfig = resolveEosEnvConfig(env);
      if (!eosConfig.allowSandbox) {
        throw new AuthError(
          'EOS Sandbox mode is disabled because live Epic Online Services credentials are configured.',
          403,
        );
      }

      const body = req.body ?? {};
      const displayName = sanitizeDisplayName(String(body.displayName ?? ''));
      if (displayName.length < 2) {
        throw new AuthError('Enter an Epic Display Name (at least 2 characters).', 400);
      }
      const rawMode = String(body.mode ?? 'login');
      const mode: 'login' | 'register' | 'link' =
        rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';

      const currentUser = getAuthenticatedUser(req);
      const accountId = generateSandboxEpicAccountId(
        displayName,
        typeof body.epicAccountId === 'string' ? body.epicAccountId : undefined,
      );

      const user = store.authenticateOrLinkEpicAccount({
        accountId,
        displayName,
        deploymentId: eosConfig.deploymentId || 'sandbox-phoenix-eos',
        sandboxMode: true,
        mode,
        linkUserId: mode === 'link' ? (currentUser?.id ?? null) : null,
        loadout: body.loadout,
      });

      const session = store.createSession(user.id);
      setSessionCookie(req, res, session.token, user);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Unlink Epic Online Services account
  router.post('/epic/unlink', (req, res) => {
    try {
      const current = getAuthenticatedUser(req);
      if (!current) {
        throw new AuthError('Please sign in first.', 401);
      }
      const updated = store.unlinkEpicAccount(current.id);
      const session = store.createSession(updated.id);
      setSessionCookie(req, res, session.token, updated);
      res.json({ user: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Google, Discord, GitHub & Twitch OAuth 2.0 (HMAC-signed stateless cookies)
  router.get('/:provider/start', (req, res, next) => {
    const provider = String(req.params.provider ?? '');
    if (!isSocialOAuthProvider(provider)) {
      next();
      return;
    }
    const spec = OAUTH_PROVIDER_SPECS[provider];
    const { clientId, clientSecret } = getProviderCredentials(provider, env as EnvRecord);
    const configured = Boolean(clientId && clientSecret);
    const rawMode = String(req.query.mode ?? 'login');
    const mode: 'login' | 'register' | 'link' =
      rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
    const wantsJson = req.query.format === 'json';
    const currentUser = getAuthenticatedUser(req);

    if (mode === 'link' && !currentUser) {
      if (wantsJson) {
        res.status(401).json({ error: `Sign in first before linking your ${spec.label} account.` });
      } else {
        res.redirect(
          '/?auth_error=' + encodeURIComponent(`Sign in first before linking ${spec.label}.`),
        );
      }
      return;
    }

    if (!configured) {
      if (wantsJson) {
        res.status(503).json({
          configured: false,
          sandboxModeAvailable: env.NODE_ENV !== 'production',
          error: `${spec.label} OAuth credentials (${spec.clientIdKey} / ${spec.clientSecretKey}) are not configured.`,
        });
      } else {
        res.redirect(`/?auth_oauth=${provider}&mode=${encodeURIComponent(mode)}`);
      }
      return;
    }

    const redirectUri = resolveProviderRedirectUri(
      provider,
      getRequestOrigin(req),
      env as EnvRecord,
    );
    const state = crypto.randomBytes(24).toString('hex');
    const stateToken = signHmacCookieSync(
      {
        provider,
        state,
        mode,
        linkUserId: mode === 'link' ? (currentUser?.id ?? null) : null,
        redirectUri,
        exp: Date.now() + OAUTH_STATE_TTL_MS,
      } satisfies HmacOAuthStateEnvelope,
      signingSecret,
    );
    res.setHeader(
      'Set-Cookie',
      buildCookieStr(req, OAUTH_STATE_COOKIE_NAME, stateToken, Math.floor(OAUTH_STATE_TTL_MS / 1000)),
    );
    const authorizeUrl = buildProviderAuthorizeUrl(provider, clientId, redirectUri, state);
    if (wantsJson) {
      res.json({ configured: true, provider, authorizeUrl, state, mode });
      return;
    }
    res.redirect(authorizeUrl);
  });

  router.get('/:provider/callback', async (req, res, next) => {
    const provider = String(req.params.provider ?? '');
    if (!isSocialOAuthProvider(provider)) {
      next();
      return;
    }
    const spec = OAUTH_PROVIDER_SPECS[provider];
    const clearState = buildCookieStr(req, OAUTH_STATE_COOKIE_NAME, '', 0);
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    if (errorParam) {
      const desc =
        typeof req.query.error_description === 'string'
          ? req.query.error_description
          : `${spec.label} authorization cancelled (${errorParam}).`;
      res.setHeader('Set-Cookie', clearState);
      res.redirect(`/?auth_error=${encodeURIComponent(desc)}`);
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const pending = verifyHmacCookieSync<HmacOAuthStateEnvelope>(
      cookies[OAUTH_STATE_COOKIE_NAME],
      signingSecret,
    );

    if (
      !pending ||
      pending.provider !== provider ||
      pending.exp <= Date.now() ||
      !state ||
      pending.state !== state
    ) {
      res.setHeader('Set-Cookie', clearState);
      res.redirect(
        '/?auth_error=' +
          encodeURIComponent(`${spec.label} sign-in session expired or failed HMAC state verification.`),
      );
      return;
    }

    const { clientId, clientSecret } = getProviderCredentials(provider, env as EnvRecord);
    if (!code || !clientId || !clientSecret) {
      res.setHeader('Set-Cookie', clearState);
      res.redirect(
        '/?auth_error=' +
          encodeURIComponent(`Missing ${spec.label} authorization code or server OAuth credentials.`),
      );
      return;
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
      const user = store.authenticateOrLinkSocialAccount({
        provider,
        providerUserId: profile.providerUserId,
        displayName: profile.displayName,
        username: profile.username,
        email: profile.email,
        emailVerified: profile.emailVerified,
        avatarUrl: profile.avatarUrl,
        sandboxMode: false,
        mode: pending.mode,
        linkUserId: pending.linkUserId,
      });
      const session = store.createSession(user.id);
      const sessionCookieStr = buildCookieStr(
        req,
        SESSION_COOKIE_NAME,
        signHmacCookieSync(
          { sid: session.token, user, exp: Date.now() + SESSION_TTL_MS } satisfies HmacSessionEnvelope,
          signingSecret,
        ),
        Math.floor(SESSION_TTL_MS / 1000),
      );
      res.setHeader('Set-Cookie', [clearState, sessionCookieStr]);
      const statusFlag = pending.mode === 'link' ? `${provider}_linked` : `${provider}_connected`;
      res.redirect(`/?auth_status=${statusFlag}`);
    } catch (err) {
      res.setHeader('Set-Cookie', clearState);
      const msg = err instanceof AuthError || err instanceof Error ? err.message : `${spec.label} sign-in failed.`;
      res.redirect(`/?auth_error=${encodeURIComponent(msg)}`);
    }
  });

  router.post('/:provider/sandbox', (req, res, next) => {
    const provider = String(req.params.provider ?? '');
    if (!isSocialOAuthProvider(provider)) {
      next();
      return;
    }
    try {
      const spec = OAUTH_PROVIDER_SPECS[provider];
      const { clientId, clientSecret } = getProviderCredentials(provider, env as EnvRecord);
      if ((clientId && clientSecret) || env.NODE_ENV === 'production') {
        throw new AuthError(
          `${spec.label} Sandbox mode is disabled because live ${spec.label} OAuth credentials are configured.`,
          403,
        );
      }
      const body = req.body ?? {};
      const displayName = sanitizeDisplayName(String(body.displayName ?? ''));
      if (displayName.length < 2) {
        throw new AuthError(`Enter a ${spec.label} Display Name (at least 2 characters).`, 400);
      }
      const rawMode = String(body.mode ?? 'login');
      const mode: 'login' | 'register' | 'link' =
        rawMode === 'register' || rawMode === 'link' ? rawMode : 'login';
      const currentUser = getAuthenticatedUser(req);
      const providerUserId =
        typeof body.providerUserId === 'string' && body.providerUserId.trim()
          ? body.providerUserId.trim()
          : crypto
              .createHash('sha256')
              .update(`phoenix-${provider}-sandbox:${displayName.toLowerCase()}`)
              .digest('hex')
              .slice(0, 24);
      const user = store.authenticateOrLinkSocialAccount({
        provider,
        providerUserId,
        displayName,
        username: typeof body.username === 'string' ? body.username.trim() : null,
        email: typeof body.email === 'string' && isValidEmail(body.email.trim()) ? body.email.trim().toLowerCase() : null,
        emailVerified: false,
        avatarUrl: null,
        sandboxMode: true,
        mode,
        linkUserId: mode === 'link' ? (currentUser?.id ?? null) : null,
        loadout: body.loadout,
      });
      const session = store.createSession(user.id);
      setSessionCookie(req, res, session.token, user);
      res.json({ user });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/:provider/unlink', (req, res, next) => {
    const provider = String(req.params.provider ?? '');
    if (!isSocialOAuthProvider(provider)) {
      next();
      return;
    }
    try {
      const current = getAuthenticatedUser(req);
      if (!current) {
        throw new AuthError('Please sign in first.', 401);
      }
      const updated = store.unlinkSocialAccount(current.id, provider);
      const session = store.createSession(updated.id);
      setSessionCookie(req, res, session.token, updated);
      res.json({ user: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  return {
    router,
    store,
    getAuthenticatedUser,
  };
}
