import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeTrackCorners,
  forwardDeltaT,
  getUpcomingCorner,
  signedTrackDistanceMeters,
} from './trackAnalysis.ts';
import { getBakedTrack, TRACKS } from './tracks.ts';

test('all 50 tracks produce ordered corners with valid apexes and directions', () => {
  assert.equal(TRACKS.length, 50);
  for (const def of TRACKS) {
    const baked = getBakedTrack(def.id);
    const analysis = analyzeTrackCorners(baked);
    assert.ok(
      analysis.corners.length >= 3,
      `expected at least 3 corners on ${def.id}, got ${analysis.corners.length}`,
    );

    // Corner numbers must be 1..N in ascending forward order from start line (t = 0.05)
    let prevForward = -1;
    for (let i = 0; i < analysis.corners.length; i++) {
      const c = analysis.corners[i];
      assert.equal(c.number, i + 1);
      assert.ok(c.direction === 'L' || c.direction === 'R');
      assert.ok(c.severity === 'fast' || c.severity === 'medium' || c.severity === 'hairpin');
      const fwd = forwardDeltaT(0.05, c.t);
      assert.ok(fwd >= prevForward, `corners on ${def.id} must be ordered along travel direction`);
      prevForward = fwd;
    }
  }
});

test('getUpcomingCorner returns positive wrap-around distance to next corner', () => {
  const info = getUpcomingCorner('monza-strada', 0.05);
  assert.ok(info, 'expected upcoming corner');
  assert.equal(info.corner.number, 1);
  assert.ok(info.distanceM > 0);

  // Near the end of the lap (t = 0.99), should wrap cleanly to T1 or final turn
  const wrapInfo = getUpcomingCorner('monza-strada', 0.99);
  assert.ok(wrapInfo);
  assert.ok(wrapInfo.distanceM >= 0);
});

test('signedTrackDistanceMeters handles start/finish line wrap cleanly', () => {
  const aheadAcrossLine = signedTrackDistanceMeters(0.98, 0.02, 1000);
  assert.ok(Math.abs(aheadAcrossLine - 40) < 0.001);

  const behindAcrossLine = signedTrackDistanceMeters(0.02, 0.98, 1000);
  assert.ok(Math.abs(behindAcrossLine - -40) < 0.001);
});
