import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MotorsportAudioEngine } from '../game/audio';
import { estimateFuelPerLap, getFuelTankCapacity } from '../game/fuel';
import { AI_ROSTER, DEFAULT_LOADOUT } from '../game/loadouts';
import {
  computeAiInput,
  createInitialRacer,
  resolveCarCollisions,
  stepVehiclePhysics,
  updateStandings,
} from '../game/physics';
import {
  createPitServiceTracker,
  isInPitEntryWindow,
  stepPitStopSequence,
  type PitServiceTracker,
} from '../game/pitStop';
import {
  buildQualifyingSummary,
  createQualifyingAiRacer,
  QUALIFYING_DURATION_MS,
  QUALIFYING_LAPS,
  resolveGridIndex,
  sortQualifyingStandings,
} from '../game/qualifying';
import { createRaceFlagController, EMPTY_RACE_FLAG, evaluateRaceFlag } from '../game/raceFlags';
import { RaceReplayRecorder, sampleReplayAtTime } from '../game/replay';
import { getBakedTrack, sampleTrackAt, type BakedTrack } from '../game/tracks';
import { buildTrackWorld, type BuiltTrackScene } from '../game/trackScene';
import type {
  AppScreen,
  BroadcastCameraMode,
  ControlInput,
  PlayerCameraMode,
  QualifyingSummary,
  RaceFinishSummary,
  RaceFlagState,
  RaceReplayData,
  RacerTelemetry,
  ReplayDriverMeta,
  ReplayPlaybackSpeed,
  TireId,
  VehicleLoadout,
  WeatherCondition,
  WeatherSetting,
} from '../game/types';
import { buildVehicleRig, syncVehicleRig, type VehicleRig } from '../game/vehicleMesh';
import { getEffectiveWeatherGrip, resolveWeatherState, type WeatherSpec } from '../game/weather';

export interface HudSnapshot {
  racers: RacerTelemetry[];
  localRacer: RacerTelemetry | null;
  focusedRacer: RacerTelemetry | null;
  raceElapsedMs: number;
  countdownSec: number;
  isRacing: boolean;
  autoDirectorReason: string | null;
  activeWeather: WeatherCondition;
  weatherWetness: number;
  weatherGripPct: number;
  qualifyingRemainingMs: number;
  poleTimeMs: number | null;
  pitServiceProgress: number;
  pitServiceRemainingMs: number;
  pitServiceDurationMs: number;
  inPitEntryZone: boolean;
  raceFlag: RaceFlagState;
}

interface RaceViewportProps {
  screen: AppScreen;
  trackId: string;
  raceLaps: number;
  startingFuel: number;
  qualifyingFuel: number;
  weatherSetting: WeatherSetting;
  playerName: string;
  playerCode: string;
  loadout: VehicleLoadout;
  playerCameraMode: PlayerCameraMode;
  broadcastCameraMode: BroadcastCameraMode;
  autoDirector: boolean;
  focusedDriverId: string | null;
  onSelectFocusDriver: (driverId: string) => void;
  audioMuted: boolean;
  raceSessionNonce: number;
  startingGridOrder: string[] | null;
  qualifyingEndNonce: number;
  pitRequested: boolean;
  pitTargetTire: TireId;
  onTogglePitRequest: () => void;
  onClearPitRequest: () => void;
  onlineRacers: RacerTelemetry[] | null;
  onlinePhase: 'lobby' | 'countdown' | 'racing' | 'finished' | null;
  onlineElapsedMs: number;
  onlineCountdownSec: number;
  onEmitLocalTelemetry?: (telemetry: RacerTelemetry) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onQualifyingFinish: (summary: QualifyingSummary) => void;
  onRaceFinish: (summary: RaceFinishSummary, replay: RaceReplayData | null) => void;
  replayData: RaceReplayData | null;
  replayPlaying: boolean;
  replaySpeed: ReplayPlaybackSpeed;
  replaySeekTarget: { timeMs: number; nonce: number } | null;
  onReplayTimeUpdate: (timeMs: number) => void;
  onReplayPlayingChange: (playing: boolean) => void;
  onCycleCamera: () => void;
  onCycleWeather: () => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onVoicePttChange: (held: boolean) => void;
}

const PARTICLE_POOL_SIZE = 88;
const RAIN_POOL_SIZE = 220;

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _particleColor = new THREE.Color();
const _weatherFogColor = new THREE.Color();
const _weatherTintColor = new THREE.Color();
const _weatherRimColor = new THREE.Color();

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  kind: 'smoke' | 'boost' | 'spray';
}

interface RainDropSlot {
  ox: number;
  oy: number;
  oz: number;
  speed: number;
  length: number;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export default function RaceViewport(props: RaceViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Store latest React props & callbacks in a ref so the WebGL renderer mounts ONCE
  const propsRef = useRef(props);
  propsRef.current = props;

  // Mutable simulation & scene refs accessed from the persistent animation loop
  const trackIdRef = useRef(props.trackId);
  const sessionNonceRef = useRef(props.raceSessionNonce);
  const qualifyingEndNonceRef = useRef(props.qualifyingEndNonce);
  const loadoutJsonRef = useRef(JSON.stringify(props.loadout));
  const lastScreenRef = useRef<AppScreen>(props.screen);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      1900,
    );

    // Mandatory RoomEnvironment PBR studio reflections on every device
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Balanced 3-point warm/cool outdoor racing rig (1 shadow caster max)
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x334155, 0.9);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff5dc, 2.2);
    sunLight.position.set(110, 180, 90);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 520;
    const d = 140;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
    rimLight.position.set(-90, 60, -110);
    scene.add(rimLight);

    // Pooled particle InstancedMesh (zero GC) for tire smoke & nitro sparks
    const particleGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const particleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, PARTICLE_POOL_SIZE);
    particleMesh.frustumCulled = false;
    scene.add(particleMesh);

    const particles: ParticleSlot[] = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.5,
      scale: 0.001,
      kind: 'smoke',
    }));
    let particleCursor = 0;

    function spawnParticle(
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      kind: 'smoke' | 'boost' | 'spray',
    ) {
      const slot = particles[particleCursor];
      particleCursor = (particleCursor + 1) % PARTICLE_POOL_SIZE;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = vx;
      slot.vy = vy;
      slot.vz = vz;
      slot.life = 0;
      slot.maxLife = kind === 'boost' ? 0.28 : kind === 'spray' ? 0.42 : 0.52;
      slot.scale = kind === 'boost' ? 0.55 : kind === 'spray' ? 0.62 : 0.8;
      slot.kind = kind;
    }

    // Zero-GC pooled 3D Rain Streak InstancedMesh (anchored dynamically around active camera)
    const rainGeo = new THREE.BoxGeometry(0.032, 1.5, 0.032);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_POOL_SIZE);
    rainMesh.frustumCulled = false;
    rainMesh.visible = false;
    scene.add(rainMesh);

    const rainDrops: RainDropSlot[] = Array.from({ length: RAIN_POOL_SIZE }, () => ({
      ox: (Math.random() - 0.5) * 44,
      oy: Math.random() * 24 - 2,
      oz: (Math.random() - 0.5) * 44,
      speed: 28 + Math.random() * 14,
      length: 0.75 + Math.random() * 0.7,
    }));

    // Track & Vehicle Rig state
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    let bakedTrack: BakedTrack = getBakedTrack(propsRef.current.trackId);
    let builtTrack: BuiltTrackScene | null = null;
    const vehicleRigs = new Map<string, { rig: VehicleRig; loadoutHash: string }>();

    // Garage showcase rig (separate vehicle displayed on start straight in Garage mode)
    let garageRig: VehicleRig | null = null;
    let garageLoadoutHash = '';

    // Local race simulation, pit service & telemetry replay state
    let localRacers: RacerTelemetry[] = [];
    const pitTrackers = new Map<string, PitServiceTracker>();
    let raceElapsedMs = 0;
    let countdownSec = 0;
    let finishedReported = false;
    let pendingFinish: {
      summary: RaceFinishSummary;
      replay: RaceReplayData | null;
      remainingSec: number;
    } | null = null;
    const raceFlagController = createRaceFlagController();
    let currentRaceFlag: RaceFlagState = EMPTY_RACE_FLAG;
    let lastCountdownInt = -1;
    const replayRecorder = new RaceReplayRecorder();
    let replayCursorMs = 0;
    let lastReplaySeekNonce = -1;
    let lastReplayCapturedAt = -1;
    let replayDriverLookup = new Map<string, ReplayDriverMeta>();

    // Camera state
    let orbitAngle = 0.65;
    let orbitDragging = false;
    let lastPointerX = 0;
    let cameraInitialized = false;
    let autoDirectorTimer = 0;
    let autoDirectorReason: string | null = null;
    let flyoverT = 0.02;

    // Input state (keys tracked on window)
    const keys = new Set<string>();
    const audio = new MotorsportAudioEngine();
    audio.setMuted(propsRef.current.audioMuted);

    // Weather atmosphere transition state
    let dampedWetness = 0;
    let dampedRain = 0;
    let currentSkyCondition: WeatherCondition | null = null;
    let weatherClockMs = 0;

    function applyTrackAtmosphere(track: BakedTrack, skyTexture: THREE.Texture) {
      const p = track.def.palette;
      scene.background = skyTexture;
      scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity);
      sunLight.color.set(p.sunColor);
      sunLight.intensity = p.sunIntensity;
      hemiLight.color.set(p.hemiSky);
      hemiLight.groundColor.set(p.hemiGround);
      hemiLight.intensity = p.hemiIntensity;
      currentSkyCondition = null;
    }

    function updateWeatherAtmosphere(spec: WeatherSpec, dt: number) {
      if (!builtTrack) return;
      const p = bakedTrack.def.palette;
      const damp = 1 - Math.exp(-3.6 * dt);

      dampedWetness += (spec.wetness - dampedWetness) * damp;
      dampedRain += (spec.rainIntensity - dampedRain) * damp;

      // Switch sky dome gradient texture when dominant weather bucket changes
      if (currentSkyCondition !== spec.condition) {
        currentSkyCondition = spec.condition;
        scene.background = builtTrack.skyTextures[spec.condition];
      }

      // Blend fog color & exponential fog density
      if (scene.fog instanceof THREE.FogExp2) {
        _weatherFogColor.set(p.fogColor);
        _weatherTintColor.set(spec.fogTintHex);
        _weatherFogColor.lerp(_weatherTintColor, spec.fogTintWeight);
        scene.fog.color.lerp(_weatherFogColor, damp);
        const targetDensity = p.fogDensity * spec.fogDensityMultiplier;
        scene.fog.density += (targetDensity - scene.fog.density) * damp;
      }

      // Smoothly modulate 3-point outdoor lighting & exposure
      const targetSun = p.sunIntensity * spec.sunIntensityMultiplier;
      const targetHemi = p.hemiIntensity * spec.hemiIntensityMultiplier;
      sunLight.intensity += (targetSun - sunLight.intensity) * damp;
      hemiLight.intensity += (targetHemi - hemiLight.intensity) * damp;

      _weatherRimColor.set(spec.rimLightHex);
      rimLight.color.lerp(_weatherRimColor, damp);
      rimLight.intensity += (spec.rimIntensity - rimLight.intensity) * damp;

      renderer.toneMappingExposure += (spec.exposure - renderer.toneMappingExposure) * damp;

      // Update wet asphalt specular sheen on track ribbon
      builtTrack.applyWeatherSurface(dampedWetness);
    }

    function updateRainParticles(dt: number, rainIntensity: number) {
      if (rainIntensity <= 0.03) {
        rainMesh.visible = false;
        return;
      }
      rainMesh.visible = true;
      rainMat.opacity = 0.14 + rainIntensity * 0.36;

      const camX = camera.position.x;
      const camY = camera.position.y;
      const camZ = camera.position.z;
      const activeCount = Math.floor(RAIN_POOL_SIZE * Math.min(1, rainIntensity));

      for (let i = 0; i < RAIN_POOL_SIZE; i++) {
        if (i >= activeCount) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.0001);
          _dummy.updateMatrix();
          rainMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const drop = rainDrops[i];
        drop.oy -= drop.speed * dt;
        drop.ox -= 4.2 * dt;
        if (drop.oy < -3) {
          drop.oy = 19 + Math.random() * 5;
          drop.ox = (Math.random() - 0.5) * 44;
          drop.oz = (Math.random() - 0.5) * 44;
        }

        _dummy.position.set(camX + drop.ox, camY + drop.oy, camZ + drop.oz);
        _dummy.rotation.set(0, 0, 0.14);
        _dummy.scale.set(1, drop.length * (0.7 + rainIntensity * 0.5), 1);
        _dummy.updateMatrix();
        rainMesh.setMatrixAt(i, _dummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }

    function clearVehicleRigs() {
      for (const entry of vehicleRigs.values()) {
        scene.remove(entry.rig.root);
        entry.rig.dispose();
      }
      vehicleRigs.clear();
    }

    function rebuildTrack(newTrackId: string) {
      if (builtTrack) {
        scene.remove(builtTrack.group);
        builtTrack.dispose();
      }
      bakedTrack = getBakedTrack(newTrackId);
      builtTrack = buildTrackWorld(bakedTrack, maxAnisotropy);
      scene.add(builtTrack.group);
      applyTrackAtmosphere(bakedTrack, builtTrack.skyTexture);

      // Rebuild garage rig with fresh shadow/carbon textures
      if (garageRig) {
        scene.remove(garageRig.root);
        garageRig.dispose();
        garageRig = null;
        garageLoadoutHash = '';
      }
      clearVehicleRigs();
      cameraInitialized = false;
    }

    function resetLocalGrid(withCountdown: boolean) {
      const p = propsRef.current;
      const gridOrder = p.startingGridOrder;
      const racers: RacerTelemetry[] = [];
      const localFuelPerLap = estimateFuelPerLap(bakedTrack, p.loadout, p.weatherSetting);

      // Place local player into earned qualifying grid slot (or P1 pole when racing directly)
      racers.push(
        createInitialRacer({
          id: 'local-player',
          name: p.playerName || 'Phoenix Driver',
          code: p.playerCode || 'PHX',
          isAi: false,
          isLocal: true,
          loadout: p.loadout,
          track: bakedTrack,
          gridIndex: resolveGridIndex('local-player', 0, gridOrder),
          initialFuel: p.startingFuel,
          fuelPerLapEst: localFuelPerLap,
        }),
      );

      AI_ROSTER.forEach((ai, idx) => {
        const aiFuelPerLap = estimateFuelPerLap(bakedTrack, ai.loadout, p.weatherSetting);
        const aiCapacity = getFuelTankCapacity(ai.loadout.chassis);
        const aiStartFuel = Math.min(aiCapacity, Math.max(6, aiFuelPerLap * (p.raceLaps + 0.5)));
        racers.push(
          createInitialRacer({
            id: ai.id,
            name: ai.name,
            code: ai.code,
            isAi: true,
            isLocal: false,
            aiStyle: ai.style,
            loadout: ai.loadout,
            track: bakedTrack,
            gridIndex: resolveGridIndex(ai.id, idx + 1, gridOrder),
            initialFuel: aiStartFuel,
            fuelPerLapEst: aiFuelPerLap,
          }),
        );
      });

      racers.sort((a, b) => a.position - b.position);
      localRacers = racers;
      pitTrackers.clear();
      raceFlagController.reset();
      currentRaceFlag = EMPTY_RACE_FLAG;
      pendingFinish = null;
      raceElapsedMs = 0;
      countdownSec = withCountdown ? 2.4 : 0;
      finishedReported = false;
      lastCountdownInt = Math.ceil(countdownSec);
      cameraInitialized = false;
      replayRecorder.reset(bakedTrack.def.id, bakedTrack.def.name, p.raceLaps, localRacers);
    }

    function resetQualifyingSession() {
      const p = propsRef.current;
      const initialWeather = resolveWeatherState(p.weatherSetting, 0);
      const racers: RacerTelemetry[] = [];
      const localFuelPerLap = estimateFuelPerLap(bakedTrack, p.loadout, p.weatherSetting);

      // Player starts alone on open start straight (grid slot 0) for a clean hot lap
      racers.push(
        createInitialRacer({
          id: 'local-player',
          name: p.playerName || 'Phoenix Driver',
          code: p.playerCode || 'PHX',
          isAi: false,
          isLocal: true,
          loadout: p.loadout,
          track: bakedTrack,
          gridIndex: 0,
          initialFuel: p.qualifyingFuel,
          fuelPerLapEst: localFuelPerLap,
        }),
      );

      // Stagger AI rivals evenly around the circuit with calibrated weather-aware benchmark lap times
      AI_ROSTER.forEach((ai, idx) => {
        const skill = 0.89 + ((idx + 1) % 4) * 0.025;
        racers.push(
          createQualifyingAiRacer({
            id: ai.id,
            name: ai.name,
            code: ai.code,
            aiStyle: ai.style,
            loadout: ai.loadout,
            track: bakedTrack,
            aiIndex: idx,
            totalAi: AI_ROSTER.length,
            skill,
            weather: initialWeather,
          }),
        );
      });

      sortQualifyingStandings(racers);
      localRacers = racers;
      pitTrackers.clear();
      raceFlagController.reset();
      currentRaceFlag = EMPTY_RACE_FLAG;
      pendingFinish = null;
      raceElapsedMs = 0;
      countdownSec = 0;
      finishedReported = false;
      lastCountdownInt = 0;
      cameraInitialized = false;
    }

    function ensureGarageRig() {
      if (!builtTrack) return;
      const hash = JSON.stringify(propsRef.current.loadout);
      if (garageRig && garageLoadoutHash === hash) return;
      if (garageRig) {
        scene.remove(garageRig.root);
        garageRig.dispose();
      }
      garageRig = buildVehicleRig(
        propsRef.current.loadout,
        builtTrack.textures.contactShadowMap,
        builtTrack.textures.carbonBump,
      );
      const showcasePt = sampleTrackAt(bakedTrack, 0.048);
      garageRig.root.position.set(showcasePt.x, showcasePt.y, showcasePt.z);
      garageRig.root.rotation.y = Math.atan2(showcasePt.tx, showcasePt.tz);
      scene.add(garageRig.root);
      garageLoadoutHash = hash;
    }

    function syncRigsForRacers(racers: RacerTelemetry[], elapsedSec: number, hideAll: boolean) {
      if (!builtTrack) return;
      const activeIds = new Set<string>();

      for (const r of racers) {
        activeIds.add(r.id);
        const lHash = JSON.stringify(r.loadout);
        let entry = vehicleRigs.get(r.id);
        if (!entry || entry.loadoutHash !== lHash) {
          if (entry) {
            scene.remove(entry.rig.root);
            entry.rig.dispose();
          }
          const rig = buildVehicleRig(
            r.loadout,
            builtTrack.textures.contactShadowMap,
            builtTrack.textures.carbonBump,
          );
          scene.add(rig.root);
          entry = { rig, loadoutHash: lHash };
          vehicleRigs.set(r.id, entry);
        }
        entry.rig.root.visible = !hideAll;
        if (!hideAll) {
          syncVehicleRig(entry.rig, r, elapsedSec);
        }
      }

      for (const [id, entry] of vehicleRigs.entries()) {
        if (!activeIds.has(id)) {
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          vehicleRigs.delete(id);
        }
      }
    }

    function readPlayerInput(): ControlInput {
      const throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
      const brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
      const left = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
      const right = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
      const drift = keys.has('Space');
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
      return {
        throttle,
        brake,
        steer: left - right,
        drift,
        boost,
      };
    }

    function onKeyDown(e: KeyboardEvent) {
      // Ignore keyboard shortcuts when typing inside inputs
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      const screen = propsRef.current.screen;
      const isDriving = screen === 'playing' || screen === 'qualifying';
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && (isDriving || screen === 'spectating')) {
        e.preventDefault();
      }

      if (!e.repeat) {
        if (e.code === 'KeyC' && (isDriving || screen === 'spectating' || screen === 'replay')) {
          propsRef.current.onCycleCamera();
        } else if (e.code === 'KeyT' && (isDriving || screen === 'spectating')) {
          propsRef.current.onCycleWeather();
        } else if (e.code === 'KeyB' && screen === 'playing') {
          propsRef.current.onTogglePitRequest();
        } else if ((e.code === 'Escape' || e.code === 'KeyP') && (isDriving || screen === 'paused')) {
          propsRef.current.onTogglePause();
        } else if (e.code === 'KeyM' && (isDriving || screen === 'spectating' || screen === 'replay')) {
          propsRef.current.onToggleMute();
        } else if (e.code === 'KeyV') {
          propsRef.current.onVoicePttChange(true);
        }
      }
      keys.add(e.code);
    }

    function onKeyUp(e: KeyboardEvent) {
      keys.delete(e.code);
      if (e.code === 'KeyV') {
        propsRef.current.onVoicePttChange(false);
      }
    }

    function onBlurOrHidden() {
      keys.clear();
      propsRef.current.onVoicePttChange(false);
    }

    function onPointerDown(e: PointerEvent) {
      if (
        propsRef.current.screen === 'garage' ||
        ((propsRef.current.screen === 'spectating' || propsRef.current.screen === 'replay') &&
          propsRef.current.broadcastCameraMode === 'orbit')
      ) {
        orbitDragging = true;
        lastPointerX = e.clientX;
      }
    }
    function onPointerMove(e: PointerEvent) {
      if (!orbitDragging) return;
      const dx = e.clientX - lastPointerX;
      lastPointerX = e.clientX;
      orbitAngle -= dx * 0.008;
    }
    function onPointerUp() {
      orbitDragging = false;
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onBlurOrHidden);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(container);

    // Initial world & AI demo grid build
    rebuildTrack(propsRef.current.trackId);
    resetLocalGrid(false);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Frame pacing loop (rAF on GPU, afterDraw fenceSync on software WebGL)
    let frameId = 0;
    let disposed = false;
    let lastTimestamp = performance.now();
    let hudEmitTimer = 0;
    let netEmitTimer = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function updateCameraRig(
      screen: AppScreen,
      dt: number,
      elapsedSec: number,
      activeRacers: RacerTelemetry[],
      focusRacer: RacerTelemetry | null,
    ) {
      const p = propsRef.current;
      const dampPos = 1 - Math.exp(-7.5 * dt);
      const dampLook = 1 - Math.exp(-11 * dt);

      if (screen === 'garage') {
        const showcasePt = sampleTrackAt(bakedTrack, 0.048);
        if (!orbitDragging) {
          orbitAngle += dt * 0.34;
        }
        const radius = 8.4;
        // Shift car slightly left of center so the right customization drawer never covers it
        _desiredCamPos.set(
          showcasePt.x + Math.sin(orbitAngle) * radius,
          showcasePt.y + 2.75,
          showcasePt.z + Math.cos(orbitAngle) * radius,
        );
        _desiredLookAt.set(
          showcasePt.x + Math.cos(orbitAngle) * 1.4,
          showcasePt.y + 0.78,
          showcasePt.z - Math.sin(orbitAngle) * 1.4,
        );
        camera.fov = THREE.MathUtils.damp(camera.fov, 46, 6, dt);
        camera.updateProjectionMatrix();
        if (!cameraInitialized) {
          camera.position.copy(_desiredCamPos);
          _currentLookAt.copy(_desiredLookAt);
          cameraInitialized = true;
        } else {
          camera.position.lerp(_desiredCamPos, dampPos);
          _currentLookAt.lerp(_desiredLookAt, dampLook);
        }
        camera.lookAt(_currentLookAt);
        return;
      }

      if (screen === 'title' || screen === 'hub') {
        // Live World Camera Tour flying smoothly over the active circuit & racing cars
        flyoverT = (flyoverT + dt * 0.022) % 1;
        const camPt = sampleTrackAt(bakedTrack, flyoverT);
        const aheadPt = sampleTrackAt(bakedTrack, (flyoverT + 0.045) % 1);
        const lateralSweep = Math.sin(elapsedSec * 0.35) * 12;

        _desiredCamPos.set(
          camPt.x + camPt.nx * (14 + lateralSweep),
          camPt.y + 13.5 + Math.sin(elapsedSec * 0.5) * 2.5,
          camPt.z + camPt.nz * (14 + lateralSweep),
        );
        _desiredLookAt.set(aheadPt.x, aheadPt.y + 1.2, aheadPt.z);

        camera.fov = THREE.MathUtils.damp(camera.fov, 56, 4, dt);
        camera.updateProjectionMatrix();
        if (!cameraInitialized) {
          camera.position.copy(_desiredCamPos);
          _currentLookAt.copy(_desiredLookAt);
          cameraInitialized = true;
        } else {
          camera.position.lerp(_desiredCamPos, 1 - Math.exp(-3.2 * dt));
          _currentLookAt.lerp(_desiredLookAt, 1 - Math.exp(-4.5 * dt));
        }
        camera.lookAt(_currentLookAt);
        return;
      }

      // Active Racing or Esports Spectating camera
      const target = focusRacer ?? activeRacers[0];
      if (!target) return;

      const fwdX = Math.sin(target.heading);
      const fwdZ = Math.cos(target.heading);
      const rightX = Math.cos(target.heading);
      const rightZ = -Math.sin(target.heading);

      let targetFov = 62 + Math.min(14, (target.speed / 85) * 12) + (target.isBoosting ? 6 : 0);

      if (screen === 'spectating' || screen === 'replay') {
        const mode = p.broadcastCameraMode;
        if (mode === 'tv_crane') {
          // Trackside TV broadcast crane elevated cleanly above barriers and inside the light pole ring
          const craneT = (Math.floor(target.trackT * 10) / 10 + 0.05) % 1;
          const cranePt = sampleTrackAt(bakedTrack, craneT);
          const side = cranePt.curvature >= 0 ? 1 : -1;
          _desiredCamPos.set(
            cranePt.x + cranePt.nx * side * (bakedTrack.def.roadWidth * 0.56 + 1.8),
            cranePt.y + 11.2,
            cranePt.z + cranePt.nz * side * (bakedTrack.def.roadWidth * 0.56 + 1.8),
          );
          _desiredLookAt.set(target.x + fwdX * 4, target.y + 1.0, target.z + fwdZ * 4);
          targetFov = 48;
        } else if (mode === 'trackside') {
          // Low-angle cinematic apex trackside camera anchored ahead of the car
          const camT = (Math.floor(target.trackT * 16) / 16 + 0.036) % 1;
          const camPt = sampleTrackAt(bakedTrack, camT);
          const side = camPt.curvature >= 0 ? -1 : 1;
          _desiredCamPos.set(
            camPt.x + camPt.nx * side * (bakedTrack.def.roadWidth * 0.54 + 1.2),
            camPt.y + 1.65,
            camPt.z + camPt.nz * side * (bakedTrack.def.roadWidth * 0.54 + 1.2),
          );
          _desiredLookAt.set(target.x + fwdX * 1.5, target.y + 0.9, target.z + fwdZ * 1.5);
          targetFov = 42;
        } else if (mode === 'heli') {
          _desiredCamPos.set(
            target.x - fwdX * 18 + rightX * 16,
            target.y + 32,
            target.z - fwdZ * 18 + rightZ * 16,
          );
          _desiredLookAt.set(target.x + fwdX * 12, target.y + 0.8, target.z + fwdZ * 12);
          targetFov = 50;
        } else if (mode === 'onboard') {
          _desiredCamPos.set(target.x + fwdX * 0.45, target.y + 1.38, target.z + fwdZ * 0.45);
          _desiredLookAt.set(target.x + fwdX * 26, target.y + 1.15, target.z + fwdZ * 26);
          targetFov = 72;
        } else if (mode === 'orbit') {
          if (!orbitDragging) orbitAngle += dt * 0.4;
          _desiredCamPos.set(
            target.x + Math.sin(orbitAngle) * 11,
            target.y + 3.8,
            target.z + Math.cos(orbitAngle) * 11,
          );
          _desiredLookAt.set(target.x, target.y + 0.9, target.z);
          targetFov = 54;
        } else {
          // Chase broadcast cam
          _desiredCamPos.set(target.x - fwdX * 8.6, target.y + 3.3, target.z - fwdZ * 8.6);
          _desiredLookAt.set(target.x + fwdX * 12, target.y + 1.1, target.z + fwdZ * 12);
        }
      } else {
        // Player driving cameras
        const camMode = p.playerCameraMode;
        if (camMode === 'hood') {
          _desiredCamPos.set(target.x + fwdX * 0.8, target.y + 1.35, target.z + fwdZ * 0.8);
          _desiredLookAt.set(target.x + fwdX * 28, target.y + 1.1, target.z + fwdZ * 28);
          targetFov = 70 + (target.isBoosting ? 7 : 0);
        } else if (camMode === 'far_chase') {
          _desiredCamPos.set(target.x - fwdX * 11.2, target.y + 4.4, target.z - fwdZ * 11.2);
          _desiredLookAt.set(target.x + fwdX * 14, target.y + 1.2, target.z + fwdZ * 14);
        } else {
          // Responsive Motorsport Chase Cam with slight corner look-ahead
          const lookOffset = -target.steerAngle * 2.2;
          _desiredCamPos.set(
            target.x - fwdX * 7.8 + rightX * (lookOffset * 0.35),
            target.y + 2.95,
            target.z - fwdZ * 7.8 + rightZ * (lookOffset * 0.35),
          );
          _desiredLookAt.set(
            target.x + fwdX * 11 + rightX * lookOffset,
            target.y + 1.05,
            target.z + fwdZ * 11 + rightZ * lookOffset,
          );
        }
      }

      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
      camera.updateProjectionMatrix();

      // Keep shadow frustum anchored near the active camera subject
      sunLight.position.set(target.x + 80, target.y + 140, target.z + 70);
      sunLight.target.position.set(target.x, target.y, target.z);

      const snapInstant =
        !cameraInitialized ||
        ((screen === 'playing' || screen === 'qualifying') && p.playerCameraMode === 'hood') ||
        ((screen === 'spectating' || screen === 'replay') && p.broadcastCameraMode === 'onboard');

      if (snapInstant) {
        camera.position.copy(_desiredCamPos);
        _currentLookAt.copy(_desiredLookAt);
        cameraInitialized = true;
      } else {
        camera.position.lerp(_desiredCamPos, dampPos);
        _currentLookAt.lerp(_desiredLookAt, dampLook);
      }
      camera.lookAt(_currentLookAt);
    }

    function updateParticles(dt: number, activeRacers: RacerTelemetry[], wetness: number) {
      // Spawn boost flames, drift tire smoke, and wet-weather rooster-tail water spray
      if (dt > 0) {
        for (const r of activeRacers) {
          const backX = r.x - Math.sin(r.heading) * 2.3;
          const backZ = r.z - Math.cos(r.heading) * 2.3;

          if (r.isBoosting || (r.isDrifting && r.speed > 18)) {
            spawnParticle(
              backX + (Math.random() - 0.5) * 0.8,
              r.y + 0.35,
              backZ + (Math.random() - 0.5) * 0.8,
              -Math.sin(r.heading) * (r.isBoosting ? 8 : 2) + (Math.random() - 0.5) * 2.5,
              1.4 + Math.random() * 1.4,
              -Math.cos(r.heading) * (r.isBoosting ? 8 : 2) + (Math.random() - 0.5) * 2.5,
              r.isBoosting ? 'boost' : 'smoke',
            );
          }

          if (wetness > 0.35 && r.speed > 18 && Math.random() < wetness * 0.65) {
            const side = Math.random() < 0.5 ? -0.9 : 0.9;
            const rightX = Math.cos(r.heading);
            const rightZ = -Math.sin(r.heading);
            spawnParticle(
              backX + rightX * side,
              r.y + 0.28,
              backZ + rightZ * side,
              -Math.sin(r.heading) * (r.speed * 0.14) + (Math.random() - 0.5) * 2.2,
              1.8 + Math.random() * 1.8,
              -Math.cos(r.heading) * (r.speed * 0.14) + (Math.random() - 0.5) * 2.2,
              'spray',
            );
          }
        }
      }

      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        const s = particles[i];
        if (!s.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          particleMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          particleMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const progress = s.life / s.maxLife;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        const size =
          s.scale *
          (s.kind === 'boost'
            ? 1 - progress * 0.7
            : s.kind === 'spray'
              ? 0.6 + progress * 1.4
              : 0.7 + progress * 1.5);

        _dummy.position.set(s.x, s.y, s.z);
        _dummy.rotation.set(s.life * 4, s.life * 3, 0);
        _dummy.scale.setScalar(Math.max(0.01, size));
        _dummy.updateMatrix();
        particleMesh.setMatrixAt(i, _dummy.matrix);

        if (s.kind === 'boost') {
          _particleColor.setHex(progress < 0.4 ? 0xfef08a : 0xf97316);
        } else if (s.kind === 'spray') {
          _particleColor.setHex(0xbcd4ea);
        } else {
          _particleColor.setHex(0xcbd5e1);
        }
        particleMesh.setColorAt(i, _particleColor);
      }
      particleMesh.instanceMatrix.needsUpdate = true;
      if (particleMesh.instanceColor) particleMesh.instanceColor.needsUpdate = true;
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const wallDt = Math.min(Math.max((now - lastTimestamp) / 1000, 0.004), 0.25);
      const dt = Math.min(wallDt, 0.05);
      lastTimestamp = now;
      const elapsedSec = now / 1000;

      const p = propsRef.current;
      audio.setMuted(p.audioMuted);

      // Handle dynamic track changes without tearing down WebGL context
      if (p.trackId !== trackIdRef.current) {
        trackIdRef.current = p.trackId;
        rebuildTrack(p.trackId);
        if (p.screen === 'qualifying') {
          resetQualifyingSession();
        } else {
          resetLocalGrid(false);
        }
      }

      // Handle explicit race or qualifying session start/restart trigger
      if (p.raceSessionNonce !== sessionNonceRef.current) {
        sessionNonceRef.current = p.raceSessionNonce;
        if (p.screen === 'qualifying') {
          resetQualifyingSession();
          audio.start();
          audio.playTone(587, 0.16, 0.2);
        } else {
          resetLocalGrid(false); // Instant green-light launch so players can drive immediately!
          if (p.screen === 'playing') {
            audio.start();
            audio.playTone(660, 0.18, 0.22);
          }
        }
      }

      // Detect screen transitions cleanly (clear held keys when leaving driving modes)
      if (p.screen !== lastScreenRef.current) {
        const wasDriving = lastScreenRef.current === 'playing' || lastScreenRef.current === 'qualifying';
        const nowDriving = p.screen === 'playing' || p.screen === 'qualifying';
        if (wasDriving && !nowDriving) {
          keys.clear();
        }
        if (nowDriving) {
          cameraInitialized = false;
          audio.start();
        } else if (p.screen === 'garage' || p.screen === 'replay') {
          cameraInitialized = false;
          if (p.screen === 'replay') {
            audio.start();
          }
        }
        lastScreenRef.current = p.screen;
      }

      // Update local player loadout in real-time if customized
      const nextLoadoutJson = JSON.stringify(p.loadout);
      if (nextLoadoutJson !== loadoutJsonRef.current) {
        loadoutJsonRef.current = nextLoadoutJson;
        const localIdx = localRacers.findIndex((r) => r.isLocal);
        if (localIdx >= 0) {
          localRacers[localIdx] = {
            ...localRacers[localIdx],
            loadout: p.loadout,
            name: p.playerName || 'Phoenix Driver',
            code: p.playerCode || 'PHX',
          };
        }
      }

      // Resolve live weather (fixed preset or dynamic race-time cycle)
      if (p.screen !== 'paused' && p.screen !== 'gameover' && p.screen !== 'qualifying_results') {
        weatherClockMs += wallDt * 1000;
      }
      const weatherTimeMs =
        p.screen === 'playing' || p.screen === 'qualifying'
          ? raceElapsedMs
          : p.screen === 'replay'
            ? replayCursorMs
            : weatherClockMs;
      const activeWeatherSpec = resolveWeatherState(p.weatherSetting, weatherTimeMs);

      const usingOnlineStream = p.onlineRacers !== null && p.onlineRacers.length > 0;
      let activeRacers: RacerTelemetry[] = localRacers;
      let currentElapsed = raceElapsedMs;
      let currentCountdown = Math.ceil(countdownSec);
      let isRacingNow = countdownSec <= 0;

      if (p.screen === 'garage') {
        ensureGarageRig();
        if (garageRig) {
          garageRig.root.visible = true;
        }
        syncRigsForRacers([], elapsedSec, true);
        audio.updateTelemetry({ active: false, rpm: 2000, throttle: 0, isDrifting: false, slipRatio: 0, isBoosting: false });
      } else {
        if (garageRig) garageRig.root.visible = false;

        if (p.screen === 'replay' && p.replayData) {
          if (p.replayData.capturedAt !== lastReplayCapturedAt) {
            lastReplayCapturedAt = p.replayData.capturedAt;
            replayDriverLookup = new Map(p.replayData.drivers.map((d) => [d.id, d]));
            replayCursorMs = 0;
            cameraInitialized = false;
          }

          if (p.replaySeekTarget && p.replaySeekTarget.nonce !== lastReplaySeekNonce) {
            const clampedSeek = Math.max(
              0,
              Math.min(p.replayData.durationMs, p.replaySeekTarget.timeMs),
            );
            if (Math.abs(clampedSeek - replayCursorMs) > 1500) {
              cameraInitialized = false;
            }
            replayCursorMs = clampedSeek;
            lastReplaySeekNonce = p.replaySeekTarget.nonce;
          }

          if (p.replayPlaying) {
            replayCursorMs += wallDt * 1000 * p.replaySpeed;
            if (replayCursorMs >= p.replayData.durationMs) {
              replayCursorMs = p.replayData.durationMs;
              p.onReplayPlayingChange(false);
            }
          }

          activeRacers = sampleReplayAtTime(p.replayData, replayCursorMs, replayDriverLookup);
          currentElapsed = replayCursorMs;
          currentCountdown = 0;
          isRacingNow = true;
        } else if (p.screen === 'spectating' && usingOnlineStream) {
          activeRacers = p.onlineRacers!;
          currentElapsed = p.onlineElapsedMs;
          currentCountdown = p.onlineCountdownSec;
          isRacingNow = p.onlinePhase === 'racing';
        } else if (
          p.screen !== 'paused' &&
          p.screen !== 'gameover' &&
          p.screen !== 'qualifying_results' &&
          p.screen !== 'replay'
        ) {
          const isQualifying = p.screen === 'qualifying';
          if (countdownSec > 0) {
            countdownSec = Math.max(0, countdownSec - wallDt);
            const cInt = Math.ceil(countdownSec);
            if (cInt !== lastCountdownInt) {
              lastCountdownInt = cInt;
              audio.playTone(cInt === 0 ? 880 : 440, cInt === 0 ? 0.25 : 0.12, 0.2);
            }
            isRacingNow = countdownSec <= 0;
            currentCountdown = cInt;
          } else {
            // Fixed-timestep physics substeps keep real-time speed consistent across 60Hz GPU & software WebGL
            const substeps = Math.max(1, Math.min(10, Math.ceil(wallDt / 0.025)));
            const subDt = wallDt / substeps;
            const playerInput = readPlayerInput();
            const activeLapLimit = isQualifying ? QUALIFYING_LAPS : p.raceLaps;
            const enableRaceCondition = p.screen === 'playing';
            const halfRoad = bakedTrack.def.roadWidth * 0.5;

            for (let step = 0; step < substeps; step++) {
              raceElapsedMs += subDt * 1000;
              localRacers = localRacers.map((r, idx) => {
                // Check for Pit Stop entry during active race events (never during Qualifying)
                let cur = r;
                if (enableRaceCondition && !cur.finished && cur.pitState === 'none' && raceElapsedMs > 6000) {
                  const inEntryWindow = isInPitEntryWindow(cur.trackT);
                  if (cur.isLocal) {
                    const droveIntoPitApron =
                      inEntryWindow && cur.lateralOffset < -(halfRoad - 0.85) && cur.speed < 44;
                    if ((p.pitRequested && inEntryWindow) || droveIntoPitApron) {
                      cur = { ...cur, pitState: 'entering' };
                      pitTrackers.set(cur.id, createPitServiceTracker(cur, p.pitTargetTire, activeLapLimit));
                      if (p.pitRequested) p.onClearPitRequest();
                      audio.playTone(520, 0.1, 0.16);
                    }
                  } else if (
                    inEntryWindow &&
                    raceElapsedMs > 18_000 &&
                    cur.lap < activeLapLimit &&
                    cur.pitStops < 2 &&
                    (cur.tireWear < 38 || cur.damage > 42 || cur.fuel < cur.fuelPerLapEst * 1.3)
                  ) {
                    const aiNextTire: TireId =
                      activeWeatherSpec.wetness > 0.45 ? 'rally' : 'medium';
                    cur = { ...cur, pitState: 'entering' };
                    pitTrackers.set(cur.id, createPitServiceTracker(cur, aiNextTire, activeLapLimit));
                  }
                }

                // Active Pit Stop 3-stage sequence (entering -> servicing -> exiting)
                if (cur.pitState !== 'none') {
                  let tracker = pitTrackers.get(cur.id);
                  if (!tracker) {
                    tracker = createPitServiceTracker(
                      cur,
                      cur.isLocal ? p.pitTargetTire : cur.loadout.tires,
                      activeLapLimit,
                    );
                    pitTrackers.set(cur.id, tracker);
                  }
                  // Allow player to switch tire compound up until 65% of stationary pit service
                  if (
                    cur.isLocal &&
                    (cur.pitState === 'entering' ||
                      (cur.pitState === 'servicing' &&
                        tracker.serviceElapsedMs < tracker.serviceDurationMs * 0.65))
                  ) {
                    tracker = { ...tracker, targetTire: p.pitTargetTire };
                  }
                  const pitRes = stepPitStopSequence(
                    cur,
                    tracker,
                    bakedTrack,
                    subDt,
                    raceElapsedMs,
                    activeLapLimit,
                  );
                  if (cur.isLocal) {
                    if (pitRes.justStartedService) {
                      audio.playTone(720, 0.12, 0.2);
                    } else if (pitRes.justFinishedService) {
                      audio.playTone(880, 0.22, 0.25);
                    }
                  }
                  if (pitRes.racer.pitState === 'none') {
                    pitTrackers.delete(cur.id);
                  } else {
                    pitTrackers.set(cur.id, pitRes.tracker);
                  }
                  return pitRes.racer;
                }

                if (cur.isLocal && (p.screen === 'playing' || isQualifying) && !cur.finished) {
                  return stepVehiclePhysics(
                    cur,
                    playerInput,
                    bakedTrack,
                    subDt,
                    raceElapsedMs,
                    activeWeatherSpec,
                    activeLapLimit,
                    enableRaceCondition,
                  );
                }
                const skill = cur.isLocal ? 0.93 : 0.89 + (idx % 4) * 0.025;
                const aiInput = computeAiInput(
                  cur,
                  localRacers,
                  bakedTrack,
                  skill,
                  activeWeatherSpec,
                );
                return stepVehiclePhysics(
                  cur,
                  aiInput,
                  bakedTrack,
                  subDt,
                  raceElapsedMs,
                  activeWeatherSpec,
                  isQualifying ? 99 : activeLapLimit,
                  enableRaceCondition,
                );
              });
              // Skip inter-car collisions in Qualifying so staggered AI hot-laps never block the player
              if (!isQualifying) {
                resolveCarCollisions(localRacers, enableRaceCondition);
              }
            }

            currentElapsed = raceElapsedMs;
            if (isQualifying) {
              sortQualifyingStandings(localRacers);
            } else {
              updateStandings(localRacers, bakedTrack.totalLength);
            }
            activeRacers = localRacers;

            // Merge remote human players when in an online racing room
            if (usingOnlineStream && p.screen === 'playing') {
              const localPlayer = localRacers.find((r) => r.isLocal);
              const remoteHumans = p.onlineRacers!.filter((r) => !r.isAi && !r.isLocal);
              if (remoteHumans.length > 0 && localPlayer) {
                activeRacers = [localPlayer, ...remoteHumans, ...localRacers.filter((r) => r.isAi).slice(0, Math.max(0, 5 - remoteHumans.length))];
                updateStandings(activeRacers, bakedTrack.totalLength);
              }
            }

            // Capture 15Hz telemetry frames for Race Replay during active gameplay
            if (p.screen === 'playing') {
              replayRecorder.capture(raceElapsedMs, activeRacers);
            }

            // Emit local telemetry to WebSocket server at ~16Hz when in an online room
            netEmitTimer += dt;
            if (p.onEmitLocalTelemetry && netEmitTimer >= 0.06 && p.screen === 'playing') {
              netEmitTimer = 0;
              const localPlayer = localRacers.find((r) => r.isLocal);
              if (localPlayer) p.onEmitLocalTelemetry(localPlayer);
            }

            const localPlayer = localRacers.find((r) => r.isLocal);

            // Detect Qualifying completion (2 timed laps done, clock expired, or manual Lock Grid)
            const manualQualiEnd = p.qualifyingEndNonce !== qualifyingEndNonceRef.current;
            if (manualQualiEnd) {
              qualifyingEndNonceRef.current = p.qualifyingEndNonce;
            }
            if (
              isQualifying &&
              !finishedReported &&
              ((localPlayer && localPlayer.finished) ||
                raceElapsedMs >= QUALIFYING_DURATION_MS ||
                manualQualiEnd)
            ) {
              finishedReported = true;
              audio.playTone(660, 0.18, 0.24);
              const qualiSummary = buildQualifyingSummary(bakedTrack, localRacers, raceElapsedMs);
              p.onQualifyingFinish(qualiSummary);
            }

            // Detect player finish in active race mode (hold 1.4s checkered flag coast-down before results modal)
            if (p.screen === 'playing' && localPlayer && localPlayer.finished && !finishedReported) {
              finishedReported = true;
              audio.playTone(587, 0.18, 0.25);
              audio.playTone(880, 0.22, 0.22);
              const sorted = [...activeRacers].sort((a, b) => a.position - b.position);
              const capturedReplay = replayRecorder.finalize(
                localPlayer.finishTimeMs ?? raceElapsedMs,
                activeRacers,
              );
              pendingFinish = {
                summary: {
                  trackId: bakedTrack.def.id,
                  trackName: bakedTrack.def.name,
                  position: localPlayer.position,
                  pitStops: localPlayer.pitStops,
                  totalPitTimeMs: Math.round(localPlayer.totalPitTimeMs),
                  finishTire: localPlayer.loadout.tires,
                  totalRacers: sorted.length,
                  totalTimeMs: localPlayer.finishTimeMs ?? raceElapsedMs,
                  bestLapMs:
                    localPlayer.bestLapMs ??
                    Math.round((localPlayer.finishTimeMs ?? raceElapsedMs) / bakedTrack.def.laps),
                  sectorTimesMs: localPlayer.sectorTimesMs,
                  standings: sorted.map((s) => ({
                    id: s.id,
                    name: s.name,
                    code: s.code,
                    position: s.position,
                    bestLapMs: s.bestLapMs,
                    finishTimeMs: s.finishTimeMs,
                    gapToLeaderMs: s.gapToLeaderMs,
                    chassis: s.loadout.chassis,
                    primaryColor: s.loadout.primaryColor,
                    isLocal: s.isLocal,
                  })),
                  leaderboardSubmitted: false,
                  leaderboardRank: null,
                },
                replay: capturedReplay,
                remainingSec: 1.4,
              };
            }

            if (p.screen === 'playing' && pendingFinish) {
              pendingFinish.remainingSec -= dt;
              if (pendingFinish.remainingSec <= 0) {
                const done = pendingFinish;
                pendingFinish = null;
                p.onRaceFinish(done.summary, done.replay);
              }
            }
          }
        }

        // Evaluate visual race flags (yellow, blue, checkered, green) for HUD & 3D trackside marshal boards
        const localForFlag = activeRacers.find((r) => r.isLocal) ?? null;
        const focusForFlag =
          p.screen === 'spectating' || p.screen === 'replay'
            ? activeRacers.find((r) => r.id === p.focusedDriverId) ?? localForFlag ?? activeRacers[0] ?? null
            : localForFlag ?? activeRacers[0] ?? null;

        if (
          p.screen === 'playing' ||
          p.screen === 'qualifying' ||
          p.screen === 'spectating' ||
          p.screen === 'replay'
        ) {
          const rawFlag = evaluateRaceFlag({
            racers: activeRacers,
            focusRacer: focusForFlag,
            trackLength: bakedTrack.totalLength,
            raceElapsedMs: currentElapsed,
            isRacing: isRacingNow,
            isQualifying: p.screen === 'qualifying',
            qualifyingRemainingMs: Math.max(0, QUALIFYING_DURATION_MS - raceElapsedMs),
          });
          if (p.screen === 'replay') {
            currentRaceFlag = rawFlag;
          } else {
            const flagStep = raceFlagController.update(rawFlag, dt);
            currentRaceFlag = flagStep.state;
            if ((p.screen === 'playing' || p.screen === 'qualifying') && flagStep.justChangedTo) {
              if (flagStep.justChangedTo === 'yellow') {
                audio.playTone(460, 0.09, 0.14);
              } else if (flagStep.justChangedTo === 'blue') {
                audio.playTone(740, 0.08, 0.13);
              } else if (flagStep.justChangedTo === 'checkered') {
                audio.playTone(880, 0.16, 0.2);
              }
            }
          }
        } else {
          currentRaceFlag = EMPTY_RACE_FLAG;
          if (pendingFinish && p.screen !== 'paused') {
            pendingFinish = null;
          }
        }

        builtTrack?.setCountdownLights(currentCountdown, isRacingNow);
        builtTrack?.setRaceFlagLights(
          currentRaceFlag.flag,
          currentRaceFlag.sector,
          elapsedSec,
        );
        builtTrack?.setPitBaySignal(
          p.screen === 'playing' && p.pitRequested,
          localForFlag?.pitState ?? 'none',
        );
        syncRigsForRacers(activeRacers, elapsedSec, false);
        const particleDt =
          p.screen === 'replay' ? (p.replayPlaying ? dt * Math.min(2, p.replaySpeed) : 0) : dt;
        updateParticles(particleDt, activeRacers, dampedWetness);

        // Esports Auto-Director: every 6.5s pick the closest wheel-to-wheel battle
        if (
          (p.screen === 'spectating' || (p.screen === 'replay' && p.replayPlaying)) &&
          p.autoDirector &&
          activeRacers.length >= 2
        ) {
          autoDirectorTimer += dt;
          if (autoDirectorTimer >= 6.5) {
            autoDirectorTimer = 0;
            const sorted = [...activeRacers].sort((a, b) => a.position - b.position);
            let bestGap = Infinity;
            let bestFocus = sorted[0];
            let battleLabel = `P1 ${sorted[0].code} leading pack`;
            for (let i = 1; i < sorted.length; i++) {
              const gap = Math.abs(sorted[i].gapToLeaderMs - sorted[i - 1].gapToLeaderMs);
              if (gap < bestGap) {
                bestGap = gap;
                bestFocus = sorted[i];
                battleLabel = `Battle for P${sorted[i - 1].position}: ${sorted[i - 1].code} vs ${sorted[i].code}`;
              }
            }
            autoDirectorReason = battleLabel;
            if (bestFocus && bestFocus.id !== p.focusedDriverId) {
              p.onSelectFocusDriver(bestFocus.id);
            }
          }
        }
      }

      const localRacer = activeRacers.find((r) => r.isLocal) ?? null;
      const focusedRacer =
        p.screen === 'spectating' || p.screen === 'replay'
          ? activeRacers.find((r) => r.id === p.focusedDriverId) ?? localRacer ?? activeRacers[0] ?? null
          : localRacer ?? activeRacers[0] ?? null;

      // Update Web Audio engine sound
      if ((p.screen === 'playing' || p.screen === 'qualifying') && localRacer) {
        audio.updateTelemetry({
          active: true,
          rpm: localRacer.rpm,
          throttle: localRacer.throttle,
          isDrifting: localRacer.isDrifting,
          slipRatio: localRacer.slipRatio,
          isBoosting: localRacer.isBoosting,
        });
      } else if ((p.screen === 'spectating' || (p.screen === 'replay' && p.replayPlaying)) && focusedRacer) {
        audio.updateTelemetry({
          active: true,
          rpm: focusedRacer.rpm * 0.85,
          throttle: focusedRacer.throttle * 0.5,
          isDrifting: focusedRacer.isDrifting,
          slipRatio: focusedRacer.slipRatio * 0.5,
          isBoosting: focusedRacer.isBoosting,
        });
      } else {
        audio.updateTelemetry({
          active: false,
          rpm: 2000,
          throttle: 0,
          isDrifting: false,
          slipRatio: 0,
          isBoosting: false,
        });
      }

      updateCameraRig(p.screen, dt, elapsedSec, activeRacers, focusedRacer);
      updateWeatherAtmosphere(activeWeatherSpec, dt);
      updateRainParticles(
        p.screen === 'paused' || p.screen === 'qualifying_results' ? 0 : dt,
        dampedRain,
      );
      renderer.render(scene, camera);

      // Throttled React HUD state emit (~10Hz)
      hudEmitTimer += dt;
      if (hudEmitTimer >= 0.1) {
        hudEmitTimer = 0;
        const playerTire = localRacer?.loadout.tires ?? p.loadout.tires;
        const effectiveGrip =
          bakedTrack.def.gripMultiplier *
          getEffectiveWeatherGrip(activeWeatherSpec, playerTire);
        const sortedForHud = [...activeRacers].sort((a, b) => a.position - b.position);
        const poleCandidate = sortedForHud.find((r) => r.bestLapMs !== null && r.bestLapMs > 0);
        const localPitTracker = localRacer ? pitTrackers.get(localRacer.id) : undefined;
        const pitDuration = localPitTracker?.serviceDurationMs ?? 0;
        const pitElapsed = localPitTracker?.serviceElapsedMs ?? 0;
        p.onHudUpdate({
          racers: sortedForHud,
          localRacer,
          focusedRacer,
          raceElapsedMs: currentElapsed,
          countdownSec: currentCountdown,
          isRacing: isRacingNow,
          autoDirectorReason,
          activeWeather: activeWeatherSpec.condition,
          weatherWetness: dampedWetness,
          weatherGripPct: Math.round(effectiveGrip * 100),
          qualifyingRemainingMs: Math.max(0, QUALIFYING_DURATION_MS - raceElapsedMs),
          poleTimeMs: poleCandidate?.bestLapMs ?? null,
          pitServiceProgress:
            pitDuration > 0 ? Math.min(1, Math.max(0, pitElapsed / pitDuration)) : 0,
          pitServiceRemainingMs: Math.max(0, pitDuration - pitElapsed),
          pitServiceDurationMs: pitDuration,
          inPitEntryZone: Boolean(localRacer && isInPitEntryWindow(localRacer.trackT)),
          raceFlag: currentRaceFlag,
        });
        if (p.screen === 'replay') {
          p.onReplayTimeUpdate(replayCursorMs);
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onBlurOrHidden);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      audio.dispose();
      clearVehicleRigs();
      if (garageRig) garageRig.dispose();
      if (builtTrack) builtTrack.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      envTex.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="fixed inset-0 w-full h-full bg-[#090B10]" data-testid="race-viewport">
      <div ref={mountRef} className="w-full h-full" />
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090B10]/95 text-slate-100">
          <div className="px-6 py-5 border border-slate-700 rounded-lg bg-[#111622] text-center max-w-sm">
            <h2 className="font-display text-lg font-bold">Graphics Context Interrupted</h2>
            <p className="mt-2 text-sm text-slate-400">
              Restoring the 3D racing renderer automatically.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
