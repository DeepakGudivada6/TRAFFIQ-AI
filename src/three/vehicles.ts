import * as THREE from 'three';
import type { VehicleClass } from '../types/traffic';

const SHARED_MATERIALS = {
  tire: new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.92, metalness: 0.05 }),
  rim: new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.3, metalness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x1b2a3e,
    roughness: 0.12,
    metalness: 0.65,
  }),
  headlight: new THREE.MeshStandardMaterial({
    color: 0xfff7d6,
    emissive: 0xffe4a0,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  }),
  taillight: new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.35,
    roughness: 0.25,
  }),
  brakeLight: new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1e1e,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  }),
  indicatorOff: new THREE.MeshStandardMaterial({
    color: 0x78350f,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.05,
    roughness: 0.35,
  }),
  indicatorOn: new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.6,
    roughness: 0.15,
  }),
  trim: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.65, metalness: 0.35 }),
  autoGreen: new THREE.MeshStandardMaterial({ color: 0x0f6b43, roughness: 0.42, metalness: 0.22 }),
  autoYellow: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.46, metalness: 0.18 }),
  busWhite: new THREE.MeshStandardMaterial({ color: 0xe5e9f0, roughness: 0.42, metalness: 0.18 }),
  busBlue: new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.38, metalness: 0.25 }),
  busGreen: new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.45, metalness: 0.2 }),
  truckCargo: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.22 }),
  truckCab: new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.44, metalness: 0.28 }),
  ambulanceWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.2 }),
  ambulanceRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.2 }),
  policeNavy: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.32, metalness: 0.38 }),
  policeGold: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.6 }),
  fireRed: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.36, metalness: 0.28 }),
  fireYellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 }),
  beaconRed: new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.5,
    roughness: 0.15,
  }),
  beaconBlue: new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 2.5,
    roughness: 0.15,
  }),
  riderJacket: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.05 }),
  helmet: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.2 }),
};

const WHEEL_GEO = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
WHEEL_GEO.rotateZ(Math.PI / 2);

const SMALL_WHEEL_GEO = new THREE.CylinderGeometry(0.22, 0.22, 0.16, 10);
SMALL_WHEEL_GEO.rotateZ(Math.PI / 2);

const RIM_GEO = new THREE.CylinderGeometry(0.18, 0.18, 0.24, 10);
RIM_GEO.rotateZ(Math.PI / 2);

function makeWheel(x: number, y: number, z: number, small = false): THREE.Group {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(small ? SMALL_WHEEL_GEO : WHEEL_GEO, SHARED_MATERIALS.tire);
  tire.castShadow = true;
  g.add(tire);
  if (!small) {
    const rim = new THREE.Mesh(RIM_GEO, SHARED_MATERIALS.rim);
    g.add(rim);
  }
  g.position.set(x, y, z);
  return g;
}

const CAR_COLORS = [0xe2e8f0, 0x94a3b8, 0x334155, 0x0ea5e9, 0x14b8a6, 0xb91c1c, 0xf59e0b];

const CAR_PAINT_MATS = CAR_COLORS.map(
  (color) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.34,
      metalness: 0.45,
    }),
);

const BIKE_PAINT_MATS = [
  new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.5 }),
  new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.5 }),
];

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

/**
 * Builds composite 3-12 part Indian vehicles pivoted at bottom-center (y = 0)
 * facing +Z in local coordinates. Uses shared cached geometries and materials
 * to avoid GPU memory leaks during long simulation runs.
 */
export function buildVehicleMesh(
  kind: VehicleClass,
  variantIndex: number,
  emergencyCategory?: 'Ambulance' | 'Police' | 'Fire and Rescue',
): THREE.Group {
  const group = new THREE.Group();
  group.name = `vehicle_${kind.toLowerCase()}_${variantIndex}`;

  if (kind === 'Car') {
    const paint = CAR_PAINT_MATS[variantIndex % CAR_PAINT_MATS.length];

    // Lower chassis
    const body = new THREE.Mesh(boxGeo(1.76, 0.62, 4.05), paint);
    body.position.set(0, 0.62, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Upper cabin
    const cabin = new THREE.Mesh(boxGeo(1.5, 0.56, 2.05), paint);
    cabin.position.set(0, 1.16, -0.18);
    cabin.castShadow = true;
    group.add(cabin);

    // Tinted glass wrap
    const glass = new THREE.Mesh(boxGeo(1.54, 0.42, 1.88), SHARED_MATERIALS.glass);
    glass.position.set(0, 1.14, -0.18);
    group.add(glass);

    // Front grille & bumper trim
    const bumper = new THREE.Mesh(boxGeo(1.8, 0.22, 0.16), SHARED_MATERIALS.trim);
    bumper.position.set(0, 0.42, 2.0);
    group.add(bumper);

    // Headlights (+Z front)
    const hlL = new THREE.Mesh(boxGeo(0.32, 0.14, 0.08), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.6, 0.68, 2.02);
    const hlR = hlL.clone();
    hlR.position.x = 0.6;
    group.add(hlL, hlR);

    // Taillights (-Z rear)
    const tlL = new THREE.Mesh(boxGeo(0.34, 0.14, 0.08), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.6, 0.68, -2.02);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.6;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    // Four grounded wheels
    group.add(
      makeWheel(-0.84, 0.32, 1.24),
      makeWheel(0.84, 0.32, 1.24),
      makeWheel(-0.84, 0.32, -1.24),
      makeWheel(0.84, 0.32, -1.24),
    );
    return group;
  }

  if (kind === 'Auto-Rickshaw') {
    // Classic Indian green-and-yellow three-wheeler
    const base = new THREE.Mesh(boxGeo(1.32, 0.68, 2.42), SHARED_MATERIALS.autoGreen);
    base.position.set(0, 0.56, 0);
    base.castShadow = true;
    group.add(base);

    // Curved yellow canopy
    const canopy = new THREE.Mesh(boxGeo(1.28, 0.72, 1.92), SHARED_MATERIALS.autoYellow);
    canopy.position.set(0, 1.22, -0.18);
    canopy.castShadow = true;
    group.add(canopy);

    // Open passenger windshield frame
    const windshield = new THREE.Mesh(
      boxGeo(1.16, 0.5, 0.12),
      SHARED_MATERIALS.glass,
    );
    windshield.position.set(0, 1.18, 0.8);
    group.add(windshield);

    // Front single headlight
    const hl = new THREE.Mesh(boxGeo(0.24, 0.18, 0.1), SHARED_MATERIALS.headlight);
    hl.position.set(0, 0.62, 1.22);
    group.add(hl);

    // Taillights
    const tlL = new THREE.Mesh(boxGeo(0.18, 0.12, 0.08), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.46, 0.52, -1.22);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.46;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    // Three wheels (1 front, 2 rear)
    group.add(
      makeWheel(0, 0.22, 0.92, true),
      makeWheel(-0.62, 0.22, -0.78, true),
      makeWheel(0.62, 0.22, -0.78, true),
    );
    return group;
  }

  if (kind === 'Motorcycle') {
    const bikePaint = BIKE_PAINT_MATS[variantIndex % BIKE_PAINT_MATS.length];

    const chassis = new THREE.Mesh(boxGeo(0.32, 0.42, 1.48), bikePaint);
    chassis.position.set(0, 0.58, 0);
    chassis.castShadow = true;
    group.add(chassis);

    const handlebar = new THREE.Mesh(boxGeo(0.72, 0.08, 0.1), SHARED_MATERIALS.trim);
    handlebar.position.set(0, 0.96, 0.52);
    group.add(handlebar);

    const riderTorso = new THREE.Mesh(
      boxGeo(0.38, 0.58, 0.34),
      SHARED_MATERIALS.riderJacket,
    );
    riderTorso.position.set(0, 1.06, -0.05);
    riderTorso.castShadow = true;
    group.add(riderTorso);

    const helmet = new THREE.Mesh(sphereGeo(0.18, 10, 10), SHARED_MATERIALS.helmet);
    helmet.position.set(0, 1.5, -0.02);
    helmet.castShadow = true;
    group.add(helmet);

    const hl = new THREE.Mesh(boxGeo(0.16, 0.12, 0.08), SHARED_MATERIALS.headlight);
    hl.position.set(0, 0.78, 0.76);
    const tl = new THREE.Mesh(boxGeo(0.14, 0.08, 0.08), SHARED_MATERIALS.taillight);
    tl.position.set(0, 0.72, -0.76);
    tl.name = 'taillight';
    group.add(hl, tl);

    group.add(makeWheel(0, 0.22, 0.62, true), makeWheel(0, 0.22, -0.62, true));
    return group;
  }

  if (kind === 'Bus') {
    const stripeMat = variantIndex % 2 === 0 ? SHARED_MATERIALS.busBlue : SHARED_MATERIALS.busGreen;

    const hull = new THREE.Mesh(boxGeo(2.45, 2.35, 8.6), SHARED_MATERIALS.busWhite);
    hull.position.set(0, 1.62, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    group.add(hull);

    // Lower color band (APSRTC / municipal inspired)
    const skirt = new THREE.Mesh(boxGeo(2.5, 0.78, 8.62), stripeMat);
    skirt.position.set(0, 0.92, 0);
    group.add(skirt);

    // Side & front window band
    const winBand = new THREE.Mesh(boxGeo(2.49, 0.85, 8.1), SHARED_MATERIALS.glass);
    winBand.position.set(0, 1.98, 0.16);
    group.add(winBand);

    // Roof AC unit
    const ac = new THREE.Mesh(boxGeo(1.4, 0.34, 2.4), SHARED_MATERIALS.trim);
    ac.position.set(0, 2.94, -0.4);
    group.add(ac);

    const hlL = new THREE.Mesh(boxGeo(0.36, 0.2, 0.1), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.84, 0.78, 4.32);
    const hlR = hlL.clone();
    hlR.position.x = 0.84;
    group.add(hlL, hlR);

    const tlL = new THREE.Mesh(boxGeo(0.36, 0.22, 0.1), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.88, 0.82, -4.32);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.88;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    group.add(
      makeWheel(-1.18, 0.38, 2.6),
      makeWheel(1.18, 0.38, 2.6),
      makeWheel(-1.18, 0.38, -2.5),
      makeWheel(1.18, 0.38, -2.5),
    );
    return group;
  }

  if (kind === 'Truck') {
    const cab = new THREE.Mesh(boxGeo(2.2, 1.9, 2.1), SHARED_MATERIALS.truckCab);
    cab.position.set(0, 1.38, 2.2);
    cab.castShadow = true;
    group.add(cab);

    const windshield = new THREE.Mesh(boxGeo(1.96, 0.72, 0.1), SHARED_MATERIALS.glass);
    windshield.position.set(0, 1.72, 3.26);
    group.add(windshield);

    const cargo = new THREE.Mesh(boxGeo(2.38, 2.45, 5.2), SHARED_MATERIALS.truckCargo);
    cargo.position.set(0, 1.75, -1.55);
    cargo.castShadow = true;
    cargo.receiveShadow = true;
    group.add(cargo);

    const hlL = new THREE.Mesh(boxGeo(0.32, 0.18, 0.1), SHARED_MATERIALS.headlight);
    hlL.position.set(-0.76, 0.72, 3.26);
    const hlR = hlL.clone();
    hlR.position.x = 0.76;
    group.add(hlL, hlR);

    const tlL = new THREE.Mesh(boxGeo(0.3, 0.18, 0.1), SHARED_MATERIALS.taillight);
    tlL.position.set(-0.86, 0.7, -4.16);
    tlL.name = 'taillight';
    const tlR = tlL.clone();
    tlR.position.x = 0.86;
    tlR.name = 'taillight';
    group.add(tlL, tlR);

    group.add(
      makeWheel(-1.08, 0.36, 2.3),
      makeWheel(1.08, 0.36, 2.3),
      makeWheel(-1.12, 0.36, -0.9),
      makeWheel(1.12, 0.36, -0.9),
      makeWheel(-1.12, 0.36, -2.5),
      makeWheel(1.12, 0.36, -2.5),
    );
    return group;
  }

  // Emergency Vehicle (Ambulance / Police / Fire and Rescue)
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
  const bodyH = isFire ? 2.08 : isPolice ? 1.26 : 1.85;
  const bodyW = isFire ? 2.26 : isPolice ? 1.88 : 2.08;
  const bodyL = isFire ? 5.6 : isPolice ? 4.4 : 5.1;

  const body = new THREE.Mesh(boxGeo(bodyW, bodyH, bodyL), bodyMat);
  body.position.set(0, 0.4 + bodyH * 0.5, -0.05);
  body.castShadow = true;
  group.add(body);

  if (isPolice) {
    const roof = new THREE.Mesh(
      boxGeo(bodyW * 0.92, 0.56, 2.2),
      SHARED_MATERIALS.ambulanceWhite,
    );
    roof.position.set(0, 1.56, -0.15);
    roof.castShadow = true;
    group.add(roof);
  }

  const stripe = new THREE.Mesh(
    boxGeo(bodyW + 0.04, 0.24, bodyL + 0.02),
    stripeMat,
  );
  stripe.position.set(0, 0.96, -0.05);
  group.add(stripe);

  const windshield = new THREE.Mesh(boxGeo(1.86, 0.65, 0.12), SHARED_MATERIALS.glass);
  windshield.position.set(0, 1.62, 2.46);
  group.add(windshield);

  const lightbarL = new THREE.Mesh(boxGeo(0.42, 0.16, 0.22), SHARED_MATERIALS.beaconRed);
  lightbarL.position.set(-0.42, 2.34, 1.5);
  lightbarL.name = 'beacon_red';
  const lightbarR = new THREE.Mesh(boxGeo(0.42, 0.16, 0.22), SHARED_MATERIALS.beaconBlue);
  lightbarR.position.set(0.42, 2.34, 1.5);
  lightbarR.name = 'beacon_blue';
  group.add(lightbarL, lightbarR);

  const hlL = new THREE.Mesh(boxGeo(0.32, 0.16, 0.1), SHARED_MATERIALS.headlight);
  hlL.position.set(-0.7, 0.72, 2.46);
  const hlR = hlL.clone();
  hlR.position.x = 0.7;
  group.add(hlL, hlR);

  group.add(
    makeWheel(-0.98, 0.34, 1.55),
    makeWheel(0.98, 0.34, 1.55),
    makeWheel(-0.98, 0.34, -1.55),
    makeWheel(0.98, 0.34, -1.55),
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
