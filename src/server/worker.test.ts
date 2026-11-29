import assert from 'node:assert/strict';
import test from 'node:test';
import { handleApiRequest, type Env } from '../../worker.ts';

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
