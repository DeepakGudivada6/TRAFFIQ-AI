import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#1b2029';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 20 + Math.floor(Math.random() * 26);
    const alpha = 0.2 + Math.random() * 0.25;
    ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, ${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight tire-track darkening bands
  ctx.fillStyle = 'rgba(10, 14, 20, 0.22)';
  ctx.fillRect(90, 0, 48, 512);
  ctx.fillRect(230, 0, 48, 512);
  ctx.fillRect(370, 0, 48, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createKerbStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 32);
  const stripeW = 32;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#eab308' : '#111827';
    ctx.fillRect(i * stripeW, 0, stripeW, 32);
  }
  // Subtle weathering strip
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(0, 24, 256, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createBuildingFacadeTexture(
  baseHex: string,
  litColor: string,
  maxAnisotropy: number,
  seed = 1,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle horizontal slab bands
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  for (let y = 0; y < 512; y += 32) {
    ctx.fillRect(0, y, 256, 3);
  }

  // Deterministic pseudo-random windows
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  for (let row = 1; row < 15; row++) {
    const y = row * 32 + 8;
    for (let col = 0; col < 8; col++) {
      const x = col * 32 + 6;
      const r = rand();
      if (r > 0.62) {
        ctx.fillStyle = litColor;
        ctx.globalAlpha = 0.55 + rand() * 0.4;
      } else if (r > 0.3) {
        ctx.fillStyle = '#1e293b';
        ctx.globalAlpha = 0.9;
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.globalAlpha = 0.95;
      }
      ctx.fillRect(x, y, 20, 16);
    }
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createRoadArrowTexture(
  kind: 'straight' | 'left' | 'right' | 'straight-left' | 'straight-right',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';

  const drawStraight = () => {
    ctx.fillRect(55, 86, 18, 146);
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(100, 96);
    ctx.lineTo(28, 96);
    ctx.closePath();
    ctx.fill();
  };

  if (kind === 'straight') {
    drawStraight();
  } else if (kind === 'left') {
    ctx.fillRect(55, 110, 18, 122);
    ctx.fillRect(28, 102, 45, 18);
    ctx.beginPath();
    ctx.moveTo(8, 111);
    ctx.lineTo(42, 78);
    ctx.lineTo(42, 144);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'right') {
    ctx.fillRect(55, 110, 18, 122);
    ctx.fillRect(55, 102, 45, 18);
    ctx.beginPath();
    ctx.moveTo(120, 111);
    ctx.lineTo(86, 78);
    ctx.lineTo(86, 144);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'straight-left') {
    drawStraight();
    ctx.fillRect(26, 128, 32, 16);
    ctx.beginPath();
    ctx.moveTo(8, 136);
    ctx.lineTo(38, 108);
    ctx.lineTo(38, 164);
    ctx.closePath();
    ctx.fill();
  } else {
    drawStraight();
    ctx.fillRect(70, 128, 32, 16);
    ctx.beginPath();
    ctx.moveTo(120, 136);
    ctx.lineTo(90, 108);
    ctx.lineTo(90, 164);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createIndianSignTexture(label: string, maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#0f4c3a';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 52);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 20px "DM Sans", sans-serif';
  ctx.fillText('LEFT-HAND TRAFFIC  ·  KEEP LANE', 256, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
