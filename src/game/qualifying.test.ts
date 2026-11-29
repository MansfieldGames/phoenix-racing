import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_ROSTER, DEFAULT_LOADOUT } from './loadouts.ts';
import { createInitialRacer } from './physics.ts';
import {
  buildQualifyingSummary,
  createQualifyingAiRacer,
  generateAiQualifyingLapMs,
  resolveGridIndex,
  sortQualifyingStandings,
} from './qualifying.ts';
import { getBakedTrack } from './tracks.ts';
import { WEATHER_SPECS } from './weather.ts';

test('qualifying standings rank fastest lap times P1..PN and place untimed drivers last', () => {
  const track = getBakedTrack('monza-strada');
  const player = createInitialRacer({
    id: 'local-player',
    name: 'Phoenix Driver',
    code: 'PHX',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });
  const ai1 = createInitialRacer({
    id: 'ai-1',
    name: AI_ROSTER[0].name,
    code: AI_ROSTER[0].code,
    isAi: true,
    isLocal: false,
    loadout: AI_ROSTER[0].loadout,
    track,
    gridIndex: 1,
  });
  const ai2 = createInitialRacer({
    id: 'ai-2',
    name: AI_ROSTER[1].name,
    code: AI_ROSTER[1].code,
    isAi: true,
    isLocal: false,
    loadout: AI_ROSTER[1].loadout,
    track,
    gridIndex: 2,
  });

  // Player sets 35.8s, ai1 sets 35.2s (Pole), ai2 has not set a lap yet
  player.bestLapMs = 35800;
  ai1.bestLapMs = 35200;
  ai2.bestLapMs = null;

  const sorted = sortQualifyingStandings([player, ai1, ai2]);
  assert.equal(sorted[0].id, 'ai-1');
  assert.equal(sorted[0].position, 1);
  assert.equal(sorted[0].gapToLeaderMs, 0);

  assert.equal(sorted[1].id, 'local-player');
  assert.equal(sorted[1].position, 2);
  assert.equal(sorted[1].gapToLeaderMs, 600);

  assert.equal(sorted[2].id, 'ai-2');
  assert.equal(sorted[2].position, 3);
});

test('rainy weather slows AI qualifying benchmarks realistically compared to sunny', () => {
  const track = getBakedTrack('kyoto-midnight');
  const ai = AI_ROSTER[0];
  const dryLap = generateAiQualifyingLapMs(track, ai.loadout, 0.93, WEATHER_SPECS.sunny, 1);
  const wetLap = generateAiQualifyingLapMs(track, ai.loadout, 0.93, WEATHER_SPECS.rainy, 1);

  assert.ok(wetLap > dryLap + 1200, `expected wet qualifying lap (${wetLap}) > dry (${dryLap})`);
});

test('buildQualifyingSummary produces starting grid order that maps directly into race grid slots', () => {
  const track = getBakedTrack('monza-strada');
  const player = createInitialRacer({
    id: 'local-player',
    name: 'Phoenix Driver',
    code: 'PHX',
    isAi: false,
    isLocal: true,
    loadout: DEFAULT_LOADOUT,
    track,
    gridIndex: 0,
  });

  const aiRacers = AI_ROSTER.map((ai, idx) =>
    createQualifyingAiRacer({
      id: ai.id,
      name: ai.name,
      code: ai.code,
      aiStyle: ai.style,
      loadout: ai.loadout,
      track,
      aiIndex: idx,
      totalAi: AI_ROSTER.length,
      skill: 0.89 + (idx % 4) * 0.025,
      weather: WEATHER_SPECS.sunny,
    }),
  );

  // Set player faster than all AI rivals => earns Pole Position (P1)
  const fastestAi = Math.min(...aiRacers.map((a) => a.bestLapMs!));
  player.bestLapMs = fastestAi - 500;

  const poleSummary = buildQualifyingSummary(track, [player, ...aiRacers], 72000);
  assert.equal(poleSummary.playerGridPosition, 1);
  assert.equal(poleSummary.gridOrder[0], 'local-player');
  assert.equal(resolveGridIndex('local-player', 5, poleSummary.gridOrder), 0);

  // Set player slower than all AI rivals => starts P6 (gridIndex 5)
  const slowestAi = Math.max(...aiRacers.map((a) => a.bestLapMs!));
  player.bestLapMs = slowestAi + 900;

  const backRowSummary = buildQualifyingSummary(track, [player, ...aiRacers], 78000);
  assert.equal(backRowSummary.playerGridPosition, 6);
  assert.equal(backRowSummary.gridOrder[5], 'local-player');
  assert.equal(resolveGridIndex('local-player', 0, backRowSummary.gridOrder), 5);
});
