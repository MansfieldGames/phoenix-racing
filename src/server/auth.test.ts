import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { DEFAULT_LOADOUT } from '../game/loadouts.ts';
import { createAuthRouter, SESSION_COOKIE_NAME } from './auth.ts';

async function startTestAuthServer(options: {
  env: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'phoenix-auth-test-'));
  const app = express();
  app.use(express.json());
  const bundle = createAuthRouter({
    dataDir: tmpDir,
    env: options.env,
    fetchImpl: options.fetchImpl,
  });
  app.use('/api/auth', bundle.router);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    tmpDir,
    store: bundle.store,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = raw.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  assert.ok(match, `expected ${SESSION_COOKIE_NAME} cookie in Set-Cookie header: ${raw}`);
  return `${SESSION_COOKIE_NAME}=${match[1]}`;
}

test('local register, login, session persistence, profile sync, and logout', async () => {
  const ctx = await startTestAuthServer({ env: { NODE_ENV: 'development' } });
  try {
    // Register new driver
    const regResp = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'Elena.Vance@PhoenixRacing.gg',
        password: 'TurboPassword123!',
        displayName: 'E. Vance',
        driverCode: 'VAN',
        loadout: { ...DEFAULT_LOADOUT, chassis: 'formula', raceNumber: 44 },
      }),
    });
    assert.equal(regResp.status, 201);
    const cookie = extractSessionCookie(regResp);
    const regJson = (await regResp.json()) as { user: any };
    assert.equal(regJson.user.email, 'elena.vance@phoenixracing.gg');
    assert.equal(regJson.user.displayName, 'E. Vance');
    assert.equal(regJson.user.driverCode, 'VAN');
    assert.equal(regJson.user.hasPassword, true);
    assert.equal(regJson.user.loadout.chassis, 'formula');
    assert.equal(regJson.user.loadout.raceNumber, 44);

    // Ensure password is never stored in plaintext on disk
    const rawUsersFile = fs.readFileSync(path.join(ctx.tmpDir, 'users.json'), 'utf-8');
    assert.ok(!rawUsersFile.includes('TurboPassword123!'), 'plaintext password must never be saved');

    // Duplicate email rejected
    const dupResp = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'elena.vance@phoenixracing.gg',
        password: 'AnotherPassword123!',
        displayName: 'Duplicate Driver',
      }),
    });
    assert.equal(dupResp.status, 409);

    // Session restores via /api/auth/me
    const meResp = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(meResp.status, 200);
    const meJson = (await meResp.json()) as { user: any; eos: any };
    assert.equal(meJson.user.id, regJson.user.id);
    assert.equal(meJson.eos.configured, false);
    assert.equal(meJson.eos.sandboxModeAvailable, true);

    // Update profile & garage loadout
    const patchResp = await fetch(`${ctx.baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        displayName: 'Elena Apex',
        driverCode: 'APX',
        preferredTrackId: 'kyoto-midnight',
      }),
    });
    assert.equal(patchResp.status, 200);
    const patchJson = (await patchResp.json()) as { user: any };
    assert.equal(patchJson.user.displayName, 'Elena Apex');
    assert.equal(patchJson.user.driverCode, 'APX');
    assert.equal(patchJson.user.preferredTrackId, 'kyoto-midnight');

    // Logout clears session
    const logoutResp = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutResp.status, 200);

    const meAfterLogout = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    const afterJson = (await meAfterLogout.json()) as { user: any };
    assert.equal(afterJson.user, null);

    // Wrong password rejected; valid password logs back in
    const badLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'elena.vance@phoenixracing.gg',
        password: 'WrongPassword!',
      }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'elena.vance@phoenixracing.gg',
        password: 'TurboPassword123!',
      }),
    });
    assert.equal(goodLogin.status, 200);
    const loginJson = (await goodLogin.json()) as { user: any };
    assert.equal(loginJson.user.displayName, 'Elena Apex');
  } finally {
    await ctx.close();
  }
});

test('Epic Online Services (EOS) live OAuth 2.0 flow exchanges code, fetches profile, and blocks sandbox', async () => {
  const recordedCalls: Array<{ url: string; method: string; authHeader: string | null; body?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    recordedCalls.push({
      url,
      method: init?.method ?? 'GET',
      authHeader: headers.get('authorization'),
      body: typeof init?.body === 'string' ? init.body : undefined,
    });

    if (url === 'https://api.epicgames.dev/epic/oauth/v2/token') {
      return new Response(
        JSON.stringify({
          access_token: 'eos-live-access-token-xyz',
          account_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          deployment_id: 'dep-phoenix-prod-01',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url === 'https://api.epicgames.dev/epic/oauth/v2/userInfo') {
      return new Response(
        JSON.stringify({
          sub: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          preferred_username: 'EpicPhoenixPro',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    throw new Error(`Unexpected upstream URL: ${url}`);
  };

  const ctx = await startTestAuthServer({
    env: {
      NODE_ENV: 'development',
      EOS_CLIENT_ID: 'xyza7891testclient',
      EOS_CLIENT_SECRET: 'super-secret-eos-key',
      EOS_DEPLOYMENT_ID: 'dep-phoenix-prod-01',
      EOS_SCOPES: 'basic_profile openid',
    },
    fetchImpl: mockFetch,
  });

  try {
    // Config advertises live EOS and disables sandbox
    const cfgResp = await fetch(`${ctx.baseUrl}/api/auth/epic/config`);
    const cfg = (await cfgResp.json()) as any;
    assert.equal(cfg.configured, true);
    assert.equal(cfg.deploymentIdConfigured, true);
    assert.equal(cfg.sandboxModeAvailable, false);
    assert.deepEqual(cfg.scopes, ['basic_profile', 'openid']);

    // Sandbox endpoint must reject when live credentials are active
    const blockedSandbox = await fetch(`${ctx.baseUrl}/api/auth/epic/sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'ShouldFail', mode: 'login' }),
    });
    assert.equal(blockedSandbox.status, 403);

    // Start OAuth flow
    const startResp = await fetch(`${ctx.baseUrl}/api/auth/epic/start?mode=login&format=json`);
    assert.equal(startResp.status, 200);
    const startJson = (await startResp.json()) as {
      configured: boolean;
      authorizeUrl: string;
      state: string;
    };
    assert.equal(startJson.configured, true);
    const authUrl = new URL(startJson.authorizeUrl);
    assert.equal(authUrl.origin + authUrl.pathname, 'https://www.epicgames.com/id/authorize');
    assert.equal(authUrl.searchParams.get('client_id'), 'xyza7891testclient');
    assert.equal(authUrl.searchParams.get('response_type'), 'code');
    assert.equal(authUrl.searchParams.get('scope'), 'basic_profile openid');
    assert.equal(authUrl.searchParams.get('state'), startJson.state);

    // Simulate Epic callback redirect (don't follow redirect so we inspect headers + location)
    const cbResp = await fetch(
      `${ctx.baseUrl}/api/auth/epic/callback?code=epic-auth-code-999&state=${encodeURIComponent(startJson.state)}`,
      { redirect: 'manual' },
    );
    assert.equal(cbResp.status, 302);
    assert.equal(cbResp.headers.get('location'), '/?auth_status=epic_connected');
    const cookie = extractSessionCookie(cbResp);

    // Verify upstream Basic Auth + deployment_id + Bearer userInfo
    assert.equal(recordedCalls.length, 2);
    const expectedBasic = `Basic ${Buffer.from('xyza7891testclient:super-secret-eos-key').toString('base64')}`;
    assert.equal(recordedCalls[0].authHeader, expectedBasic);
    assert.ok(recordedCalls[0].body?.includes('grant_type=authorization_code'));
    assert.ok(recordedCalls[0].body?.includes('code=epic-auth-code-999'));
    assert.ok(recordedCalls[0].body?.includes('deployment_id=dep-phoenix-prod-01'));
    assert.equal(recordedCalls[1].authHeader, 'Bearer eos-live-access-token-xyz');

    // Confirm signed-in session user reflects EOS profile
    const meResp = await fetch(`${ctx.baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    const meJson = (await meResp.json()) as { user: any };
    assert.equal(meJson.user.displayName, 'EpicPhoenixPro');
    assert.equal(meJson.user.authProvider, 'epic');
    assert.equal(meJson.user.hasPassword, false);
    assert.equal(meJson.user.epicAccount.accountId, 'a1b2c3d4e5f60718293a4b5c6d7e8f90');
    assert.equal(meJson.user.epicAccount.sandboxMode, false);

    // Replaying the same CSRF state must fail
    const replayResp = await fetch(
      `${ctx.baseUrl}/api/auth/epic/callback?code=epic-auth-code-999&state=${encodeURIComponent(startJson.state)}`,
      { redirect: 'manual' },
    );
    assert.equal(replayResp.status, 302);
    assert.ok(replayResp.headers.get('location')?.startsWith('/?auth_error='));

    // Unlinking EOS on an EOS-only account without local password must be blocked
    const unlinkBlocked = await fetch(`${ctx.baseUrl}/api/auth/epic/unlink`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(unlinkBlocked.status, 400);
  } finally {
    await ctx.close();
  }
});

test('EOS Dev Sandbox supports sign-in, returning user match, linking to local account, and safe unlinking', async () => {
  const ctx = await startTestAuthServer({ env: { NODE_ENV: 'development' } });
  try {
    // 1. Direct EOS Sandbox registration/sign-in
    const eosReg = await fetch(`${ctx.baseUrl}/api/auth/epic/sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'TurboEpicDriver',
        mode: 'register',
      }),
    });
    assert.equal(eosReg.status, 200);
    const eosRegJson = (await eosReg.json()) as { user: any };
    assert.equal(eosRegJson.user.authProvider, 'epic');
    assert.equal(eosRegJson.user.epicAccount.sandboxMode, true);
    assert.equal(eosRegJson.user.epicAccount.accountId.length, 32);

    // Returning login with same sandbox name resolves same user ID
    const eosLogin = await fetch(`${ctx.baseUrl}/api/auth/epic/sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'TurboEpicDriver',
        mode: 'login',
      }),
    });
    assert.equal(eosLogin.status, 200);
    const eosLoginJson = (await eosLogin.json()) as { user: any };
    assert.equal(eosLoginJson.user.id, eosRegJson.user.id);

    // 2. Register a local account and link a distinct Epic Sandbox account
    const localReg = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'racer@example.com',
        password: 'StrongPassword99!',
        displayName: 'Local Racer',
      }),
    });
    assert.equal(localReg.status, 201);
    const localCookie = extractSessionCookie(localReg);

    // Linking an Epic account already owned by another user must return 409
    const conflictLink = await fetch(`${ctx.baseUrl}/api/auth/epic/sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: localCookie },
      body: JSON.stringify({
        displayName: 'TurboEpicDriver',
        mode: 'link',
      }),
    });
    assert.equal(conflictLink.status, 409);

    // Linking a fresh Epic account succeeds
    const okLink = await fetch(`${ctx.baseUrl}/api/auth/epic/sandbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: localCookie },
      body: JSON.stringify({
        displayName: 'LocalRacerEpic',
        mode: 'link',
      }),
    });
    assert.equal(okLink.status, 200);
    const linkedJson = (await okLink.json()) as { user: any };
    assert.equal(linkedJson.user.email, 'racer@example.com');
    assert.equal(linkedJson.user.epicAccount.displayName, 'LocalRacerEpic');

    // Unlinking succeeds cleanly because local email + password exist
    const unlinkOk = await fetch(`${ctx.baseUrl}/api/auth/epic/unlink`, {
      method: 'POST',
      headers: { Cookie: localCookie },
    });
    assert.equal(unlinkOk.status, 200);
    const unlinkedJson = (await unlinkOk.json()) as { user: any };
    assert.equal(unlinkedJson.user.epicAccount, null);
  } finally {
    await ctx.close();
  }
});

test('Local Express server handles Discord OAuth 2.0 + HMAC state/session cookies', async () => {
  const mockFetch: typeof fetch = async (input) => {
    const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (u.includes('discord.com/api/oauth2/token')) {
      return new Response(JSON.stringify({ access_token: 'node-disc-tok' }), { status: 200 });
    }
    if (u.includes('discord.com/api/users/@me')) {
      return new Response(
        JSON.stringify({
          id: 'disc-node-777',
          username: 'node_discord_racer',
          global_name: 'NodeDiscordRacer',
          email: 'disc@phoenix.gg',
          verified: true,
        }),
        { status: 200 },
      );
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };

  const ctx = await startTestAuthServer({
    env: {
      NODE_ENV: 'development',
      SESSION_SECRET: 'node-test-hmac-key',
      DISCORD_CLIENT_ID: 'node-disc-id',
      DISCORD_CLIENT_SECRET: 'node-disc-sec',
    },
    fetchImpl: mockFetch,
  });

  try {
    const startResp = await fetch(`${ctx.baseUrl}/api/auth/discord/start?mode=login&format=json`);
    assert.equal(startResp.status, 200);
    const startJson = (await startResp.json()) as { state: string; authorizeUrl: string };
    assert.ok(startJson.authorizeUrl.startsWith('https://discord.com/api/oauth2/authorize'));
    const stateSetCookie = startResp.headers.get('set-cookie') ?? '';
    const stateMatch = stateSetCookie.match(/phx_oauth_state=([^;]+)/);
    assert.ok(stateMatch, 'expected HMAC-signed phx_oauth_state cookie');

    const cbResp = await fetch(
      `${ctx.baseUrl}/api/auth/discord/callback?code=dc123&state=${encodeURIComponent(startJson.state)}`,
      {
        headers: { Cookie: `phx_oauth_state=${stateMatch[1]}` },
        redirect: 'manual',
      },
    );
    assert.equal(cbResp.status, 302);
    assert.equal(cbResp.headers.get('location'), '/?auth_status=discord_connected');
    const sessionCookie = extractSessionCookie(cbResp);

    const meResp = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    const meJson = (await meResp.json()) as any;
    assert.equal(meJson.user.authProvider, 'discord');
    assert.equal(meJson.user.displayName, 'NodeDiscordRacer');
    assert.equal(meJson.providers.discord.configured, true);
  } finally {
    await ctx.close();
  }
});
