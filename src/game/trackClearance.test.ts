import assert from 'node:assert/strict';
import test from 'node:test';
import { PIT_ENTRY_START_T } from './pitStop.ts';
import {
  BARRIER_OFFSET_EXTRA,
  computeSafeGrandstandPlacement,
  computeSafeMarshalPostPlacements,
  computeSafePylonPlacements,
  computeSafeSceneryPlacements,
  minDistanceToTrackCenterline,
} from './trackClearance.ts';
import { getBakedTrack, sampleTrackAt, TRACKS } from './tracks.ts';

test('all 50 tracks have zero scenery props, pylons, marshal boards, or structures inside the track or barriers', () => {
  assert.equal(TRACKS.length, 50);

  let totalPropsChecked = 0;
  let totalPylonsChecked = 0;
  let totalMarshalsChecked = 0;

  for (const def of TRACKS) {
    const track = getBakedTrack(def.id);
    const halfW = def.roadWidth * 0.5;
    const minBarrierDist = halfW + BARRIER_OFFSET_EXTRA;

    // 1. All 84 biome scenery props (trees, skyscrapers, desert mesas)
    const props = computeSafeSceneryPlacements(track, 84);
    assert.ok(props.length >= 60, `expected rich scenery on ${def.id}, got ${props.length}`);
    for (const p of props) {
      const clearance = minDistanceToTrackCenterline(track, p.x, p.z) - p.radius;
      assert.ok(
        clearance >= minBarrierDist + 1.0,
        `scenery prop on ${def.id} too close to track (clearance=${clearance.toFixed(2)}m, required>=${(minBarrierDist + 1.0).toFixed(2)}m)`,
      );
      totalPropsChecked++;
    }

    // 2. Trackside light pylons
    const pylons = computeSafePylonPlacements(track);
    assert.ok(pylons.length >= 16, `expected light pylons on ${def.id}`);
    for (const p of pylons) {
      const dist = minDistanceToTrackCenterline(track, p.x, p.z);
      assert.ok(
        dist >= minBarrierDist + 1.2,
        `light pylon on ${def.id} intrudes near track (dist=${dist.toFixed(2)}m)`,
      );
      totalPylonsChecked++;
    }

    // 3. LED Marshal Flag Boards (strictly outside barrier walls)
    const marshals = computeSafeMarshalPostPlacements(track);
    assert.equal(marshals.length, 6, `expected 6 marshal boards on ${def.id}`);
    for (const m of marshals) {
      const dist = minDistanceToTrackCenterline(track, m.x, m.z);
      assert.ok(
        dist >= minBarrierDist + 0.5,
        `marshal board on ${def.id} inside barrier (dist=${dist.toFixed(2)}m)`,
      );
      totalMarshalsChecked++;
    }

    // 4. Grandstand footprint (center + all 4 corners)
    const stand = computeSafeGrandstandPlacement(track);
    const sinH = Math.sin(stand.heading);
    const cosH = Math.cos(stand.heading);
    for (const [lx, lz] of [
      [0, -14],
      [-7, -36],
      [7, -36],
      [-7, 8],
      [7, 8],
    ] as const) {
      const wx = stand.x + lx * cosH + lz * sinH;
      const wz = stand.z - lx * sinH + lz * cosH;
      const dist = minDistanceToTrackCenterline(track, wx, wz);
      assert.ok(
        dist >= minBarrierDist + 0.5,
        `grandstand corner on ${def.id} intrudes near track (dist=${dist.toFixed(2)}m)`,
      );
    }

    // 5. Start/Finish gantry legs (halfW + 5.6 outside barriers and clear of pit lane)
    const startPt = sampleTrackAt(track, 0.05);
    const towerSpan = halfW + 5.6;
    for (const sign of [-1, 1] as const) {
      const tx = startPt.x + startPt.nx * sign * towerSpan;
      const tz = startPt.z + startPt.nz * sign * towerSpan;
      const dist = minDistanceToTrackCenterline(track, tx, tz);
      assert.ok(
        dist >= minBarrierDist + 0.3,
        `start gantry tower on ${def.id} inside barrier (dist=${dist.toFixed(2)}m)`,
      );
    }

    // 6. Pit entry pylon post strictly outside left safety barrier
    const pitEntryPt = sampleTrackAt(track, PIT_ENTRY_START_T);
    const px = pitEntryPt.x + pitEntryPt.nx * (-(halfW + 5.2));
    const pz = pitEntryPt.z + pitEntryPt.nz * (-(halfW + 5.2));
    const pitDist = minDistanceToTrackCenterline(track, px, pz);
    assert.ok(
      pitDist >= minBarrierDist + 0.1,
      `pit entry pylon on ${def.id} inside barrier (dist=${pitDist.toFixed(2)}m)`,
    );
  }

  assert.ok(totalPropsChecked >= 4000, `checked ${totalPropsChecked} scenery props across 50 tracks`);
  assert.ok(totalPylonsChecked >= 1200, `checked ${totalPylonsChecked} light pylons across 50 tracks`);
  assert.equal(totalMarshalsChecked, 300);
});
