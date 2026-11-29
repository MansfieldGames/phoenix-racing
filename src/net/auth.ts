import type { AuthUser, EosConfigSummary, VehicleLoadout } from '../game/types';

export interface AuthSessionResponse {
  user: AuthUser | null;
  eos: EosConfigSummary;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof data?.error === 'string' && data.error.trim().length > 0
        ? data.error
        : `Request failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  return requestJson<AuthSessionResponse>('/api/auth/me', { method: 'GET' });
}

export async function registerAccount(payload: {
  email: string;
  password: string;
  displayName: string;
  driverCode?: string;
  loadout?: VehicleLoadout;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function logoutAccount(): Promise<void> {
  await requestJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function updateDriverProfile(patch: {
  displayName?: string;
  driverCode?: string;
  loadout?: VehicleLoadout;
  preferredTrackId?: string;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.user;
}

export function getEpicOAuthStartUrl(mode: 'login' | 'register' | 'link'): string {
  return `/api/auth/epic/start?mode=${encodeURIComponent(mode)}`;
}

export async function authenticateEpicSandbox(payload: {
  displayName: string;
  epicAccountId?: string;
  mode: 'login' | 'register' | 'link';
  loadout?: VehicleLoadout;
}): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/epic/sandbox', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function unlinkEpicAccount(): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/epic/unlink', {
    method: 'POST',
    body: JSON.stringify({}),
  });
  return data.user;
}
