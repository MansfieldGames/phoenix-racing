import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer } from './physics.ts';
import { createRaceFlagController, evaluateRaceFlag } from './raceFlags.ts';
import { getBakedTrack } from './tracks.ts';

test('checkered flag takes highest priority when leader or player finishes', () => {
  const track = getBakedTrack('monza-strada');
  const leader = {
    ...createInitialRacer({
      id: 'ai-1',
      name: 'Leader',
      code: 'VER',
      isAi: true,
      isLocal: false,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 0,
    }),
    position: 1,
    finished: true,
    finishTimeMs: 92_400,
    speed: 62,
  };
  const player = {
    ...createInitialRacer({
      id: 'local-player',
      name: 'Phoenix Driver',
      code: 'PHX',
      isAi: false,
      isLocal: true,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 1,
    }),
    position: 2,
    finished: false,
    speed: 10,
    onTrack: false, // Even if player is off-track, checkered supersedes yellow
  };

  const flagLeaderDone = evaluateRaceFlag({
    racers: [leader, player],
    focusRacer: player,
    trackLength: track.totalLength,
    raceElapsedMs: 93_000,
    isRacing: true,
  });

  assert.equal(flagLeaderDone.flag, 'checkered');
  assert.match(flagLeaderDone.detail, /VER/);

  const flagPlayerDone = evaluateRaceFlag({
    racers: [leader, { ...player, finished: true }],
    focusRacer: { ...player, finished: true },
    trackLength: track.totalLength,
    raceElapsedMs: 94_500,
    isRacing: true,
  });

  assert.equal(flagPlayerDone.flag, 'checkered');
  assert.match(flagPlayerDone.detail, /P2/);
});

test('yellow flag detects off-track or slow hazards ahead and clears to green flag', () => {
  const track = getBakedTrack('monza-strada');
  const player = {
    ...createInitialRacer({
      id: 'local-player',
      name: 'Phoenix Driver',
      code: 'PHX',
      isAi: false,
      isLocal: true,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 0,
    }),
    trackT: 0.4,
    sector: 2 as const,
    speed: 68,
    onTrack: true,
  };

  const hazardCar = {
    ...createInitialRacer({
      id: 'ai-hazard',
      name: 'Hazard Car',
      code: 'KAZ',
      isAi: true,
      isLocal: false,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 1,
    }),
    trackT: 0.44, // Ahead of player in Sector 2
    sector: 2 as const,
    speed: 9,
    onTrack: false,
  };

  const yellow = evaluateRaceFlag({
    racers: [player, hazardCar],
    focusRacer: player,
    trackLength: track.totalLength,
    raceElapsedMs: 28_000,
    isRacing: true,
  });

  assert.equal(yellow.flag, 'yellow');
  assert.equal(yellow.sector, 2);
  assert.equal(yellow.subjectCode, 'KAZ');

  // Verify controller transitions Yellow -> Green ("Track Clear") -> None smoothly
  const controller = createRaceFlagController();
  const first = controller.update(yellow, 0.1);
  assert.equal(first.state.flag, 'yellow');
  assert.equal(first.justChangedTo, 'yellow');

  // Hazard recovers and speeds back up
  const clearedRaw = evaluateRaceFlag({
    racers: [player, { ...hazardCar, speed: 66, onTrack: true }],
    focusRacer: player,
    trackLength: track.totalLength,
    raceElapsedMs: 31_000,
    isRacing: true,
  });
  assert.equal(clearedRaw.flag, 'none');

  // Advance past the 1.2s anti-flicker hold
  let afterClear = controller.update(clearedRaw, 0.5);
  assert.equal(afterClear.state.flag, 'yellow');
  afterClear = controller.update(clearedRaw, 0.8);
  assert.equal(afterClear.state.flag, 'green');
  assert.equal(afterClear.justChangedTo, 'green');

  // Advance past the 2.0s green clear window
  const backToNone = controller.update(clearedRaw, 2.2);
  assert.equal(backToNone.state.flag, 'none');
});

test('blue flag triggers when a lapping leader approaches behind and ignores normal battles or pitted cars', () => {
  const track = getBakedTrack('monza-strada');
  const player = {
    ...createInitialRacer({
      id: 'local-player',
      name: 'Phoenix Driver',
      code: 'PHX',
      isAi: false,
      isLocal: true,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 5,
    }),
    position: 6,
    lap: 1,
    trackT: 0.52,
    totalProgress: 0.52,
    speed: 52,
    onTrack: true,
  };

  // Same-lap rival right behind should NOT trigger blue flag
  const sameLapRival = {
    ...createInitialRacer({
      id: 'ai-same',
      name: 'Rival',
      code: 'LEC',
      isAi: true,
      isLocal: false,
      loadout: DEFAULT_LOADOUT,
      track,
      gridIndex: 4,
    }),
    position: 5,
    lap: 1,
    trackT: 0.5,
    totalProgress: 0.5,
    speed: 62,
    onTrack: true,
  };

  const noBlue = evaluateRaceFlag({
    racers: [sameLapRival, player],
    focusRacer: player,
    trackLength: track.totalLength,
    raceElapsedMs: 42_000,
    isRacing: true,
  });
  assert.equal(noBlue.flag, 'none');

  // Leader one full lap ahead approaching 50m behind SHOULD trigger blue flag
  const lappingLeader = {
    ...sameLapRival,
    id: 'ai-leader',
    code: 'NOR',
    position: 1,
    lap: 2,
    trackT: 0.5,
    totalProgress: 1.5,
    speed: 74,
  };

  const blue = evaluateRaceFlag({
    racers: [lappingLeader, player],
    focusRacer: player,
    trackLength: track.totalLength,
    raceElapsedMs: 65_000,
    isRacing: true,
  });
  assert.equal(blue.flag, 'blue');
  assert.equal(blue.subjectCode, 'NOR');
  assert.ok((blue.distanceM ?? 0) > 0 && (blue.distanceM ?? 999) <= 165);

  // If the player is in the pit lane, blue flag should not show
  const inPitsBlue = evaluateRaceFlag({
    racers: [lappingLeader, { ...player, pitState: 'servicing' as const }],
    focusRacer: { ...player, pitState: 'servicing' as const },
    trackLength: track.totalLength,
    raceElapsedMs: 65_000,
    isRacing: true,
  });
  assert.equal(inPitsBlue.flag, 'none');
});
