import * as THREE from 'three';
import { getPitLaneLateralOffset, PIT_BOX_T, PIT_ENTRY_START_T, PIT_EXIT_T } from './pitStop.ts';
import { createSkyDomeTexture, createTrackTexturePack, type ProceduralTexturePack } from './textures.ts';
import { sampleTrackAt, type BakedTrack } from './tracks.ts';
import type { PitState, RaceFlagType, WeatherCondition } from './types.ts';

export interface BuiltTrackScene {
  group: THREE.Group;
  textures: ProceduralTexturePack;
  skyTexture: THREE.CanvasTexture;
  skyTextures: Record<WeatherCondition, THREE.CanvasTexture>;
  startLightMats: THREE.MeshStandardMaterial[];
  setCountdownLights: (countdownSec: number, isRacing: boolean) => void;
  setPitBaySignal: (pitRequested: boolean, pitState: PitState) => void;
  setRaceFlagLights: (flag: RaceFlagType, yellowSector: 1 | 2 | 3 | null, elapsedSec: number) => void;
  applyWeatherSurface: (wetness: number) => void;
  dispose: () => void;
}

function buildRibbonGeometry(
  track: BakedTrack,
  offsetLeft: number,
  offsetRight: number,
  yOffset: number,
  uvRepeatLength: number,
): THREE.BufferGeometry {
  const n = track.samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;
    const v = dist / uvRepeatLength;

    const lx = s.x + s.nx * offsetLeft;
    const lz = s.z + s.nz * offsetLeft;
    const rx = s.x + s.nx * offsetRight;
    const rz = s.z + s.nz * offsetRight;

    positions.push(lx, s.y + yOffset, lz);
    positions.push(rx, s.y + yOffset, rz);

    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, v, 1, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildBarrierWallGeometry(
  track: BakedTrack,
  lateralOffset: number,
  height: number,
): THREE.BufferGeometry {
  const n = track.samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;
    const x = s.x + s.nx * lateralOffset;
    const z = s.z + s.nz * lateralOffset;

    positions.push(x, s.y - 0.1, z);
    positions.push(x, s.y + height, z);
    uvs.push(dist / 10, 0, dist / 10, 1);

    if (i < n) {
      const base = i * 2;
      if (lateralOffset > 0) {
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      } else {
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackWorld(
  track: BakedTrack,
  maxAnisotropy: number,
): BuiltTrackScene {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackDisp = <T extends { dispose: () => void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const { def } = track;
  const { palette } = def;
  const textures = createTrackTexturePack(
    palette.asphaltTint,
    palette.curbPrimary,
    palette.curbSecondary,
    maxAnisotropy,
  );

  // 1. Pre-baked Sky Gradient Textures for Sunny, Overcast, and Rainy conditions
  const skySunny = trackDisp(createSkyDomeTexture(palette.skyTop, palette.skyHorizon));
  const overcastTop = `#${new THREE.Color(palette.skyTop).lerp(new THREE.Color('#475569'), 0.65).getHexString()}`;
  const overcastHorizon = `#${new THREE.Color(palette.skyHorizon).lerp(new THREE.Color('#94A3B8'), 0.62).getHexString()}`;
  const skyOvercast = trackDisp(createSkyDomeTexture(overcastTop, overcastHorizon));
  const rainyTop = `#${new THREE.Color(palette.skyTop).lerp(new THREE.Color('#0F172A'), 0.78).getHexString()}`;
  const rainyHorizon = `#${new THREE.Color(palette.skyHorizon).lerp(new THREE.Color('#334155'), 0.78).getHexString()}`;
  const skyRainy = trackDisp(createSkyDomeTexture(rainyTop, rainyHorizon));
  const skyTextures: Record<WeatherCondition, THREE.CanvasTexture> = {
    sunny: skySunny,
    overcast: skyOvercast,
    rainy: skyRainy,
  };
  const skyTexture = skySunny;

  // 2. Expansive Ground Terrain Plane (extends cleanly into horizon fog)
  const groundGeo = trackDisp(new THREE.PlaneGeometry(1800, 1800, 1, 1));
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.groundColor),
      roughness: 0.94,
      metalness: 0.02,
    }),
  );
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = -0.35;
  ground.receiveShadow = true;
  group.add(ground);

  // 3. Elevated Track Foundation Apron
  const halfW = def.roadWidth * 0.5;
  const shoulderGeo = trackDisp(buildRibbonGeometry(track, -(halfW + 5.2), halfW + 5.2, -0.14, 14));
  const shoulderMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.groundColor).lerp(new THREE.Color('#2A2F36'), 0.45),
      roughness: 0.9,
      metalness: 0.05,
    }),
  );
  const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulder.receiveShadow = true;
  group.add(shoulder);

  // 4. Main Asphalt Road Surface (fast crisp baked aggregate + racing groove)
  const roadGeo = trackDisp(buildRibbonGeometry(track, -halfW, halfW, 0.0, 18));
  const roadMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      roughness: 0.78,
      metalness: 0.06,
    }),
  );
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  group.add(road);

  // 5. Left & Right Rumble Strip Curbs (yOffset = 0.025 to avoid Z-fighting)
  const curbMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      roughness: 0.65,
      metalness: 0.05,
    }),
  );
  const leftCurbGeo = trackDisp(buildRibbonGeometry(track, -(halfW + 1.45), -halfW + 0.05, 0.025, 10));
  const rightCurbGeo = trackDisp(buildRibbonGeometry(track, halfW - 0.05, halfW + 1.45, 0.025, 10));
  group.add(new THREE.Mesh(leftCurbGeo, curbMat), new THREE.Mesh(rightCurbGeo, curbMat));

  // 6. Safety Barriers on Both Sides
  const barrierMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.barrierPrimary),
      roughness: 0.55,
      metalness: 0.35,
      side: THREE.DoubleSide,
    }),
  );
  const leftBarrierGeo = trackDisp(buildBarrierWallGeometry(track, -(halfW + 4.8), 1.35));
  const rightBarrierGeo = trackDisp(buildBarrierWallGeometry(track, halfW + 4.8, 1.35));
  group.add(new THREE.Mesh(leftBarrierGeo, barrierMat), new THREE.Mesh(rightBarrierGeo, barrierMat));

  // 7. Start / Finish Line Strip & Tall Architectural Gantry Arch
  const startPt = sampleTrackAt(track, 0.05);
  const startHeading = Math.atan2(startPt.tx, startPt.tz);
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(startPt.x, startPt.y, startPt.z);
  gantryGroup.rotation.y = startHeading;

  const lineGeo = trackDisp(new THREE.PlaneGeometry(def.roadWidth, 4.2));
  lineGeo.rotateX(-Math.PI / 2);
  const lineMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.startLineMap,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const lineMesh = new THREE.Mesh(lineGeo, lineMat);
  lineMesh.position.y = 0.03;
  gantryGroup.add(lineMesh);

  const gantryMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.72,
      roughness: 0.28,
    }),
  );
  const gantryAccentMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.accentHex),
      emissive: new THREE.Color(palette.accentHex),
      emissiveIntensity: 0.7,
      roughness: 0.3,
    }),
  );

  const towerSpan = halfW + 3.2;
  const towerGeo = trackDisp(new THREE.BoxGeometry(1.4, 11.5, 1.8));
  for (const side of [-towerSpan, towerSpan]) {
    const tower = new THREE.Mesh(towerGeo, gantryMat);
    tower.position.set(side, 5.75, 0);
    tower.castShadow = true;
    gantryGroup.add(tower);
  }
  const bridgeGeo = trackDisp(new THREE.BoxGeometry(towerSpan * 2 + 2, 2.2, 2.4));
  const bridge = new THREE.Mesh(bridgeGeo, gantryMat);
  bridge.position.set(0, 10.6, 0);
  bridge.castShadow = true;
  gantryGroup.add(bridge);

  const stripGeo = trackDisp(new THREE.BoxGeometry(towerSpan * 2 + 1.5, 0.35, 2.55));
  const strip = new THREE.Mesh(stripGeo, gantryAccentMat);
  strip.position.set(0, 11.7, 0);
  gantryGroup.add(strip);

  // 5 Motorsport Start Lights hanging below gantry bridge
  const startLightMats: THREE.MeshStandardMaterial[] = [];
  const lightGeo = trackDisp(new THREE.BoxGeometry(0.9, 0.9, 0.45));
  for (let i = 0; i < 5; i++) {
    const lMat = trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x111827,
        emissive: 0xef4444,
        emissiveIntensity: 0.1,
        roughness: 0.25,
      }),
    );
    startLightMats.push(lMat);
    const lMesh = new THREE.Mesh(lightGeo, lMat);
    lMesh.position.set((i - 2) * 1.9, 9.0, -1.1);
    gantryGroup.add(lMesh);
  }
  group.add(gantryGroup);

  // 8. Multi-Tier Spectator Grandstand beside the Start/Finish Straight
  const standGroup = new THREE.Group();
  standGroup.position.set(startPt.x + startPt.nx * (halfW + 14), startPt.y, startPt.z + startPt.nz * (halfW + 14));
  standGroup.rotation.y = startHeading;
  const standBaseGeo = trackDisp(new THREE.BoxGeometry(10, 5.5, 42));
  const standTierGeo = trackDisp(new THREE.BoxGeometry(7.2, 3.0, 40));
  const standRoofGeo = trackDisp(new THREE.BoxGeometry(13.5, 0.55, 44));
  const standMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x263143, roughness: 0.62, metalness: 0.35 }));
  const standBase = new THREE.Mesh(standBaseGeo, standMat);
  standBase.position.set(0, 2.75, -14);
  const standTier = new THREE.Mesh(standTierGeo, gantryMat);
  standTier.position.set(1.2, 6.4, -14);
  const standRoof = new THREE.Mesh(standRoofGeo, gantryAccentMat);
  standRoof.position.set(-1.2, 9.6, -14);
  standRoof.rotation.z = 0.12;
  standGroup.add(standBase, standTier, standRoof);
  group.add(standGroup);

  // 8b. Physical 3D Pit Lane Apron, Pit Entry Marker & Phoenix Pit Box Canopy (left side of start straight)
  const pitLateral = getPitLaneLateralOffset(track);
  const pitBoxPt = sampleTrackAt(track, PIT_BOX_T);
  const pitBoxHeading = Math.atan2(pitBoxPt.tx, pitBoxPt.tz);
  const pitEntryPt = sampleTrackAt(track, PIT_ENTRY_START_T);
  const pitEntryHeading = Math.atan2(pitEntryPt.tx, pitEntryPt.tz);

  const pitGroup = new THREE.Group();
  const pitApronMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.72,
      metalness: 0.12,
    }),
  );
  const pitLineMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    }),
  );
  const pitSignalMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    }),
  );

  // Build smooth segmented pit lane apron from PIT_ENTRY_START_T through PIT_EXIT_T
  const pitSegCount = 16;
  const pitSpanT = ((PIT_EXIT_T - PIT_ENTRY_START_T) % 1 + 1) % 1;
  const pitPositions: number[] = [];
  const pitNormals: number[] = [];
  const pitIndices: number[] = [];
  const pitInner = -(halfW - 0.1);
  const pitOuter = -(halfW + 4.35);
  for (let i = 0; i <= pitSegCount; i++) {
    const t = (PIT_ENTRY_START_T + (i / pitSegCount) * pitSpanT) % 1;
    const s = sampleTrackAt(track, t);
    pitPositions.push(s.x + s.nx * pitOuter, s.y + 0.032, s.z + s.nz * pitOuter);
    pitPositions.push(s.x + s.nx * pitInner, s.y + 0.032, s.z + s.nz * pitInner);
    pitNormals.push(0, 1, 0, 0, 1, 0);
    if (i < pitSegCount) {
      const b = i * 2;
      pitIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const pitApronGeo = trackDisp(new THREE.BufferGeometry());
  pitApronGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitPositions, 3));
  pitApronGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pitNormals, 3));
  pitApronGeo.setIndex(pitIndices);
  const pitApronMesh = new THREE.Mesh(pitApronGeo, pitApronMat);
  pitApronMesh.receiveShadow = true;
  pitGroup.add(pitApronMesh);

  // Pit Box Painted Stall Frame & Overhead Phoenix Pit Crew Canopy at PIT_BOX_T
  const pitBoxGroup = new THREE.Group();
  pitBoxGroup.position.set(
    pitBoxPt.x + pitBoxPt.nx * pitLateral,
    pitBoxPt.y,
    pitBoxPt.z + pitBoxPt.nz * pitLateral,
  );
  pitBoxGroup.rotation.y = pitBoxHeading;

  const stallPadGeo = trackDisp(new THREE.PlaneGeometry(3.4, 7.6));
  stallPadGeo.rotateX(-Math.PI / 2);
  const stallPad = new THREE.Mesh(stallPadGeo, pitLineMat);
  stallPad.position.set(0, 0.045, 0);
  pitBoxGroup.add(stallPad);

  const stallInnerGeo = trackDisp(new THREE.PlaneGeometry(2.7, 6.8));
  stallInnerGeo.rotateX(-Math.PI / 2);
  const stallInner = new THREE.Mesh(stallInnerGeo, pitApronMat);
  stallInner.position.set(0, 0.052, 0);
  pitBoxGroup.add(stallInner);

  // Cantilevered Pit Wall Garage Shelter & Illuminated Signal Beam
  const shelterWallGeo = trackDisp(new THREE.BoxGeometry(1.1, 4.4, 15.5));
  const shelterWall = new THREE.Mesh(shelterWallGeo, gantryMat);
  shelterWall.position.set(-2.5, 2.2, 0);
  pitBoxGroup.add(shelterWall);

  const canopyGeo = trackDisp(new THREE.BoxGeometry(5.2, 0.45, 16.0));
  const canopy = new THREE.Mesh(canopyGeo, gantryMat);
  canopy.position.set(-0.5, 4.4, 0);
  pitBoxGroup.add(canopy);

  const signalBarGeo = trackDisp(new THREE.BoxGeometry(0.35, 0.42, 15.4));
  const signalBar = new THREE.Mesh(signalBarGeo, pitSignalMat);
  signalBar.position.set(2.05, 4.38, 0);
  pitBoxGroup.add(signalBar);

  // Pit Entry Illuminated Chevron Pylon
  const entryPylon = new THREE.Group();
  entryPylon.position.set(
    pitEntryPt.x + pitEntryPt.nx * (-(halfW + 3.8)),
    pitEntryPt.y,
    pitEntryPt.z + pitEntryPt.nz * (-(halfW + 3.8)),
  );
  entryPylon.rotation.y = pitEntryHeading;
  const entryPostGeo = trackDisp(new THREE.BoxGeometry(0.45, 4.2, 0.45));
  const entryPost = new THREE.Mesh(entryPostGeo, gantryMat);
  entryPost.position.set(0, 2.1, 0);
  const entryBoardGeo = trackDisp(new THREE.BoxGeometry(2.4, 0.85, 0.25));
  const entryBoard = new THREE.Mesh(entryBoardGeo, pitSignalMat);
  entryBoard.position.set(0.95, 3.8, 0);
  entryPylon.add(entryPost, entryBoard);

  pitGroup.add(pitBoxGroup, entryPylon);
  group.add(pitGroup);

  // 9. Trackside Overhead Light Pylons (placed cleanly outside the barrier ring)
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const pylonIndices: number[] = [];
  for (let i = 4; i < track.samples.length; i += 12) {
    pylonIndices.push(i);
  }
  const poleGeo = trackDisp(new THREE.CylinderGeometry(0.18, 0.26, 9.5, 8));
  const poleMat = trackDisp(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35 }));
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, pylonIndices.length);
  const lampGeo = trackDisp(new THREE.BoxGeometry(1.8, 0.28, 0.65));
  const lampMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(palette.accentHex),
      emissiveIntensity: def.biome === 'midnight_city' || def.biome === 'industrial' || def.biome === 'stadium' ? 2.6 : 0.7,
      roughness: 0.2,
    }),
  );
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, pylonIndices.length);

  pylonIndices.forEach((sIdx, i) => {
    const s = track.samples[sIdx];
    const side = i % 2 === 0 ? 1 : -1;
    const px = s.x + s.nx * side * (halfW + 8.0);
    const pz = s.z + s.nz * side * (halfW + 8.0);
    const rotY = Math.atan2(s.tx, s.tz);

    dummy.position.set(px, s.y + 4.75, pz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(
      s.x + s.nx * side * (halfW + 6.8),
      s.y + 9.4,
      s.z + s.nz * side * (halfW + 6.8),
    );
    dummy.updateMatrix();
    lampInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  lampInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  lampInst.computeBoundingSphere();
  group.add(poleInst, lampInst);

  // 10. Composite Multi-Part Biome Scenery (Trees with trunks + crowns, Urban towers with lit roof bands, Stepped desert mesas)
  const propCount = 84;
  const isUrban = def.biome === 'midnight_city' || def.biome === 'industrial' || def.biome === 'stadium';
  const isDesert = def.biome === 'canyon' || def.biome === 'desert';
  const isSnow = def.biome === 'glacier';

  const baseGeo = trackDisp(
    isUrban
      ? new THREE.BoxGeometry(11, 24, 11)
      : isDesert
        ? new THREE.CylinderGeometry(5.2, 8.0, 10, 7)
        : new THREE.CylinderGeometry(0.55, 0.85, 4.5, 7),
  );
  const topGeo = trackDisp(
    isUrban
      ? new THREE.BoxGeometry(11.4, 1.2, 11.4)
      : isDesert
        ? new THREE.CylinderGeometry(3.4, 5.4, 8, 7)
        : new THREE.ConeGeometry(4.2, 11.5, 8),
  );

  const baseMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: isUrban ? 0.45 : 0.9,
      metalness: isUrban ? 0.5 : 0.04,
    }),
  );
  const topMat = trackDisp(
    isUrban
      ? new THREE.MeshStandardMaterial({
          color: new THREE.Color(palette.accentHex),
          emissive: new THREE.Color(palette.accentHex),
          emissiveIntensity: 1.4,
          roughness: 0.25,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.86,
          metalness: 0.04,
        }),
  );

  const baseInst = new THREE.InstancedMesh(baseGeo, baseMat, propCount);
  const topInst = new THREE.InstancedMesh(topGeo, topMat, propCount);

  const baseHex = isUrban ? '#1E293B' : isDesert ? '#9A3412' : '#5C4033';
  const topHex = isUrban
    ? palette.accentHex
    : isDesert
      ? '#C2410C'
      : isSnow
        ? '#E2E8F0'
        : def.biome === 'rainforest'
          ? '#15803D'
          : '#1E5631';

  let seed = def.index * 919 + 41;
  const nextRand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < propCount; i++) {
    const sampleIdx = Math.floor((i / propCount) * track.samples.length);
    const s = track.samples[sampleIdx];
    const side = i % 2 === 0 ? 1 : -1;
    const distOut = halfW + 17 + nextRand() * 54;
    const px = s.x + s.nx * side * distOut;
    const pz = s.z + s.nz * side * distOut;

    const scaleXZ = 0.78 + nextRand() * 0.85;
    const scaleY = 0.72 + nextRand() * 1.1;
    const rotY = nextRand() * Math.PI * 2;

    if (isUrban) {
      const h = 24 * scaleY;
      dummy.position.set(px, s.y - 0.3 + h * 0.5, pz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      baseInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, s.y - 0.3 + h - 1.2, pz);
      dummy.scale.set(scaleXZ, 1, scaleXZ);
      dummy.updateMatrix();
      topInst.setMatrixAt(i, dummy.matrix);
    } else if (isDesert) {
      const h1 = 10 * scaleY;
      dummy.position.set(px, s.y - 0.3 + h1 * 0.5, pz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      baseInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, s.y - 0.3 + h1 + 3.8 * scaleY, pz);
      dummy.updateMatrix();
      topInst.setMatrixAt(i, dummy.matrix);
    } else {
      const trunkH = 4.5 * scaleY;
      dummy.position.set(px, s.y - 0.3 + trunkH * 0.5, pz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();
      baseInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, s.y - 0.3 + trunkH + 4.4 * scaleY, pz);
      dummy.updateMatrix();
      topInst.setMatrixAt(i, dummy.matrix);
    }

    tint.set(baseHex);
    tint.offsetHSL((nextRand() - 0.5) * 0.03, (nextRand() - 0.5) * 0.08, (nextRand() - 0.5) * 0.1);
    baseInst.setColorAt(i, tint);

    if (!isUrban) {
      tint.set(topHex);
      tint.offsetHSL((nextRand() - 0.5) * 0.04, (nextRand() - 0.5) * 0.1, (nextRand() - 0.5) * 0.12);
      topInst.setColorAt(i, tint);
    }
  }
  baseInst.instanceMatrix.needsUpdate = true;
  topInst.instanceMatrix.needsUpdate = true;
  if (baseInst.instanceColor) baseInst.instanceColor.needsUpdate = true;
  if (topInst.instanceColor) topInst.instanceColor.needsUpdate = true;
  baseInst.computeBoundingSphere();
  topInst.computeBoundingSphere();
  group.add(baseInst, topInst);

  // Trackside LED Marshal Flag Boards (2 per sector around circuit)
  const marshalPosts: Array<{ t: number; sector: 1 | 2 | 3 }> = [
    { t: 0.16, sector: 1 },
    { t: 0.31, sector: 1 },
    { t: 0.49, sector: 2 },
    { t: 0.64, sector: 2 },
    { t: 0.81, sector: 3 },
    { t: 0.93, sector: 3 },
  ];
  const marshalPoleGeo = trackDisp(new THREE.BoxGeometry(0.24, 3.8, 0.24));
  const marshalFrameGeo = trackDisp(new THREE.BoxGeometry(1.75, 1.35, 0.28));
  const marshalScreenGeo = trackDisp(new THREE.BoxGeometry(1.52, 1.12, 0.32));
  const marshalFrameMat = trackDisp(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.45,
      metalness: 0.65,
    }),
  );
  const sectorFlagMats: Record<1 | 2 | 3, THREE.MeshStandardMaterial> = {
    1: trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x1e293b,
        emissiveIntensity: 0.08,
        roughness: 0.25,
      }),
    ),
    2: trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x1e293b,
        emissiveIntensity: 0.08,
        roughness: 0.25,
      }),
    ),
    3: trackDisp(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: 0x1e293b,
        emissiveIntensity: 0.08,
        roughness: 0.25,
      }),
    ),
  };

  for (const post of marshalPosts) {
    const sample = sampleTrackAt(track, post.t);
    const heading = Math.atan2(sample.tx, sample.tz);
    const boardGroup = new THREE.Group();
    const outDist = halfW + 4.4;
    boardGroup.position.set(
      sample.x + sample.nx * outDist,
      sample.y,
      sample.z + sample.nz * outDist,
    );
    boardGroup.rotation.y = heading;

    const pole = new THREE.Mesh(marshalPoleGeo, marshalFrameMat);
    pole.position.y = 1.9;
    const frame = new THREE.Mesh(marshalFrameGeo, marshalFrameMat);
    frame.position.set(-0.35, 3.6, 0);
    const screen = new THREE.Mesh(marshalScreenGeo, sectorFlagMats[post.sector]);
    screen.position.set(-0.35, 3.6, 0);

    boardGroup.add(pole, frame, screen);
    group.add(boardGroup);
  }

  let racingStateForLights = false;
  const setCountdownLights = (countdownSec: number, isRacing: boolean) => {
    racingStateForLights = isRacing;
    if (isRacing) {
      startLightMats.forEach((m) => {
        m.emissive.setHex(0x22c55e);
        m.emissiveIntensity = 1.6;
      });
      return;
    }
    const litCount = countdownSec <= 0 ? 5 : Math.min(5, Math.max(0, 6 - Math.ceil(countdownSec * 1.6)));
    startLightMats.forEach((m, idx) => {
      m.emissive.setHex(0xef4444);
      m.emissiveIntensity = idx < litCount ? 3.5 : 0.1;
    });
  };

  const setRaceFlagLights = (
    flag: RaceFlagType,
    yellowSector: 1 | 2 | 3 | null,
    elapsedSec: number,
  ) => {
    const blinkHigh = Math.sin(elapsedSec * 9.5) >= 0;
    const sectors: Array<1 | 2 | 3> = [1, 2, 3];

    for (const sec of sectors) {
      const mat = sectorFlagMats[sec];
      if (flag === 'yellow' && (yellowSector === null || yellowSector === sec)) {
        mat.color.setHex(0xfacc15);
        mat.emissive.setHex(0xfacc15);
        mat.emissiveIntensity = blinkHigh ? 2.8 : 0.55;
      } else if (flag === 'blue') {
        mat.color.setHex(0x2563eb);
        mat.emissive.setHex(0x3b82f6);
        mat.emissiveIntensity = blinkHigh ? 2.6 : 0.7;
      } else if (flag === 'checkered') {
        mat.color.setHex(0xfaf7f5);
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = blinkHigh ? 2.4 : 0.35;
      } else if (flag === 'green') {
        mat.color.setHex(0x10b981);
        mat.emissive.setHex(0x10b981);
        mat.emissiveIntensity = 2.0;
      } else {
        mat.color.setHex(0x1e293b);
        mat.emissive.setHex(0x1e293b);
        mat.emissiveIntensity = 0.08;
      }
    }

    // Reflect active race flags onto the start/finish gantry light bar once racing
    if (racingStateForLights) {
      if (flag === 'checkered') {
        startLightMats.forEach((m, idx) => {
          const on = (idx % 2 === 0) === blinkHigh;
          m.emissive.setHex(0xffffff);
          m.emissiveIntensity = on ? 3.2 : 0.15;
        });
      } else if (flag === 'yellow') {
        startLightMats.forEach((m) => {
          m.emissive.setHex(0xfacc15);
          m.emissiveIntensity = blinkHigh ? 2.8 : 0.4;
        });
      } else if (flag === 'blue') {
        startLightMats.forEach((m) => {
          m.emissive.setHex(0x3b82f6);
          m.emissiveIntensity = blinkHigh ? 2.5 : 0.6;
        });
      }
    }
  };

  const dryRoadColor = new THREE.Color(0xffffff);
  const wetRoadColor = new THREE.Color(0xaab8c8);

  const applyWeatherSurface = (wetness: number) => {
    const w = Math.max(0, Math.min(1, wetness));
    // Wet tarmac drops roughness sharply and boosts metallic specular reflection of RoomEnvironment
    roadMat.roughness = 0.78 - w * 0.56;
    roadMat.metalness = 0.06 + w * 0.3;
    roadMat.color.copy(dryRoadColor).lerp(wetRoadColor, w);

    curbMat.roughness = 0.65 - w * 0.36;
    curbMat.metalness = 0.05 + w * 0.14;

    groundMat.roughness = 0.94 - w * 0.32;
    shoulderMat.roughness = 0.9 - w * 0.36;
  };

  const setPitBaySignal = (pitRequested: boolean, pitState: PitState) => {
    if (pitState === 'servicing' || pitState === 'exiting') {
      pitSignalMat.color.setHex(0x22c55e);
      pitSignalMat.emissive.setHex(0x22c55e);
      pitSignalMat.emissiveIntensity = 2.4;
    } else if (pitRequested || pitState === 'entering') {
      pitSignalMat.color.setHex(0xf59e0b);
      pitSignalMat.emissive.setHex(0xf97316);
      pitSignalMat.emissiveIntensity = 2.6;
    } else {
      pitSignalMat.color.setHex(0xf59e0b);
      pitSignalMat.emissive.setHex(0xd97706);
      pitSignalMat.emissiveIntensity = 0.55;
    }
  };

  return {
    group,
    textures,
    skyTexture,
    skyTextures,
    startLightMats,
    setCountdownLights,
    setPitBaySignal,
    setRaceFlagLights,
    applyWeatherSurface,
    dispose: () => {
      textures.dispose();
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
