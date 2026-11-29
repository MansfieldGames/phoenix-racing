import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer, stepVehiclePhysics } from './physics.ts';
import {
  computePitServiceDurationMs,
  computeTireWearDelta,
  createPitServiceTracker,
  getConditionModifiers,
  PIT_ENTRY_START_T,
  stepPitStopSequence,
} from './pitStop.ts';
import { getBakedTrack } from './tracks.ts';
import { WEATHER_SPECS } from './weather.ts';

test('tire wear and minor damage reduce grip, braking, and top speed modifiers', () => {
  const fresh = getConditionModifiers(100, 0);
  const wornTires = getConditionModifiers(18, 0);
  const damagedCar = getConditionModifiers(100, 60);

  assert.equal(fresh.gripMultiplier, 1);
  assert.equal(fresh.speedMultiplier, 1);
  assert.ok(wornTires.gripMultiplier < fresh.gripMultiplier - 0.15);
  assert.ok(wornTires.brakingMultiplier < fresh.brakingMultiplier - 0.1);
  assert.ok(damagedCar.speedMultiplier < fresh.speedMultiplier - 0.06);
  assert.ok(damagedCar.accelMultiplier < fresh.accelMultiplier - 0.05);

  const softWear = computeTireWearDelta({
    tireId: 'soft',
    speed: 68,
    slipRatio: 0.25,
    isDrifting: false,
    onTrack: true,
    dt: 1,
  });
  const rallyWear = computeTireWearDelta({
    tireId: 'rally',
    speed: 68,
    slipRatio: 0.25,
    isDrifting: false,
    onTrack: true,
    dt: 1,
  });
  assert.ok(softWear > rallyWear * 1.4, 'soft slicks should wear significantly faster than rally tires');
});

test('pit stop service time scales with vehicle damage and restores tires, damage, and new compound', () => {
  const cleanStopMs = computePitServiceDurationMs(0);
  const repairStopMs = computePitServiceDurationMs(40);
  assert.ok(repairStopMs > cleanStopMs + 750, 'repairing minor damage should add pit stop duration');

  const track = getBakedTrack('monza-strada');
  let racer = createInitialRacer({
    id: 'local-player',
    name: 'Phoenix Driver',
    code: 'PHX',
    isAi: false,
    isLocal: true,
    loadout: { ...DEFAULT_LOADOUT, tires: 'soft' },
    track,
    gridIndex: 0,
  });

  // Simulate arriving at pit entry with worn softs and 32% damage on Lap 2
  racer = {
    ...racer,
    trackT: PIT_ENTRY_START_T + 0.01,
    lap: 2,
    speed: 42,
    tireWear: 32,
    damage: 32,
    boostCharge: 0.2,
    pitState: 'entering',
  };

  let tracker = createPitServiceTracker(racer, 'rally');
  let sawServicing = false;
  let elapsedMs = 45_000;

  for (let i = 0; i < 600 && racer.pitState !== 'none'; i++) {
    elapsedMs += 25;
    const res = stepPitStopSequence(racer, tracker, track, 0.025, elapsedMs, track.def.laps);
    racer = res.racer;
    tracker = res.tracker;
    if (res.justStartedService) sawServicing = true;
  }

  assert.ok(sawServicing, 'car should stop in the pit box for servicing');
  assert.equal(racer.pitState, 'none', 'car should complete pit exit cleanly');
  assert.equal(racer.tireWear, 100, 'pit stop should fit 100% fresh tires');
  assert.equal(racer.damage, 0, 'pit stop should repair all minor vehicle damage');
  assert.equal(racer.loadout.tires, 'rally', 'pit stop should swap to requested tire compound');
  assert.equal(racer.pitStops, 1, 'pit stop counter should increment');
  assert.ok(racer.totalPitTimeMs >= repairStopMs, 'cumulative pit time should reflect full pit sequence');
  assert.equal(racer.lap, 3, 'exiting pits past start/finish line should increment lap count cleanly');
});

test('driving hard degrades tires and barrier impacts accumulate minor chassis damage', () => {
  const track = getBakedTrack('monza-strada');
  let racer = createInitialRacer({
    id: 'wear-test',
    name: 'Wear Driver',
    code: 'WRT',
    isAi: false,
    isLocal: true,
    loadout: { ...DEFAULT_LOADOUT, tires: 'soft' },
    track,
    gridIndex: 0,
  });

  // Phase 1: Accelerate cleanly to high race speed then push tires hard with drift
  for (let i = 0; i < 65; i++) {
    racer = stepVehiclePhysics(
      racer,
      { throttle: 1, brake: 0, steer: 0, drift: false, boost: true },
      track,
      0.025,
      i * 25,
      WEATHER_SPECS.sunny,
      track.def.laps,
      true,
    );
  }

  // Phase 2: Carve aggressively into the outer barrier at speed
  for (let i = 65; i < 145; i++) {
    racer = stepVehiclePhysics(
      racer,
      { throttle: 1, brake: 0, steer: 1, drift: true, boost: false },
      track,
      0.025,
      i * 25,
      WEATHER_SPECS.sunny,
      track.def.laps,
      true,
    );
  }

  assert.ok(racer.tireWear < 99, `expected measurable tire wear (got ${racer.tireWear.toFixed(2)})`);
  assert.ok(racer.damage > 0, `expected barrier contact to inflict minor damage (got ${racer.damage.toFixed(2)})`);
});
