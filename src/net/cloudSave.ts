import type {
  CloudSaveData,
  DriverCareerStats,
  RaceDurationId,
  SessionFormat,
  VehicleLoadout,
  WeatherSetting,
} from '../game/types';

export interface CloudSaveResponse {
  save: CloudSaveData | null;
  storage: 'cloudflare-d1' | 'local-file' | 'session-cookie';
}

export interface CloudSavePayload {
  loadout: VehicleLoadout;
  preferredTrackId: string;
  weatherSetting: WeatherSetting;
  sessionFormat: SessionFormat;
  raceDuration: RaceDurationId;
  autoFuel: boolean;
  manualFuelLevel: number | null;
  career: DriverCareerStats;
}

export async function fetchCloudSave(): Promise<CloudSaveResponse> {
  const res = await fetch('/api/cloud-save', {
    method: 'GET',
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  }
  return data as CloudSaveResponse;
}

export async function saveCloudProgress(payload: CloudSavePayload): Promise<CloudSaveResponse> {
  const res = await fetch('/api/cloud-save', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`);
  }
  return data as CloudSaveResponse;
}
