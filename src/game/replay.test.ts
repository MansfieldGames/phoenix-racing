import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer } from './physics.ts';
import {
  lerpAngle,
  lerpUnitWrap,
  RaceReplayRecorder,
  REPLAY_SAMPLE_INTERVAL_MS,
  sampleReplayAtTime,
} from './replay.ts';
import { getBakedTrack } from './tracks.ts';
import type { RacerTelemetry } from './types.ts';

function makeMockRacers(): RacerTelemetry[] {
  const track = getBakedTrack('monza-strada');
  const local = createInitialRacer({
    id: 'local-player',
    name: 'Phoenix One',
    code: 'PHX',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });
  const rival = createInitialRacer({
    id: 'ai-1',
    name: 'K. Vance',
    code: 'VNC',
    isAi: true,
    isLocal: false,
    loadout: { ...DEFAULT_LOADOUT, primaryColor: '#3B82F6', raceNumber: 42 },
    track,
    gridIndex: 1,
  });
  local.position = 1;
  rival.position = 2;
  return [local, rival];
}

test('RaceReplayRecorder captures cadence, lap markers, and exact finish snapshot', () => {
  const recorder = new RaceReplayRecorder();
  const racers = makeMockRacers();
  recorder.reset('monza-strada', 'Monza Strada', 3, racers);

  // Advance across 3 laps with regular telemetry ticks
  for (let t = 50; t <= 1200; t += 25) {
    const next = racers.map((r, i) => ({
      ...r,
      x: r.x + t * 0.05,
      z: r.z + t * 0.1,
      speed: 60 + i * 2,
      lap: t >= 800 ? 3 : t >= 400 ? 2 : 1,
      trackT: (t / 400) % 1,
    }));
    recorder.capture(t, next);
  }

  const finalRacers = racers.map((r) => ({
    ...r,
    x: r.x + 123.4,
    finished: true,
    finishTimeMs: 1250,
    lap: 3,
  }));
  const replay = recorder.finalize(1250, finalRacers);

  assert.ok(replay, 'replay should be produced when >= 2 frames exist');
  assert.equal(replay.trackId, 'monza-strada');
  assert.equal(replay.durationMs, 1250);
  assert.equal(replay.drivers.length, 2);
  assert.equal(replay.frames[0].timeMs, 0);
  assert.equal(replay.frames[replay.frames.length - 1].timeMs, 1250);

  // Verify sample interval spacing on interior frames
  for (let i = 1; i < replay.frames.length - 1; i++) {
    assert.ok(
      replay.frames[i].timeMs - replay.frames[i - 1].timeMs >= REPLAY_SAMPLE_INTERVAL_MS,
      'regular frames should respect sample interval',
    );
  }

  // Verify lap markers captured for laps 1, 2, and 3
  assert.deepEqual(
    replay.lapMarkers.map((m) => m.lap),
    [1, 2, 3],
  );
});

test('sampleReplayAtTime interpolates position, heading wrap, and trackT wrap smoothly', () => {
  const recorder = new RaceReplayRecorder();
  const [local] = makeMockRacers();

  const frame0: RacerTelemetry = {
    ...local,
    x: 0,
    y: 0,
    z: 0,
    heading: Math.PI - 0.1, // near +PI
    trackT: 0.98,
    speed: 40,
  };
  const frame1: RacerTelemetry = {
    ...local,
    x: 100,
    y: 4,
    z: -50,
    heading: -Math.PI + 0.1, // wrapped just past -PI (+0.2 rad shortest arc)
    trackT: 0.02, // wrapped across start/finish line (+0.04 forward)
    speed: 80,
  };

  recorder.reset('monza-strada', 'Monza Strada', 3, [frame0]);
  const replay = recorder.finalize(1000, [frame1]);
  assert.ok(replay);

  const mid = sampleReplayAtTime(replay, 500);
  assert.equal(mid.length, 1);
  assert.ok(Math.abs(mid[0].x - 50) < 0.001);
  assert.ok(Math.abs(mid[0].y - 2) < 0.001);
  assert.ok(Math.abs(mid[0].z - -25) < 0.001);
  assert.ok(Math.abs(mid[0].speed - 60) < 0.001);

  // Heading midpoint across +PI / -PI should be ~PI (not 0!)
  const absHeading = Math.abs(mid[0].heading);
  assert.ok(Math.abs(absHeading - Math.PI) < 0.01, `expected heading near PI, got ${mid[0].heading}`);

  // trackT midpoint across 0.98 -> 0.02 should be ~0.0 (not 0.5!)
  const distFromZero = Math.min(mid[0].trackT, 1 - mid[0].trackT);
  assert.ok(distFromZero < 0.001, `expected trackT near 0, got ${mid[0].trackT}`);

  // Clamping at boundaries
  const start = sampleReplayAtTime(replay, -500);
  assert.equal(start[0].x, 0);
  const end = sampleReplayAtTime(replay, 9999);
  assert.equal(end[0].x, 100);
});

test('lerpAngle and lerpUnitWrap handle circular boundaries deterministically', () => {
  const angleMid = lerpAngle(Math.PI * 0.95, -Math.PI * 0.95, 0.5);
  assert.ok(Math.abs(Math.abs(angleMid) - Math.PI) < 1e-6);

  const wrapMid = lerpUnitWrap(0.95, 0.05, 0.5);
  assert.ok(Math.min(wrapMid, 1 - wrapMid) < 1e-6);
});
