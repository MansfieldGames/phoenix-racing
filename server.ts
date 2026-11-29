import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { createAuthRouter } from './src/server/auth.ts';
import { AI_ROSTER, DEFAULT_LOADOUT } from './src/game/loadouts.ts';
import {
  computeAiInput,
  createInitialRacer,
  resolveCarCollisions,
  sortLeaderboardEntries,
  stepVehiclePhysics,
  updateStandings,
} from './src/game/physics.ts';
import { getBakedTrack, TRACKS } from './src/game/tracks.ts';
import type {
  ClientWsMessage,
  CloudSaveData,
  LeaderboardEntry,
  RacerTelemetry,
  RoomParticipant,
  RoomStatePayload,
  RoomSummary,
  ServerWsMessage,
  VehicleLoadout,
} from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const CLOUD_SAVES_FILE = path.join(DATA_DIR, 'cloud_saves.json');

function loadCloudSavesMap(): Record<string, CloudSaveData> {
  try {
    if (fs.existsSync(CLOUD_SAVES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CLOUD_SAVES_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') return parsed as Record<string, CloudSaveData>;
    }
  } catch {
    // Ignore parse error
  }
  return {};
}

function saveCloudSavesMap(map: Record<string, CloudSaveData>): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CLOUD_SAVES_FILE, JSON.stringify(map, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not persist local cloud saves:', err);
  }
}

const localCloudSaves: Record<string, CloudSaveData> = loadCloudSavesMap();

// ---------------------------------------------------------------------------
// Persistent Global Leaderboard Store
// ---------------------------------------------------------------------------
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

function loadLeaderboard(): LeaderboardEntry[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(LEADERBOARD_FILE)) {
      const raw = fs.readFileSync(LEADERBOARD_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read leaderboard file, seeding defaults:', err);
  }
  const seeded = buildSeedLeaderboard();
  saveLeaderboard(seeded);
  return seeded;
}

function saveLeaderboard(entries: LeaderboardEntry[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(entries, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Could not save leaderboard file:', err);
  }
}

let leaderboard: LeaderboardEntry[] = loadLeaderboard();

// ---------------------------------------------------------------------------
// Authoritative Multiplayer Rooms & Live Esports Broadcast Engine
// ---------------------------------------------------------------------------
interface ConnectedClient {
  id: string;
  ws: WebSocket;
  name: string;
  code: string;
  loadout: VehicleLoadout;
  roomId: string | null;
}

interface RoomState {
  id: string;
  name: string;
  trackId: string;
  phase: 'lobby' | 'countdown' | 'racing' | 'finished';
  aiFill: boolean;
  maxRacers: number;
  isOfficialBroadcast: boolean;
  participants: Map<string, RoomParticipant>;
  racers: Map<string, RacerTelemetry>;
  raceElapsedMs: number;
  countdownSec: number;
  finishedCooldownMs: number;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, RoomState>();
let idCounter = 1;

function makeId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

function sendWs(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function buildRoomSummary(room: RoomState): RoomSummary {
  let racerCount = 0;
  let spectatorCount = 0;
  for (const p of room.participants.values()) {
    if (p.role === 'racer') racerCount += 1;
    else spectatorCount += 1;
  }
  return {
    id: room.id,
    name: room.name,
    trackId: room.trackId,
    phase: room.phase,
    racerCount,
    spectatorCount,
    maxRacers: room.maxRacers,
    aiFill: room.aiFill,
    isOfficialBroadcast: room.isOfficialBroadcast,
  };
}

function getAllRoomSummaries(): RoomSummary[] {
  return Array.from(rooms.values()).map(buildRoomSummary);
}

function broadcastRoomList(): void {
  const list = getAllRoomSummaries();
  for (const client of clients.values()) {
    sendWs(client.ws, { type: 'rooms:update', rooms: list });
  }
}

function buildRoomPayload(room: RoomState): RoomStatePayload {
  return {
    room: buildRoomSummary(room),
    participants: Array.from(room.participants.values()),
    raceElapsedMs: room.raceElapsedMs,
    countdownSec: room.countdownSec,
    racers: Array.from(room.racers.values()),
  };
}

function broadcastRoomState(room: RoomState): void {
  const payload = buildRoomPayload(room);
  for (const pid of room.participants.keys()) {
    const client = clients.get(pid);
    if (client) {
      sendWs(client.ws, { type: 'room:state', payload });
    }
  }
}

function initRaceGrid(room: RoomState, immediateRacing = false): void {
  const track = getBakedTrack(room.trackId);
  room.racers.clear();
  room.raceElapsedMs = 0;
  room.countdownSec = immediateRacing ? 0 : 3;
  room.phase = immediateRacing ? 'racing' : 'countdown';
  room.finishedCooldownMs = 0;

  let gridIndex = 0;
  for (const p of room.participants.values()) {
    if (p.role === 'racer' && gridIndex < room.maxRacers) {
      const racer = createInitialRacer({
        id: p.id,
        name: p.name,
        code: p.code,
        isAi: false,
        isLocal: false,
        loadout: p.loadout,
        track,
        gridIndex,
      });
      room.racers.set(racer.id, racer);
      gridIndex += 1;
    }
  }

  if (room.aiFill || room.isOfficialBroadcast) {
    let aiIdx = 0;
    while (gridIndex < room.maxRacers && aiIdx < AI_ROSTER.length) {
      const spec = AI_ROSTER[aiIdx];
      const racer = createInitialRacer({
        id: `${room.id}-${spec.id}`,
        name: spec.name,
        code: spec.code,
        isAi: true,
        isLocal: false,
        aiStyle: spec.style,
        loadout: spec.loadout,
        track,
        gridIndex,
      });
      room.racers.set(racer.id, racer);
      gridIndex += 1;
      aiIdx += 1;
    }
    // Add one extra championship AI if room has 0 human racers (e.g. live broadcast room)
    if (gridIndex < room.maxRacers) {
      const extra = createInitialRacer({
        id: `${room.id}-ai-sato`,
        name: 'R. Sato',
        code: 'SAT',
        isAi: true,
        isLocal: false,
        aiStyle: 'slipstream',
        loadout: {
          ...DEFAULT_LOADOUT,
          chassis: 'gt3',
          primaryColor: '#D92D20',
          accentColor: '#F8FAFC',
          raceNumber: 9,
        },
        track,
        gridIndex,
      });
      room.racers.set(extra.id, extra);
    }
  }
}

// Create two always-available public rooms including an active Esports Broadcast GP
function createDefaultRooms(): void {
  const broadcastRoom: RoomState = {
    id: 'PHX-LIVE',
    name: 'Phoenix World Series — Live Broadcast',
    trackId: 'apex-grand-prix',
    phase: 'racing',
    aiFill: true,
    maxRacers: 6,
    isOfficialBroadcast: true,
    participants: new Map(),
    racers: new Map(),
    raceElapsedMs: 0,
    countdownSec: 0,
    finishedCooldownMs: 0,
  };
  initRaceGrid(broadcastRoom, true);
  rooms.set(broadcastRoom.id, broadcastRoom);

  const openLobby: RoomState = {
    id: 'OPEN-GP1',
    name: 'Monza Strada — Open Ranked Lobby',
    trackId: 'monza-strada',
    phase: 'lobby',
    aiFill: true,
    maxRacers: 6,
    isOfficialBroadcast: false,
    participants: new Map(),
    racers: new Map(),
    raceElapsedMs: 0,
    countdownSec: 3,
    finishedCooldownMs: 0,
  };
  rooms.set(openLobby.id, openLobby);
}

createDefaultRooms();

function leaveCurrentRoom(client: ConnectedClient): void {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) return;

  room.participants.delete(client.id);
  room.racers.delete(client.id);

  if (room.participants.size === 0 && !room.isOfficialBroadcast && room.id !== 'OPEN-GP1') {
    rooms.delete(room.id);
  } else {
    broadcastRoomState(room);
  }
  broadcastRoomList();
}

// Server authoritative simulation loop (20Hz)
const SERVER_TICK_MS = 50;
setInterval(() => {
  const dt = SERVER_TICK_MS / 1000;
  for (const room of rooms.values()) {
    const hasViewers = room.participants.size > 0;
    // Always tick the official broadcast room or any room with active participants
    if (!hasViewers && !room.isOfficialBroadcast) continue;

    if (room.phase === 'countdown') {
      room.countdownSec = Math.max(0, room.countdownSec - dt);
      if (room.countdownSec <= 0) {
        room.phase = 'racing';
      }
      if (hasViewers) {
        const racersArr = Array.from(room.racers.values());
        for (const pid of room.participants.keys()) {
          const client = clients.get(pid);
          if (client) {
            sendWs(client.ws, {
              type: 'race:tick',
              raceElapsedMs: room.raceElapsedMs,
              countdownSec: Math.ceil(room.countdownSec),
              phase: room.phase,
              racers: racersArr,
            });
          }
        }
      }
      continue;
    }

    if (room.phase === 'racing') {
      room.raceElapsedMs += SERVER_TICK_MS;
      const track = getBakedTrack(room.trackId);
      const allRacers = Array.from(room.racers.values());

      // Step AI racers authoritatively on server
      allRacers.forEach((racer, idx) => {
        if (!racer.isAi) return;
        const skill = 0.91 + (idx % 4) * 0.025;
        const aiInput = computeAiInput(racer, allRacers, track, skill);
        const stepped = stepVehiclePhysics(racer, aiInput, track, dt, room.raceElapsedMs);
        room.racers.set(stepped.id, stepped);
      });

      const updatedRacers = Array.from(room.racers.values());
      resolveCarCollisions(updatedRacers);
      updateStandings(updatedRacers, track.totalLength);

      // Check if all racers finished (for broadcast room, auto-rotate to next track!)
      const allFinished = updatedRacers.length > 0 && updatedRacers.every((r) => r.finished);
      if (allFinished) {
        room.phase = 'finished';
        room.finishedCooldownMs = 6000;
      }

      if (hasViewers) {
        for (const pid of room.participants.keys()) {
          const client = clients.get(pid);
          if (client) {
            sendWs(client.ws, {
              type: 'race:tick',
              raceElapsedMs: room.raceElapsedMs,
              countdownSec: 0,
              phase: room.phase,
              racers: updatedRacers,
            });
          }
        }
      }
    } else if (room.phase === 'finished' && room.isOfficialBroadcast) {
      room.finishedCooldownMs -= SERVER_TICK_MS;
      if (room.finishedCooldownMs <= 0) {
        const curIdx = TRACKS.findIndex((t) => t.id === room.trackId);
        const nextTrack = TRACKS[(curIdx + 1) % TRACKS.length];
        room.trackId = nextTrack.id;
        initRaceGrid(room, true);
        broadcastRoomState(room);
        broadcastRoomList();
      }
    }
  }
}, SERVER_TICK_MS);

// ---------------------------------------------------------------------------
// Express + WebSocket HTTP Server
// ---------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const auth = createAuthRouter({ dataDir: DATA_DIR });
  app.use('/api/auth', auth.router);

  app.get('/api/cloud-save', (req, res) => {
    const user = auth.getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in to access cloud saves.' });
      return;
    }
    res.json({ save: localCloudSaves[user.id] ?? null, storage: 'local-file' });
  });

  app.put('/api/cloud-save', (req, res) => {
    const user = auth.getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in to save progress to the cloud.' });
      return;
    }
    const body = (req.body ?? {}) as Partial<CloudSaveData>;
    const existing = localCloudSaves[user.id];
    const prevBest = existing?.career?.bestLapsByTrack ?? {};
    const mergedBest: Record<string, number> = { ...prevBest };
    if (body.career?.bestLapsByTrack) {
      for (const [tid, ms] of Object.entries(body.career.bestLapsByTrack)) {
        if (typeof ms === 'number' && Number.isFinite(ms) && (mergedBest[tid] === undefined || ms < mergedBest[tid])) {
          mergedBest[tid] = Math.round(ms);
        }
      }
    }
    const nextSave: CloudSaveData = {
      loadout: body.loadout ?? existing?.loadout ?? { ...DEFAULT_LOADOUT },
      preferredTrackId:
        typeof body.preferredTrackId === 'string' && TRACKS.some((t) => t.id === body.preferredTrackId)
          ? body.preferredTrackId
          : existing?.preferredTrackId ?? TRACKS[0].id,
      weatherSetting: body.weatherSetting ?? existing?.weatherSetting ?? 'sunny',
      sessionFormat: body.sessionFormat ?? existing?.sessionFormat ?? 'qualifying_race',
      raceDuration: body.raceDuration ?? existing?.raceDuration ?? 'sprint',
      autoFuel: typeof body.autoFuel === 'boolean' ? body.autoFuel : existing?.autoFuel ?? true,
      manualFuelLevel: body.manualFuelLevel === undefined ? (existing?.manualFuelLevel ?? null) : body.manualFuelLevel,
      career: {
        races: Math.max(existing?.career?.races ?? 0, body.career?.races ?? 0),
        wins: Math.max(existing?.career?.wins ?? 0, body.career?.wins ?? 0),
        podiums: Math.max(existing?.career?.podiums ?? 0, body.career?.podiums ?? 0),
        totalLaps: Math.max(existing?.career?.totalLaps ?? 0, body.career?.totalLaps ?? 0),
        bestLapsByTrack: mergedBest,
      },
      updatedAt: new Date().toISOString(),
      storage: 'local-file',
    };
    localCloudSaves[user.id] = nextSave;
    saveCloudSavesMap(localCloudSaves);
    res.json({ save: nextSave, storage: 'local-file' });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, leaderboardCount: leaderboard.length });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: getAllRoomSummaries() });
  });

  app.get('/api/leaderboard', (req, res) => {
    const trackId = typeof req.query.trackId === 'string' ? req.query.trackId : 'all';
    const filtered =
      trackId === 'all'
        ? leaderboard
        : leaderboard.filter((entry) => entry.trackId === trackId);
    const sorted = sortLeaderboardEntries(filtered).slice(0, 50);
    res.json({ entries: sorted, total: filtered.length });
  });

  app.post('/api/leaderboard', (req, res) => {
    const body = req.body ?? {};
    const playerName =
      typeof body.playerName === 'string' && body.playerName.trim().length > 0
        ? body.playerName.trim().slice(0, 24)
        : '';
    const trackId = typeof body.trackId === 'string' ? body.trackId : '';
    const bestLapMs = Number(body.bestLapMs);
    const totalTimeMs = Number(body.totalTimeMs);

    const trackValid = TRACKS.some((t) => t.id === trackId);
    if (!playerName || !trackValid || !Number.isFinite(bestLapMs) || bestLapMs < 8000 || !Number.isFinite(totalTimeMs) || totalTimeMs < 15000) {
      res.status(400).json({ error: 'Invalid leaderboard submission payload' });
      return;
    }

    const code =
      typeof body.code === 'string' && body.code.trim().length >= 2
        ? body.code.trim().toUpperCase().slice(0, 3)
        : playerName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3).padEnd(3, 'X');

    const signedInUser = auth.getAuthenticatedUser(req);
    const resolvedPlayerName = signedInUser?.displayName || playerName;
    const resolvedCode = signedInUser?.driverCode || code;

    const newEntry: LeaderboardEntry = {
      id: makeId('lb'),
      playerName: resolvedPlayerName,
      code: resolvedCode,
      trackId,
      bestLapMs: Math.round(bestLapMs),
      totalTimeMs: Math.round(totalTimeMs),
      chassis: body.chassis || 'hypercar',
      engine: body.engine || 'v10_ers',
      tires: body.tires || 'soft',
      createdAt: new Date().toISOString(),
      ...(signedInUser
        ? {
            userId: signedInUser.id,
            authProvider:
              signedInUser.authProvider === 'local' && signedInUser.epicAccount
                ? 'epic'
                : signedInUser.authProvider,
          }
        : {}),
    };

    leaderboard.push(newEntry);
    saveLeaderboard(leaderboard);

    const trackEntries = sortLeaderboardEntries(
      leaderboard.filter((e) => e.trackId === trackId),
    );
    const rank = trackEntries.findIndex((e) => e.id === newEntry.id) + 1;

    res.status(201).json({ entry: newEntry, rank });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = makeId('usr');
    const client: ConnectedClient = {
      id: clientId,
      ws,
      name: `Driver ${idCounter}`,
      code: `D${String(idCounter % 99).padStart(2, '0')}`,
      loadout: { ...DEFAULT_LOADOUT },
      roomId: null,
    };
    clients.set(clientId, client);

    sendWs(ws, {
      type: 'welcome',
      clientId,
      rooms: getAllRoomSummaries(),
    });

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      switch (msg.type) {
        case 'hello': {
          client.name = (msg.name || client.name).trim().slice(0, 24) || client.name;
          client.code = (msg.code || client.code).trim().toUpperCase().slice(0, 3) || client.code;
          if (msg.loadout) client.loadout = msg.loadout;
          break;
        }
        case 'rooms:list': {
          sendWs(ws, { type: 'rooms:update', rooms: getAllRoomSummaries() });
          break;
        }
        case 'room:create': {
          leaveCurrentRoom(client);
          const code = Math.random().toString(36).slice(2, 6).toUpperCase();
          const roomId = `GP-${code}`;
          const validTrack = TRACKS.some((t) => t.id === msg.trackId)
            ? msg.trackId
            : TRACKS[0].id;
          const room: RoomState = {
            id: roomId,
            name: (msg.name || `${client.name}'s Lobby`).trim().slice(0, 38),
            trackId: validTrack,
            phase: 'lobby',
            aiFill: Boolean(msg.aiFill),
            maxRacers: 6,
            isOfficialBroadcast: false,
            participants: new Map(),
            racers: new Map(),
            raceElapsedMs: 0,
            countdownSec: 3,
            finishedCooldownMs: 0,
          };
          room.participants.set(client.id, {
            id: client.id,
            name: client.name,
            code: client.code,
            role: msg.role || 'racer',
            loadout: client.loadout,
            ready: true,
            micActive: false,
            speaking: false,
          });
          rooms.set(room.id, room);
          client.roomId = room.id;
          broadcastRoomState(room);
          broadcastRoomList();
          break;
        }
        case 'room:join': {
          const resolvedRoomId = msg.roomId === 'APEX-LIVE' ? 'PHX-LIVE' : msg.roomId;
          const targetRoom = rooms.get(resolvedRoomId);
          if (!targetRoom) {
            sendWs(ws, { type: 'error', message: 'Room not found' });
            return;
          }
          leaveCurrentRoom(client);
          const role = msg.role === 'spectator' ? 'spectator' : 'racer';
          targetRoom.participants.set(client.id, {
            id: client.id,
            name: client.name,
            code: client.code,
            role,
            loadout: client.loadout,
            ready: true,
            micActive: false,
            speaking: false,
          });
          client.roomId = targetRoom.id;

          // If joining an active race as a racer, place them cleanly on track
          if (role === 'racer' && targetRoom.phase === 'racing' && targetRoom.racers.size < targetRoom.maxRacers) {
            const track = getBakedTrack(targetRoom.trackId);
            const r = createInitialRacer({
              id: client.id,
              name: client.name,
              code: client.code,
              isAi: false,
              isLocal: false,
              loadout: client.loadout,
              track,
              gridIndex: targetRoom.racers.size,
            });
            targetRoom.racers.set(r.id, r);
          }

          broadcastRoomState(targetRoom);
          broadcastRoomList();
          break;
        }
        case 'room:leave': {
          leaveCurrentRoom(client);
          break;
        }
        case 'room:update_track': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || room.isOfficialBroadcast) return;
          if (!TRACKS.some((t) => t.id === msg.trackId)) return;
          room.trackId = msg.trackId;
          broadcastRoomState(room);
          broadcastRoomList();
          break;
        }
        case 'room:toggle_ai': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || room.isOfficialBroadcast) return;
          room.aiFill = Boolean(msg.aiFill);
          broadcastRoomState(room);
          broadcastRoomList();
          break;
        }
        case 'room:ready': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          const p = room?.participants.get(client.id);
          if (!room || !p) return;
          p.ready = Boolean(msg.ready);
          broadcastRoomState(room);
          break;
        }
        case 'room:start': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room) return;
          initRaceGrid(room, false);
          broadcastRoomState(room);
          broadcastRoomList();
          break;
        }
        case 'player:loadout': {
          client.loadout = msg.loadout;
          client.name = (msg.name || client.name).trim().slice(0, 24) || client.name;
          client.code = (msg.code || client.code).trim().toUpperCase().slice(0, 3) || client.code;
          if (client.roomId) {
            const room = rooms.get(client.roomId);
            const p = room?.participants.get(client.id);
            if (room && p) {
              p.loadout = msg.loadout;
              p.name = client.name;
              p.code = client.code;
              broadcastRoomState(room);
            }
          }
          break;
        }
        case 'player:telemetry': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || room.phase !== 'racing') return;
          const existing = room.racers.get(client.id);
          if (existing) {
            room.racers.set(client.id, {
              ...existing,
              ...msg.telemetry,
              id: client.id,
              isAi: false,
              isLocal: false,
            });
          }
          break;
        }
        case 'voice:state': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          const p = room?.participants.get(client.id);
          if (!room || !p) return;
          p.micActive = Boolean(msg.micActive);
          p.speaking = Boolean(msg.speaking);
          for (const pid of room.participants.keys()) {
            const peer = clients.get(pid);
            if (peer) {
              sendWs(peer.ws, {
                type: 'voice:update',
                participantId: client.id,
                micActive: p.micActive,
                speaking: p.speaking,
              });
            }
          }
          break;
        }
        case 'rtc:offer':
        case 'rtc:answer':
        case 'rtc:ice': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || !room.participants.has(msg.targetId)) return;
          const target = clients.get(msg.targetId);
          if (!target) return;
          if (msg.type === 'rtc:offer') {
            sendWs(target.ws, { type: 'rtc:offer', fromId: client.id, sdp: msg.sdp });
          } else if (msg.type === 'rtc:answer') {
            sendWs(target.ws, { type: 'rtc:answer', fromId: client.id, sdp: msg.sdp });
          } else {
            sendWs(target.ws, { type: 'rtc:ice', fromId: client.id, candidate: msg.candidate });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(clientId);
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Phoenix Racing server listening on http://localhost:${PORT}`);
  });
}

startServer();
