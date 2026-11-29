import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVehicleStats, DEFAULT_LOADOUT } from './loadouts.ts';
import { getBakedTrack, getStartGridSlot, TRACKS } from './tracks.ts';
import {
  computeAiInput,
  createInitialRacer,
  formatLapTime,
  resolveCarCollisions,
  sortLeaderboardEntries,
  stepVehiclePhysics,
  updateStandings,
} from './physics.ts';
import type { LeaderboardEntry } from './types.ts';

test('all 40 unique tracks bake cleanly into valid closed loops', () => {
  assert.equal(TRACKS.length, 40);
  const ids = new Set(TRACKS.map((t) => t.id));
  const codes = new Set(TRACKS.map((t) => t.code));
  assert.equal(ids.size, 40);
  assert.equal(codes.size, 40);

  for (let idx = 0; idx < TRACKS.length; idx++) {
    const def = TRACKS[idx];
    assert.equal(def.index, idx + 1, `track ${def.id} should have sequential index ${idx + 1}`);
    const baked = getBakedTrack(def.id);
    assert.ok(baked.totalLength > 800, `track ${def.id} should be > 800m`);
    assert.equal(baked.samples.length, 320);

    // Ensure non-adjacent track segments never overlap or self-intersect
    const n = baked.samples.length;
    const minSeparationSq = (def.roadWidth * 1.05) ** 2;
    for (let i = 0; i < n; i += 4) {
      const a = baked.samples[i];
      for (let j = i + 28; j < n; j += 4) {
        if (n - (j - i) < 28) continue;
        const b = baked.samples[j];
        const dSq = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
        assert.ok(
          dSq >= minSeparationSq,
          `track ${def.id} self-overlap between samples ${i} and ${j} (dist=${Math.sqrt(dSq).toFixed(1)}m < ${(def.roadWidth * 1.05).toFixed(1)}m)`,
        );
      }
    }

    // Verify start grid slots sit cleanly inside road bounds
    for (let slotIdx = 0; slotIdx < 6; slotIdx++) {
      const slot = getStartGridSlot(baked, slotIdx);
      assert.ok(
        Math.abs(slot.lateralOffset) < def.roadWidth * 0.45,
        `grid slot ${slotIdx} on ${def.id} should be inside road width`,
      );
      assert.ok(Number.isFinite(slot.x) && Number.isFinite(slot.z) && Number.isFinite(slot.heading));
    }
  }
});

test('vehicle loadout customization alters physics stats and ratings', () => {
  const formulaStats = computeVehicleStats({
    ...DEFAULT_LOADOUT,
    chassis: 'formula',
    tires: 'soft',
    aero: 'high_downforce',
  });
  const hyperLowDragStats = computeVehicleStats({
    ...DEFAULT_LOADOUT,
    chassis: 'hypercar',
    engine: 'v6_tt',
    aero: 'low_drag',
    tires: 'medium',
  });

  assert.ok(
    hyperLowDragStats.maxSpeed > formulaStats.maxSpeed,
    'Low-drag hypercar should achieve higher top speed than high-downforce formula car',
  );
  assert.ok(
    formulaStats.lateralGrip > hyperLowDragStats.lateralGrip,
    'Formula soft-slick high-downforce setup should have higher lateral grip',
  );
  assert.ok(formulaStats.ratings.handling > hyperLowDragStats.ratings.handling);
});

test('vehicle accelerates, steers, drifts, boosts, and stays inside track barriers', () => {
  const track = getBakedTrack('monza-strada');
  let racer = createInitialRacer({
    id: 'p1',
    name: 'Test Driver',
    code: 'TST',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });

  const startZ = racer.z;
  let elapsed = 0;
  for (let i = 0; i < 60; i++) {
    elapsed += 16.67;
    racer = stepVehiclePhysics(
      racer,
      { throttle: 1, brake: 0, steer: 0, drift: false, boost: true },
      track,
      1 / 60,
      elapsed,
    );
  }

  assert.ok(racer.speed > 30, `expected speed > 30 m/s after 1s boost, got ${racer.speed}`);
  assert.ok(racer.z > startZ + 10, 'car should advance down the opening straight');
  assert.ok(racer.boostCharge < 1, 'boost charge should deplete while boosting');
  assert.ok(racer.gear >= 2, 'gear should shift up with speed');

  // Steer hard right for 2 seconds and confirm barrier clamps lateral offset
  for (let i = 0; i < 120; i++) {
    elapsed += 16.67;
    racer = stepVehiclePhysics(
      racer,
      { throttle: 1, brake: 0, steer: -1, drift: true, boost: false },
      track,
      1 / 60,
      elapsed,
    );
  }
  assert.ok(
    Math.abs(racer.lateralOffset) <= track.def.roadWidth * 0.5 + 4.3,
    'car should remain clamped within safety barriers',
  );
});

test('AI driver completes sectors and progresses around the track cleanly', () => {
  const track = getBakedTrack('apex-grand-prix');
  let ai = createInitialRacer({
    id: 'ai-1',
    name: 'M. Lindqvist',
    code: 'LIN',
    isAi: true,
    isLocal: false,
    aiStyle: 'technician',
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });

  let elapsed = 0;
  for (let i = 0; i < 1200; i++) {
    elapsed += 25;
    const input = computeAiInput(ai, [ai], track, 0.95);
    ai = stepVehiclePhysics(ai, input, track, 0.025, elapsed);
  }

  assert.ok(ai.totalProgress > 0.5, `AI should have progressed well past half a lap, got ${ai.totalProgress}`);
  assert.ok(ai.speed > 20, 'AI should maintain racing speed');
});

test('car-to-car collision separation and standings sorting work accurately', () => {
  const track = getBakedTrack('kyoto-midnight');
  const a = createInitialRacer({
    id: 'a',
    name: 'Alpha',
    code: 'ALP',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });
  const b = createInitialRacer({
    id: 'b',
    name: 'Beta',
    code: 'BET',
    isAi: true,
    isLocal: false,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 1,
  });

  // Force overlap
  b.x = a.x + 1.0;
  b.z = a.z;
  a.vx = 10;
  b.vx = -10;
  resolveCarCollisions([a, b]);
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) >= 3.0, 'overlapping cars should separate');

  // Standings order
  a.totalProgress = 1.45;
  b.totalProgress = 1.62;
  updateStandings([a, b], track.totalLength);
  assert.equal(b.position, 1);
  assert.equal(a.position, 2);
  assert.equal(b.gapToLeaderMs, 0);
  assert.ok(a.gapToLeaderMs > 0);
});

test('leaderboard sorting and lap time formatting are deterministic', () => {
  const entries: LeaderboardEntry[] = [
    {
      id: '2',
      playerName: 'B',
      code: 'BBB',
      trackId: 'monza-strada',
      bestLapMs: 37200,
      totalTimeMs: 112000,
      chassis: 'gt3',
      engine: 'v8_na',
      tires: 'soft',
      createdAt: '2026-11-27T00:00:00Z',
    },
    {
      id: '1',
      playerName: 'A',
      code: 'AAA',
      trackId: 'monza-strada',
      bestLapMs: 35850,
      totalTimeMs: 109100,
      chassis: 'formula',
      engine: 'v10_ers',
      tires: 'soft',
      createdAt: '2026-11-27T00:00:00Z',
    },
  ];
  const sorted = sortLeaderboardEntries(entries);
  assert.equal(sorted[0].id, '1');
  assert.equal(formatLapTime(35850), '00:35.850');
  assert.equal(formatLapTime(null), '--:--.---');
});
