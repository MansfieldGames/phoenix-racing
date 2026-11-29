import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer, stepVehiclePhysics } from './physics.ts';
import { getBakedTrack } from './tracks.ts';
import {
  getEffectiveWeatherGrip,
  resolveWeatherState,
  WEATHER_SPECS,
} from './weather.ts';

test('weather presets define distinct grip, wetness, and visual atmosphere profiles', () => {
  const { sunny, overcast, rainy } = WEATHER_SPECS;

  assert.ok(sunny.gripMultiplier > overcast.gripMultiplier);
  assert.ok(overcast.gripMultiplier > rainy.gripMultiplier);

  assert.equal(sunny.rainIntensity, 0);
  assert.equal(overcast.rainIntensity, 0);
  assert.equal(rainy.rainIntensity, 1);

  assert.ok(rainy.fogDensityMultiplier > overcast.fogDensityMultiplier);
  assert.ok(overcast.fogDensityMultiplier > sunny.fogDensityMultiplier);

  // Rally tires recover meaningful grip in rain compared to soft dry slicks
  const softWet = getEffectiveWeatherGrip(rainy, 'soft');
  const rallyWet = getEffectiveWeatherGrip(rainy, 'rally');
  assert.ok(rallyWet > softWet, 'rally tires should outperform soft slicks on wet tarmac');
});

test('dynamic weather transitions smoothly from sunny through overcast to rainy', () => {
  const start = resolveWeatherState('dynamic', 0);
  const midOvercast = resolveWeatherState('dynamic', 36000);
  const midRain = resolveWeatherState('dynamic', 70000);

  assert.equal(start.condition, 'sunny');
  assert.equal(midOvercast.condition, 'overcast');
  assert.equal(midRain.condition, 'rainy');
  assert.ok(midRain.wetness > midOvercast.wetness);
  assert.ok(midOvercast.wetness > start.wetness);
});

test('rainy weather measurably increases braking distance and lateral slip vs sunny', () => {
  const track = getBakedTrack('monza-strada');
  const baseRacer = createInitialRacer({
    id: 'weather-test',
    name: 'Test Driver',
    code: 'TST',
    isAi: false,
    isLocal: true,
    loadout: { ...DEFAULT_LOADOUT, tires: 'soft' },
    track,
    gridIndex: 0,
  });

  // Start both cars at 65 m/s forward along track heading
  const startSpeed = 65;
  const movingRacer = {
    ...baseRacer,
    vx: Math.sin(baseRacer.heading) * startSpeed,
    vz: Math.cos(baseRacer.heading) * startSpeed,
    speed: startSpeed,
  };

  // Compare full braking over 0.6s in Sunny vs Rainy
  let dryBraker = { ...movingRacer };
  let wetBraker = { ...movingRacer };
  for (let i = 0; i < 30; i++) {
    dryBraker = stepVehiclePhysics(
      dryBraker,
      { throttle: 0, brake: 1, steer: 0, drift: false, boost: false },
      track,
      0.02,
      i * 20,
      WEATHER_SPECS.sunny,
    );
    wetBraker = stepVehiclePhysics(
      wetBraker,
      { throttle: 0, brake: 1, steer: 0, drift: false, boost: false },
      track,
      0.02,
      i * 20,
      WEATHER_SPECS.rainy,
    );
  }
  assert.ok(
    wetBraker.speed > dryBraker.speed,
    `expected longer wet braking distance (wet ${wetBraker.speed.toFixed(1)} > dry ${dryBraker.speed.toFixed(1)})`,
  );

  // Compare cornering slip ratio under hard steering on open tarmac (before barrier contact)
  const cornerSpeed = 48;
  const cornerStart = {
    ...baseRacer,
    vx: Math.sin(baseRacer.heading) * cornerSpeed,
    vz: Math.cos(baseRacer.heading) * cornerSpeed,
    speed: cornerSpeed,
  };
  let dryCorner = { ...cornerStart };
  let wetCorner = { ...cornerStart };
  for (let i = 0; i < 12; i++) {
    dryCorner = stepVehiclePhysics(
      dryCorner,
      { throttle: 0.7, brake: 0, steer: 1, drift: true, boost: false },
      track,
      0.02,
      i * 20,
      WEATHER_SPECS.sunny,
    );
    wetCorner = stepVehiclePhysics(
      wetCorner,
      { throttle: 0.7, brake: 0, steer: 1, drift: true, boost: false },
      track,
      0.02,
      i * 20,
      WEATHER_SPECS.rainy,
    );
  }
  assert.ok(dryCorner.onTrack && wetCorner.onTrack, 'both test cars should remain on track during slip measurement');
  assert.ok(
    wetCorner.slipRatio > dryCorner.slipRatio,
    `expected higher lateral slip in rain (wet ${wetCorner.slipRatio.toFixed(3)} > dry ${dryCorner.slipRatio.toFixed(3)})`,
  );
});
