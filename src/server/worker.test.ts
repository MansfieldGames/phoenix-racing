import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { handleApiRequest, type D1DatabaseLike, type Env } from '../../worker.ts';
import { DEFAULT_LOADOUT } from '../game/loadouts.ts';

function createSqliteBackedD1(): D1DatabaseLike {
  const sqlite = new DatabaseSync(':memory:');
  const migrationSql = fs.readFileSync('migrations/0001_cloud_saves.sql', 'utf-8');
  sqlite.exec(migrationSql);

  return {
    prepare(query: string) {
      let bound: unknown[] = [];
      const stmtApi = {
        bind(...values: unknown[]) {
          bound = values;
          return stmtApi;
        },
        async first<T = Record<string, unknown>>() {
          const row = sqlite.prepare(query).get(...(bound as any[]));
          return (row ?? null) as T | null;
        },
        async all<T = Record<string, unknown>>() {
          const rows = sqlite.prepare(query).all(...(bound as any[]));
          return { results: rows as T[] };
        },
        async run() {
          sqlite.prepare(query).run(...(bound as any[]));
          return { success: true };
        },
      };
      return stmtApi;
    },
  };
}

function extractCookies(res: Response): string {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

test('Cloudflare Worker handles live EOS OAuth 2.0 flow and blocks sandbox', async () => {
  const env: Env = {
    EOS_CLIENT_ID: 'xyza7891test',
    EOS_CLIENT_SECRET: 'worker-eos-secret',
    EOS_DEPLOYMENT_ID: 'dep-cf-01',
    EOS_SCOPES: 'basic_profile, Online_Presence, Friends, Country',
  };

  // Config reports live OAuth 2.0 and normalized scopes
  const meResp = await handleApiRequest(new Request('https://phoenix-racing.workers.dev/api/auth/me'), env);
  assert.equal(meResp.status, 200);
  const meJson = (await meResp.json()) as any;
  assert.equal(meJson.user, null);
  assert.equal(meJson.eos.configured, true);
  assert.equal(meJson.eos.sandboxModeAvailable, false);
  assert.deepEqual(meJson.eos.scopes, ['basic_profile', 'presence', 'friends_list', 'country']);

  // Start OAuth flow
  const startResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/epic/start?mode=login&format=json'),
    env,
  );
  assert.equal(startResp.status, 200);
  const startJson = (await startResp.json()) as { authorizeUrl: string; state: string };
  assert.ok(startJson.authorizeUrl.startsWith('https://www.epicgames.com/id/authorize?'));
  const stateCookie = extractCookies(startResp);
  assert.ok(stateCookie.includes('phx_eos_state='));

  // Callback with mocked Epic token + userInfo
  const mockFetch: typeof fetch = async (input) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (u.includes('/epic/oauth/v2/token')) {
      return new Response(
        JSON.stringify({ access_token: 'cf-eos-tok', account_id: 'abcdef1234567890abcdef1234567890' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('/epic/oauth/v2/userInfo')) {
      return new Response(
        JSON.stringify({ sub: 'abcdef1234567890abcdef1234567890', preferred_username: 'CloudflareRacer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };

  const cbResp = await handleApiRequest(
    new Request(
      `https://phoenix-racing.workers.dev/api/auth/epic/callback?code=cf-code&state=${encodeURIComponent(startJson.state)}`,
      { headers: { Cookie: stateCookie } },
    ),
    env,
    mockFetch,
  );
  assert.equal(cbResp.status, 302);
  assert.equal(cbResp.headers.get('Location'), '/?auth_status=epic_connected');
  const sessionCookie = extractCookies(cbResp);
  assert.ok(sessionCookie.includes('phx_session='));

  // Verify signed session restores user
  const authedMe = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/me', { headers: { Cookie: sessionCookie } }),
    env,
  );
  const authedJson = (await authedMe.json()) as any;
  assert.equal(authedJson.user.displayName, 'CloudflareRacer');
  assert.equal(authedJson.user.epicAccount.sandboxMode, false);
});

test('Cloudflare Worker handles local register, logout, and login with PBKDF2 + HMAC cookies', async () => {
  const env: Env = { SESSION_SECRET: 'test-worker-signing-key' };

  const regResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'driver@cf.gg',
        password: 'Password123!',
        displayName: 'CF Driver',
        driverCode: 'CFD',
      }),
    }),
    env,
  );
  assert.equal(regResp.status, 201);
  const regCookies = extractCookies(regResp);

  const loginResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: regCookies },
      body: JSON.stringify({ email: 'driver@cf.gg', password: 'Password123!' }),
    }),
    env,
  );
  assert.equal(loginResp.status, 200);
  const loginJson = (await loginResp.json()) as any;
  assert.equal(loginJson.user.displayName, 'CF Driver');
  assert.equal(loginJson.user.driverCode, 'CFD');
});

test('Cloudflare D1 persists users, cloud saves, career stats, and leaderboard entries across sessions', async () => {
  const db = createSqliteBackedD1();
  const env: Env = {
    DB: db,
    SESSION_SECRET: 'd1-integration-secret',
  };

  // Health reports d1Connected = true
  const health = await (
    await handleApiRequest(new Request('https://phoenix-racing.workers.dev/api/health'), env)
  ).json() as any;
  assert.equal(health.d1Connected, true);

  // Register user in D1
  const regResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'd1driver@phoenix.gg',
        password: 'CloudSavePassword99!',
        displayName: 'D1 Racer',
        driverCode: 'D1R',
        loadout: { ...DEFAULT_LOADOUT, chassis: 'formula', raceNumber: 50 },
      }),
    }),
    env,
  );
  assert.equal(regResp.status, 201);
  const regCookie = extractCookies(regResp);

  // Save rich cloud progress (loadout, track, duration, fuel, career stats & personal bests)
  const putResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/cloud-save', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: regCookie },
      body: JSON.stringify({
        loadout: { ...DEFAULT_LOADOUT, chassis: 'gt3', engine: 'v6_tt', raceNumber: 27 },
        preferredTrackId: 'phoenix-golden-crown',
        weatherSetting: 'rainy',
        sessionFormat: 'direct_race',
        raceDuration: 'grand_prix',
        autoFuel: false,
        manualFuelLevel: 64.5,
        career: {
          races: 4,
          wins: 2,
          podiums: 3,
          totalLaps: 24,
          bestLapsByTrack: { 'phoenix-golden-crown': 44120, 'monza-strada': 35110 },
        },
      }),
    }),
    env,
  );
  assert.equal(putResp.status, 200);
  const putJson = (await putResp.json()) as any;
  assert.equal(putJson.storage, 'cloudflare-d1');
  assert.equal(putJson.save.preferredTrackId, 'phoenix-golden-crown');
  assert.equal(putJson.save.career.wins, 2);

  // Simulate signing in from a brand-new device (zero cookies) and restoring full D1 cloud save
  const loginResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'd1driver@phoenix.gg',
        password: 'CloudSavePassword99!',
      }),
    }),
    env,
  );
  assert.equal(loginResp.status, 200);
  const freshDeviceCookie = extractCookies(loginResp);

  const getSaveResp = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/cloud-save', {
      headers: { Cookie: freshDeviceCookie },
    }),
    env,
  );
  assert.equal(getSaveResp.status, 200);
  const getSaveJson = (await getSaveResp.json()) as any;
  assert.equal(getSaveJson.storage, 'cloudflare-d1');
  assert.equal(getSaveJson.save.loadout.chassis, 'gt3');
  assert.equal(getSaveJson.save.loadout.raceNumber, 27);
  assert.equal(getSaveJson.save.preferredTrackId, 'phoenix-golden-crown');
  assert.equal(getSaveJson.save.weatherSetting, 'rainy');
  assert.equal(getSaveJson.save.raceDuration, 'grand_prix');
  assert.equal(getSaveJson.save.autoFuel, false);
  assert.equal(getSaveJson.save.manualFuelLevel, 64.5);
  assert.equal(getSaveJson.save.career.races, 4);
  assert.equal(getSaveJson.save.career.wins, 2);
  assert.equal(getSaveJson.save.career.bestLapsByTrack['phoenix-golden-crown'], 44120);

  // Submit leaderboard record to D1 and confirm it persists on GET /api/leaderboard
  const lbPost = await handleApiRequest(
    new Request('https://phoenix-racing.workers.dev/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: freshDeviceCookie },
      body: JSON.stringify({
        trackId: 'phoenix-golden-crown',
        bestLapMs: 39900,
        totalTimeMs: 121000,
        chassis: 'gt3',
        engine: 'v6_tt',
        tires: 'soft',
      }),
    }),
    env,
  );
  assert.equal(lbPost.status, 201);

  const lbGet = await (
    await handleApiRequest(
      new Request('https://phoenix-racing.workers.dev/api/leaderboard?trackId=phoenix-golden-crown'),
      env,
    )
  ).json() as any;
  assert.equal(lbGet.entries[0].playerName, 'D1 Racer');
  assert.equal(lbGet.entries[0].bestLapMs, 39900);
});
