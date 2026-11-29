import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AuthModal, { type AuthModalInitialView } from './components/AuthModal';
import EsportsHubModal from './components/EsportsHubModal';
import GarageDrawer from './components/GarageDrawer';
import RaceViewport, { type HudSnapshot } from './components/RaceViewport';
import RacingHud from './components/RacingHud';
import RacingPassModal, { XpAwardBanner } from './components/RacingPassModal';
import ReplayHud from './components/ReplayHud';
import SpectatorHud from './components/SpectatorHud';
import StoreModal from './components/StoreModal';
import { PauseModal, QualifyingResultsModal, ResultsModal } from './components/StatusModals';
import TitleOverlay from './components/TitleOverlay';
import TrackLoadingScreen from './components/TrackLoadingScreen';
import { estimateSessionFuel, RACE_DURATION_OPTIONS } from './game/fuel';
import { DEFAULT_LOADOUT } from './game/loadouts';
import { QUALIFYING_DURATION_MS } from './game/qualifying';
import { EMPTY_RACE_FLAG } from './game/raceFlags';
import { BROADCAST_CAMERA_PRESETS } from './game/replay';
import { getTrackDefinition, TRACKS } from './game/tracks';
import type {
  AppScreen,
  AuthUser,
  AwardXpResult,
  BroadcastCameraMode,
  CloudSaveData,
  DriverCareerStats,
  EosConfigSummary,
  OAuthProviderSummary,
  PlayerCameraMode,
  QualifyingSummary,
  RaceDurationId,
  RaceFinishSummary,
  RaceReplayData,
  RacerTelemetry,
  ReplayPlaybackSpeed,
  RoomStatePayload,
  RoomSummary,
  SessionFormat,
  SocialOAuthProvider,
  TireId,
  VehicleLoadout,
  WeatherSetting,
} from './game/types';
import { awardRaceXp, fetchPassData } from './net/store';
import { pickRandomWeather, WEATHER_CYCLE_ORDER } from './game/weather';
import {
  fetchAuthSession,
  getEpicOAuthStartUrl,
  updateDriverProfile,
} from './net/auth';
import { fetchCloudSave, saveCloudProgress } from './net/cloudSave';
import { MultiplayerClient } from './net/multiplayer';
import { VoiceChatManager, type VoiceMode, type VoiceStatusSnapshot } from './net/voiceChat';

const STORAGE_KEY_LOADOUT = 'phoenix_racing_loadout_v1';
const STORAGE_KEY_NAME = 'phoenix_racing_driver_v1';
const STORAGE_KEY_TRACK = 'phoenix_racing_track_v1';
const STORAGE_KEY_WEATHER = 'phoenix_racing_weather_v1';
const STORAGE_KEY_FORMAT = 'phoenix_racing_format_v1';
const STORAGE_KEY_DURATION = 'phoenix_racing_duration_v1';
const STORAGE_KEY_CAREER = 'phoenix_racing_career_v1';

const EMPTY_CAREER_STATS: DriverCareerStats = {
  races: 0,
  wins: 0,
  podiums: 0,
  totalLaps: 0,
  bestLapsByTrack: {},
};

function loadSavedCareer(): DriverCareerStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CAREER);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DriverCareerStats>;
      return {
        races: Number(parsed.races) || 0,
        wins: Number(parsed.wins) || 0,
        podiums: Number(parsed.podiums) || 0,
        totalLaps: Number(parsed.totalLaps) || 0,
        bestLapsByTrack: parsed.bestLapsByTrack ?? {},
      };
    }
  } catch {
    // Ignore storage error
  }
  return { ...EMPTY_CAREER_STATS, bestLapsByTrack: {} };
}

const LEGACY_KEY_LOADOUT = 'apex_circuit_loadout_v1';
const LEGACY_KEY_NAME = 'apex_circuit_driver_v1';
const LEGACY_KEY_TRACK = 'apex_circuit_track_v1';

function loadSavedLoadout(): VehicleLoadout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOADOUT) ?? localStorage.getItem(LEGACY_KEY_LOADOUT);
    if (raw) {
      return { ...DEFAULT_LOADOUT, ...JSON.parse(raw) };
    }
  } catch {
    // Ignore storage parse error
  }
  return DEFAULT_LOADOUT;
}

function loadSavedDriverName(): string {
  try {
    const current = localStorage.getItem(STORAGE_KEY_NAME);
    if (current) return current;
    const legacy = localStorage.getItem(LEGACY_KEY_NAME);
    if (legacy && legacy !== 'Apex Driver') return legacy;
  } catch {
    // Ignore storage access error
  }
  return 'Phoenix Driver';
}

function deriveDriverCode(name: string): string {
  const clean = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (clean.slice(0, 3) || 'PHX').padEnd(3, 'X');
}

const INITIAL_VOICE_STATUS: VoiceStatusSnapshot = {
  micReady: false,
  muted: true,
  deafened: false,
  mode: 'ptt',
  pttHeld: false,
  speaking: false,
  inputLevel: 0,
  peerCount: 0,
  error: null,
};

export default function App() {
  const autostart = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1';
  }, []);

  const [screen, setScreen] = useState<AppScreen>('title');
  const [hubInitialTab, setHubInitialTab] = useState<'rooms' | 'leaderboard' | 'voice'>('rooms');

  const [playerName, setPlayerName] = useState<string>(loadSavedDriverName);
  const [loadout, setLoadout] = useState<VehicleLoadout>(loadSavedLoadout);
  const [trackId, setTrackId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_TRACK) ?? localStorage.getItem(LEGACY_KEY_TRACK);
      return saved && TRACKS.some((t) => t.id === saved) ? saved : TRACKS[0].id;
    } catch {
      return TRACKS[0].id;
    }
  });
  const [weatherSetting, setWeatherSetting] = useState<WeatherSetting>(() => pickRandomWeather());
  const [sessionFormat, setSessionFormat] = useState<SessionFormat>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FORMAT) as SessionFormat | null;
      return saved === 'direct_race' || saved === 'qualifying_race' ? saved : 'qualifying_race';
    } catch {
      return 'qualifying_race';
    }
  });
  const [raceDuration, setRaceDuration] = useState<RaceDurationId>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DURATION) as RaceDurationId | null;
      return saved && RACE_DURATION_OPTIONS.some((o) => o.id === saved) ? saved : 'sprint';
    } catch {
      return 'sprint';
    }
  });
  const [autoFuelEnabled, setAutoFuelEnabled] = useState(true);
  const [manualFuelLevel, setManualFuelLevel] = useState<number | null>(null);

  const fuelEstimate = useMemo(
    () =>
      estimateSessionFuel({
        trackId,
        loadout,
        raceDuration,
        weatherSetting,
        sessionFormat,
        selectedFuel: autoFuelEnabled ? null : manualFuelLevel,
      }),
    [trackId, loadout, raceDuration, weatherSetting, sessionFormat, autoFuelEnabled, manualFuelLevel],
  );

  // Automatically keep session fuel aligned with recommended load whenever auto-fuel is enabled
  const sessionFuelLevel = autoFuelEnabled
    ? fuelEstimate.recommendedFuel
    : fuelEstimate.selectedFuel;

  const handleChangeFuelLevel = useCallback((nextFuel: number) => {
    setAutoFuelEnabled(false);
    setManualFuelLevel(nextFuel);
  }, []);

  const handleToggleAutoFuel = useCallback(
    (enabled: boolean) => {
      setAutoFuelEnabled(enabled);
      if (enabled) {
        setManualFuelLevel(null);
      } else {
        setManualFuelLevel(fuelEstimate.recommendedFuel);
      }
    },
    [fuelEstimate.recommendedFuel],
  );

  const [playerCameraMode, setPlayerCameraMode] = useState<PlayerCameraMode>('chase');
  const [broadcastCameraMode, setBroadcastCameraMode] = useState<BroadcastCameraMode>('tv_crane');
  const [autoDirector, setAutoDirector] = useState(true);
  const [focusedDriverId, setFocusedDriverId] = useState<string | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [raceSessionNonce, setRaceSessionNonce] = useState(1);
  const [qualifyingEndNonce, setQualifyingEndNonce] = useState(0);
  const [startingGridOrder, setStartingGridOrder] = useState<string[] | null>(null);
  const [qualifyingSummary, setQualifyingSummary] = useState<QualifyingSummary | null>(null);
  const [pauseReturnScreen, setPauseReturnScreen] = useState<'playing' | 'qualifying'>('playing');
  const [pitRequested, setPitRequested] = useState(false);
  const [pitTargetTire, setPitTargetTire] = useState<TireId>(() => loadSavedLoadout().tires);

  const [hud, setHud] = useState<HudSnapshot>({
    racers: [],
    localRacer: null,
    focusedRacer: null,
    raceElapsedMs: 0,
    countdownSec: 0,
    isRacing: true,
    autoDirectorReason: null,
    activeWeather: 'sunny',
    weatherWetness: 0,
    weatherGripPct: 100,
    qualifyingRemainingMs: QUALIFYING_DURATION_MS,
    poleTimeMs: null,
    pitServiceProgress: 0,
    pitServiceRemainingMs: 0,
    pitServiceDurationMs: 0,
    inPitEntryZone: false,
    raceFlag: EMPTY_RACE_FLAG,
  });

  const [finishSummary, setFinishSummary] = useState<RaceFinishSummary | null>(null);
  const [replayData, setReplayData] = useState<RaceReplayData | null>(null);
  const [replayTimeMs, setReplayTimeMs] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplayPlaybackSpeed>(1);
  const [replaySeekTarget, setReplaySeekTarget] = useState<{ timeMs: number; nonce: number } | null>(
    null,
  );
  const [loadingOverlay, setLoadingOverlay] = useState<{
    trackId: string;
    mode: 'qualifying' | 'race' | 'broadcast' | 'preview';
    targetScreen: AppScreen;
    startingGridPosition?: number | null;
  } | null>(null);

  // Multiplayer & WebRTC Voice State
  const [wsConnected, setWsConnected] = useState(false);
  const [clientId, setClientId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [activeRoom, setActiveRoom] = useState<RoomStatePayload | null>(null);
  const [onlineRacers, setOnlineRacers] = useState<RacerTelemetry[] | null>(null);
  const [onlinePhase, setOnlinePhase] = useState<RoomSummary['phase'] | null>(null);
  const [onlineElapsedMs, setOnlineElapsedMs] = useState(0);
  const [onlineCountdownSec, setOnlineCountdownSec] = useState(0);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusSnapshot>(INITIAL_VOICE_STATUS);

  // Driver Account & Multi-Provider OAuth Auth State
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [eosConfig, setEosConfig] = useState<EosConfigSummary | null>(null);
  const [oauthProviders, setOauthProviders] = useState<Record<
    SocialOAuthProvider,
    OAuthProviderSummary
  > | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authModalState, setAuthModalState] = useState<{
    view: AuthModalInitialView;
    oauthProvider?: SocialOAuthProvider | null;
    error?: string | null;
    notice?: string | null;
  } | null>(null);

  // Cloudflare D1 Cloud Save & Driver Career State
  const [careerStats, setCareerStats] = useState<DriverCareerStats>(loadSavedCareer);
  const [cloudSaveStatus, setCloudSaveStatus] = useState<{
    syncedAt: string | null;
    syncing: boolean;
    storage: string | null;
  }>({ syncedAt: null, syncing: false, storage: null });
  const lastCloudSaveKeyRef = useRef<string>('');
  const cloudHydratedUserIdRef = useRef<string | null>(null);

  const mpRef = useRef<MultiplayerClient | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const clientIdRef = useRef<string | null>(null);
  const lastSyncedProfileKeyRef = useRef<string>('');

  // Store & Racing Pass modal state
  const [storeOpen, setStoreOpen] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const [hasRacingPass, setHasRacingPass] = useState(false);
  const [xpAwardResult, setXpAwardResult] = useState<AwardXpResult | null>(null);

  useEffect(() => {
    if (!authUser) {
      setHasRacingPass(false);
      return;
    }
    fetchPassData()
      .then((res) => setHasRacingPass(Boolean(res.progress?.isPremium)))
      .catch(() => { /* ignore offline */ });
  }, [authUser]);

  const playerCode = useMemo(
    () => (authUser?.driverCode ? authUser.driverCode : deriveDriverCode(playerName)),
    [authUser?.driverCode, playerName],
  );

  // Hydrate auth session and process any Epic Online Services OAuth redirect status
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const authStatus = params.get('auth_status');
    const authError = params.get('auth_error');
    const authEos = params.get('auth_eos');
    const authOAuth = params.get('auth_oauth');

    if (authStatus || authError || authEos || authOAuth) {
      params.delete('auth_status');
      params.delete('auth_error');
      params.delete('auth_eos');
      params.delete('auth_oauth');
      params.delete('mode');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    fetchAuthSession()
      .then((session) => {
        if (cancelled) return;
        setEosConfig(session.eos);
        if (session.providers) {
          setOauthProviders(session.providers);
        }
        if (session.user) {
          const nextLoadout = session.user.loadout
            ? { ...DEFAULT_LOADOUT, ...session.user.loadout }
            : loadout;
          const nextTrack =
            session.user.preferredTrackId &&
            TRACKS.some((t) => t.id === session.user?.preferredTrackId)
              ? session.user.preferredTrackId
              : trackId;
          lastSyncedProfileKeyRef.current = JSON.stringify({
            id: session.user.id,
            displayName: session.user.displayName,
            loadout: nextLoadout,
            preferredTrackId: nextTrack,
          });
          setAuthUser(session.user);
          setPlayerName(session.user.displayName);
          if (session.user.loadout) {
            setLoadout(nextLoadout);
          }
          if (session.user.preferredTrackId && nextTrack === session.user.preferredTrackId) {
            setTrackId(nextTrack);
          }
        }
        if (authError) {
          setAuthModalState({
            view: session.user ? 'account' : 'login',
            error: authError,
          });
        } else if (authStatus === 'epic_connected') {
          setAuthModalState({
            view: 'account',
            notice: 'Signed in with Epic Online Services (EOS).',
          });
        } else if (authStatus === 'epic_linked') {
          setAuthModalState({
            view: 'account',
            notice: 'Epic Online Services account linked to your driver license.',
          });
        } else if (authEos === 'sandbox') {
          setAuthModalState({ view: 'eos_sandbox' });
        } else if (
          authOAuth === 'google' ||
          authOAuth === 'discord' ||
          authOAuth === 'github' ||
          authOAuth === 'twitch'
        ) {
          setAuthModalState({ view: 'oauth_sandbox', oauthProvider: authOAuth });
        } else if (authStatus && /_(connected|linked)$/.test(authStatus)) {
          const [prov, kind] = authStatus.split('_');
          const label = prov.charAt(0).toUpperCase() + prov.slice(1);
          setAuthModalState({
            view: 'account',
            notice:
              kind === 'linked'
                ? `${label} account linked to your driver license.`
                : `Signed in with ${label}.`,
          });
        }
      })
      .catch(() => {
        // Offline or server unavailable; guest mode remains fully usable
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAuthChange = useCallback(
    (nextUser: AuthUser | null) => {
      setAuthUser(nextUser);
      if (nextUser) {
        const nextLoadout = nextUser.loadout
          ? { ...DEFAULT_LOADOUT, ...nextUser.loadout }
          : loadout;
        const nextTrack =
          nextUser.preferredTrackId && TRACKS.some((t) => t.id === nextUser.preferredTrackId)
            ? nextUser.preferredTrackId
            : trackId;
        lastSyncedProfileKeyRef.current = JSON.stringify({
          id: nextUser.id,
          displayName: nextUser.displayName,
          loadout: nextLoadout,
          preferredTrackId: nextTrack,
        });
        setPlayerName(nextUser.displayName);
        if (nextUser.loadout) {
          setLoadout(nextLoadout);
        }
        if (nextUser.preferredTrackId && nextTrack === nextUser.preferredTrackId) {
          setTrackId(nextTrack);
        }
        mpRef.current?.updateIdentity(nextUser.displayName, nextUser.driverCode, nextLoadout);
        if (autostart) {
          setScreen('playing');
        }
      } else {
        lastSyncedProfileKeyRef.current = '';
        setLoadingOverlay(null);
        setScreen('title');
      }
    },
    [autostart, loadout, trackId],
  );

  const handleOpenAuth = useCallback(
    (requested: 'login' | 'register' | 'account' | 'eos') => {
      if (requested === 'eos') {
        if (eosConfig?.configured) {
          window.location.assign(getEpicOAuthStartUrl(authUser ? 'link' : 'login'));
          return;
        }
        setAuthModalState({ view: 'eos_sandbox' });
        return;
      }
      setAuthModalState({
        view: authUser && requested !== 'account' ? 'account' : requested,
      });
    },
    [authUser, eosConfig],
  );

  const applyCloudSaveSnapshot = useCallback((save: CloudSaveData, storage: string) => {
    const mergedLoadout = { ...DEFAULT_LOADOUT, ...save.loadout };
    const nextTrack = TRACKS.some((t) => t.id === save.preferredTrackId)
      ? save.preferredTrackId
      : TRACKS[0].id;
    lastCloudSaveKeyRef.current = JSON.stringify({
      loadout: mergedLoadout,
      preferredTrackId: nextTrack,
      weatherSetting: save.weatherSetting,
      sessionFormat: save.sessionFormat,
      raceDuration: save.raceDuration,
      autoFuel: save.autoFuel,
      manualFuelLevel: save.manualFuelLevel,
      career: save.career,
    });
    setLoadout(mergedLoadout);
    setTrackId(nextTrack);
    setWeatherSetting(save.weatherSetting);
    setSessionFormat(save.sessionFormat);
    setRaceDuration(save.raceDuration);
    setAutoFuelEnabled(save.autoFuel);
    setManualFuelLevel(save.manualFuelLevel);
    setCareerStats(save.career);
    setCloudSaveStatus({ syncedAt: save.updatedAt, syncing: false, storage });
  }, []);

  // Hydrate Cloudflare D1 Cloud Save whenever a driver signs in
  useEffect(() => {
    if (!authUser) {
      cloudHydratedUserIdRef.current = null;
      lastCloudSaveKeyRef.current = '';
      setCloudSaveStatus({ syncedAt: null, syncing: false, storage: null });
      return;
    }
    if (cloudHydratedUserIdRef.current === authUser.id) return;
    cloudHydratedUserIdRef.current = authUser.id;
    let cancelled = false;

    setCloudSaveStatus((prev) => ({ ...prev, syncing: true }));
    fetchCloudSave()
      .then((res) => {
        if (cancelled) return;
        if (res.save) {
          applyCloudSaveSnapshot(res.save, res.storage);
        } else {
          setCloudSaveStatus({ syncedAt: null, syncing: false, storage: res.storage });
        }
      })
      .catch(() => {
        if (!cancelled) setCloudSaveStatus((prev) => ({ ...prev, syncing: false }));
      });

    return () => {
      cancelled = true;
    };
  }, [authUser, applyCloudSaveSnapshot]);

  const handleSyncCloudNow = useCallback(async () => {
    if (!authUser) return;
    const payload = {
      loadout,
      preferredTrackId: trackId,
      weatherSetting,
      sessionFormat,
      raceDuration,
      autoFuel: autoFuelEnabled,
      manualFuelLevel,
      career: careerStats,
    };
    setCloudSaveStatus((prev) => ({ ...prev, syncing: true }));
    try {
      const res = await saveCloudProgress(payload);
      if (res.save) {
        lastCloudSaveKeyRef.current = JSON.stringify({
          loadout: res.save.loadout,
          preferredTrackId: res.save.preferredTrackId,
          weatherSetting: res.save.weatherSetting,
          sessionFormat: res.save.sessionFormat,
          raceDuration: res.save.raceDuration,
          autoFuel: res.save.autoFuel,
          manualFuelLevel: res.save.manualFuelLevel,
          career: res.save.career,
        });
        setCloudSaveStatus({ syncedAt: res.save.updatedAt, syncing: false, storage: res.storage });
      } else {
        setCloudSaveStatus((prev) => ({ ...prev, syncing: false, storage: res.storage }));
      }
    } catch (err) {
      setCloudSaveStatus((prev) => ({ ...prev, syncing: false }));
      throw err;
    }
  }, [
    authUser,
    loadout,
    trackId,
    weatherSetting,
    sessionFormat,
    raceDuration,
    autoFuelEnabled,
    manualFuelLevel,
    careerStats,
  ]);

  // Auto-save settings, loadout, fuel strategy, and career progress to Cloudflare D1 (debounced)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CAREER, JSON.stringify(careerStats));
    } catch {
      // Ignore storage error
    }
    if (!authUser || cloudHydratedUserIdRef.current !== authUser.id) return;
    const payload = {
      loadout,
      preferredTrackId: trackId,
      weatherSetting,
      sessionFormat,
      raceDuration,
      autoFuel: autoFuelEnabled,
      manualFuelLevel,
      career: careerStats,
    };
    const key = JSON.stringify(payload);
    if (key === lastCloudSaveKeyRef.current) return;

    const timer = window.setTimeout(() => {
      setCloudSaveStatus((prev) => ({ ...prev, syncing: true }));
      void saveCloudProgress(payload)
        .then((res) => {
          lastCloudSaveKeyRef.current = key;
          setCloudSaveStatus({
            syncedAt: res.save?.updatedAt ?? new Date().toISOString(),
            syncing: false,
            storage: res.storage,
          });
        })
        .catch(() => {
          setCloudSaveStatus((prev) => ({ ...prev, syncing: false }));
        });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [
    authUser,
    loadout,
    trackId,
    weatherSetting,
    sessionFormat,
    raceDuration,
    autoFuelEnabled,
    manualFuelLevel,
    careerStats,
  ]);

  // Sync garage loadout, driver callsign, and track preference to signed-in account
  useEffect(() => {
    if (!authUser) return;
    const trimmed = playerName.trim();
    const desiredName = trimmed.length >= 2 ? trimmed : authUser.displayName;
    const nextKey = JSON.stringify({
      id: authUser.id,
      displayName: desiredName,
      loadout,
      preferredTrackId: trackId,
    });
    if (nextKey === lastSyncedProfileKeyRef.current) return;

    const timer = window.setTimeout(() => {
      void updateDriverProfile({
        ...(trimmed.length >= 2 ? { displayName: trimmed } : {}),
        loadout,
        preferredTrackId: trackId,
      })
        .then((updated) => {
          lastSyncedProfileKeyRef.current = JSON.stringify({
            id: updated.id,
            displayName: updated.displayName,
            loadout: updated.loadout ?? loadout,
            preferredTrackId: updated.preferredTrackId ?? trackId,
          });
          setAuthUser((prev) =>
            prev && prev.id === updated.id
              ? {
                  ...prev,
                  displayName: updated.displayName,
                  driverCode: updated.driverCode,
                  loadout: updated.loadout,
                  preferredTrackId: updated.preferredTrackId,
                }
              : prev,
          );
        })
        .catch(() => {
          // Ignore background sync failures while offline
        });
    }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.id, loadout, playerName, trackId]);

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    const mapped =
      screen === 'playing' || screen === 'qualifying'
        ? screen
        : screen === 'qualifying_results'
          ? 'qualifying_results'
          : screen === 'paused'
            ? 'paused'
            : screen === 'gameover'
              ? 'gameover'
              : screen === 'spectating'
                ? 'spectating'
                : screen === 'replay'
                  ? 'replay'
                  : 'title';
    document.body.dataset.state = mapped;
  }, [screen]);

  // Randomize weather whenever the active track changes
  const prevTrackIdRef = useRef(trackId);
  useEffect(() => {
    if (prevTrackIdRef.current !== trackId) {
      prevTrackIdRef.current = trackId;
      setWeatherSetting(pickRandomWeather());
    }
  }, [trackId]);

  // Persist user preferences
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_LOADOUT, JSON.stringify(loadout));
      localStorage.setItem(STORAGE_KEY_NAME, playerName);
      localStorage.setItem(STORAGE_KEY_TRACK, trackId);
      localStorage.setItem(STORAGE_KEY_WEATHER, weatherSetting);
      localStorage.setItem(STORAGE_KEY_FORMAT, sessionFormat);
      localStorage.setItem(STORAGE_KEY_DURATION, raceDuration);
    } catch {
      // Ignore storage quota errors
    }
    mpRef.current?.updateIdentity(playerName, playerCode, loadout);
  }, [loadout, playerName, playerCode, trackId, weatherSetting, sessionFormat, raceDuration]);

  // Keep default pit target compound aligned with garage selection before a race starts
  useEffect(() => {
    if (screen !== 'playing' && screen !== 'paused') {
      setPitTargetTire(loadout.tires);
    }
  }, [loadout.tires, screen]);

  // Initialize WebSocket Multiplayer + WebRTC Voice Chat once
  useEffect(() => {
    const voice = new VoiceChatManager(
      (msg) => mpRef.current?.send(msg),
      (snap) => setVoiceStatus(snap),
    );
    voiceRef.current = voice;

    const mp = new MultiplayerClient(
      { name: playerName, code: playerCode, loadout },
      {
        onStatusChange: (connected, cid) => {
          setWsConnected(connected);
          setClientId(cid);
          clientIdRef.current = cid;
        },
        onRoomsUpdate: (nextRooms) => {
          setRooms(nextRooms);
        },
        onRoomState: (payload) => {
          setActiveRoom(payload);
          setTrackId(payload.room.trackId);
          setOnlinePhase(payload.room.phase);
          setOnlineElapsedMs(payload.raceElapsedMs);
          setOnlineCountdownSec(payload.countdownSec);
          if (payload.racers.length > 0) {
            setOnlineRacers(payload.racers);
          }

          // Connect WebRTC voice peers in this room
          const localId = clientIdRef.current;
          if (localId) {
            const peerIds = payload.participants.map((p) => p.id);
            void voice.connectToPeers(localId, peerIds);
          }

          // If room starts racing while user is in hub, transition to race/spectate
          if (payload.room.phase === 'countdown' || payload.room.phase === 'racing') {
            const me = payload.participants.find((p) => p.id === clientIdRef.current);
            if (me) {
              setScreen((prev) => {
                if (prev === 'hub') {
                  return me.role === 'spectator' ? 'spectating' : 'playing';
                }
                return prev;
              });
            }
          }
        },
        onRaceTick: (tick) => {
          setOnlineRacers(tick.racers);
          setOnlinePhase(tick.phase);
          setOnlineElapsedMs(tick.raceElapsedMs);
          setOnlineCountdownSec(tick.countdownSec);
        },
        onVoiceUpdate: (participantId, micActive, speaking) => {
          setActiveRoom((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              participants: prev.participants.map((p) =>
                p.id === participantId ? { ...p, micActive, speaking } : p,
              ),
            };
          });
        },
        onRtcSignal: (signal) => {
          void voice.handleSignal(signal);
        },
      },
    );
    mpRef.current = mp;
    mp.connect();

    return () => {
      mp.dispose();
      voice.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const launchPlayingGrid = useCallback(() => {
    setFinishSummary(null);
    setReplayData(null);
    setReplayPlaying(false);
    setOnlineRacers(null);
    setPitRequested(false);
    setPitTargetTire(loadout.tires);
    setRaceSessionNonce((n) => n + 1);
    setScreen('playing');
  }, [loadout.tires]);

  const handleStartQualifying = useCallback(
    (targetTrackId: string = trackId) => {
      setFinishSummary(null);
      setReplayData(null);
      setReplayPlaying(false);
      setQualifyingSummary(null);
      setStartingGridOrder(null);
      setOnlineRacers(null);
      setPitRequested(false);
      setLoadingOverlay({
        trackId: targetTrackId,
        mode: 'qualifying',
        targetScreen: 'qualifying',
      });
    },
    [trackId],
  );

  const handleStartDirectRace = useCallback(
    (targetTrackId: string = trackId, keepQualifiedGrid = false) => {
      setFinishSummary(null);
      setReplayData(null);
      setReplayPlaying(false);
      setOnlineRacers(null);
      setPitRequested(false);
      setPitTargetTire(loadout.tires);
      if (!keepQualifiedGrid) {
        setQualifyingSummary(null);
        setStartingGridOrder(null);
      }
      setLoadingOverlay({
        trackId: targetTrackId,
        mode: 'race',
        targetScreen: 'playing',
        startingGridPosition: keepQualifiedGrid ? (qualifyingSummary?.playerGridPosition ?? null) : null,
      });
    },
    [trackId, qualifyingSummary, loadout.tires],
  );

  const handleStartRace = useCallback(() => {
    if (sessionFormat === 'qualifying_race') {
      handleStartQualifying(trackId);
    } else {
      handleStartDirectRace(trackId, false);
    }
  }, [sessionFormat, trackId, handleStartQualifying, handleStartDirectRace]);

  const handleStartRaceFromGrid = useCallback(() => {
    handleStartDirectRace(trackId, true);
  }, [trackId, handleStartDirectRace]);

  const handleQualifyingFinish = useCallback((summary: QualifyingSummary) => {
    setQualifyingSummary(summary);
    setStartingGridOrder(summary.gridOrder);
    setScreen('qualifying_results');
  }, []);

  const handleEndQualifyingEarly = useCallback(() => {
    setScreen('qualifying');
    setQualifyingEndNonce((n) => n + 1);
  }, []);

  const handleStartSpectate = useCallback(() => {
    setFinishSummary(null);
    const broadcastTrackId = activeRoom?.room.trackId ?? 'apex-grand-prix';
    // Join the official live broadcast room if connected to server
    if (wsConnected && mpRef.current) {
      const targetId = activeRoom?.room.id ?? 'PHX-LIVE';
      mpRef.current.send({ type: 'room:join', roomId: targetId, role: 'spectator' });
    }
    setTrackId(broadcastTrackId);
    setLoadingOverlay({
      trackId: broadcastTrackId,
      mode: 'broadcast',
      targetScreen: 'spectating',
    });
  }, [wsConnected, activeRoom]);

  const handleLoadingComplete = useCallback(() => {
    if (!loadingOverlay) return;
    const mode = loadingOverlay.mode;
    setLoadingOverlay(null);
    if (mode === 'qualifying') {
      setScreen('qualifying');
      setRaceSessionNonce((n) => n + 1);
    } else if (mode === 'race') {
      setScreen('playing');
      setRaceSessionNonce((n) => n + 1);
    } else if (mode === 'broadcast') {
      setScreen('spectating');
    }
  }, [loadingOverlay]);

  const handleCycleCamera = useCallback(() => {
    if (screen === 'spectating' || screen === 'replay') {
      const order = BROADCAST_CAMERA_PRESETS.map((preset) => preset.id);
      setBroadcastCameraMode((cur) => order[(order.indexOf(cur) + 1) % order.length]);
    } else {
      const order: PlayerCameraMode[] = ['chase', 'hood', 'far_chase'];
      setPlayerCameraMode((cur) => order[(order.indexOf(cur) + 1) % order.length]);
    }
  }, [screen]);

  const handleCycleWeather = useCallback(() => {
    setWeatherSetting((cur) => {
      const idx = WEATHER_CYCLE_ORDER.indexOf(cur);
      return WEATHER_CYCLE_ORDER[(idx + 1) % WEATHER_CYCLE_ORDER.length];
    });
  }, []);

  const handleTogglePitRequest = useCallback(() => {
    setPitRequested((prev) => !prev);
  }, []);

  const handleClearPitRequest = useCallback(() => {
    setPitRequested(false);
  }, []);

  const handleTogglePause = useCallback(() => {
    setScreen((cur) => {
      if (cur === 'playing' || cur === 'qualifying') {
        setPauseReturnScreen(cur);
        return 'paused';
      }
      if (cur === 'paused') {
        return pauseReturnScreen;
      }
      return cur;
    });
  }, [pauseReturnScreen]);

  const handleToggleMute = useCallback(() => {
    setAudioMuted((m) => !m);
  }, []);

  const handleToggleVoiceMute = useCallback(() => {
    voiceRef.current?.toggleMute();
  }, []);

  const handleToggleVoiceDeafen = useCallback(() => {
    voiceRef.current?.toggleDeafen();
  }, []);

  const handleSetVoiceMode = useCallback((mode: VoiceMode) => {
    voiceRef.current?.setMode(mode);
  }, []);

  const handleVoicePttChange = useCallback((held: boolean) => {
    voiceRef.current?.setPttHeld(held);
  }, []);

  const handleEmitLocalTelemetry = useCallback(
    (telemetry: RacerTelemetry) => {
      if (!activeRoom || !mpRef.current) return;
      const { position: _p, gapToLeaderMs: _g, isLocal: _l, ...rest } = telemetry;
      mpRef.current.send({
        type: 'player:telemetry',
        telemetry: rest,
      });
    },
    [activeRoom],
  );

  const handleRaceFinish = useCallback(
    (summary: RaceFinishSummary, capturedReplay: RaceReplayData | null) => {
      setFinishSummary({
        ...summary,
        qualifiedGridPosition: qualifyingSummary?.playerGridPosition ?? null,
      });
      setReplayData(capturedReplay);
      setReplayTimeMs(0);
      setReplayPlaying(false);
      setReplaySpeed(1);
      setScreen('gameover');

      // Update Driver Career Stats & persist immediately to Cloudflare D1 Cloud Save
      setCareerStats((prev) => {
        const prevBest = prev.bestLapsByTrack[summary.trackId];
        const nextBest =
          Number.isFinite(summary.bestLapMs) &&
          summary.bestLapMs >= 5000 &&
          (prevBest === undefined || summary.bestLapMs < prevBest)
            ? Math.round(summary.bestLapMs)
            : prevBest;
        return {
          races: prev.races + 1,
          wins: prev.wins + (summary.position === 1 ? 1 : 0),
          podiums: prev.podiums + (summary.position <= 3 ? 1 : 0),
          totalLaps: prev.totalLaps + fuelEstimate.laps,
          bestLapsByTrack:
            nextBest !== undefined
              ? { ...prev.bestLapsByTrack, [summary.trackId]: nextBest }
              : prev.bestLapsByTrack,
        };
      });

      // Submit verified lap record to Global Leaderboard API
      fetch('/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: playerName.trim() || 'Phoenix Driver',
          code: playerCode,
          trackId: summary.trackId,
          bestLapMs: summary.bestLapMs,
          totalTimeMs: summary.totalTimeMs,
          chassis: loadout.chassis,
          engine: loadout.engine,
          tires: loadout.tires,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && typeof data.rank === 'number') {
            setFinishSummary((prev) =>
              prev
                ? { ...prev, leaderboardSubmitted: true, leaderboardRank: data.rank }
                : prev,
            );
          }
        })
        .catch(() => {
          // Keep results modal intact even if offline
        });

      // Award XP & Coins via Racing Pass API (best-effort, non-blocking)
      if (authUser) {
        void awardRaceXp({
          position: summary.position,
          totalRacers: summary.totalRacers,
          bestLapMs: summary.bestLapMs ?? null,
          totalLaps: fuelEstimate.laps,
        })
          .then((result) => setXpAwardResult(result))
          .catch(() => { /* ignore offline */ });
      }
    },
    [authUser, playerName, playerCode, loadout.chassis, loadout.engine, loadout.tires, qualifyingSummary, fuelEstimate.laps],
  );

  const handleWatchReplay = useCallback(
    (initialCamera?: BroadcastCameraMode, driverId?: string) => {
      if (!replayData) return;
      setBroadcastCameraMode(initialCamera ?? 'tv_crane');
      setAutoDirector(false);
      setFocusedDriverId(driverId ?? replayData.localDriverId);
      setReplaySpeed(1);
      setReplayTimeMs(0);
      setReplaySeekTarget((prev) => ({ timeMs: 0, nonce: (prev?.nonce ?? 0) + 1 }));
      setReplayPlaying(true);
      setScreen('replay');
    },
    [replayData],
  );

  const handleReplaySeek = useCallback(
    (timeMs: number) => {
      if (!replayData) return;
      const clamped = Math.max(0, Math.min(replayData.durationMs, timeMs));
      setReplayTimeMs(clamped);
      setReplaySeekTarget((prev) => ({ timeMs: clamped, nonce: (prev?.nonce ?? 0) + 1 }));
    },
    [replayData],
  );

  const handleReplayStepBy = useCallback(
    (deltaMs: number) => {
      if (!replayData) return;
      const clamped = Math.max(0, Math.min(replayData.durationMs, replayTimeMs + deltaMs));
      setReplayTimeMs(clamped);
      setReplaySeekTarget((prev) => ({ timeMs: clamped, nonce: (prev?.nonce ?? 0) + 1 }));
    },
    [replayData, replayTimeMs],
  );

  const handleReplayTogglePlay = useCallback(() => {
    if (!replayData) return;
    if (!replayPlaying && replayTimeMs >= replayData.durationMs - 100) {
      setReplayTimeMs(0);
      setReplaySeekTarget((prev) => ({ timeMs: 0, nonce: (prev?.nonce ?? 0) + 1 }));
      setReplayPlaying(true);
      return;
    }
    setReplayPlaying((v) => !v);
  }, [replayData, replayPlaying, replayTimeMs]);

  const handleRestartReplay = useCallback(() => {
    if (!replayData) return;
    setReplayTimeMs(0);
    setReplaySeekTarget((prev) => ({ timeMs: 0, nonce: (prev?.nonce ?? 0) + 1 }));
    setReplayPlaying(true);
  }, [replayData]);

  const handleBackToResults = useCallback(() => {
    setReplayPlaying(false);
    setScreen('gameover');
  }, []);

  const handleNextTrack = useCallback(() => {
    const idx = TRACKS.findIndex((t) => t.id === trackId);
    const next = TRACKS[(idx + 1) % TRACKS.length];
    setTrackId(next.id);
    if (sessionFormat === 'qualifying_race') {
      handleStartQualifying(next.id);
    } else {
      handleStartDirectRace(next.id, false);
    }
  }, [trackId, sessionFormat, handleStartQualifying, handleStartDirectRace]);

  const handleCreateRoom = useCallback((name: string, chosenTrack: string, aiFill: boolean) => {
    setTrackId(chosenTrack);
    mpRef.current?.send({
      type: 'room:create',
      name,
      trackId: chosenTrack,
      aiFill,
      role: 'racer',
    });
  }, []);

  const handleJoinRoom = useCallback(
    (roomId: string, role: 'racer' | 'spectator') => {
      mpRef.current?.send({ type: 'room:join', roomId, role });
      if (role === 'spectator') {
        const matched = rooms.find((r) => r.id === roomId);
        const targetTrack = matched?.trackId ?? trackId;
        setTrackId(targetTrack);
        setLoadingOverlay({
          trackId: targetTrack,
          mode: 'broadcast',
          targetScreen: 'spectating',
        });
      }
    },
    [rooms, trackId],
  );

  const handleLeaveRoom = useCallback(() => {
    mpRef.current?.send({ type: 'room:leave' });
    voiceRef.current?.disconnectAllPeers();
    setActiveRoom(null);
    setOnlineRacers(null);
    setOnlinePhase(null);
  }, []);

  const handleStartRoomRace = useCallback(() => {
    mpRef.current?.send({ type: 'room:start' });
    setLoadingOverlay({
      trackId: activeRoom?.room.trackId ?? trackId,
      mode: 'race',
      targetScreen: 'playing',
    });
  }, [activeRoom, trackId]);

  const currentTrackDef = getTrackDefinition(trackId);
  const requiresAuthGate = !authLoading && !authUser;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0B090A]">
      {/* Core Persistent Three.js 3D Engine Viewport */}
      <RaceViewport
        screen={authUser ? screen : 'title'}
        trackId={trackId}
        raceLaps={fuelEstimate.laps}
        startingFuel={sessionFuelLevel}
        qualifyingFuel={autoFuelEnabled ? fuelEstimate.qualifyingFuel : sessionFuelLevel}
        weatherSetting={weatherSetting}
        playerName={playerName}
        playerCode={playerCode}
        loadout={loadout}
        playerCameraMode={playerCameraMode}
        broadcastCameraMode={broadcastCameraMode}
        autoDirector={autoDirector}
        focusedDriverId={focusedDriverId}
        onSelectFocusDriver={setFocusedDriverId}
        audioMuted={audioMuted}
        raceSessionNonce={raceSessionNonce}
        startingGridOrder={startingGridOrder}
        qualifyingEndNonce={qualifyingEndNonce}
        pitRequested={pitRequested}
        pitTargetTire={pitTargetTire}
        onTogglePitRequest={handleTogglePitRequest}
        onClearPitRequest={handleClearPitRequest}
        onlineRacers={onlineRacers}
        onlinePhase={onlinePhase}
        onlineElapsedMs={onlineElapsedMs}
        onlineCountdownSec={onlineCountdownSec}
        onEmitLocalTelemetry={activeRoom ? handleEmitLocalTelemetry : undefined}
        onHudUpdate={setHud}
        onQualifyingFinish={handleQualifyingFinish}
        onRaceFinish={handleRaceFinish}
        replayData={replayData}
        replayPlaying={replayPlaying}
        replaySpeed={replaySpeed}
        replaySeekTarget={replaySeekTarget}
        onReplayTimeUpdate={setReplayTimeMs}
        onReplayPlayingChange={setReplayPlaying}
        onCycleCamera={handleCycleCamera}
        onCycleWeather={handleCycleWeather}
        onTogglePause={handleTogglePause}
        onToggleMute={handleToggleMute}
        onVoicePttChange={handleVoicePttChange}
      />

      {/* Screen Overlays (locked behind Driver Login / Register gate until signed in) */}
      {authLoading && (
        <div
          className="fixed inset-0 z-50 bg-[#070506]/82 backdrop-blur-xs flex items-center justify-center p-4"
          role="status"
          aria-live="polite"
        >
          <div className="px-6 py-5 rounded-md bg-[#100C0D] border border-orange-100/15 text-center space-y-1.5">
            <div className="font-display font-extrabold text-sm tracking-[0.22em] text-amber-400">
              PHOENIX RACING
            </div>
            <div className="text-xs text-stone-300">Verifying driver license...</div>
          </div>
        </div>
      )}

      {authUser && screen === 'title' && (
        <TitleOverlay
          trackId={trackId}
          sessionFormat={sessionFormat}
          onChangeSessionFormat={setSessionFormat}
          playerName={playerName}
          onPlayerNameChange={setPlayerName}
          loadout={loadout}
          onlineConnected={wsConnected}
          activeRoomCount={rooms.length}
          authUser={authUser}
          authLoading={authLoading}
          authModalOpen={authModalState !== null}
          onOpenAuth={handleOpenAuth}
          onStartRace={handleStartRace}
          onOpenGarage={() => setScreen('garage')}
          onOpenHub={() => {
            setHubInitialTab('rooms');
            setScreen('hub');
          }}
          onOpenStore={() => setStoreOpen(true)}
          onOpenPass={() => setPassOpen(true)}
          onStartSpectate={handleStartSpectate}
        />
      )}

      {authUser && screen === 'garage' && (
        <GarageDrawer
          loadout={loadout}
          onChangeLoadout={setLoadout}
          trackId={trackId}
          onSelectTrack={setTrackId}
          weatherSetting={weatherSetting}
          onChangeWeather={setWeatherSetting}
          sessionFormat={sessionFormat}
          onChangeSessionFormat={setSessionFormat}
          raceDuration={raceDuration}
          onChangeRaceDuration={setRaceDuration}
          sessionFuelLevel={sessionFuelLevel}
          autoFuelEnabled={autoFuelEnabled}
          onChangeFuelLevel={handleChangeFuelLevel}
          onToggleAutoFuel={handleToggleAutoFuel}
          onPreviewTrackLoading={(targetTrackId) =>
            setLoadingOverlay({
              trackId: targetTrackId,
              mode: 'preview',
              targetScreen: 'garage',
            })
          }
          onLaunchRace={handleStartRace}
          onClose={() => setScreen('title')}
          hasRacingPass={hasRacingPass}
          onOpenPass={() => setPassOpen(true)}
        />
      )}

      {screen === 'hub' && (
        <EsportsHubModal
          initialTab={hubInitialTab}
          connected={wsConnected}
          rooms={rooms}
          activeRoom={activeRoom}
          selectedTrackId={trackId}
          voiceStatus={voiceStatus}
          authUser={authUser}
          onOpenAuth={handleOpenAuth}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onStartRoomRace={handleStartRoomRace}
          onRefreshRooms={() => mpRef.current?.send({ type: 'rooms:list' })}
          onToggleVoiceMute={handleToggleVoiceMute}
          onToggleVoiceDeafen={handleToggleVoiceDeafen}
          onSetVoiceMode={handleSetVoiceMode}
          onLaunchBroadcast={handleStartSpectate}
          onClose={() => setScreen('title')}
        />
      )}

      {(screen === 'playing' || screen === 'qualifying') && (
        <RacingHud
          trackId={trackId}
          raceLaps={fuelEstimate.laps}
          sessionMode={screen === 'qualifying' ? 'qualifying' : 'race'}
          qualifyingRemainingMs={hud.qualifyingRemainingMs}
          poleTimeMs={hud.poleTimeMs}
          qualifiedGridPosition={qualifyingSummary?.playerGridPosition ?? null}
          racers={hud.racers}
          localRacer={hud.localRacer}
          raceElapsedMs={hud.raceElapsedMs}
          countdownSec={hud.countdownSec}
          playerCameraMode={playerCameraMode}
          activeWeather={hud.activeWeather}
          weatherSetting={weatherSetting}
          weatherGripPct={hud.weatherGripPct}
          pitRequested={pitRequested}
          pitTargetTire={pitTargetTire}
          pitServiceProgress={hud.pitServiceProgress}
          pitServiceRemainingMs={hud.pitServiceRemainingMs}
          inPitEntryZone={hud.inPitEntryZone}
          raceFlag={hud.raceFlag}
          audioMuted={audioMuted}
          voiceStatus={voiceStatus}
          roomCode={activeRoom?.room.id ?? null}
          onCycleCamera={handleCycleCamera}
          onCycleWeather={handleCycleWeather}
          onTogglePitRequest={handleTogglePitRequest}
          onSelectPitTire={setPitTargetTire}
          onToggleMute={handleToggleMute}
          onToggleVoiceMute={handleToggleVoiceMute}
          onOpenPause={() => {
            setPauseReturnScreen(screen);
            setScreen('paused');
          }}
          onSwitchToSpectate={handleStartSpectate}
          onEndQualifying={screen === 'qualifying' ? handleEndQualifyingEarly : undefined}
        />
      )}

      {screen === 'spectating' && (
        <SpectatorHud
          trackId={trackId}
          racers={hud.racers}
          focusedRacer={hud.focusedRacer}
          raceElapsedMs={hud.raceElapsedMs}
          raceFlag={hud.raceFlag}
          broadcastCameraMode={broadcastCameraMode}
          autoDirector={autoDirector}
          autoDirectorReason={hud.autoDirectorReason}
          audioMuted={audioMuted}
          voiceStatus={voiceStatus}
          roomName={activeRoom?.room.name ?? 'Phoenix World Series — Live Broadcast'}
          onSelectCamera={setBroadcastCameraMode}
          onToggleAutoDirector={() => setAutoDirector((v) => !v)}
          onSelectDriver={(id) => {
            setAutoDirector(false);
            setFocusedDriverId(id);
          }}
          onToggleMute={handleToggleMute}
          onToggleVoiceMute={handleToggleVoiceMute}
          onJoinRace={handleStartRace}
          onExitBroadcast={() => {
            if (activeRoom?.room.isOfficialBroadcast) {
              handleLeaveRoom();
            }
            setScreen('title');
          }}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          trackName={currentTrackDef.name}
          isQualifying={pauseReturnScreen === 'qualifying'}
          onResume={() => setScreen(pauseReturnScreen)}
          onRestart={() => {
            if (pauseReturnScreen === 'qualifying') {
              handleStartQualifying(trackId);
            } else {
              handleStartDirectRace(trackId, startingGridOrder !== null);
            }
          }}
          onLockGridEarly={
            pauseReturnScreen === 'qualifying' ? handleEndQualifyingEarly : undefined
          }
          onOpenGarage={() => setScreen('garage')}
          onExitToTitle={() => setScreen('title')}
        />
      )}

      {screen === 'qualifying_results' && qualifyingSummary && (
        <QualifyingResultsModal
          summary={qualifyingSummary}
          onStartRaceFromGrid={handleStartRaceFromGrid}
          onReQualify={() => handleStartQualifying(trackId)}
          onOpenGarage={() => setScreen('garage')}
          onReturnTitle={() => setScreen('title')}
        />
      )}

      {screen === 'gameover' && finishSummary && (
        <ResultsModal
          summary={finishSummary}
          replayData={replayData}
          onWatchReplay={handleWatchReplay}
          onRaceAgain={handleStartRace}
          onNextTrack={handleNextTrack}
          onOpenLeaderboard={() => {
            setHubInitialTab('leaderboard');
            setScreen('hub');
          }}
          onReturnTitle={() => setScreen('title')}
        />
      )}

      {screen === 'replay' && replayData && (
        <ReplayHud
          replayData={replayData}
          racers={hud.racers}
          focusedRacer={hud.focusedRacer}
          replayTimeMs={replayTimeMs}
          raceFlag={hud.raceFlag}
          isPlaying={replayPlaying}
          playbackSpeed={replaySpeed}
          broadcastCameraMode={broadcastCameraMode}
          autoDirector={autoDirector}
          autoDirectorReason={hud.autoDirectorReason}
          audioMuted={audioMuted}
          onTogglePlay={handleReplayTogglePlay}
          onSeek={handleReplaySeek}
          onStepBy={handleReplayStepBy}
          onRestartReplay={handleRestartReplay}
          onChangeSpeed={setReplaySpeed}
          onSelectCamera={setBroadcastCameraMode}
          onToggleAutoDirector={() => setAutoDirector((v) => !v)}
          onSelectDriver={(id) => {
            setAutoDirector(false);
            setFocusedDriverId(id);
          }}
          onToggleMute={handleToggleMute}
          onBackToResults={handleBackToResults}
        />
      )}

      {loadingOverlay && (
        <TrackLoadingScreen
          trackId={loadingOverlay.trackId}
          loadout={loadout}
          weatherSetting={weatherSetting}
          startingGridPosition={loadingOverlay.startingGridPosition ?? null}
          mode={loadingOverlay.mode}
          onComplete={handleLoadingComplete}
          onSelectTrack={(nextId) => {
            setTrackId(nextId);
            setLoadingOverlay((prev) => (prev ? { ...prev, trackId: nextId } : prev));
          }}
          onLaunchRace={() => {
            setLoadingOverlay(null);
            if (sessionFormat === 'qualifying_race') {
              setScreen('qualifying');
              setRaceSessionNonce((n) => n + 1);
            } else {
              launchPlayingGrid();
            }
          }}
        />
      )}

      {(requiresAuthGate || authModalState) && (
        <AuthModal
          initialView={authModalState?.view ?? 'login'}
          initialOAuthProvider={authModalState?.oauthProvider ?? null}
          initialBannerError={authModalState?.error ?? null}
          initialBannerNotice={authModalState?.notice ?? null}
          required={requiresAuthGate}
          user={authUser}
          eosConfig={eosConfig}
          oauthProviders={oauthProviders}
          currentDriverName={playerName}
          currentLoadout={loadout}
          careerStats={careerStats}
          cloudSaveStatus={cloudSaveStatus}
          onSyncCloudNow={handleSyncCloudNow}
          onAuthChange={handleAuthChange}
          onClose={() => setAuthModalState(null)}
        />
      )}

      {storeOpen && (
        <StoreModal
          authUser={authUser}
          onClose={() => setStoreOpen(false)}
        />
      )}

      {passOpen && (
        <RacingPassModal
          authUser={authUser}
          onClose={() => setPassOpen(false)}
        />
      )}

      {xpAwardResult && (
        <XpAwardBanner
          result={xpAwardResult}
          onDismiss={() => setXpAwardResult(null)}
        />
      )}

      {/* Hidden accessible state anchor for client ID */}
      <span className="sr-only" data-client-id={clientId ?? ''} />
    </main>
  );
}
