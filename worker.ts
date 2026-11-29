import type {
  AuthUser,
  EosConfigSummary,
  LeaderboardEntry,
} from './src/game/types.ts';
import { TRACKS } from './src/game/tracks.ts';
import { sortLeaderboardEntries } from './src/game/physics.ts';

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS?: AssetsFetcher;
  EOS_CLIENT_ID?: string;
  EOS_CLIENT_SECRET?: string;
  EOS_DEPLOYMENT_ID?: string;
  EOS_REDIRECT_URI?: string;
  EOS_SCOPES?: string;
  SESSION_SECRET?: string;
  APP_URL?: string;
}

const SESSION_COOKIE = 'phx_session';
const OAUTH_STATE_COOKIE = 'phx_eos_state';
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
  // Deterministic non-empty key only when no Worker secrets are configured yet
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
  state: string;
  mode: 'login' | 'register' | 'link';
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

  const readSessionUser = async (): Promise<AuthUser | null> => {
    const envl = await verifyPayload<SessionEnvelope>(cookies[SESSION_COOKIE], secret);
    if (!envl || envl.exp <= Date.now()) return null;
    return envl.user;
  };

  const makeSessionCookie = async (user: AuthUser): Promise<string> => {
    const token = await signPayload(
      { user, exp: Date.now() + SESSION_TTL_SEC * 1000 } satisfies SessionEnvelope,
      secret,
    );
    return buildCookieHeader(SESSION_COOKIE, token, SESSION_TTL_SEC, isHttps);
  };

  // Health & Rooms
  if (pathname === '/api/health' && method === 'GET') {
    return jsonResponse({ ok: true, runtime: 'cloudflare-workers', tracks: TRACKS.length });
  }
  if (pathname === '/api/rooms' && method === 'GET') {
    return jsonResponse({ rooms: [] });
  }

  // Leaderboard
  if (pathname === '/api/leaderboard' && method === 'GET') {
    const trackId = url.searchParams.get('trackId') || 'all';
    const all = buildSeedLeaderboard();
    const filtered = trackId === 'all' ? all : all.filter((e) => e.trackId === trackId);
    return jsonResponse({ entries: sortLeaderboardEntries(filtered).slice(0, 50), total: filtered.length });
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
      ...(user ? { userId: user.id, authProvider: user.epicAccount ? 'epic' : user.authProvider } : {}),
    };
    const trackEntries = sortLeaderboardEntries([
      ...buildSeedLeaderboard().filter((e) => e.trackId === trackId),
      entry,
    ]);
    const rank = trackEntries.findIndex((e) => e.id === entry.id) + 1;
    return jsonResponse({ entry, rank }, 201);
  }

  // Auth: Session & EOS Config
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = await readSessionUser();
    return jsonResponse({ user, eos: buildEosSummary(url, env) });
  }
  if (pathname === '/api/auth/epic/config' && method === 'GET') {
    return jsonResponse(buildEosSummary(url, env));
  }

  // Auth: Local Register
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
    const user: AuthUser = {
      id: `usr_${randomHex(8)}`,
      email,
      displayName,
      driverCode: sanitizeDriverCode(typeof body.driverCode === 'string' ? body.driverCode : undefined, displayName),
      authProvider: 'local',
      hasPassword: true,
      epicAccount: null,
      loadout: (body.loadout as AuthUser['loadout']) ?? null,
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };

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
      loadout: body.loadout ? (body.loadout as AuthUser['loadout']) : current.loadout,
      preferredTrackId:
        typeof body.preferredTrackId === 'string' &&
        TRACKS.some((t) => t.id === body.preferredTrackId)
          ? body.preferredTrackId
          : current.preferredTrackId,
    };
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

    const user: AuthUser =
      pending.mode === 'link' && existingSession
        ? {
            ...existingSession,
            epicAccount: {
              accountId,
              displayName: resolvedName,
              deploymentId: tokenJson.deployment_id || deploymentId || null,
              linkedAt: now,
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
    if (!current.hasPassword || !current.email) {
      return jsonResponse(
        { error: 'Cannot unlink Epic Online Services because no email & password login is set for this account.' },
        400,
      );
    }
    const updated: AuthUser = { ...current, epicAccount: null, authProvider: 'local' };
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
      loadout: (body.loadout as AuthUser['loadout']) ?? null,
      preferredTrackId: null,
      createdAt: now,
      lastLoginAt: now,
    };
    return jsonResponse({ user }, 200, [await makeSessionCookie(user)]);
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
