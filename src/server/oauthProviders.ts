import type {
  AuthProvider,
  AuthUser,
  LinkedOAuthAccount,
  OAuthProviderSummary,
  SocialOAuthProvider,
} from '../game/types.ts';

export const SOCIAL_OAUTH_PROVIDERS: readonly SocialOAuthProvider[] = [
  'google',
  'discord',
  'github',
  'twitch',
];

export interface OAuthProviderSpec {
  id: SocialOAuthProvider;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  extraAuthParams?: Record<string, string>;
  clientIdKey: string;
  clientSecretKey: string;
  redirectUriKey: string;
}

export const OAUTH_PROVIDER_SPECS: Record<SocialOAuthProvider, OAuthProviderSpec> = {
  google: {
    id: 'google',
    label: 'Google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email', 'profile'],
    extraAuthParams: { access_type: 'online', prompt: 'select_account' },
    clientIdKey: 'GOOGLE_CLIENT_ID',
    clientSecretKey: 'GOOGLE_CLIENT_SECRET',
    redirectUriKey: 'GOOGLE_REDIRECT_URI',
  },
  discord: {
    id: 'discord',
    label: 'Discord',
    authorizeUrl: 'https://discord.com/api/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scopes: ['identify', 'email'],
    clientIdKey: 'DISCORD_CLIENT_ID',
    clientSecretKey: 'DISCORD_CLIENT_SECRET',
    redirectUriKey: 'DISCORD_REDIRECT_URI',
  },
  github: {
    id: 'github',
    label: 'GitHub',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scopes: ['read:user', 'user:email'],
    clientIdKey: 'GITHUB_CLIENT_ID',
    clientSecretKey: 'GITHUB_CLIENT_SECRET',
    redirectUriKey: 'GITHUB_REDIRECT_URI',
  },
  twitch: {
    id: 'twitch',
    label: 'Twitch',
    authorizeUrl: 'https://id.twitch.tv/oauth2/authorize',
    tokenUrl: 'https://id.twitch.tv/oauth2/token',
    scopes: ['user:read:email'],
    clientIdKey: 'TWITCH_CLIENT_ID',
    clientSecretKey: 'TWITCH_CLIENT_SECRET',
    redirectUriKey: 'TWITCH_REDIRECT_URI',
  },
};

export interface NormalizedOAuthProfile {
  provider: SocialOAuthProvider;
  providerUserId: string;
  displayName: string;
  username: string | null;
  email: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
}

export type EnvRecord = Record<string, string | undefined>;

export function isSocialOAuthProvider(value: string): value is SocialOAuthProvider {
  return (SOCIAL_OAUTH_PROVIDERS as readonly string[]).includes(value);
}

export function isValidAuthProvider(value: string | null | undefined): value is AuthProvider {
  return (
    value === 'local' ||
    value === 'epic' ||
    (typeof value === 'string' && isSocialOAuthProvider(value))
  );
}

export function getProviderCredentials(
  provider: SocialOAuthProvider,
  env: EnvRecord,
): { clientId: string; clientSecret: string; redirectUriOverride: string } {
  const spec = OAUTH_PROVIDER_SPECS[provider];
  return {
    clientId: (env[spec.clientIdKey] ?? '').trim(),
    clientSecret: (env[spec.clientSecretKey] ?? '').trim(),
    redirectUriOverride: (env[spec.redirectUriKey] ?? '').trim(),
  };
}

export function resolveProviderRedirectUri(
  provider: SocialOAuthProvider,
  origin: string,
  env: EnvRecord,
): string {
  const { redirectUriOverride } = getProviderCredentials(provider, env);
  if (redirectUriOverride) return redirectUriOverride;
  const rawAppUrl = (env.APP_URL ?? '').trim().replace(/\/+$/, '');
  if (rawAppUrl && rawAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(rawAppUrl)) {
    return `${rawAppUrl}/api/auth/${provider}/callback`;
  }
  return `${origin}/api/auth/${provider}/callback`;
}

export function buildAllProviderSummaries(
  origin: string,
  env: EnvRecord,
  allowSandboxWhenUnconfigured = true,
): Record<SocialOAuthProvider, OAuthProviderSummary> {
  const result = {} as Record<SocialOAuthProvider, OAuthProviderSummary>;
  for (const provider of SOCIAL_OAUTH_PROVIDERS) {
    const spec = OAUTH_PROVIDER_SPECS[provider];
    const { clientId, clientSecret } = getProviderCredentials(provider, env);
    const configured = Boolean(clientId && clientSecret);
    result[provider] = {
      provider,
      label: spec.label,
      configured,
      sandboxModeAvailable: !configured && allowSandboxWhenUnconfigured,
      redirectUri: resolveProviderRedirectUri(provider, origin, env),
      scopes: [...spec.scopes],
    };
  }
  return result;
}

export function buildProviderAuthorizeUrl(
  provider: SocialOAuthProvider,
  clientId: string,
  redirectUri: string,
  state: string,
): string {
  const spec = OAUTH_PROVIDER_SPECS[provider];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: spec.scopes.join(' '),
    state,
    ...(spec.extraAuthParams ?? {}),
  });
  return `${spec.authorizeUrl}?${params.toString()}`;
}

export async function exchangeProviderCodeAndProfile(options: {
  provider: SocialOAuthProvider;
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetchFn?: typeof fetch;
}): Promise<NormalizedOAuthProfile> {
  const { provider, code, clientId, clientSecret, redirectUri, fetchFn = fetch } = options;
  const spec = OAUTH_PROVIDER_SPECS[provider];

  const tokenBody = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenResp = await fetchFn(spec.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: tokenBody.toString(),
  });

  if (!tokenResp.ok) {
    throw new Error(`${spec.label} token exchange failed (HTTP ${tokenResp.status}).`);
  }

  const tokenJson = (await tokenResp.json()) as { access_token?: string; error?: string };
  const accessToken = tokenJson.access_token ?? '';
  if (!accessToken) {
    throw new Error(`${spec.label} did not return an access token.`);
  }

  if (provider === 'google') {
    const infoResp = await fetchFn('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoResp.ok) {
      throw new Error(`Google profile lookup failed (HTTP ${infoResp.status}).`);
    }
    const info = (await infoResp.json()) as {
      sub?: string;
      name?: string;
      given_name?: string;
      email?: string;
      email_verified?: boolean;
      picture?: string;
    };
    if (!info.sub) throw new Error('Google did not return an account identifier.');
    const fallbackName = info.email ? info.email.split('@')[0] : `Google_${info.sub.slice(0, 6)}`;
    return {
      provider: 'google',
      providerUserId: info.sub,
      displayName: info.name || info.given_name || fallbackName,
      username: info.email ? info.email.split('@')[0] : null,
      email: info.email ? info.email.trim().toLowerCase() : null,
      emailVerified: Boolean(info.email && info.email_verified !== false),
      avatarUrl: typeof info.picture === 'string' && info.picture.length <= 250 ? info.picture : null,
    };
  }

  if (provider === 'discord') {
    const infoResp = await fetchFn('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoResp.ok) {
      throw new Error(`Discord profile lookup failed (HTTP ${infoResp.status}).`);
    }
    const info = (await infoResp.json()) as {
      id?: string;
      username?: string;
      global_name?: string | null;
      email?: string | null;
      verified?: boolean;
      avatar?: string | null;
    };
    if (!info.id) throw new Error('Discord did not return an account identifier.');
    const avatarUrl = info.avatar
      ? `https://cdn.discordapp.com/avatars/${info.id}/${info.avatar}.png`
      : null;
    return {
      provider: 'discord',
      providerUserId: info.id,
      displayName: info.global_name || info.username || `Discord_${info.id.slice(0, 6)}`,
      username: info.username || null,
      email: info.email ? info.email.trim().toLowerCase() : null,
      emailVerified: Boolean(info.email && info.verified),
      avatarUrl,
    };
  }

  if (provider === 'github') {
    const ghHeaders = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Phoenix-Racing',
    };
    const infoResp = await fetchFn('https://api.github.com/user', { headers: ghHeaders });
    if (!infoResp.ok) {
      throw new Error(`GitHub profile lookup failed (HTTP ${infoResp.status}).`);
    }
    const info = (await infoResp.json()) as {
      id?: number | string;
      login?: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string | null;
    };
    if (info.id === undefined || info.id === null) {
      throw new Error('GitHub did not return an account identifier.');
    }
    let email = info.email ? info.email.trim().toLowerCase() : null;
    let emailVerified = false;
    try {
      const emailsResp = await fetchFn('https://api.github.com/user/emails', { headers: ghHeaders });
      if (emailsResp.ok) {
        const list = (await emailsResp.json()) as Array<{
          email?: string;
          primary?: boolean;
          verified?: boolean;
        }>;
        if (Array.isArray(list)) {
          const best =
            list.find((e) => e.primary && e.verified) ??
            list.find((e) => e.verified) ??
            list[0];
          if (best?.email) {
            email = best.email.trim().toLowerCase();
            emailVerified = Boolean(best.verified);
          }
        }
      }
    } catch {
      // Optional user:email fallback
    }
    return {
      provider: 'github',
      providerUserId: String(info.id),
      displayName: info.name || info.login || `GitHub_${String(info.id).slice(0, 6)}`,
      username: info.login || null,
      email,
      emailVerified,
      avatarUrl:
        typeof info.avatar_url === 'string' && info.avatar_url.length <= 250
          ? info.avatar_url
          : null,
    };
  }

  // Twitch
  const infoResp = await fetchFn('https://api.twitch.tv/helix/users', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Client-Id': clientId,
    },
  });
  if (!infoResp.ok) {
    throw new Error(`Twitch profile lookup failed (HTTP ${infoResp.status}).`);
  }
  const payload = (await infoResp.json()) as {
    data?: Array<{
      id?: string;
      login?: string;
      display_name?: string;
      email?: string;
      profile_image_url?: string;
    }>;
  };
  const info = payload.data?.[0];
  if (!info?.id) throw new Error('Twitch did not return an account identifier.');
  return {
    provider: 'twitch',
    providerUserId: info.id,
    displayName: info.display_name || info.login || `Twitch_${info.id.slice(0, 6)}`,
    username: info.login || null,
    email: info.email ? info.email.trim().toLowerCase() : null,
    emailVerified: Boolean(info.email),
    avatarUrl:
      typeof info.profile_image_url === 'string' && info.profile_image_url.length <= 250
        ? info.profile_image_url
        : null,
  };
}

export function countUserSignInMethods(user: AuthUser): number {
  let count = 0;
  if (user.hasPassword && user.email) count += 1;
  if (user.epicAccount) count += 1;
  if (user.linkedAccounts) {
    for (const p of SOCIAL_OAUTH_PROVIDERS) {
      if (user.linkedAccounts[p]) count += 1;
    }
  }
  return count;
}

export function pickRemainingAuthProvider(user: AuthUser): AuthProvider {
  if (user.epicAccount) return 'epic';
  for (const p of SOCIAL_OAUTH_PROVIDERS) {
    if (user.linkedAccounts?.[p]) return p;
  }
  return 'local';
}

export function toLinkedOAuthAccount(
  profile: NormalizedOAuthProfile,
  displayName: string,
  linkedAt: string,
  sandboxMode: boolean,
): LinkedOAuthAccount {
  return {
    provider: profile.provider,
    providerUserId: profile.providerUserId,
    displayName,
    username: profile.username,
    email: profile.email,
    avatarUrl: profile.avatarUrl,
    linkedAt,
    sandboxMode,
  };
}
