import * as THREE from 'three';
import { getChassisArchetype } from './loadouts.ts';
import type { RacerTelemetry, TireId, VehicleLoadout } from './types.ts';

export interface VehicleRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  frontWheelPivots: [THREE.Group, THREE.Group];
  wheelMeshes: THREE.Group[];
  brakeLightMat: THREE.MeshStandardMaterial;
  boostFlames: [THREE.Mesh, THREE.Mesh];
  dispose: () => void;
}

const TIRE_SIDEWALL_COLORS: Record<TireId, number> = {
  soft: 0xef4444,
  medium: 0xeab308,
  drift: 0xf97316,
  rally: 0x38bdf8,
};

function createBodyProfileGeometry(rawChassis: VehicleLoadout['chassis']): THREE.ExtrudeGeometry {
  const chassis = getChassisArchetype(rawChassis);
  const shape = new THREE.Shape();
  if (chassis === 'formula') {
    // Low needle-nose open-wheel monocoque
    shape.moveTo(-2.35, 0.22);
    shape.lineTo(-1.1, 0.2);
    shape.lineTo(1.75, 0.22);
    shape.lineTo(2.45, 0.28);
    shape.lineTo(2.35, 0.44);
    shape.lineTo(0.8, 0.64);
    shape.lineTo(-0.35, 0.94);
    shape.lineTo(-1.75, 0.82);
    shape.lineTo(-2.3, 0.52);
    shape.closePath();
  } else if (chassis === 'hypercar') {
    // Sleek wedge Le Mans prototype
    shape.moveTo(-2.35, 0.22);
    shape.lineTo(2.38, 0.22);
    shape.lineTo(2.48, 0.44);
    shape.lineTo(1.55, 0.66);
    shape.lineTo(0.45, 1.06);
    shape.lineTo(-1.05, 1.08);
    shape.lineTo(-2.22, 0.72);
    shape.lineTo(-2.38, 0.45);
    shape.closePath();
  } else if (chassis === 'rally') {
    // Muscular box-flare rally hatch silhouette
    shape.moveTo(-2.15, 0.28);
    shape.lineTo(2.15, 0.28);
    shape.lineTo(2.22, 0.7);
    shape.lineTo(1.3, 0.84);
    shape.lineTo(0.65, 1.34);
    shape.lineTo(-1.35, 1.32);
    shape.lineTo(-2.12, 0.88);
    shape.closePath();
  } else {
    // GT3 coupe silhouette
    shape.moveTo(-2.28, 0.24);
    shape.lineTo(2.28, 0.24);
    shape.lineTo(2.35, 0.58);
    shape.lineTo(1.35, 0.74);
    shape.lineTo(0.55, 1.18);
    shape.lineTo(-0.95, 1.16);
    shape.lineTo(-2.1, 0.78);
    shape.lineTo(-2.28, 0.56);
    shape.closePath();
  }

  const width = chassis === 'formula' ? 0.82 : chassis === 'rally' ? 1.88 : 1.94;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.08,
    bevelThickness: 0.08,
  });
  // Center extrusion on X and orient forward to +Z (shape X is longitudinal -> rotateY(-PI/2))
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export function buildVehicleRig(
  loadout: VehicleLoadout,
  contactShadowMap: THREE.Texture,
  carbonBump: THREE.Texture,
): VehicleRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackDisposable = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Calibrated PBR paint material (uses RoomEnvironment reflections cleanly on GPU & software WebGL)
  const isCarbon = loadout.finish === 'carbon';
  const isMatte = loadout.finish === 'matte';
  const primaryMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(loadout.primaryColor),
      metalness: isCarbon ? 0.55 : isMatte ? 0.18 : 0.78,
      roughness: isCarbon ? 0.34 : isMatte ? 0.64 : 0.2,
    }),
  );

  const accentMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(loadout.accentColor),
      metalness: 0.45,
      roughness: 0.26,
    }),
  );

  const carbonMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0x151922,
      metalness: 0.35,
      roughness: 0.54,
    }),
  );

  const canopyMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0x0b1528,
      metalness: 0.85,
      roughness: 0.1,
    }),
  );

  const rimMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.88,
      roughness: 0.22,
    }),
  );

  const tireMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0x16181d,
      metalness: 0.05,
      roughness: 0.86,
    }),
  );

  const sidewallMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: TIRE_SIDEWALL_COLORS[loadout.tires],
      roughness: 0.55,
      metalness: 0.1,
    }),
  );

  const headlightMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    }),
  );

  const brakeLightMat = trackDisposable(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    }),
  );

  // 1. Primary sculpted monocoque hull
  const bodyGeo = trackDisposable(createBodyProfileGeometry(loadout.chassis));
  const bodyMesh = new THREE.Mesh(bodyGeo, primaryMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyPivot.add(bodyMesh);

  // 2. Carbon lower aero splitter & flat floor
  const arch = getChassisArchetype(loadout.chassis);
  const splitterW = arch === 'formula' ? 1.85 : 2.12;
  const splitterGeo = trackDisposable(new THREE.BoxGeometry(splitterW, 0.1, 4.75));
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.22, 0.08);
  splitter.castShadow = true;
  bodyPivot.add(splitter);

  // 3. Cockpit canopy / halo visor
  if (arch === 'formula') {
    const cockpitGeo = trackDisposable(new THREE.BoxGeometry(0.66, 0.36, 1.35));
    const cockpit = new THREE.Mesh(cockpitGeo, canopyMat);
    cockpit.position.set(0, 0.72, -0.15);
    bodyPivot.add(cockpit);

    // Sidepods for open-wheel formula car
    const podGeo = trackDisposable(new THREE.BoxGeometry(0.48, 0.42, 1.85));
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(podGeo, primaryMat);
      pod.position.set(side * 0.64, 0.48, -0.35);
      pod.castShadow = true;
      bodyPivot.add(pod);
    }

    // Wide front wing
    const fWingGeo = trackDisposable(new THREE.BoxGeometry(2.18, 0.08, 0.56));
    const fWing = new THREE.Mesh(fWingGeo, accentMat);
    fWing.position.set(0, 0.26, 2.38);
    bodyPivot.add(fWing);
  } else {
    const canopyW = loadout.chassis === 'rally' ? 1.54 : 1.46;
    const canopyH = loadout.chassis === 'rally' ? 0.5 : 0.42;
    const canopyL = loadout.chassis === 'hypercar' ? 1.9 : 1.75;
    const canopyGeo = trackDisposable(new THREE.BoxGeometry(canopyW, canopyH, canopyL));
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.set(0, loadout.chassis === 'rally' ? 1.08 : 0.96, -0.12);
    bodyPivot.add(canopy);
  }

  // 4. Center racing livery stripe
  const stripeGeo = trackDisposable(new THREE.BoxGeometry(0.38, 0.04, 4.1));
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.set(0, arch === 'formula' ? 0.66 : 0.8, 0.05);
  bodyPivot.add(stripe);

  // 5. Rear diffuser fins
  const diffGeo = trackDisposable(new THREE.BoxGeometry(1.72, 0.26, 0.42));
  const diffuser = new THREE.Mesh(diffGeo, carbonMat);
  diffuser.position.set(0, 0.3, -2.28);
  bodyPivot.add(diffuser);

  // 6. Aero-kit-specific Rear Wing (visually reflects loadout.aero!)
  const wingWidth =
    loadout.aero === 'high_downforce'
      ? 2.24
      : loadout.aero === 'low_drag'
        ? 1.7
        : 2.02;
  const wingHeight =
    loadout.aero === 'high_downforce'
      ? 1.32
      : loadout.aero === 'low_drag'
        ? 0.98
        : 1.16;

  const wingGroup = new THREE.Group();
  const pylonGeo = trackDisposable(new THREE.BoxGeometry(0.08, wingHeight - 0.65, 0.36));
  for (const side of [-0.52, 0.52]) {
    const pylon = new THREE.Mesh(pylonGeo, carbonMat);
    pylon.position.set(side, 0.65 + (wingHeight - 0.65) * 0.5, -2.08);
    wingGroup.add(pylon);
  }
  const bladeGeo = trackDisposable(new THREE.BoxGeometry(wingWidth, 0.08, 0.44));
  const mainBlade = new THREE.Mesh(bladeGeo, loadout.aero === 'active_drs' ? accentMat : carbonMat);
  mainBlade.position.set(0, wingHeight, -2.14);
  mainBlade.rotation.x = loadout.aero === 'high_downforce' ? 0.16 : 0.06;
  mainBlade.castShadow = true;
  wingGroup.add(mainBlade);

  if (loadout.aero === 'high_downforce' || loadout.aero === 'active_drs') {
    const upperBladeGeo = trackDisposable(new THREE.BoxGeometry(wingWidth * 0.96, 0.06, 0.24));
    const upperBlade = new THREE.Mesh(upperBladeGeo, primaryMat);
    upperBlade.position.set(0, wingHeight + 0.15, -2.22);
    upperBlade.rotation.x = 0.2;
    wingGroup.add(upperBlade);
  }

  // Wing endplates
  const endplateGeo = trackDisposable(new THREE.BoxGeometry(0.06, 0.34, 0.58));
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(endplateGeo, accentMat);
    plate.position.set(side * (wingWidth * 0.5), wingHeight + 0.02, -2.14);
    wingGroup.add(plate);
  }
  bodyPivot.add(wingGroup);

  // 7. LED Headlights & Full-width Brake/Tail Light Bar
  const hlGeo = trackDisposable(new THREE.BoxGeometry(0.36, 0.1, 0.12));
  for (const side of [-0.72, 0.72]) {
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(side, 0.52, 2.26);
    bodyPivot.add(hl);
  }

  const tailGeo = trackDisposable(new THREE.BoxGeometry(1.68, 0.1, 0.1));
  const tailBar = new THREE.Mesh(tailGeo, brakeLightMat);
  tailBar.position.set(0, 0.64, -2.32);
  bodyPivot.add(tailBar);

  // 8. Dual Boost Exhaust Thrusters & Dynamic Flame Cones
  const flameGeo = trackDisposable(new THREE.ConeGeometry(0.16, 1.25, 10));
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = trackDisposable(
    new THREE.MeshBasicMaterial({
      color: loadout.boost === 'ers_hybrid' ? 0x38bdf8 : 0xf97316,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const boostFlames: [THREE.Mesh, THREE.Mesh] = [
    new THREE.Mesh(flameGeo, flameMat),
    new THREE.Mesh(flameGeo, flameMat),
  ];
  boostFlames[0].position.set(-0.36, 0.34, -2.85);
  boostFlames[1].position.set(0.36, 0.34, -2.85);
  boostFlames[0].visible = false;
  boostFlames[1].visible = false;
  bodyPivot.add(boostFlames[0], boostFlames[1]);

  // 9. Four Detailed Wheels (Tire + Compound Sidewall Ring + Alloy Rim + Caliper)
  const wheelRadius = arch === 'rally' ? 0.4 : 0.38;
  const wheelWidth = arch === 'formula' ? 0.38 : 0.32;
  const tireGeo = trackDisposable(new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 20));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackDisposable(new THREE.CylinderGeometry(wheelRadius * 0.62, wheelRadius * 0.62, wheelWidth + 0.02, 14));
  rimGeo.rotateZ(Math.PI / 2);
  const ringGeo = trackDisposable(new THREE.TorusGeometry(wheelRadius * 0.78, 0.028, 8, 20));
  ringGeo.rotateY(Math.PI / 2);
  const spokeGeo = trackDisposable(new THREE.BoxGeometry(wheelWidth + 0.03, wheelRadius * 1.1, 0.07));

  const wheelTrackX = arch === 'formula' ? 1.05 : 0.98;
  const wheelConfigs: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: -wheelTrackX, z: 1.44, isFront: true },
    { x: wheelTrackX, z: 1.44, isFront: true },
    { x: -wheelTrackX, z: -1.42, isFront: false },
    { x: wheelTrackX, z: -1.42, isFront: false },
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelMeshes: THREE.Group[] = [];

  for (const cfg of wheelConfigs) {
    const hubPivot = new THREE.Group();
    hubPivot.position.set(cfg.x, wheelRadius, cfg.z);

    const spinGroup = new THREE.Group();
    const tireMesh = new THREE.Mesh(tireGeo, tireMat);
    tireMesh.castShadow = true;
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    const spokeA = new THREE.Mesh(spokeGeo, carbonMat);
    const spokeB = new THREE.Mesh(spokeGeo, carbonMat);
    spokeB.rotation.x = Math.PI / 2;

    const ringOuter = new THREE.Mesh(ringGeo, sidewallMat);
    ringOuter.position.x = cfg.x < 0 ? -wheelWidth * 0.48 : wheelWidth * 0.48;

    spinGroup.add(tireMesh, rimMesh, spokeA, spokeB, ringOuter);
    hubPivot.add(spinGroup);
    root.add(hubPivot);

    wheelMeshes.push(spinGroup);
    if (cfg.isFront) {
      frontWheelPivots.push(hubPivot);
    }
  }

  // 10. Grounded Soft Contact Shadow Disc (y = 0.03 above asphalt to avoid Z-fighting)
  const shadowGeo = trackDisposable(new THREE.PlaneGeometry(3.4, 6.2));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackDisposable(
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  return {
    root,
    bodyPivot,
    frontWheelPivots: [frontWheelPivots[0], frontWheelPivots[1]],
    wheelMeshes,
    brakeLightMat,
    boostFlames,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

export function syncVehicleRig(rig: VehicleRig, telemetry: RacerTelemetry, elapsedSec: number): void {
  rig.root.position.set(telemetry.x, telemetry.y, telemetry.z);
  rig.root.rotation.set(0, telemetry.heading, 0);

  rig.bodyPivot.rotation.z = telemetry.bodyRoll;
  rig.bodyPivot.rotation.x = telemetry.bodyPitch;

  rig.frontWheelPivots[0].rotation.y = telemetry.steerAngle;
  rig.frontWheelPivots[1].rotation.y = telemetry.steerAngle;

  for (const w of rig.wheelMeshes) {
    w.rotation.x = telemetry.wheelSpin;
  }

  rig.brakeLightMat.emissiveIntensity = telemetry.brake > 0.12 ? 3.8 : 1.0;

  const flicker = 0.85 + Math.sin(elapsedSec * 48) * 0.25;
  rig.boostFlames[0].visible = telemetry.isBoosting;
  rig.boostFlames[1].visible = telemetry.isBoosting;
  if (telemetry.isBoosting) {
    rig.boostFlames[0].scale.set(1, 1, flicker);
    rig.boostFlames[1].scale.set(1, 1, flicker);
  }
}
