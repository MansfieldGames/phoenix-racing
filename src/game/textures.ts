import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeAsphaltTextures(
  asphaltTint: string,
  maxAnisotropy: number,
): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = asphaltTint;
  ctx.fillRect(0, 0, size, size);

  // Subtle dark rubberized racing groove down the center
  const groove = ctx.createLinearGradient(0, 0, size, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0.22)');
  groove.addColorStop(0.14, 'rgba(0,0,0,0)');
  groove.addColorStop(0.42, 'rgba(0,0,0,0.18)');
  groove.addColorStop(0.58, 'rgba(0,0,0,0.18)');
  groove.addColorStop(0.86, 'rgba(0,0,0,0)');
  groove.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, size, size);

  // Deterministic asphalt aggregate grain
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1 + rand() * 2.2;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, w, w);

    const g = Math.floor(96 + rand() * 64);
    bCtx.fillStyle = `rgb(${g},${g},${g})`;
    bCtx.fillRect(x, y, w, w);
  }

  // Crisp white track edge boundary lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.fillRect(14, 0, 10, size);
  ctx.fillRect(size - 24, 0, 10, size);

  // Subtle dashed centerline guide
  ctx.fillStyle = 'rgba(241, 245, 249, 0.22)';
  for (let y = 16; y < size; y += 64) {
    ctx.fillRect(size * 0.5 - 3, y, 6, 28);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { map, bump };
}

function makeCurbTexture(primary: string, secondary: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = 4;
  const stripeH = canvas.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? primary : secondary;
    ctx.fillRect(0, i * stripeH, canvas.width, stripeH);
  }
  // Slight weathered bevel edge
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, 10, canvas.height);
  ctx.fillRect(canvas.width - 10, 0, 10, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeStartLineTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const rh = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#F8FAFC' : '#0F172A';
      ctx.fillRect(c * cw, r * rh, cw, rh);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeCarbonBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? '#A8A8A8' : '#4E4E4E';
      ctx.fillRect(x, y, 6, 4);
      ctx.fillStyle = diag ? '#555555' : '#969696';
      ctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createTrackTexturePack(
  _asphaltTint: string,
  curbPrimary: string,
  curbSecondary: string,
  maxAnisotropy: number,
): ProceduralTexturePack {
  const loader = new THREE.TextureLoader();
  const configureRoadTex = (url: string, isColor: boolean): THREE.Texture => {
    const tex = loader.load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(8, maxAnisotropy);
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    return tex;
  };
  const asphaltMap = configureRoadTex('/textures/road/Fine_American_Road_sjfnbeaa_1K_BaseColor.jpg', true);
  const asphaltBump = configureRoadTex('/textures/road/Fine_American_Road_sjfnbeaa_1K_Bump.jpg', false);
  const curbMap = makeCurbTexture(curbPrimary, curbSecondary, maxAnisotropy);
  const startLineMap = makeStartLineTexture(maxAnisotropy);
  const carbonBump = makeCarbonBumpTexture();
  const contactShadowMap = makeContactShadowTexture();

  return {
    asphaltMap,
    asphaltBump,
    curbMap,
    startLineMap,
    carbonBump,
    contactShadowMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      curbMap.dispose();
      startLineMap.dispose();
      carbonBump.dispose();
      contactShadowMap.dispose();
    },
  };
}

export function createSkyDomeTexture(skyTop: string, skyHorizon: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, skyTop);
  grad.addColorStop(0.52, skyHorizon);
  grad.addColorStop(0.65, skyHorizon);
  grad.addColorStop(1, '#0F172A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
