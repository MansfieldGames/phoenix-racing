import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFuelBurnDelta,
  estimateSessionFuel,
  getFuelPhysicsModifiers,
  getFuelTankCapacity,
} from './fuel.ts';
import { DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer, stepVehiclePhysics } from './physics.ts';
import { createPitServiceTracker, PIT_BOX_T, stepPitStopSequence } from './pitStop.ts';
import { getBakedTrack } from './tracks.ts';
import type { RacerTelemetry } from './types.ts';

test('fuel estimator scales accurately with circuit length and race duration', () => {
  const shortTrack = estimateSessionFuel({
    trackId: 'azure-coast',
    loadout: DEFAULT_LOADOUT,
    raceDuration: 'sprint',
    weatherSetting: 'sunny',
  });
  const longTrack = estimateSessionFuel({
    trackId: 'apex-grand-prix',
    loadout: DEFAULT_LOADOUT,
    raceDuration: 'sprint',
    weatherSetting: 'sunny',
  });

  assert.ok(longTrack.trackLengthM > shortTrack.trackLengthM);
  assert.ok(
    longTrack.fuelPerLap > shortTrack.fuelPerLap,
    `expected longer Apex GP (${longTrack.fuelPerLap}) > Azure Coast (${shortTrack.fuelPerLap})`,
  );
  assert.ok(longTrack.recommendedFuel > shortTrack.recommendedFuel);

  // Race durations strictly increase fuel requirements and flag pit stops when exceeding tank capacity
  const sprint = estimateSessionFuel({
    trackId: 'monza-strada',
    loadout: DEFAULT_LOADOUT,
    raceDuration: 'sprint',
    weatherSetting: 'sunny',
  });
  const feature = estimateSessionFuel({
    trackId: 'monza-strada',
    loadout: DEFAULT_LOADOUT,
    raceDuration: 'feature',
    weatherSetting: 'sunny',
  });
  const grandPrix = estimateSessionFuel({
    trackId: 'monza-strada',
    loadout: DEFAULT_LOADOUT,
    raceDuration: 'grand_prix',
    weatherSetting: 'sunny',
  });
  const endurance = estimateSessionFuel({
    trackId: 'apex-grand-prix',
    loadout: { ...DEFAULT_LOADOUT, chassis: 'formula', engine: 'v8_na' },
    raceDuration: 'endurance',
    weatherSetting: 'sunny',
  });

  assert.equal(sprint.laps, 3);
  assert.equal(feature.laps, 6);
  assert.equal(grandPrix.laps, 10);
  assert.equal(endurance.laps, 15);
  assert.ok(feature.recommendedFuel > sprint.recommendedFuel);
  assert.ok(grandPrix.recommendedFuel > feature.recommendedFuel);
  assert.equal(sprint.pitStopsRequired, 0);
  assert.equal(endurance.exceedsTankCapacity, true);
  assert.equal(endurance.recommendedFuel, getFuelTankCapacity('formula'));
  assert.ok(endurance.pitStopsRequired >= 1, 'endurance on 80L Formula tank should require a pit refuel');
});

test('fuel estimator reflects powertrain, aero, boost, weather, and EV units', () => {
  const thirsty = estimateSessionFuel({
    trackId: 'monza-strada',
    loadout: {
      ...DEFAULT_LOADOUT,
      engine: 'v8_na',
      aero: 'high_downforce',
      boost: 'nitrous',
    },
    raceDuration: 'feature',
    weatherSetting: 'sunny',
  });
  const efficient = estimateSessionFuel({
    trackId: 'monza-strada',
    loadout: {
      ...DEFAULT_LOADOUT,
      engine: 'ev_dual',
      aero: 'low_drag',
      boost: 'ers_hybrid',
    },
    raceDuration: 'feature',
    weatherSetting: 'rainy',
  });

  assert.equal(thirsty.unit, 'L');
  assert.equal(efficient.unit, 'kWh');
  assert.ok(
    thirsty.fuelPerLap > efficient.fuelPerLap * 1.4,
    `expected thirsty V8 setup (${thirsty.fuelPerLap}) >> efficient EV rain setup (${efficient.fuelPerLap})`,
  );
  assert.ok(thirsty.fuelWeightKg > efficient.fuelWeightKg);
});

test('physics burns fuel continuously, penalizes empty tank with limp mode, and pit stops refuel', () => {
  const track = getBakedTrack('monza-strada');
  const startFuel = 25;
  let racer = createInitialRacer({
    id: 'fuel-driver',
    name: 'Fuel Tester',
    code: 'FUL',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
    initialFuel: startFuel,
  });

  assert.equal(racer.fuel, startFuel);

  // Full throttle + boost burns more fuel than cruising at idle
  const idleBurn = computeFuelBurnDelta({
    loadout: DEFAULT_LOADOUT,
    throttle: 0,
    rpm: 2200,
    isBoosting: false,
    dt: 1.0,
  });
  const pushBurn = computeFuelBurnDelta({
    loadout: DEFAULT_LOADOUT,
    throttle: 1,
    rpm: 8600,
    isBoosting: true,
    dt: 1.0,
  });
  assert.ok(pushBurn > idleBurn * 4, 'full throttle + boost must burn dramatically more fuel than idle');

  // Step 2 seconds of racing and verify fuel drains
  for (let i = 0; i < 100; i++) {
    racer = stepVehiclePhysics(
      racer,
      { throttle: 1, brake: 0, steer: 0, drift: false, boost: true },
      track,
      0.02,
      i * 20,
    );
  }
  assert.ok(racer.fuel < startFuel - 0.3, `expected fuel to drain cleanly (now ${racer.fuel})`);

  // Empty tank triggers fuel starvation limp mode and disables boost
  const starvedMods = getFuelPhysicsModifiers(0, racer.fuelCapacity, racer.loadout.engine);
  assert.equal(starvedMods.isStarved, true);
  assert.ok(starvedMods.speedMultiplier < 0.5);

  const emptyCar = stepVehiclePhysics(
    { ...racer, fuel: 0, speed: 10, vx: 0, vz: 10 },
    { throttle: 1, brake: 0, steer: 0, drift: false, boost: true },
    track,
    0.02,
    3000,
  );
  assert.equal(emptyCar.isBoosting, false, 'boost must be blocked when out of fuel');

  // Pit stop service refuels a low-fuel car for remaining laps
  let pittingCar: RacerTelemetry = {
    ...racer,
    fuel: 3.0,
    lap: 2,
    pitState: 'servicing',
    trackT: PIT_BOX_T,
    speed: 0,
  };
  let tracker = createPitServiceTracker(pittingCar, 'medium', 10);
  assert.ok(tracker.targetFuel > 40, `expected pit refuel target for 9 remaining laps (${tracker.targetFuel})`);

  for (let i = 0; i < 300 && pittingCar.pitState === 'servicing'; i++) {
    const res = stepPitStopSequence(pittingCar, tracker, track, 0.05, 50_000 + i * 50, 10);
    pittingCar = res.racer;
    tracker = res.tracker;
  }
  assert.equal(pittingCar.pitState, 'exiting');
  assert.equal(pittingCar.fuel, tracker.targetFuel);
});
