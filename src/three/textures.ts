import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface RoadTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Generates paired albedo, linear roughness, and micro-aggregate bump maps
 * for weathered urban Indian asphalt with tire polish bands and hairline seams.
 */
export function createAsphaltTextureSet(
  maxAnisotropy: number,
  repeatX = 4,
  repeatY = 4,
): RoadTextureSet {
  const size = 512;
  const [albedoC, actx] = makeCanvas(size, size);
  const [roughC, rctx] = makeCanvas(size, size);
  const [bumpC, bctx] = makeCanvas(size, size);

  actx.fillStyle = '#252b34';
  actx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#d4d4d4'; // ~0.83 rough dry asphalt
  rctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  const rand = makeSeededRand(40219);

  // Subtle macro patchiness (aged bituminous patches)
  for (let i = 0; i < 18; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 60 + rand() * 140;
    const h = 40 + rand() * 120;
    const dark = rand() > 0.45;
    actx.fillStyle = dark ? 'rgba(18, 22, 28, 0.24)' : 'rgba(54, 62, 74, 0.16)';
    actx.fillRect(x - w * 0.5, y - h * 0.5, w, h);
    rctx.fillStyle = dark ? 'rgba(155, 155, 155, 0.28)' : 'rgba(225, 225, 225, 0.25)';
    rctx.fillRect(x - w * 0.5, y - h * 0.5, w, h);
  }

  // Fine stone aggregate grain across albedo, roughness, and bump
  for (let i = 0; i < 12000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 26 + Math.floor(rand() * 44);
    const warm = rand() > 0.62 ? 5 : 0;
    const s = rand() > 0.88 ? 2.4 : 1.3;
    actx.fillStyle = `rgba(${v + warm}, ${v + 3}, ${v + 8}, ${0.18 + rand() * 0.28})`;
    actx.fillRect(x, y, s, s);

    const b = 92 + Math.floor(rand() * 72);
    bctx.fillStyle = `rgba(${b}, ${b}, ${b}, 0.35)`;
    bctx.fillRect(x, y, s, s);

    if (i % 3 === 0) {
      const rv = 185 + Math.floor(rand() * 65);
      rctx.fillStyle = `rgba(${rv}, ${rv}, ${rv}, 0.25)`;
      rctx.fillRect(x, y, s * 1.4, s * 1.4);
    }
  }

  // Polished tire-track bands (slightly darker & glossier under sunlight/dusk)
  for (const cx of [108, 256, 404]) {
    const agrad = actx.createLinearGradient(cx - 34, 0, cx + 34, 0);
    agrad.addColorStop(0, 'rgba(10, 14, 20, 0)');
    agrad.addColorStop(0.5, 'rgba(10, 14, 20, 0.26)');
    agrad.addColorStop(1, 'rgba(10, 14, 20, 0)');
    actx.fillStyle = agrad;
    actx.fillRect(cx - 34, 0, 68, size);

    const rgrad = rctx.createLinearGradient(cx - 30, 0, cx + 30, 0);
    rgrad.addColorStop(0, 'rgba(120, 120, 120, 0)');
    rgrad.addColorStop(0.5, 'rgba(120, 120, 120, 0.45)');
    rgrad.addColorStop(1, 'rgba(120, 120, 120, 0)');
    rctx.fillStyle = rgrad;
    rctx.fillRect(cx - 30, 0, 60, size);
  }

  // Subtle asphalt tar repair seams
  actx.strokeStyle = 'rgba(10, 13, 18, 0.38)';
  bctx.strokeStyle = 'rgba(30, 30, 30, 0.42)';
  actx.lineWidth = 1.4;
  bctx.lineWidth = 1.8;
  for (let i = 0; i < 6; i++) {
    const y0 = 30 + rand() * (size - 60);
    const pts: [number, number][] = [
      [rand() * 90, y0],
      [150 + rand() * 140, y0 + (rand() - 0.5) * 26],
      [340 + rand() * 140, y0 + (rand() - 0.5) * 22],
    ];
    for (const ctx of [actx, bctx]) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.stroke();
    }
  }

  const configure = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = maxAnisotropy;
    return t;
  };

  return {
    map: configure(albedoC, true),
    roughnessMap: configure(roughC, false),
    bumpMap: configure(bumpC, false),
  };
}

/** Backwards-compatible wrapper */
export function createAsphaltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  return createAsphaltTextureSet(maxAnisotropy, 4, 4).map;
}

/**
 * Interlocking concrete paver tile texture for realistic Indian urban footpaths
 */
export function createSidewalkPaverTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = makeSeededRand(9917);

  ctx.fillStyle = '#aeb6c1';
  ctx.fillRect(0, 0, size, size);

  const brickW = 32;
  const brickH = 16;
  for (let row = 0; row < size / brickH; row++) {
    const offset = row % 2 === 0 ? 0 : brickW * 0.5;
    for (let col = -1; col <= size / brickW; col++) {
      const x = col * brickW + offset;
      const y = row * brickH;
      const tone = 192 + Math.floor((rand() - 0.5) * 26);
      const warm = rand() > 0.7 ? 10 : 0;
      ctx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.5)}, ${tone - Math.floor(warm * 0.4)})`;
      ctx.fillRect(x + 1.5, y + 1.5, brickW - 3, brickH - 3);
      // Subtle top bevel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 1.5, y + 1.5, brickW - 3, 2);
      // Subtle grit speck
      ctx.fillStyle = 'rgba(51,65,85,0.08)';
      ctx.fillRect(x + 4 + rand() * 20, y + 4 + rand() * 8, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Natural mottled urban lawn/soil terrain texture so outer ground looks organic
 */
export function createGroundGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const rand = makeSeededRand(77231);

  ctx.fillStyle = '#5e7d5f';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const g = 92 + Math.floor(rand() * 58);
    const r = Math.floor(g * (0.72 + rand() * 0.14));
    const b = Math.floor(g * (0.64 + rand() * 0.12));
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.28 + rand() * 0.35})`;
    ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createKerbStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 32);
  const stripeW = 32;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#f0b429' : '#18202c';
    ctx.fillRect(i * stripeW, 0, stripeW, 32);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(i * stripeW, 0, stripeW, 4);
  }
  const dirt = ctx.createLinearGradient(0, 16, 0, 32);
  dirt.addColorStop(0, 'rgba(0,0,0,0)');
  dirt.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = dirt;
  ctx.fillRect(0, 16, 256, 16);

  // Subtle concrete joint seams every 32px
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(i * stripeW, 0, 1.5, 32);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export type BuildingStyle =
  | 'glass_tower'
  | 'modern_office'
  | 'residential'
  | 'tech_park'
  | 'terracotta'
  | 'corporate_bronze';

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Generates physically-consistent building facade textures:
 * - Crisp albedo with floor spandrels, recessed window frames, mullions, blinds & sky gradients
 * - Linear roughness map (shiny glass panes vs matte concrete/stone walls)
 * - Emissive map for warm lit interior offices/apartments at dusk
 * - Subtle bump map for architectural depth
 */
export function createBuildingFacadeSet(
  style: BuildingStyle,
  baseHex: string,
  litColor: string,
  maxAnisotropy: number,
  seed = 1,
): FacadeTextureSet {
  const W = 512;
  const H = 1024;
  const [albedoC, actx] = makeCanvas(W, H);
  const [roughC, rctx] = makeCanvas(W, H);
  const [emissiveC, ectx] = makeCanvas(W, H);
  const [bumpC, bctx] = makeCanvas(W, H);

  const rand = makeSeededRand(seed * 7919 + 104729);

  // Base masonry / cladding
  actx.fillStyle = baseHex;
  actx.fillRect(0, 0, W, H);
  rctx.fillStyle = style === 'glass_tower' ? '#585858' : '#d8d8d8';
  rctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#929292';
  bctx.fillRect(0, 0, W, H);

  // Subtle vertical weathering / plaster variation
  for (let i = 0; i < 1600; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const alpha = 0.025 + rand() * 0.04;
    actx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(15,23,42,${alpha})`;
    actx.fillRect(x, y, 2 + rand() * 6, 4 + rand() * 14);
  }

  const rows = style === 'glass_tower' || style === 'corporate_bronze' ? 18 : 14;
  const cols = style === 'glass_tower' || style === 'corporate_bronze' ? 10 : 8;
  const rowH = H / rows;
  const colW = W / cols;

  for (let r = 0; r < rows; r++) {
    const yTop = r * rowH;

    // Horizontal architectural spandrel band & shadow line
    actx.fillStyle = style === 'glass_tower' ? 'rgba(15, 28, 46, 0.72)' : 'rgba(15, 23, 42, 0.22)';
    actx.fillRect(0, yTop, W, style === 'glass_tower' ? 9 : 7);
    actx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    actx.fillRect(0, yTop + (style === 'glass_tower' ? 9 : 7), W, 2);
    bctx.fillStyle = '#d4d4d4';
    bctx.fillRect(0, yTop, W, 6);

    // Subtle rain streak under ledges
    const streakGrad = actx.createLinearGradient(0, yTop + 6, 0, yTop + 20);
    streakGrad.addColorStop(0, 'rgba(15, 23, 42, 0.12)');
    streakGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    actx.fillStyle = streakGrad;
    actx.fillRect(0, yTop + 6, W, 14);

    // Skip ground-level strip (3D lobby storefront covers it cleanly)
    if (r === rows - 1) continue;

    for (let c = 0; c < cols; c++) {
      const xLeft = c * colW;
      const padX =
        style === 'glass_tower' || style === 'corporate_bronze'
          ? 4
          : style === 'tech_park'
            ? 5
            : 9;
      const padY = style === 'glass_tower' || style === 'corporate_bronze' ? 11 : 14;
      const winW = colW - padX * 2;
      const winH = rowH - padY - 8;
      const wx = xLeft + padX;
      const wy = yTop + padY;

      // Recessed sill & lintel
      actx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      actx.fillRect(wx - 2, wy - 2, winW + 4, winH + 4);
      actx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      actx.fillRect(wx - 3, wy + winH + 1, winW + 6, 3);
      bctx.fillStyle = '#383838'; // recessed window
      bctx.fillRect(wx, wy, winW, winH);
      rctx.fillStyle = '#141414'; // ultra-smooth reflective glass!
      rctx.fillRect(wx, wy, winW, winH);

      // Sky-reflection vertical gradient inside every window pane
      const isLit = rand() > (style === 'residential' ? 0.62 : 0.56);
      const paneGrad = actx.createLinearGradient(wx, wy, wx, wy + winH);
      if (style === 'glass_tower') {
        paneGrad.addColorStop(0, isLit ? '#3a6287' : '#264461');
        paneGrad.addColorStop(0.55, isLit ? '#264769' : '#182b40');
        paneGrad.addColorStop(1, '#101d2e');
      } else {
        paneGrad.addColorStop(0, isLit ? '#3b4e63' : '#1f3042');
        paneGrad.addColorStop(1, '#111a26');
      }
      actx.fillStyle = paneGrad;
      actx.fillRect(wx, wy, winW, winH);

      // Subtle interior blinds / curtains / ceiling band on random offices & flats
      if (rand() > 0.58) {
        const blindH = winH * (0.25 + rand() * 0.42);
        actx.fillStyle = style === 'residential' ? 'rgba(226, 215, 198, 0.28)' : 'rgba(203, 213, 225, 0.22)';
        actx.fillRect(wx, wy, winW, blindH);
      }

      // Diagonal daylight sky specular streak across glass
      if (rand() > 0.35) {
        actx.save();
        actx.beginPath();
        actx.rect(wx, wy, winW, winH);
        actx.clip();
        actx.fillStyle = 'rgba(186, 230, 253, 0.14)';
        actx.beginPath();
        actx.moveTo(wx - 4, wy + winH);
        actx.lineTo(wx + winW * 0.42, wy);
        actx.lineTo(wx + winW * 0.62, wy);
        actx.lineTo(wx + winW * 0.18, wy + winH);
        actx.closePath();
        actx.fill();
        actx.restore();
      }

      // Emissive warm interior glow (turns on smoothly in Dusk mood via emissiveIntensity)
      if (isLit) {
        const eGrad = ectx.createLinearGradient(wx, wy, wx, wy + winH);
        eGrad.addColorStop(0, '#ffffff');
        eGrad.addColorStop(0.75, litColor);
        eGrad.addColorStop(1, 'rgba(0,0,0,0.2)');
        ectx.globalAlpha = 0.42 + rand() * 0.5;
        ectx.fillStyle = eGrad;
        ectx.fillRect(wx + 2, wy + 2, winW - 4, winH - 4);
        ectx.globalAlpha = 1;
      }

      // Crisp aluminum mullions
      actx.fillStyle = 'rgba(15, 23, 42, 0.58)';
      ectx.fillStyle = '#000000';
      const mullionX = wx + winW * 0.5 - 1;
      actx.fillRect(mullionX, wy, 2, winH);
      ectx.fillRect(mullionX, wy, 2, winH);
      if (style === 'modern_office' || style === 'tech_park') {
        actx.fillRect(wx, wy + winH * 0.62, winW, 1.5);
        ectx.fillRect(wx, wy + winH * 0.62, winW, 1.5);
      }

      // Subtle small AC grille box under occasional residential/terracotta windows
      if ((style === 'residential' || style === 'terracotta') && rand() > 0.72) {
        actx.fillStyle = '#cbd5e1';
        actx.fillRect(wx + winW * 0.62, wy + winH + 2, winW * 0.34, 7);
        actx.fillStyle = '#334155';
        actx.fillRect(wx + winW * 0.66, wy + winH + 4, winW * 0.24, 3);
      }
    }
  }

  // Vertical structural pilasters on concrete buildings
  if (style !== 'glass_tower' && style !== 'corporate_bronze') {
    for (let x = 0; x < W; x += W / 4) {
      actx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      actx.fillRect(x, 0, 5, H);
      actx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      actx.fillRect(x + 5, 0, 3, H);
      bctx.fillStyle = '#d8d8d8';
      bctx.fillRect(x, 0, 6, H);
    }
  } else {
    // Sleek vertical curtain-wall fins
    for (let c = 0; c <= cols; c++) {
      const x = c * colW;
      actx.fillStyle = 'rgba(203, 213, 225, 0.24)';
      actx.fillRect(x - 1, 0, 2, H);
      bctx.fillStyle = '#e0e0e0';
      bctx.fillRect(x - 1, 0, 2, H);
    }
  }

  const makeTex = (c: HTMLCanvasElement, srgb: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  return {
    map: makeTex(albedoC, true),
    roughnessMap: makeTex(roughC, false),
    emissiveMap: makeTex(emissiveC, true),
    bumpMap: makeTex(bumpC, false),
  };
}

/** Backwards-compatible wrapper */
export function createBuildingFacadeTexture(
  baseHex: string,
  litColor: string,
  maxAnisotropy: number,
  seed = 1,
): THREE.CanvasTexture {
  return createBuildingFacadeSet('modern_office', baseHex, litColor, maxAnisotropy, seed).map;
}

/**
 * Ground-floor glazed retail / corporate lobby storefront texture
 */
export function createStorefrontTexture(
  accentHex: string,
  maxAnisotropy: number,
  seed = 1,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  const rand = makeSeededRand(seed * 3571 + 42);

  // Granite plinth base
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 512, 128);

  // Fascia signboard band
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 24, 512, 2);

  // Subtle decorative minimalist signage blocks (no real brand names)
  for (let b = 0; b < 4; b++) {
    const bx = 24 + b * 124;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
    ctx.fillRect(bx, 9, 44 + rand() * 34, 8);
  }

  // Glazed bays
  for (let i = 0; i < 6; i++) {
    const x = 10 + i * 84;
    const w = 72;
    const y = 32;
    const h = 84;
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    const warm = rand() > 0.35;
    grad.addColorStop(0, warm ? '#3e4f5f' : '#1e293b');
    grad.addColorStop(0.55, warm ? '#6f6249' : '#1f3347');
    grad.addColorStop(1, '#111827');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    // Subtle vertical diagonal reflection
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x + 8, y, 10, h);
    // Double door seam on alternating bays
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.fillRect(x + w * 0.5 - 1, y, 2, h);
  }

  // Bottom concrete curb kick-plate
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 116, 512, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Procedural soft radial contact shadow texture placed beneath vehicles & pedestrians
 * so every moving object sits visibly grounded on asphalt.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 60);
  grad.addColorStop(0, 'rgba(6, 10, 16, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 10, 16, 0.42)');
  grad.addColorStop(1, 'rgba(6, 10, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/**
 * Procedural realistic atmospheric sky dome texture (equirectangular-like vertical gradient + wispy clouds)
 */
export type SkyMood = 'golden' | 'daylight' | 'dusk' | 'night';

/**
 * Procedural realistic atmospheric sky dome texture (equirectangular-like vertical gradient + wispy clouds)
 * Supports GTA-inspired Golden Hour, crisp Daylight, vibrant Dusk, and metropolitan Night.
 */
export function createSkyDomeTexture(mood: SkyMood): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  if (mood === 'night') {
    grad.addColorStop(0, '#040814');
    grad.addColorStop(0.36, '#09142a');
    grad.addColorStop(0.52, '#132442');
    grad.addColorStop(0.59, '#243554');
    grad.addColorStop(0.65, '#192438');
    grad.addColorStop(1, '#070b14');
  } else if (mood === 'dusk') {
    grad.addColorStop(0, '#10183a');
    grad.addColorStop(0.28, '#28366a');
    grad.addColorStop(0.46, '#6f487a');
    grad.addColorStop(0.55, '#db6b68');
    grad.addColorStop(0.61, '#f4a261');
    grad.addColorStop(0.67, '#433857');
    grad.addColorStop(1, '#14172a');
  } else if (mood === 'golden') {
    grad.addColorStop(0, '#1c6ea4');
    grad.addColorStop(0.26, '#39a0ca');
    grad.addColorStop(0.45, '#86cbe0');
    grad.addColorStop(0.54, '#f9c79b');
    grad.addColorStop(0.6, '#ffab73');
    grad.addColorStop(0.66, '#d9b59d');
    grad.addColorStop(1, '#859ab0');
  } else {
    grad.addColorStop(0, '#2a6bb5');
    grad.addColorStop(0.28, '#5a9be0');
    grad.addColorStop(0.5, '#a8cff0');
    grad.addColorStop(0.58, '#dcebf7');
    grad.addColorStop(0.66, '#c8dcee');
    grad.addColorStop(1, '#9ab2c6');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle twinkling stars at night
  if (mood === 'night') {
    const starRand = makeSeededRand(9907);
    for (let i = 0; i < 220; i++) {
      const sx = starRand() * 1024;
      const sy = starRand() * 235;
      const sr = starRand() > 0.86 ? 1.5 : 0.85;
      ctx.fillStyle = `rgba(235, 244, 255, ${0.35 + starRand() * 0.6})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle realistic high-altitude wispy clouds
  const rand = makeSeededRand(
    mood === 'dusk' ? 8841 : mood === 'golden' ? 6271 : mood === 'night' ? 4411 : 3319,
  );
  const cloudCount = mood === 'night' ? 18 : 48;
  for (let i = 0; i < cloudCount; i++) {
    const cx = rand() * 1024;
    const cy = 92 + rand() * 172;
    const rx = 48 + rand() * 128;
    const ry = 6 + rand() * 19;
    const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    if (mood === 'night') {
      cg.addColorStop(0, 'rgba(62, 82, 118, 0.22)');
      cg.addColorStop(1, 'rgba(30, 42, 68, 0)');
    } else if (mood === 'dusk') {
      cg.addColorStop(0, 'rgba(255, 198, 152, 0.34)');
      cg.addColorStop(0.48, 'rgba(210, 110, 138, 0.18)');
      cg.addColorStop(1, 'rgba(182, 118, 128, 0)');
    } else if (mood === 'golden') {
      cg.addColorStop(0, 'rgba(255, 236, 206, 0.44)');
      cg.addColorStop(0.5, 'rgba(255, 188, 146, 0.2)');
      cg.addColorStop(1, 'rgba(255, 188, 146, 0)');
    } else {
      cg.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
      cg.addColorStop(0.5, 'rgba(241, 248, 255, 0.16)');
      cg.addColorStop(1, 'rgba(241, 248, 255, 0)');
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Solar / lunar glow disc
  if (mood === 'night') {
    const mx = 740;
    const my = 112;
    const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 58);
    mg.addColorStop(0, 'rgba(226, 238, 255, 0.9)');
    mg.addColorStop(0.3, 'rgba(148, 184, 238, 0.28)');
    mg.addColorStop(1, 'rgba(120, 160, 220, 0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - 64, my - 64, 128, 128);
  } else {
    const sunX = mood === 'dusk' ? 765 : mood === 'golden' ? 730 : 690;
    const sunY = mood === 'dusk' ? 286 : mood === 'golden' ? 268 : 165;
    const sg = ctx.createRadialGradient(sunX, sunY, 5, sunX, sunY, mood === 'golden' ? 130 : 100);
    sg.addColorStop(
      0,
      mood === 'golden'
        ? 'rgba(255, 245, 212, 0.98)'
        : mood === 'dusk'
          ? 'rgba(255, 226, 172, 0.94)'
          : 'rgba(255, 252, 235, 0.85)',
    );
    sg.addColorStop(
      0.28,
      mood === 'golden'
        ? 'rgba(255, 186, 118, 0.52)'
        : mood === 'dusk'
          ? 'rgba(255, 148, 108, 0.44)'
          : 'rgba(255, 244, 214, 0.25)',
    );
    sg.addColorStop(1, 'rgba(255, 210, 150, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/** Soft forward headlight beam pool projected on asphalt at dusk */
export function createHeadlightPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 118, 4, 64, 58, 72);
  grad.addColorStop(0, 'rgba(255, 244, 204, 0.72)');
  grad.addColorStop(0.42, 'rgba(255, 232, 168, 0.24)');
  grad.addColorStop(1, 'rgba(255, 232, 168, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(46, 126);
  ctx.lineTo(82, 126);
  ctx.lineTo(122, 6);
  ctx.lineTo(6, 6);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial bloom halo used for traffic signal lenses and emergency roof beacons */
export function createGlowHaloTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoadArrowTexture(
  kind: 'straight' | 'left' | 'right' | 'straight-left' | 'straight-right',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';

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
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#0f5c46');
  grad.addColorStop(1, '#0b4434');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, 496, 112);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 52);

  ctx.fillStyle = '#d1fae5';
  ctx.font = '600 19px "DM Sans", sans-serif';
  ctx.fillText('LEFT-HAND TRAFFIC  ·  KEEP LANE', 256, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Realistic rooftop concrete helipad marking with yellow safety circle & white H */
export function createHelipadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#525e6d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete grain
  const rand = makeSeededRand(9921);
  for (let i = 0; i < 1600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.06)';
    ctx.fillRect(x, y, 3, 3);
  }

  // Outer dashed safety border
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(256, 256, 210, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 178, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp H symbol
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(174, 152, 34, 208);
  ctx.fillRect(304, 152, 34, 208);
  ctx.fillRect(174, 238, 164, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Realistic ground-floor commercial fascia signage board */
export function createShopSignTexture(
  label: string,
  bgHex: string,
  accentHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 12, 96);
  ctx.fillRect(0, 86, 512, 10);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 260, 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Realistic Indian NH-65 green reflective overhead highway directional gantry sign */
export function createHighwayGantryTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 192);
  ctx.fillStyle = '#0d5e3d';
  ctx.fillRect(0, 0, 1024, 192);

  // Crisp outer white reflective border
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 172);

  // Vertical lane dividers
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(342, 24, 3, 144);
  ctx.fillRect(682, 24, 3, 144);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Left lane
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('NH-65', 176, 56);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('← BENZ CIRCLE', 176, 114);

  // Center lane
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('↑ MG ROAD', 512, 74);
  ctx.font = 'bold 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#bbf7d0';
  ctx.fillText('CITY CENTER · 2 KM', 512, 128);

  // Right lane
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('AIRPORT →', 852, 78);
  ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#fde047';
  ctx.fillText('12 KM · EXPRESSWAY', 852, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Realistic Hospital medical fascia with red cross emblem */
export function createHospitalCrossTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = '#0d9488';
  ctx.fillRect(0, 98, 512, 14);

  // Red cross badge
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(36, 22, 20, 62);
  ctx.fillRect(15, 43, 62, 20);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 36px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX HOSPITAL', 98, 42);
  ctx.fillStyle = '#dc2626';
  ctx.font = 'bold 19px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('24×7 EMERGENCY · TRAUMA CARE', 98, 76);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Indian Petrol Pump / EV Station canopy fascia texture */
export function createPetrolCanopyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 82, 512, 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FUEL 24×7  ·  EV CHARGE', 256, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Grand Shopping Mall & IMAX Multiplex illuminated fascia */
export function createMallSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 112);
  const g = ctx.createLinearGradient(0, 0, 512, 112);
  g.addColorStop(0, '#0f172a');
  g.addColorStop(1, '#1e3a5f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = '#0d9488';
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 102, 512, 10);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 40px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NEXUS MALL  ·  IMAX', 256, 46);
  ctx.fillStyle = '#bae6fd';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('SHOPPING · CINEMA · FOOD COURT', 256, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** City Fire & Rescue Station 1 fascia sign */
export function createFireStationSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillRect(0, 86, 512, 10);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FIRE & RESCUE  ·  STN 1', 256, 42);
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 16px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('EMERGENCY RESPONSE · 101', 256, 70);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Corner Plaza Cafe, Bakery & Bank streetfront fascia */
export function createCafeSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#fffbf5';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#b45309';
  ctx.fillRect(0, 84, 512, 12);
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 0, 512, 10);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 32px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CITY CAFE · BANK', 256, 46);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Architectural Grand City Hotel slate, bronze, and teal fascia sign */
export function createHotelSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 112);
  const g = ctx.createLinearGradient(0, 0, 512, 112);
  g.addColorStop(0, '#0f172a');
  g.addColorStop(0.55, '#1e293b');
  g.addColorStop(1, '#115e59');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 112);
  ctx.fillStyle = '#0d9488';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillStyle = '#c89d66';
  ctx.fillRect(0, 104, 512, 8);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 38px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GRAND CITY HOTEL', 256, 46);
  ctx.fillStyle = '#e2c799';
  ctx.font = '600 17px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('BUSINESS SUITES  ·  ROOFTOP DINING', 256, 82);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/** Soft warm radial light-pool texture for streetlamps at dusk and night */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 214, 132, 0.94)');
  grad.addColorStop(0.42, 'rgba(255, 198, 102, 0.36)');
  grad.addColorStop(0.75, 'rgba(255, 184, 88, 0.10)');
  grad.addColorStop(1, 'rgba(255, 184, 88, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
