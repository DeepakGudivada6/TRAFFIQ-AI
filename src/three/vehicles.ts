import * as THREE from 'three';
import type { VehicleClass } from '../types/traffic';
import {
  createContactShadowTexture,
  createGlowHaloTexture,
  createHeadlightPoolTexture,
} from './textures';

const SHARED_MATERIALS = {
  tire: new THREE.MeshStandardMaterial({ color: 0x15181e, roughness: 0.92, metalness: 0.04 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xc5ced8, roughness: 0.2, metalness: 0.92 }),
  brakeDisc: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.8 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.14, metalness: 0.96 }),
  mattePlastic: new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.78, metalness: 0.08 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42, metalness: 0.08 }),
  plateYellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.46, metalness: 0.08 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: 0x111f2e,
    roughness: 0.05,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
  }),
  headlight: new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xffe4a0,
    emissiveIntensity: 1.9,
    roughness: 0.12,
  }),
  taillight: new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  }),
  brakeLight: new THREE.MeshStandardMaterial({
    color: 0xff1f1f,
    emissive: 0xff1e1e,
    emissiveIntensity: 2.8,
    roughness: 0.12,
  }),
  destLed: new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  }),
  autoGreen: new THREE.MeshPhysicalMaterial({
    color: 0x0c6b42,
    roughness: 0.28,
    metalness: 0.25,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
  }),
  autoYellow: new THREE.MeshStandardMaterial({
    color: 0xf2b705,
    roughness: 0.56,
    metalness: 0.08,
  }),
  busWhite: new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    roughness: 0.28,
    metalness: 0.16,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
  }),
  busBlue: new THREE.MeshPhysicalMaterial({
    color: 0x1d4ed8,
    roughness: 0.24,
    metalness: 0.32,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  }),
  busGreen: new THREE.MeshPhysicalMaterial({
    color: 0x15803d,
    roughness: 0.28,
    metalness: 0.26,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
  }),
  truckCargo: new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.62,
    metalness: 0.28,
  }),
  truckCargoAlt: new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.54,
    metalness: 0.24,
  }),
  truckCab: new THREE.MeshPhysicalMaterial({
    color: 0xd97706,
    roughness: 0.26,
    metalness: 0.34,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  }),
  ambulanceWhite: new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.22,
    metalness: 0.18,
    clearcoat: 0.95,
    clearcoatRoughness: 0.09,
  }),
  ambulanceRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.26, metalness: 0.2 }),
  policeNavy: new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.2,
    metalness: 0.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  }),
  policeGold: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.24, metalness: 0.72 }),
  fireRed: new THREE.MeshPhysicalMaterial({
    color: 0xb91c1c,
    roughness: 0.22,
    metalness: 0.34,
    clearcoat: 0.95,
    clearcoatRoughness: 0.09,
  }),
  fireYellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.24 }),
  beaconRed: new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.8,
    roughness: 0.15,
  }),
  beaconBlue: new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 2.8,
    roughness: 0.15,
  }),
  riderJacket: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.84, metalness: 0.06 }),
  riderJeans: new THREE.MeshStandardMaterial({ color: 0x264166, roughness: 0.88, metalness: 0.04 }),
  helmet: new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    roughness: 0.16,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  }),
  helmetVisor: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.82 }),
  headlightBeam: new THREE.MeshBasicMaterial({
    map: typeof document !== 'undefined' ? createHeadlightPoolTexture() : null,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
  contactShadow: new THREE.MeshBasicMaterial({
    map: typeof document !== 'undefined' ? createContactShadowTexture() : null,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  }),
};

const SHARED_GLOW_TEX = typeof document !== 'undefined' ? createGlowHaloTexture() : null;
const BEACON_HALO_RED_MAT = new THREE.SpriteMaterial({
  map: SHARED_GLOW_TEX,
  color: 0xff3b30,
  transparent: true,
  opacity: 0.55,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const BEACON_HALO_BLUE_MAT = new THREE.SpriteMaterial({
  map: SHARED_GLOW_TEX,
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.55,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});

/** Updates dusk headlight beam pool opacity globally across all spawned vehicles */
export function setHeadlightBeamOpacity(opacity: number): void {
  SHARED_MATERIALS.headlightBeam.opacity = opacity;
}

/** Boosts emergency strobe halo bloom at dusk for realistic visibility */
export function setEmergencyHaloIntensity(dusk: boolean): void {
  const op = dusk ? 0.92 : 0.48;
  BEACON_HALO_RED_MAT.opacity = op;
  BEACON_HALO_BLUE_MAT.opacity = op;
}

const CAR_COLORS = [
  0xeef2f6, // Pearl White
  0x9aa6b5, // Metallic Silver
  0x2b3441, // Graphite Grey
  0x0b6eb5, // Deep Metallic Blue
  0x0d7a71, // Urban Teal
  0xa61e26, // Crimson Red
  0xb97a3d, // Champagne Bronze
  0x1c2533, // Midnight Black
];

const CAR_PAINT_MATS = CAR_COLORS.map(
  (color) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.2,
      metalness: 0.62,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
    }),
);

const BIKE_PAINT_MATS = [
  new THREE.MeshPhysicalMaterial({ color: 0x1e293b, roughness: 0.26, metalness: 0.65, clearcoat: 0.9 }),
  new THREE.MeshPhysicalMaterial({ color: 0xb91c1c, roughness: 0.24, metalness: 0.58, clearcoat: 0.95 }),
  new THREE.MeshPhysicalMaterial({ color: 0x0369a1, roughness: 0.24, metalness: 0.62, clearcoat: 0.92 }),
];

// Shared cached wheel geometries
const WHEEL_GEO = new THREE.CylinderGeometry(0.32, 0.32, 0.23, 14);
WHEEL_GEO.rotateZ(Math.PI / 2);
const RIM_GEO = new THREE.CylinderGeometry(0.2, 0.2, 0.25, 10);
RIM_GEO.rotateZ(Math.PI / 2);
const HUB_GEO = new THREE.CylinderGeometry(0.08, 0.08, 0.27, 8);
HUB_GEO.rotateZ(Math.PI / 2);

const BIG_WHEEL_GEO = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14);
BIG_WHEEL_GEO.rotateZ(Math.PI / 2);
const BIG_RIM_GEO = new THREE.CylinderGeometry(0.25, 0.25, 0.32, 10);
BIG_RIM_GEO.rotateZ(Math.PI / 2);

const SMALL_WHEEL_GEO = new THREE.CylinderGeometry(0.23, 0.23, 0.16, 12);
SMALL_WHEEL_GEO.rotateZ(Math.PI / 2);
const SMALL_RIM_GEO = new THREE.CylinderGeometry(0.13, 0.13, 0.18, 8);
SMALL_RIM_GEO.rotateZ(Math.PI / 2);

const BOX_GEO_CACHE = new Map<string, THREE.BoxGeometry>();
function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}_${h}_${d}`;
  let geo = BOX_GEO_CACHE.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    BOX_GEO_CACHE.set(key, geo);
  }
  return geo;
}

const SPHERE_GEO_CACHE = new Map<string, THREE.SphereGeometry>();
function sphereGeo(r: number, wSeg: number, hSeg: number): THREE.SphereGeometry {
  const key = `${r}_${wSeg}_${hSeg}`;
  let geo = SPHERE_GEO_CACHE.get(key);
  if (!geo) {
    geo = new THREE.SphereGeometry(r, wSeg, hSeg);
    SPHERE_GEO_CACHE.set(key, geo);
  }
  return geo;
}

const PLANE_GEO_CACHE = new Map<string, THREE.PlaneGeometry>();
function planeGeo(w: number, d: number): THREE.PlaneGeometry {
  const key = `${w}_${d}`;
  let geo = PLANE_GEO_CACHE.get(key);
  if (!geo) {
    geo = new THREE.PlaneGeometry(w, d);
    PLANE_GEO_CACHE.set(key, geo);
  }
  return geo;
}

// Extruded sculpted vehicle side profiles (x = longitudinal z after rotateY, y = height)
let SEDAN_LOWER_GEO: THREE.ExtrudeGeometry | null = null;
let SEDAN_CABIN_GEO: THREE.ExtrudeGeometry | null = null;
let SEDAN_GLASS_GEO: THREE.ExtrudeGeometry | null = null;
let SUV_LOWER_GEO: THREE.ExtrudeGeometry | null = null;
let SUV_CABIN_GEO: THREE.ExtrudeGeometry | null = null;
let SUV_GLASS_GEO: THREE.ExtrudeGeometry | null = null;
let BUS_SHELL_GEO: THREE.ExtrudeGeometry | null = null;
let AUTO_CANOPY_GEO: THREE.ExtrudeGeometry | null = null;

function ensureSculptedGeometries() {
  if (SEDAN_LOWER_GEO) return;

  // Car lower body side silhouette (length ~4.2m along +X before rotation -> +Z after rotateY(-PI/2))
  const lower = new THREE.Shape();
  lower.moveTo(-2.06, 0.34);
  lower.lineTo(-2.1, 0.62);
  lower.quadraticCurveTo(-2.08, 0.9, -1.78, 0.94); // Trunk lip
  lower.lineTo(0.95, 0.94); // Beltline
  lower.quadraticCurveTo(1.78, 0.88, 2.08, 0.64); // Sculpted hood slope
  lower.quadraticCurveTo(2.14, 0.44, 2.04, 0.32); // Front nose & bumper
  lower.lineTo(-2.06, 0.32);

  SEDAN_LOWER_GEO = new THREE.ExtrudeGeometry(lower, {
    depth: 1.62,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
    curveSegments: 6,
  });
  SEDAN_LOWER_GEO.translate(0, 0, -0.81);
  SEDAN_LOWER_GEO.rotateY(-Math.PI / 2);

  // Sculpted car greenhouse / cabin
  const cabin = new THREE.Shape();
  cabin.moveTo(-1.38, 0.9);
  cabin.lineTo(-0.82, 1.44); // Sloped C-pillar
  cabin.quadraticCurveTo(-0.18, 1.5, 0.32, 1.44); // Gentle curved roof
  cabin.lineTo(0.92, 0.9); // Raked A-pillar windshield
  cabin.closePath();

  SEDAN_CABIN_GEO = new THREE.ExtrudeGeometry(cabin, {
    depth: 1.38,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  SEDAN_CABIN_GEO.translate(0, 0, -0.69);
  SEDAN_CABIN_GEO.rotateY(-Math.PI / 2);

  // Recessed tinted glass band slightly wider than cabin center for crisp side/front/rear windows
  const glass = new THREE.Shape();
  glass.moveTo(-1.26, 0.95);
  glass.lineTo(-0.78, 1.38);
  glass.lineTo(0.28, 1.38);
  glass.lineTo(0.84, 0.95);
  glass.closePath();

  SEDAN_GLASS_GEO = new THREE.ExtrudeGeometry(glass, {
    depth: 1.49,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  SEDAN_GLASS_GEO.translate(0, 0, -0.745);
  SEDAN_GLASS_GEO.rotateY(-Math.PI / 2);

  // Tall modern urban SUV silhouette
  const suvLower = new THREE.Shape();
  suvLower.moveTo(-2.12, 0.42);
  suvLower.lineTo(-2.16, 0.88);
  suvLower.quadraticCurveTo(-2.12, 1.06, -1.9, 1.08);
  suvLower.lineTo(1.06, 1.08);
  suvLower.quadraticCurveTo(1.88, 1.02, 2.1, 0.78);
  suvLower.quadraticCurveTo(2.16, 0.52, 2.02, 0.4);
  suvLower.lineTo(-2.12, 0.4);

  SUV_LOWER_GEO = new THREE.ExtrudeGeometry(suvLower, {
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
    curveSegments: 6,
  });
  SUV_LOWER_GEO.translate(0, 0, -0.86);
  SUV_LOWER_GEO.rotateY(-Math.PI / 2);

  const suvCabin = new THREE.Shape();
  suvCabin.moveTo(-1.92, 1.04);
  suvCabin.lineTo(-1.72, 1.74);
  suvCabin.quadraticCurveTo(-0.4, 1.78, 0.45, 1.74);
  suvCabin.lineTo(1.0, 1.04);
  suvCabin.closePath();

  SUV_CABIN_GEO = new THREE.ExtrudeGeometry(suvCabin, {
    depth: 1.48,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  SUV_CABIN_GEO.translate(0, 0, -0.74);
  SUV_CABIN_GEO.rotateY(-Math.PI / 2);

  const suvGlass = new THREE.Shape();
  suvGlass.moveTo(-1.78, 1.1);
  suvGlass.lineTo(-1.62, 1.66);
  suvGlass.lineTo(0.42, 1.66);
  suvGlass.lineTo(0.92, 1.1);
  suvGlass.closePath();

  SUV_GLASS_GEO = new THREE.ExtrudeGeometry(suvGlass, {
    depth: 1.6,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  SUV_GLASS_GEO.translate(0, 0, -0.8);
  SUV_GLASS_GEO.rotateY(-Math.PI / 2);

  // Modern rounded city bus shell profile (length ~8.6m)
  const bus = new THREE.Shape();
  bus.moveTo(-4.28, 0.5);
  bus.lineTo(-4.28, 2.75);
  bus.quadraticCurveTo(-4.26, 3.04, -3.95, 3.06);
  bus.lineTo(3.85, 3.06);
  bus.quadraticCurveTo(4.24, 3.02, 4.3, 2.68);
  bus.lineTo(4.36, 0.65);
  bus.quadraticCurveTo(4.34, 0.46, 4.12, 0.46);
  bus.lineTo(-4.15, 0.46);
  bus.closePath();

  BUS_SHELL_GEO = new THREE.ExtrudeGeometry(bus, {
    depth: 2.26,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 6,
  });
  BUS_SHELL_GEO.translate(0, 0, -1.13);
  BUS_SHELL_GEO.rotateY(-Math.PI / 2);

  // Classic curved yellow canopy for Indian Auto-Rickshaw
  const canopy = new THREE.Shape();
  canopy.moveTo(-1.14, 0.85);
  canopy.lineTo(-1.14, 1.48);
  canopy.quadraticCurveTo(-1.1, 1.78, -0.75, 1.8);
  canopy.lineTo(0.42, 1.8);
  canopy.quadraticCurveTo(0.75, 1.78, 0.82, 1.42);
  canopy.lineTo(0.86, 0.85);
  canopy.closePath();

  AUTO_CANOPY_GEO = new THREE.ExtrudeGeometry(canopy, {
    depth: 1.18,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 6,
  });
  AUTO_CANOPY_GEO.translate(0, 0, -0.59);
  AUTO_CANOPY_GEO.rotateY(-Math.PI / 2);
}

function makeWheel(
  x: number,
  y: number,
  z: number,
  size: 'small' | 'car' | 'heavy' = 'car',
): THREE.Group {
  const g = new THREE.Group();
  const tireGeo = size === 'small' ? SMALL_WHEEL_GEO : size === 'heavy' ? BIG_WHEEL_GEO : WHEEL_GEO;
  const rimGeo = size === 'small' ? SMALL_RIM_GEO : size === 'heavy' ? BIG_RIM_GEO : RIM_GEO;
  const radius = size === 'small' ? 0.23 : size === 'heavy' ? 0.42 : 0.32;
  const tire = new THREE.Mesh(tireGeo, SHARED_MATERIALS.tire);
  tire.castShadow = true;
  g.add(tire);

  const rim = new THREE.Mesh(rimGeo, SHARED_MATERIALS.rim);
  g.add(rim);

  // Crisp twin cross-spokes so wheel rotation is visibly legible during motion
  const spokeLen = radius * 1.18;
  const spokeW = size === 'small' ? 0.16 : size === 'heavy' ? 0.34 : 0.27;
  const spoke1 = new THREE.Mesh(boxGeo(spokeW, spokeLen, 0.045), SHARED_MATERIALS.brakeDisc);
  const spoke2 = new THREE.Mesh(boxGeo(spokeW, 0.045, spokeLen), SHARED_MATERIALS.brakeDisc);
  g.add(spoke1, spoke2);

  if (size !== 'small') {
    const hub = new THREE.Mesh(HUB_GEO, SHARED_MATERIALS.brakeDisc);
    g.add(hub);
  }
  g.name = 'wheel';
  g.userData.radius = radius;
  g.position.set(x, y, z);
  return g;
}

function addContactShadow(group: THREE.Group, width: number, length: number) {
  const sh = new THREE.Mesh(planeGeo(width * 1.24, length * 1.16), SHARED_MATERIALS.contactShadow);
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.018;
  group.add(sh);
}

function addHeadlightBeam(group: THREE.Group, frontZ: number, width: number, length = 5.4) {
  const beam = new THREE.Mesh(planeGeo(width * 1.65, length), SHARED_MATERIALS.headlightBeam);
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.035, frontZ + length * 0.48);
  group.add(beam);
}

/**
 * Builds sculpted, realistic multi-part Indian vehicles pivoted at bottom-center (y = 0)
 * facing +Z in local coordinates. Uses shared cached geometries and physical PBR clearcoat
 * materials to maximize visual fidelity with minimal GPU memory footprint.
 */
export function buildVehicleMesh(
  kind: VehicleClass,
  variantIndex: number,
  emergencyCategory?: 'Ambulance' | 'Police' | 'Fire and Rescue',
): THREE.Group {
  ensureSculptedGeometries();
  const group = new THREE.Group();
  group.name = `vehicle_${kind.toLowerCase()}_${variantIndex}`;

  if (kind === 'Car') {
    const paint = CAR_PAINT_MATS[variantIndex % CAR_PAINT_MATS.length];
    const isSuv = variantIndex % 3 === 1;
    addContactShadow(group, isSuv ? 2.02 : 1.9, isSuv ? 4.42 : 4.3);
    addHeadlightBeam(group, 2.08, 1.7, isSuv ? 5.6 : 5.2);

    const body = new THREE.Mesh((isSuv ? SUV_LOWER_GEO : SEDAN_LOWER_GEO)!, paint);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const cabin = new THREE.Mesh((isSuv ? SUV_CABIN_GEO : SEDAN_CABIN_GEO)!, paint);
    cabin.castShadow = true;
    group.add(cabin);

    const glass = new THREE.Mesh((isSuv ? SUV_GLASS_GEO : SEDAN_GLASS_GEO)!, SHARED_MATERIALS.glass);
    group.add(glass);

    // Subtle dark rocker-panel skirts & wheel-arch cladding
    const skirtL = new THREE.Mesh(
      boxGeo(0.08, isSuv ? 0.18 : 0.14, 2.1),
      SHARED_MATERIALS.mattePlastic,
    );
    skirtL.position.set(isSuv ? -0.95 : -0.9, isSuv ? 0.42 : 0.34, 0);
    const skirtR = skirtL.clone();
    skirtR.position.x = isSuv ? 0.95 : 0.9;
    group.add(skirtL, skirtR);

    if (isSuv) {
      // Chrome roof rails + subtle rear tailgate spoiler
      const railL = new THREE.Mesh(boxGeo(0.06, 0.08, 1.9), SHARED_MATERIALS.chrome);
      railL.position.set(-0.62, 1.84, -0.58);
      const railR = railL.clone();
      railR.position.x = 0.62;
      const spoiler = new THREE.Mesh(boxGeo(1.42, 0.08, 0.28), paint);
      spoiler.position.set(0, 1.76, -1.78);
      group.add(railL, railR, spoiler);
    } else {
      // Shark-fin roof antenna
      const fin = new THREE.Mesh(boxGeo(0.06, 0.12, 0.22), paint);
      fin.position.set(0, 1.54, -0.58);
      group.add(fin);
    }

    // Body-colored side mirrors
    const mirrorL = new THREE.Mesh(boxGeo(0.24, 0.11, 0.16), paint);
    mirrorL.position.set(isSuv ? -0.98 : -0.92, isSuv ? 1.12 : 0.98, 0.62);
    const mirrorR = mirrorL.clone();
    mirrorR.position.x = isSuv ? 0.98 : 0.92;
    group.add(mirrorL, mirrorR);

    // Front radiator grille & chrome surround + lower splitter
    const grilleBg = new THREE.Mesh(
      boxGeo(isSuv ? 1.04 : 0.92, isSuv ? 0.3 : 0.22, 0.08),
      SHARED_MATERIALS.mattePlastic,
    );
    grilleBg.position.set(0, isSuv ? 0.72 : 0.56, 2.1);
    const grilleBar = new THREE.Mesh(
      boxGeo(isSuv ? 0.96 : 0.84, 0.045, 0.09),
      SHARED_MATERIALS.chrome,
    );
    grilleBar.position.set(0, isSuv ? 0.76 : 0.59, 2.12);
    const lowerIntake = new THREE.Mesh(boxGeo(1.18, 0.12, 0.08), SHARED_MATERIALS.mattePlastic);
    lowerIntake.position.set(0, isSuv ? 0.46 : 0.38, 2.08);
    const plateF = new THREE.Mesh(
      boxGeo(0.46, 0.11, 0.04),
      variantIndex % 5 === 0 ? SHARED_MATERIALS.plateYellow : SHARED_MATERIALS.plate,
    );
    plateF.position.set(0, isSuv ? 0.48 : 0.41, 2.14);
    const plateR = plateF.clone();
    plateR.position.z = -2.18;
    const rearDiffuser = new THREE.Mesh(boxGeo(1.42, 0.14, 0.08), SHARED_MATERIALS.mattePlastic);
    rearDiffuser.position.set(0, isSuv ? 0.44 : 0.36, -2.12);
    group.add(grilleBg, grilleBar, lowerIntake, plateF, plateR, rearDiffuser);

    // Sleek wraparound LED headlights (+Z)
    const hlL = new THREE.Mesh(boxGeo(0.38, 0.11, 0.1), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.62, isSuv ? 0.78 : 0.64, 2.06);
    const hlR = hlL.clone();
    hlR.position.x = 0.62;
    group.add(hlL, hlR);

    // Taillights / brake lights (-Z)
    const tlL = new THREE.Mesh(boxGeo(0.42, 0.12, 0.1), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.6, isSuv ? 0.94 : 0.72, -2.14);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.6;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    // Four grounded alloy wheels
    const wx = isSuv ? 0.89 : 0.84;
    group.add(
      makeWheel(-wx, 0.32, 1.26, 'car'),
      makeWheel(wx, 0.32, 1.26, 'car'),
      makeWheel(-wx, 0.32, -1.24, 'car'),
      makeWheel(wx, 0.32, -1.24, 'car'),
    );
    return group;
  }

  if (kind === 'Auto-Rickshaw') {
    addContactShadow(group, 1.5, 2.8);
    addHeadlightBeam(group, 1.22, 1.1, 3.6);

    const base = new THREE.Mesh(boxGeo(1.3, 0.6, 2.28), SHARED_MATERIALS.autoGreen);
    base.position.set(0, 0.54, -0.04);
    base.castShadow = true;
    group.add(base);

    // Curved front nose cowl
    const nose = new THREE.Mesh(sphereGeo(0.62, 12, 10), SHARED_MATERIALS.autoGreen);
    nose.scale.set(0.95, 0.62, 0.78);
    nose.position.set(0, 0.62, 0.92);
    nose.castShadow = true;
    group.add(nose);

    const canopy = new THREE.Mesh(AUTO_CANOPY_GEO!, SHARED_MATERIALS.autoYellow);
    canopy.castShadow = true;
    group.add(canopy);

    // Black windscreen frame + glass
    const windshield = new THREE.Mesh(boxGeo(1.16, 0.56, 0.1), SHARED_MATERIALS.glass);
    windshield.position.set(0, 1.22, 0.84);
    windshield.rotation.x = -0.18;
    group.add(windshield);

    // Yellow commercial plate + front headlamp pod
    const hl = new THREE.Mesh(sphereGeo(0.12, 10, 8), SHARED_MATERIALS.headlight);
    hl.position.set(0, 0.68, 1.36);
    const plate = new THREE.Mesh(boxGeo(0.32, 0.1, 0.04), SHARED_MATERIALS.plateYellow);
    plate.position.set(0, 0.42, 1.32);
    const rearBumper = new THREE.Mesh(boxGeo(1.36, 0.12, 0.12), SHARED_MATERIALS.mattePlastic);
    rearBumper.position.set(0, 0.34, -1.22);
    group.add(hl, plate, rearBumper);

    const tlL = new THREE.Mesh(boxGeo(0.18, 0.11, 0.08), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.46, 0.56, -1.2);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.46;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    group.add(
      makeWheel(0, 0.23, 0.96, 'small'),
      makeWheel(-0.62, 0.23, -0.82, 'small'),
      makeWheel(0.62, 0.23, -0.82, 'small'),
    );
    return group;
  }

  if (kind === 'Motorcycle') {
    const bikePaint = BIKE_PAINT_MATS[variantIndex % BIKE_PAINT_MATS.length];
    const isScooter = variantIndex % 2 === 1;
    addContactShadow(group, 0.85, 2.0);
    addHeadlightBeam(group, 0.78, 0.8, 3.2);

    if (isScooter) {
      // Classic Indian urban step-through scooter silhouette
      const deck = new THREE.Mesh(boxGeo(0.42, 0.12, 0.72), SHARED_MATERIALS.mattePlastic);
      deck.position.set(0, 0.38, 0.08);
      const apron = new THREE.Mesh(boxGeo(0.44, 0.62, 0.24), bikePaint);
      apron.position.set(0, 0.68, 0.5);
      apron.rotation.x = -0.14;
      apron.castShadow = true;
      const rearBody = new THREE.Mesh(boxGeo(0.44, 0.38, 0.78), bikePaint);
      rearBody.position.set(0, 0.62, -0.34);
      rearBody.castShadow = true;
      const seat = new THREE.Mesh(boxGeo(0.32, 0.12, 0.68), SHARED_MATERIALS.mattePlastic);
      seat.position.set(0, 0.84, -0.24);
      const bar = new THREE.Mesh(boxGeo(0.64, 0.08, 0.12), bikePaint);
      bar.position.set(0, 1.0, 0.44);
      group.add(deck, apron, rearBody, seat, bar);
    } else {
      const frame = new THREE.Mesh(boxGeo(0.24, 0.34, 1.2), SHARED_MATERIALS.mattePlastic);
      frame.position.set(0, 0.46, 0);
      const tank = new THREE.Mesh(sphereGeo(0.22, 10, 8), bikePaint);
      tank.scale.set(0.88, 0.72, 1.65);
      tank.position.set(0, 0.74, 0.16);
      tank.castShadow = true;
      const seat = new THREE.Mesh(boxGeo(0.24, 0.12, 0.72), SHARED_MATERIALS.mattePlastic);
      seat.position.set(0, 0.72, -0.32);
      const exhaust = new THREE.Mesh(boxGeo(0.08, 0.08, 0.65), SHARED_MATERIALS.chrome);
      exhaust.position.set(0.18, 0.34, -0.34);
      const handlebar = new THREE.Mesh(boxGeo(0.68, 0.06, 0.08), SHARED_MATERIALS.chrome);
      handlebar.position.set(0, 0.96, 0.48);
      group.add(frame, tank, seat, exhaust, handlebar);
    }

    // Realistic rider silhouette (jeans, jacket torso, helmet + visor)
    const legs = new THREE.Mesh(boxGeo(0.32, 0.48, 0.32), SHARED_MATERIALS.riderJeans);
    legs.position.set(0, isScooter ? 0.76 : 0.72, isScooter ? -0.02 : -0.04);
    const torso = new THREE.Mesh(boxGeo(0.38, 0.54, 0.28), SHARED_MATERIALS.riderJacket);
    torso.position.set(0, isScooter ? 1.16 : 1.12, isScooter ? -0.08 : -0.06);
    torso.rotation.x = isScooter ? 0.06 : 0.2;
    torso.castShadow = true;
    const helmet = new THREE.Mesh(sphereGeo(0.17, 12, 10), SHARED_MATERIALS.helmet);
    helmet.position.set(0, isScooter ? 1.54 : 1.5, isScooter ? -0.02 : 0.04);
    helmet.castShadow = true;
    const visor = new THREE.Mesh(boxGeo(0.22, 0.1, 0.12), SHARED_MATERIALS.helmetVisor);
    visor.position.set(0, isScooter ? 1.54 : 1.5, isScooter ? 0.09 : 0.15);
    group.add(legs, torso, helmet, visor);

    const hl = new THREE.Mesh(boxGeo(0.16, 0.14, 0.08), SHARED_MATERIALS.headlight);
    hl.position.set(0, isScooter ? 0.92 : 0.82, 0.68);
    const tl = new THREE.Mesh(boxGeo(0.16, 0.08, 0.08), SHARED_MATERIALS.taillight);
    tl.position.set(0, 0.74, -0.72);
    tl.name = 'taillight';
    group.add(hl, tl);

    group.add(makeWheel(0, 0.23, 0.62, 'small'), makeWheel(0, 0.23, -0.62, 'small'));
    return group;
  }

  if (kind === 'Bus') {
    const stripeMat = variantIndex % 2 === 0 ? SHARED_MATERIALS.busBlue : SHARED_MATERIALS.busGreen;
    addContactShadow(group, 2.75, 9.1);
    addHeadlightBeam(group, 4.35, 2.3, 7.2);

    const hull = new THREE.Mesh(BUS_SHELL_GEO!, SHARED_MATERIALS.busWhite);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);

    // Lower painted livery skirt band
    const skirt = new THREE.Mesh(boxGeo(2.5, 0.86, 8.76), stripeMat);
    skirt.position.set(0, 0.94, 0.02);
    group.add(skirt);

    // Flush wraparound tinted passenger window band
    const winBand = new THREE.Mesh(boxGeo(2.5, 0.92, 8.2), SHARED_MATERIALS.glass);
    winBand.position.set(0, 2.1, 0.14);
    group.add(winBand);

    // Window pillar dividers for realism
    for (const pz of [-2.8, -1.3, 0.2, 1.7, 3.2]) {
      const pillar = new THREE.Mesh(boxGeo(2.52, 0.92, 0.1), SHARED_MATERIALS.mattePlastic);
      pillar.position.set(0, 2.1, pz);
      group.add(pillar);
    }

    // Amber LED route board
    const destDisplay = new THREE.Mesh(boxGeo(1.62, 0.22, 0.08), SHARED_MATERIALS.destLed);
    destDisplay.position.set(0, 2.74, 4.37);
    group.add(destDisplay);

    // Long coach side mirrors
    const mirrorL = new THREE.Mesh(boxGeo(0.2, 0.42, 0.14), SHARED_MATERIALS.mattePlastic);
    mirrorL.position.set(-1.34, 1.82, 4.24);
    const mirrorR = mirrorL.clone();
    mirrorR.position.x = 1.34;
    group.add(mirrorL, mirrorR);

    // Dual roof HVAC pods
    const ac1 = new THREE.Mesh(boxGeo(1.5, 0.3, 2.2), SHARED_MATERIALS.mattePlastic);
    ac1.position.set(0, 3.22, 0.6);
    const ac2 = new THREE.Mesh(boxGeo(1.2, 0.22, 1.3), SHARED_MATERIALS.mattePlastic);
    ac2.position.set(0, 3.18, -2.1);
    group.add(ac1, ac2);

    const hlL = new THREE.Mesh(boxGeo(0.4, 0.18, 0.1), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.84, 0.78, 4.4);
    const hlR = hlL.clone();
    hlR.position.x = 0.84;
    group.add(hlL, hlR);

    const tlL = new THREE.Mesh(boxGeo(0.38, 0.26, 0.1), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.88, 0.9, -4.34);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.88;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    group.add(
      makeWheel(-1.18, 0.42, 2.65, 'heavy'),
      makeWheel(1.18, 0.42, 2.65, 'heavy'),
      makeWheel(-1.18, 0.42, -2.55, 'heavy'),
      makeWheel(1.18, 0.42, -2.55, 'heavy'),
    );
    return group;
  }

  if (kind === 'Truck') {
    addContactShadow(group, 2.65, 8.8);
    addHeadlightBeam(group, 3.3, 2.2, 6.8);

    // Steel chassis rails
    const chassis = new THREE.Mesh(boxGeo(1.9, 0.28, 7.6), SHARED_MATERIALS.mattePlastic);
    chassis.position.set(0, 0.56, -0.4);
    group.add(chassis);

    const cab = new THREE.Mesh(boxGeo(2.24, 1.98, 2.18), SHARED_MATERIALS.truckCab);
    cab.position.set(0, 1.48, 2.22);
    cab.castShadow = true;
    cab.receiveShadow = true;
    group.add(cab);

    // Aerodynamic wind deflector fairing
    const fairing = new THREE.Mesh(boxGeo(2.1, 0.46, 1.15), SHARED_MATERIALS.truckCab);
    fairing.position.set(0, 2.68, 1.8);
    group.add(fairing);

    // Panoramic cab windshield + side windows
    const windshield = new THREE.Mesh(boxGeo(2.04, 0.78, 0.1), SHARED_MATERIALS.glass);
    windshield.position.set(0, 1.82, 3.32);
    const sideWin = new THREE.Mesh(boxGeo(2.28, 0.68, 1.18), SHARED_MATERIALS.glass);
    sideWin.position.set(0, 1.84, 2.45);
    group.add(windshield, sideWin);

    // Chrome radiator grille + steel bumper
    const grille = new THREE.Mesh(boxGeo(1.38, 0.48, 0.09), SHARED_MATERIALS.chrome);
    grille.position.set(0, 1.0, 3.32);
    const bumper = new THREE.Mesh(boxGeo(2.3, 0.26, 0.18), SHARED_MATERIALS.mattePlastic);
    bumper.position.set(0, 0.58, 3.32);
    const plate = new THREE.Mesh(boxGeo(0.48, 0.12, 0.04), SHARED_MATERIALS.plateYellow);
    plate.position.set(0, 0.58, 3.42);
    group.add(grille, bumper, plate);

    // Vertical chrome exhaust stack
    const exhaust = new THREE.Mesh(boxGeo(0.12, 2.1, 0.12), SHARED_MATERIALS.chrome);
    exhaust.position.set(1.16, 1.8, 1.12);
    group.add(exhaust);

    // Corrugated cargo container with metallic trim ribs
    const cargoMat = variantIndex % 2 === 0 ? SHARED_MATERIALS.truckCargo : SHARED_MATERIALS.truckCargoAlt;
    const cargo = new THREE.Mesh(boxGeo(2.42, 2.52, 5.25), cargoMat);
    cargo.position.set(0, 1.9, -1.62);
    cargo.castShadow = true;
    cargo.receiveShadow = true;
    group.add(cargo);

    for (const rz of [-3.6, -2.6, -1.6, -0.6, 0.4]) {
      const rib = new THREE.Mesh(boxGeo(2.46, 2.48, 0.07), SHARED_MATERIALS.mattePlastic);
      rib.position.set(0, 1.9, rz);
      group.add(rib);
    }

    const rearGuard = new THREE.Mesh(boxGeo(2.32, 0.18, 0.14), SHARED_MATERIALS.mattePlastic);
    rearGuard.position.set(0, 0.52, -4.24);
    group.add(rearGuard);

    const hlL = new THREE.Mesh(boxGeo(0.36, 0.18, 0.1), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.78, 0.78, 3.32);
    const hlR = hlL.clone();
    hlR.position.x = 0.78;
    group.add(hlL, hlR);

    const tlL = new THREE.Mesh(boxGeo(0.34, 0.2, 0.1), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.88, 0.74, -4.24);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.88;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    group.add(
      makeWheel(-1.08, 0.42, 2.32, 'heavy'),
      makeWheel(1.08, 0.42, 2.32, 'heavy'),
      makeWheel(-1.12, 0.42, -0.95, 'heavy'),
      makeWheel(1.12, 0.42, -0.95, 'heavy'),
      makeWheel(-1.12, 0.42, -2.65, 'heavy'),
      makeWheel(1.12, 0.42, -2.65, 'heavy'),
    );
    return group;
  }

  // Emergency Vehicles (Ambulance / Police SUV / Fire Engine)
  const isPolice = emergencyCategory === 'Police';
  const isFire = emergencyCategory === 'Fire and Rescue';
  const bodyMat = isPolice
    ? SHARED_MATERIALS.policeNavy
    : isFire
      ? SHARED_MATERIALS.fireRed
      : SHARED_MATERIALS.ambulanceWhite;
  const stripeMat = isPolice
    ? SHARED_MATERIALS.policeGold
    : isFire
      ? SHARED_MATERIALS.fireYellow
      : SHARED_MATERIALS.ambulanceRed;
  const bodyH = isFire ? 2.15 : isPolice ? 1.18 : 1.92;
  const bodyW = isFire ? 2.3 : isPolice ? 1.9 : 2.1;
  const bodyL = isFire ? 5.8 : isPolice ? 4.45 : 5.2;
  const bodyCenterZ = -0.05;
  const frontZ = bodyCenterZ + bodyL * 0.5;
  const rearZ = bodyCenterZ - bodyL * 0.5;
  const bodyTopY = 0.44 + bodyH;
  const roofTopY = isPolice ? 2.04 : bodyTopY;

  addContactShadow(group, bodyW + 0.3, bodyL + 0.4);
  addHeadlightBeam(group, frontZ, bodyW, 6.2);

  const body = new THREE.Mesh(boxGeo(bodyW, bodyH, bodyL), bodyMat);
  body.position.set(0, 0.44 + bodyH * 0.5, bodyCenterZ);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Side wing mirrors for realistic silhouette
  const mirrorL = new THREE.Mesh(boxGeo(0.22, 0.16, 0.12), SHARED_MATERIALS.mattePlastic);
  mirrorL.position.set(-bodyW * 0.5 - 0.1, isPolice ? 1.56 : 1.72, frontZ - (isPolice ? 1.25 : 0.92));
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = -mirrorL.position.x;
  group.add(mirrorL, mirrorR);

  // Front & rear dark bumpers + chrome grille
  const frontBumper = new THREE.Mesh(boxGeo(bodyW + 0.08, 0.22, 0.22), SHARED_MATERIALS.mattePlastic);
  frontBumper.position.set(0, 0.52, frontZ + 0.04);
  const rearBumper = new THREE.Mesh(boxGeo(bodyW + 0.08, 0.22, 0.2), SHARED_MATERIALS.mattePlastic);
  rearBumper.position.set(0, 0.52, rearZ - 0.04);
  const grille = new THREE.Mesh(boxGeo(bodyW * 0.52, 0.28, 0.06), SHARED_MATERIALS.mattePlastic);
  grille.position.set(0, 0.86, frontZ + 0.02);
  group.add(frontBumper, rearBumper, grille);

  if (isPolice) {
    // Sculpted Police Interceptor SUV cabin with tinted wrap, roof rails & bullbar
    const hoodCap = new THREE.Mesh(boxGeo(bodyW * 0.94, 0.12, 1.15), SHARED_MATERIALS.policeNavy);
    hoodCap.position.set(0, bodyTopY + 0.02, frontZ - 0.62);
    hoodCap.rotation.x = 0.08;
    const roof = new THREE.Mesh(
      boxGeo(bodyW * 0.88, 0.56, 2.38),
      SHARED_MATERIALS.ambulanceWhite,
    );
    roof.position.set(0, bodyTopY + 0.21, -0.24);
    roof.castShadow = true;
    const glassWrap = new THREE.Mesh(
      boxGeo(bodyW * 0.91, 0.42, 2.18),
      SHARED_MATERIALS.glass,
    );
    glassWrap.position.set(0, bodyTopY + 0.2, -0.24);
    const rackL = new THREE.Mesh(boxGeo(0.06, 0.07, 1.7), SHARED_MATERIALS.chrome);
    rackL.position.set(-bodyW * 0.34, roofTopY + 0.05, -0.58);
    const rackR = rackL.clone();
    rackR.position.x = -rackL.position.x;
    const bullbar = new THREE.Mesh(boxGeo(1.22, 0.44, 0.16), SHARED_MATERIALS.mattePlastic);
    bullbar.position.set(0, 0.76, frontZ + 0.14);
    const sideBadgeL = new THREE.Mesh(boxGeo(0.04, 0.26, 0.52), SHARED_MATERIALS.policeGold);
    sideBadgeL.position.set(-bodyW * 0.5 - 0.02, 1.05, -0.15);
    const sideBadgeR = sideBadgeL.clone();
    sideBadgeR.position.x = -sideBadgeL.position.x;
    group.add(hoodCap, roof, glassWrap, rackL, rackR, bullbar, sideBadgeL, sideBadgeR);
  } else if (isFire) {
    // Detailed Fire Engine cab, ribbed side shutters, top water tank & chrome roof ladder
    const windshield = new THREE.Mesh(
      boxGeo(bodyW * 0.88, 0.68, 0.1),
      SHARED_MATERIALS.glass,
    );
    windshield.position.set(0, bodyTopY - 0.56, frontZ + 0.03);
    const cabDivider = new THREE.Mesh(boxGeo(0.06, 0.68, 0.12), SHARED_MATERIALS.mattePlastic);
    cabDivider.position.set(0, bodyTopY - 0.56, frontZ + 0.03);
    const ladder = new THREE.Mesh(boxGeo(0.76, 0.14, 4.15), SHARED_MATERIALS.chrome);
    ladder.position.set(0, roofTopY + 0.11, -0.45);
    const waterMonitor = new THREE.Mesh(boxGeo(0.28, 0.32, 0.28), SHARED_MATERIALS.chrome);
    waterMonitor.position.set(0, roofTopY + 0.16, 1.35);
    const hoseRoll = new THREE.Mesh(boxGeo(bodyW + 0.04, 0.66, 1.85), SHARED_MATERIALS.chrome);
    hoseRoll.position.set(0, 1.24, -0.95);
    const shutterL = new THREE.Mesh(boxGeo(0.05, 1.15, 1.35), SHARED_MATERIALS.chrome);
    shutterL.position.set(-bodyW * 0.5 - 0.02, 1.35, -0.82);
    const shutterR = shutterL.clone();
    shutterR.position.x = -shutterL.position.x;
    const frontShutterL = new THREE.Mesh(boxGeo(0.05, 1.0, 0.92), SHARED_MATERIALS.chrome);
    frontShutterL.position.set(-bodyW * 0.5 - 0.02, 1.28, 0.52);
    const frontShutterR = frontShutterL.clone();
    frontShutterR.position.x = -frontShutterL.position.x;
    const rearDeck = new THREE.Mesh(boxGeo(bodyW + 0.06, 0.14, 0.42), SHARED_MATERIALS.chrome);
    rearDeck.position.set(0, 0.6, rearZ - 0.16);
    group.add(
      windshield,
      cabDivider,
      ladder,
      waterMonitor,
      hoseRoll,
      shutterL,
      shutterR,
      frontShutterL,
      frontShutterR,
      rearDeck,
    );
  } else {
    // Detailed Ambulance van: sloped nose, windshield, roof AC pod, side & rear medical crosses
    const windshield = new THREE.Mesh(
      boxGeo(bodyW * 0.88, 0.64, 0.1),
      SHARED_MATERIALS.glass,
    );
    windshield.position.set(0, bodyTopY - 0.54, frontZ + 0.02);
    windshield.rotation.x = -0.18;
    const acPod = new THREE.Mesh(boxGeo(0.95, 0.22, 1.12), SHARED_MATERIALS.ambulanceWhite);
    acPod.position.set(0, roofTopY + 0.11, -1.15);
    const rearSeam = new THREE.Mesh(boxGeo(0.04, bodyH * 0.72, 0.05), SHARED_MATERIALS.mattePlastic);
    rearSeam.position.set(0, 1.34, rearZ - 0.02);
    const rearWinL = new THREE.Mesh(boxGeo(0.56, 0.48, 0.05), SHARED_MATERIALS.glass);
    rearWinL.position.set(-0.46, 1.72, rearZ - 0.02);
    const rearWinR = rearWinL.clone();
    rearWinR.position.x = 0.46;

    // Crisp red medical cross emblems on both sides
    for (const side of [-1, 1]) {
      const cx = side * (bodyW * 0.5 + 0.025);
      const crossV = new THREE.Mesh(boxGeo(0.03, 0.58, 0.18), SHARED_MATERIALS.ambulanceRed);
      crossV.position.set(cx, 1.62, -0.82);
      const crossH = new THREE.Mesh(boxGeo(0.03, 0.18, 0.58), SHARED_MATERIALS.ambulanceRed);
      crossH.position.set(cx, 1.62, -0.82);
      group.add(crossV, crossH);
    }
    group.add(windshield, acPod, rearSeam, rearWinL, rearWinR);
  }

  const stripe = new THREE.Mesh(
    boxGeo(bodyW + 0.04, 0.24, bodyL + 0.02),
    stripeMat,
  );
  stripe.position.set(0, 0.96, bodyCenterZ);
  group.add(stripe);

  // Flush lightbar mounted cleanly on roof top
  const lightbarZ = isPolice ? 0.18 : frontZ - 0.95;
  const barBase = new THREE.Mesh(boxGeo(1.1, 0.08, 0.26), SHARED_MATERIALS.mattePlastic);
  barBase.position.set(0, roofTopY + 0.04, lightbarZ);
  group.add(barBase);

  const lightbarL = new THREE.Mesh(boxGeo(0.44, 0.15, 0.22), SHARED_MATERIALS.beaconRed);
  lightbarL.position.set(-0.34, roofTopY + 0.15, lightbarZ);
  lightbarL.name = 'beacon_red';
  const lightbarR = new THREE.Mesh(boxGeo(0.44, 0.15, 0.22), SHARED_MATERIALS.beaconBlue);
  lightbarR.position.set(0.34, roofTopY + 0.15, lightbarZ);
  lightbarR.name = 'beacon_blue';
  group.add(lightbarL, lightbarR);

  // Camera-facing additive glow halos so emergency lightbars stand out naturally
  const haloRed = new THREE.Sprite(BEACON_HALO_RED_MAT);
  haloRed.position.set(-0.34, roofTopY + 0.22, lightbarZ);
  haloRed.scale.set(2.05, 2.05, 1);
  haloRed.name = 'beacon_halo_red';
  const haloBlue = new THREE.Sprite(BEACON_HALO_BLUE_MAT);
  haloBlue.position.set(0.34, roofTopY + 0.22, lightbarZ);
  haloBlue.scale.set(2.05, 2.05, 1);
  haloBlue.name = 'beacon_halo_blue';
  haloBlue.visible = false;
  group.add(haloRed, haloBlue);

  const hlOffset = bodyW * 0.34;
  const hlL = new THREE.Mesh(boxGeo(0.34, 0.16, 0.08), SHARED_MATERIALS.headlight);
  hlL.position.set(-hlOffset, 0.74, frontZ + 0.02);
  const hlR = hlL.clone();
  hlR.position.x = hlOffset;
  group.add(hlL, hlR);

  const tlL = new THREE.Mesh(boxGeo(0.36, 0.18, 0.08), SHARED_MATERIALS.taillight);
  tlL.position.set(-hlOffset, 0.78, rearZ - 0.02);
  tlL.name = 'taillight';
  const tlR = tlL.clone();
  tlR.position.x = hlOffset;
  tlR.name = 'taillight';
  group.add(tlL, tlR);

  const wheelOffsetX = bodyW * 0.48;
  const wheelOffsetZ = bodyL * 0.31;
  group.add(
    makeWheel(-wheelOffsetX, 0.34, wheelOffsetZ, isFire ? 'heavy' : 'car'),
    makeWheel(wheelOffsetX, 0.34, wheelOffsetZ, isFire ? 'heavy' : 'car'),
    makeWheel(-wheelOffsetX, 0.34, -wheelOffsetZ, isFire ? 'heavy' : 'car'),
    makeWheel(wheelOffsetX, 0.34, -wheelOffsetZ, isFire ? 'heavy' : 'car'),
  );
  return group;
}

export function setVehicleBraking(group: THREE.Group, braking: boolean): void {
  const mat = braking ? SHARED_MATERIALS.brakeLight : SHARED_MATERIALS.taillight;
  for (let i = 0; i < group.children.length; i++) {
    const child = group.children[i];
    if (child.name === 'taillight' && child instanceof THREE.Mesh) {
      child.material = mat;
    }
  }
}

/** Spins all wheels proportionally to forward distance travelled (ds = speed * dt) */
export function spinVehicleWheels(group: THREE.Group, distanceMeters: number): void {
  if (Math.abs(distanceMeters) < 0.0001) return;
  for (let i = 0; i < group.children.length; i++) {
    const child = group.children[i];
    if (child.name === 'wheel') {
      const r = (child.userData.radius as number) || 0.32;
      child.rotation.x += distanceMeters / r;
    }
  }
}
