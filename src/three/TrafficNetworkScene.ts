import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  type CardinalDir,
  CROSSWALK_CENTER,
  EXIT_LINE_DIST,
  INTERSECTIONS,
  INTERSECTION_LIST,
  INT_A_X,
  INT_B_X,
  LANE_OFFSETS,
  OUTER_EW_EXTENT,
  OUTER_NS_EXTENT,
  ROADS,
  ROAD_HALF_WIDTH,
  STOP_LINE_DIST,
  type IntersectionId,
  type LaneIndex,
  type TurnIntent,
} from '../simulation/network';
import {
  TrafficNetworkEngine,
  type PedestrianSignal,
  type SimScenarioId,
  type SimVehicleEntity,
  type SimulationConfig,
  type TrafficMetricsSnapshot,
  type TrafficVolumeLevel,
} from '../simulation/trafficEngine';
import {
  createAsphaltTextureSet,
  createBuildingFacadeSet,
  createCafeSignTexture,
  createContactShadowTexture,
  createFireStationSignTexture,
  createGlowHaloTexture,
  createGroundGrassTexture,
  createHelipadTexture,
  createHighwayGantryTexture,
  createHospitalCrossTexture,
  createHotelSignTexture,
  createIndianSignTexture,
  createKerbStripeTexture,
  createLightPoolTexture,
  createMallSignTexture,
  createPetrolCanopyTexture,
  createRoadArrowTexture,
  createShopSignTexture,
  createSidewalkPaverTexture,
  createSkyDomeTexture,
  createStorefrontTexture,
  type BuildingStyle,
} from './textures';
import {
  buildVehicleMesh,
  setEmergencyHaloIntensity,
  setHeadlightBeamOpacity,
  setVehicleBraking,
  spinVehicleWheels,
} from './vehicles';
import { detectSoftwareWebGL } from '../utils/formatters';
import { soundEngine } from '../utils/soundEngine';
import type { SignalPhase } from '../types/traffic';

export type NetworkCameraPreset =
  | 'main_junction'
  | 'north_approach'
  | 'south_approach'
  | 'east_approach'
  | 'west_approach'
  | 'topdown'
  | 'wide_view'
  | 'low_angle'
  | 'corridor'
  | 'cinematic'
  | 'junction_a'
  | 'junction_b'
  | 'link'
  | 'crosswalk'
  | 'driver'
  | 'follow'
  | 'fly';

export const ORDERED_CAMERA_VIEWPOINTS: ReadonlyArray<{
  id: NetworkCameraPreset;
  label: string;
}> = [
  { id: 'main_junction', label: 'Main Junction' },
  { id: 'north_approach', label: 'North Approach' },
  { id: 'south_approach', label: 'South Approach' },
  { id: 'east_approach', label: 'East Approach' },
  { id: 'west_approach', label: 'West Approach' },
  { id: 'topdown', label: 'Top View' },
  { id: 'wide_view', label: 'Wide View' },
  { id: 'low_angle', label: 'Low Angle' },
];

export type NetworkLightingMood = 'golden' | 'daylight' | 'dusk' | 'night';
export type NetworkRenderQuality = 'standard' | 'eco';

interface VehicleSignalRig {
  intersectionId: IntersectionId;
  axis: 'NS' | 'EW';
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  redHalo: THREE.MeshBasicMaterial;
  amberHalo: THREE.MeshBasicMaterial;
  greenHalo: THREE.MeshBasicMaterial;
}

interface PedSignalRig {
  intersectionId: IntersectionId;
  stopMat: THREE.MeshStandardMaterial;
  walkMat: THREE.MeshStandardMaterial;
}

interface PedMeshEntry {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
}

const CAMERA_PRESETS: Record<
  NetworkCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  // 8 ordered primary viewpoints (all checked clear of buildings, trees & gantries)
  main_junction: { pos: [INT_A_X - 28, 24, 30], target: [INT_A_X, 1.2, 0] },
  north_approach: { pos: [INT_A_X + 4.5, 11.5, -42], target: [INT_A_X, 2.2, -2] },
  south_approach: { pos: [INT_A_X - 4.5, 11.5, 42], target: [INT_A_X, 2.2, 2] },
  east_approach: { pos: [INT_A_X + 36, 11.5, 4.5], target: [INT_A_X, 2.2, 0] },
  west_approach: { pos: [INT_A_X - 42, 11.5, -4.5], target: [INT_A_X, 2.2, 0] },
  topdown: { pos: [0, 122, 6], target: [0, 0, 0] },
  wide_view: { pos: [4, 56, 94], target: [0, 0, -2] },
  low_angle: { pos: [INT_A_X - 22, 4.8, 20.5], target: [INT_A_X + 2, 2.5, -6] },
  // Legacy aliases retained for full compatibility
  corridor: { pos: [4, 56, 94], target: [0, 0, -2] },
  cinematic: { pos: [38, 36, 72], target: [0, 2, -2] },
  junction_a: { pos: [INT_A_X - 28, 24, 30], target: [INT_A_X, 1.2, 0] },
  junction_b: { pos: [INT_B_X - 24, 26, 30], target: [INT_B_X, 0.5, 0] },
  link: { pos: [INT_A_X - 6, 13, 24], target: [16, 1.5, 0] },
  crosswalk: { pos: [INT_A_X - 22, 4.8, 20.5], target: [INT_A_X + 2, 2.5, -6] },
  driver: { pos: [INT_A_X - 36, 2.35, -2.25], target: [INT_A_X + 12, 1.9, -2.25] },
  follow: { pos: [-18, 9.5, 18], target: [0, 1.4, 0] },
  fly: { pos: [-46, 22, 56], target: [6, 5, -14] },
};

/** Maps UVs onto vertical side walls of extruded architectural footprints cleanly without stretching */
function normalizeExtrudeWallUvs(geo: THREE.ExtrudeGeometry, tileU = 18, tileV = 22) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  if (!pos || !norm || !uv) return;
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.7) {
      // Top/bottom flat cap
      uv.setXY(i, pos.getX(i) / tileU + 0.5, pos.getZ(i) / tileU + 0.5);
    } else {
      const nx = Math.abs(norm.getX(i));
      const horiz = nx > 0.5 ? pos.getZ(i) : pos.getX(i);
      uv.setXY(i, horiz / tileU + 0.5, pos.getY(i) / tileV);
    }
  }
  uv.needsUpdate = true;
}

/** Creates a chamfered octagonal footprint extruded upwards along +Y */
function makeChamferedTowerGeo(w: number, d: number, h: number, chamfer: number): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const c = Math.min(chamfer, hw * 0.45, hd * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + c, -hd);
  shape.lineTo(hw - c, -hd);
  shape.lineTo(hw, -hd + c);
  shape.lineTo(hw, hd - c);
  shape.lineTo(hw - c, hd);
  shape.lineTo(-hw + c, hd);
  shape.lineTo(-hw, hd - c);
  shape.lineTo(-hw, -hd + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  normalizeExtrudeWallUvs(geo, 16, Math.max(18, h * 0.85));
  return geo;
}

/** Creates an authentic L-shaped urban residential / mixed-use building wing extruded upwards */
function makeLShapeTowerGeo(w: number, d: number, h: number): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hd);
  shape.lineTo(hw, -hd);
  shape.lineTo(hw, hd * 0.08);
  shape.lineTo(hw * 0.1, hd * 0.08);
  shape.lineTo(hw * 0.1, hd);
  shape.lineTo(-hw, hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  normalizeExtrudeWallUvs(geo, 15, Math.max(16, h * 0.9));
  return geo;
}

/** Creates an aerodynamic rounded-end curved glass tower footprint extruded upwards */
function makeCurvedTowerGeo(w: number, d: number, h: number): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const r = Math.min(hd * 0.85, hw * 0.5);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI / 2);
  normalizeExtrudeWallUvs(geo, 16, Math.max(20, h * 0.88));
  return geo;
}

const PED_SHIRT_COLORS = [0x0d9488, 0x2563eb, 0xe11d48, 0xd97706, 0x7c3aed, 0x475569];
const PED_LEG_GEO = new THREE.BoxGeometry(0.14, 0.68, 0.15);
const PED_ARM_GEO = new THREE.BoxGeometry(0.1, 0.52, 0.1);
const PED_TORSO_GEO = new THREE.BoxGeometry(0.38, 0.64, 0.22);
const PED_HEAD_GEO = new THREE.SphereGeometry(0.145, 10, 10);
const PED_HAIR_GEO = new THREE.SphereGeometry(0.152, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
const PED_SHADOW_GEO = new THREE.PlaneGeometry(0.7, 0.7);
const PED_SKIN_MAT = new THREE.MeshStandardMaterial({ color: 0xc2916c, roughness: 0.8 });
const PED_HAIR_MAT = new THREE.MeshStandardMaterial({ color: 0x1e1b18, roughness: 0.88 });
const PED_PANTS_MAT = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
const PED_SHIRT_MATS = PED_SHIRT_COLORS.map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78, metalness: 0.04 }),
);
const PED_SHADOW_MAT = new THREE.MeshBasicMaterial({
  map: typeof document !== 'undefined' ? createContactShadowTexture() : null,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
});

const INDICATOR_GEO = new THREE.BoxGeometry(0.16, 0.1, 0.12);
const INDICATOR_OFF = new THREE.MeshStandardMaterial({
  color: 0x78350f,
  emissive: 0xf59e0b,
  emissiveIntensity: 0.04,
  roughness: 0.4,
});
const INDICATOR_ON = new THREE.MeshStandardMaterial({
  color: 0xfef08a,
  emissive: 0xf59e0b,
  emissiveIntensity: 2.8,
  roughness: 0.15,
});

const BEACON_RED_ON = new THREE.MeshStandardMaterial({
  color: 0xfca5a5,
  emissive: 0xef4444,
  emissiveIntensity: 3.4,
  roughness: 0.15,
});
const BEACON_RED_OFF = new THREE.MeshStandardMaterial({
  color: 0x7f1d1d,
  emissive: 0xef4444,
  emissiveIntensity: 0.15,
  roughness: 0.35,
});
const BEACON_BLUE_ON = new THREE.MeshStandardMaterial({
  color: 0x93c5fd,
  emissive: 0x2563eb,
  emissiveIntensity: 3.4,
  roughness: 0.15,
});
const BEACON_BLUE_OFF = new THREE.MeshStandardMaterial({
  color: 0x1e3a8a,
  emissive: 0x2563eb,
  emissiveIntensity: 0.15,
  roughness: 0.35,
});
const HAZARD_AMBER_ON = new THREE.MeshStandardMaterial({
  color: 0xfde68a,
  emissive: 0xf59e0b,
  emissiveIntensity: 3.0,
  roughness: 0.2,
});
const HAZARD_AMBER_OFF = new THREE.MeshStandardMaterial({
  color: 0x92400e,
  emissive: 0xf59e0b,
  emissiveIntensity: 0.12,
  roughness: 0.4,
});
const BARRIER_ORANGE_MAT = new THREE.MeshStandardMaterial({
  color: 0xea580c,
  roughness: 0.65,
  metalness: 0.08,
});
const BARRIER_WHITE_MAT = new THREE.MeshStandardMaterial({
  color: 0xf8fafc,
  roughness: 0.55,
  metalness: 0.06,
});
const BARRIER_STEEL_MAT = new THREE.MeshStandardMaterial({
  color: 0x334155,
  roughness: 0.48,
  metalness: 0.65,
});

function buildLaneBlockageMesh(): THREE.Group {
  const group = new THREE.Group();

  // Heavy base feet resting on asphalt (y = 0)
  const legGeo = new THREE.BoxGeometry(0.14, 0.92, 0.55);
  const legL = new THREE.Mesh(legGeo, BARRIER_STEEL_MAT);
  legL.position.set(-0.98, 0.46, 0);
  const legR = legL.clone();
  legR.position.x = 0.98;
  group.add(legL, legR);

  // Horizontal striped orange & white safety boards (2 rails)
  for (const boardY of [0.5, 0.88]) {
    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.24, 0.12),
        s % 2 === 0 ? BARRIER_ORANGE_MAT : BARRIER_WHITE_MAT,
      );
      seg.position.set(-0.92 + s * 0.46, boardY, 0);
      seg.castShadow = true;
      group.add(seg);
    }
  }

  // Two flanking traffic cones with reflective collars
  const coneGeo = new THREE.ConeGeometry(0.2, 0.58, 12);
  const collarGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.12, 12);
  for (const cx of [-1.22, 1.22]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), BARRIER_STEEL_MAT);
    base.position.set(cx, 0.025, 0.35);
    const cone = new THREE.Mesh(coneGeo, BARRIER_ORANGE_MAT);
    cone.position.set(cx, 0.31, 0.35);
    cone.castShadow = true;
    const collar = new THREE.Mesh(collarGeo, BARRIER_WHITE_MAT);
    collar.position.set(cx, 0.36, 0.35);
    group.add(base, cone, collar);
  }

  // Flashing amber warning beacon mounted on top center
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.18, 10), HAZARD_AMBER_ON);
  beacon.position.set(0, 1.11, 0);
  beacon.name = 'hazard_beacon';
  group.add(beacon);

  return group;
}

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function attachTurnIndicators(mesh: THREE.Group, width: number, length: number) {
  const halfW = width * 0.46;
  const zBack = -length * 0.49;
  const zFront = length * 0.49;
  const y = Math.min(0.85, Math.max(0.5, length * 0.12));

  const addLamp = (x: number, z: number, name: string) => {
    const lamp = new THREE.Mesh(INDICATOR_GEO, INDICATOR_OFF);
    lamp.position.set(x, y, z);
    lamp.name = name;
    mesh.add(lamp);
  };
  // In local coords (+Z forward), LEFT is +X and RIGHT is -X
  addLamp(halfW, zBack, 'blink_left');
  addLamp(halfW, zFront, 'blink_left');
  addLamp(-halfW, zBack, 'blink_right');
  addLamp(-halfW, zFront, 'blink_right');
}

function updateTurnIndicators(mesh: THREE.Group, intent: TurnIntent, blinkOn: boolean) {
  const leftMat = intent === 'left' && blinkOn ? INDICATOR_ON : INDICATOR_OFF;
  const rightMat = intent === 'right' && blinkOn ? INDICATOR_ON : INDICATOR_OFF;
  for (let i = 0; i < mesh.children.length; i++) {
    const child = mesh.children[i];
    if (child instanceof THREE.Mesh) {
      if (child.name === 'blink_left') child.material = leftMat;
      else if (child.name === 'blink_right') child.material = rightMat;
    }
  }
}

export class TrafficNetworkSceneController {
  public readonly engine: TrafficNetworkEngine;

  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;
  private renderQuality: NetworkRenderQuality;
  private vehicleMeshes = new Map<string, THREE.Group>();
  private pedMeshes = new Map<string, PedMeshEntry>();
  private laneBlockageMeshes = new Map<string, THREE.Group>();
  private emergencyRouteGroup = new THREE.Group();
  private lastHighlightKey = '';
  private _activeVehIds = new Set<string>();
  private _activeBlockKeys = new Set<string>();
  private _activePedIds = new Set<string>();
  private _activeEmergs: SimVehicleEntity[] = [];
  private vehicleSignalRigs: VehicleSignalRig[] = [];
  private pedSignalRigs: PedSignalRig[] = [];
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private groundMat!: THREE.MeshStandardMaterial;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private bulbMat!: THREE.MeshStandardMaterial;
  private lightPoolMat!: THREE.MeshBasicMaterial;
  private lightPoolTex: THREE.CanvasTexture | null = null;
  private lampHaloSpriteMat: THREE.SpriteMaterial | null = null;
  private aviationBeaconMat: THREE.MeshStandardMaterial | null = null;
  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private billboardMats: THREE.MeshStandardMaterial[] = [];
  private skylineMat!: THREE.MeshStandardMaterial;
  private busShelterGlowMat!: THREE.MeshStandardMaterial;
  private skyMat!: THREE.MeshBasicMaterial;
  private skyGoldenTex!: THREE.CanvasTexture;
  private skyDayTex!: THREE.CanvasTexture;
  private skyDuskTex!: THREE.CanvasTexture;
  private skyNightTex!: THREE.CanvasTexture;
  private fountainWaterMesh: THREE.Mesh | null = null;
  private fountainRippleMesh: THREE.Mesh | null = null;
  private signalGlowTex: THREE.CanvasTexture | null = null;
  private signalHaloMats: THREE.MeshBasicMaterial[] = [];
  private isDusk = false;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private activePreset: NetworkCameraPreset | null = 'main_junction';
  private transitionActive = false;
  private transitionElapsed = 0;
  private readonly transitionDurationSec = 1.0;
  private transitionStartPos = new THREE.Vector3();
  private transitionStartTarget = new THREE.Vector3();
  private transitionEndPos = new THREE.Vector3();
  private transitionEndTarget = new THREE.Vector3();
  private freeCameraEnabled = false;
  private onViewpointChange?: (preset: NetworkCameraPreset, index: number) => void;
  private metricsTimer = 0;
  private blinkTimer = 0;
  private hornCooldownSec = 4.5;
  private prevBlockedCount = 0;
  private prevPedSignals: Partial<Record<IntersectionId, PedestrianSignal>> = {};
  private prevSignalPhases: Partial<Record<string, SignalPhase>> = {};
  private onSnapshot?: (metrics: TrafficMetricsSnapshot, vehicles: SimVehicleEntity[]) => void;
  private onFreeFlyActivate?: () => void;
  private pressedKeys = new Set<string>();
  private flyVelocity = new THREE.Vector3();
  private flyForward = new THREE.Vector3();
  private flyRight = new THREE.Vector3();
  private flyWish = new THREE.Vector3();
  private flyWorldUp = new THREE.Vector3(0, 1, 0);
  private flyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private rmbLooking = false;
  private lastLookX = 0;
  private lastLookY = 0;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;

  constructor(
    container: HTMLElement,
    initialConfig: Partial<SimulationConfig> = {},
    onSnapshot?: (metrics: TrafficMetricsSnapshot, vehicles: SimVehicleEntity[]) => void,
    existingEngine?: TrafficNetworkEngine,
    initialQuality: NetworkRenderQuality = 'standard',
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderQuality = initialQuality;
    this.engine = existingEngine ?? new TrafficNetworkEngine(initialConfig);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcde2f2);
    this.scene.fog = new THREE.FogExp2(0xd2e4f4, 0.0029);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(50, width / height, 0.5, 680);
    this.camera.position.set(...CAMERA_PRESETS.main_junction.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const lowCost = this.isSoftwareGl || this.renderQuality === 'eco';
    this.renderer.setPixelRatio(lowCost ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !lowCost;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Procedural studio environment map for PBR reflections on vehicles and glass
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !lowCost;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 260;
    // Unrestricted mouse rotation & pan disabled by default; user toggles Free Camera to enable
    this.controls.enableRotate = false;
    this.controls.enablePan = false;
    this.controls.enableZoom = true;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.target.set(...CAMERA_PRESETS.main_junction.target);
    this.controls.addEventListener('start', () => {
      if (this.freeCameraEnabled) {
        this.transitionActive = false;
        if (this.activePreset === 'cinematic' || this.activePreset === 'follow') {
          this.activePreset = null;
        }
      }
    });

    this.setupLighting();
    this.buildCorridorEnvironment();
    setHeadlightBeamOpacity(0);
    this.scene.add(this.emergencyRouteGroup);
    this.setLightingMood('golden');
    this.syncEntities(1);
    this.applySignalVisuals(this.engine.getMetrics());

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);

    this.onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
    this.onKeyUpBound = (e: KeyboardEvent) => this.handleKeyUp(e);
    this.onBlurBound = () => {
      this.pressedKeys.clear();
      this.stopRmbLook();
    };
    this.onPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
    this.onPointerUpBound = (e: PointerEvent) => this.handlePointerUp(e);
    this.onContextMenuBound = (e: MouseEvent) => {
      e.preventDefault();
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuBound);

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    };
    this.onContextRestoredBound = () => {
      if (!this.disposed) this.startLoop();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitSnapshot();
    this.startLoop();
  }

  private setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xd9eeff, 0x5c685e, 1.05);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff3d9, 2.15);
    this.keyLight.position.set(62, 82, 54);
    this.keyLight.castShadow = !this.isSoftwareGl && this.renderQuality !== 'eco';
    this.keyLight.shadow.mapSize.set(2048, 2048);
    const d = 132;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = 98;
    this.keyLight.shadow.camera.bottom = -98;
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 310;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.025;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x8ec5fc, 0.56);
    this.fillLight.position.set(-72, 46, -58);
    this.scene.add(this.fillLight);
  }

  private buildCorridorEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Realistic atmospheric gradient sky dome (GTA-6 Golden Hour / Daylight / Dusk / Night)
    this.skyGoldenTex = createSkyDomeTexture('golden');
    this.skyDayTex = createSkyDomeTexture('daylight');
    this.skyDuskTex = createSkyDomeTexture('dusk');
    this.skyNightTex = createSkyDomeTexture('night');
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.skyGoldenTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 32, 20), this.skyMat);
    this.scene.add(skyDome);

    const ewSet = createAsphaltTextureSet(maxAniso, 14, 2);
    const nsSet = createAsphaltTextureSet(maxAniso, 2, 10);
    const kerbTex = createKerbStripeTexture(maxAniso);
    const grassTex = createGroundGrassTexture(maxAniso);
    const paverTex = createSidewalkPaverTexture(maxAniso);

    // Massive extended metropolitan ground plane (1080 × 900)
    this.groundMat = new THREE.MeshStandardMaterial({
      map: grassTex,
      color: 0xffffff,
      roughness: 0.96,
      metalness: 0.01,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1080, 900), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const ewRoadMat = new THREE.MeshStandardMaterial({
      map: ewSet.map,
      roughnessMap: ewSet.roughnessMap,
      bumpMap: ewSet.bumpMap,
      bumpScale: 0.035,
      roughness: 0.88,
      metalness: 0.08,
    });
    const nsRoadMat = new THREE.MeshStandardMaterial({
      map: nsSet.map,
      roughnessMap: nsSet.roughnessMap,
      bumpMap: nsSet.bumpMap,
      bumpScale: 0.035,
      roughness: 0.88,
      metalness: 0.08,
    });

    const roadW = ROAD_HALF_WIDTH * 2;
    const ewLength = (OUTER_EW_EXTENT + 14) * 2;
    const nsLength = (OUTER_NS_EXTENT + 14) * 2;

    // Continuous East-West Arterial Link running through BOTH INT-A and INT-B
    const ewRoad = new THREE.Mesh(new THREE.PlaneGeometry(ewLength, roadW), ewRoadMat);
    ewRoad.rotation.x = -Math.PI / 2;
    ewRoad.position.y = 0;
    ewRoad.receiveShadow = true;
    this.scene.add(ewRoad);

    // Two North-South Arterials at INT-A (-38) and INT-B (+38)
    for (const intDef of INTERSECTION_LIST) {
      const nsRoad = new THREE.Mesh(new THREE.PlaneGeometry(roadW, nsLength), nsRoadMat);
      nsRoad.rotation.x = -Math.PI / 2;
      nsRoad.position.set(intDef.cx, 0.005, 0);
      nsRoad.receiveShadow = true;
      this.scene.add(nsRoad);
    }

    // Shared road paint & kerb materials
    const whitePaint = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const yellowPaint = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.62,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const kerbMat = new THREE.MeshStandardMaterial({
      map: kerbTex,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: paverTex,
      color: 0xe6ebf0,
      roughness: 0.86,
      metalness: 0.03,
    });
    const tactilePadMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    // Raised concrete sidewalks flanking roads & central corridor islands
    const addSidewalk = (x: number, z: number, w: number, d: number) => {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), this.sidewalkMat);
      sw.position.set(x, 0.11, z);
      sw.receiveShadow = true;
      this.scene.add(sw);
    };

    const innerLinkW = INT_B_X - INT_A_X - roadW; // 58m
    // Central corridor blocks between INT-A and INT-B (North and South)
    addSidewalk(0, -(ROAD_HALF_WIDTH + 24.5), innerLinkW, 49);
    addSidewalk(0, ROAD_HALF_WIDTH + 24.5, innerLinkW, 49);
    // West outer corners (left of INT-A, flush with asphalt outer edge)
    const outerAsphaltEdge = OUTER_EW_EXTENT + 14;
    const westEdgeW = outerAsphaltEdge - (INT_B_X + ROAD_HALF_WIDTH);
    addSidewalk(
      INT_A_X - ROAD_HALF_WIDTH - westEdgeW / 2,
      -(ROAD_HALF_WIDTH + 24.5),
      westEdgeW,
      49,
    );
    addSidewalk(
      INT_A_X - ROAD_HALF_WIDTH - westEdgeW / 2,
      ROAD_HALF_WIDTH + 24.5,
      westEdgeW,
      49,
    );
    // East outer corners (right of INT-B, flush with asphalt outer edge)
    addSidewalk(
      INT_B_X + ROAD_HALF_WIDTH + westEdgeW / 2,
      -(ROAD_HALF_WIDTH + 24.5),
      westEdgeW,
      49,
    );
    addSidewalk(
      INT_B_X + ROAD_HALF_WIDTH + westEdgeW / 2,
      ROAD_HALF_WIDTH + 24.5,
      westEdgeW,
      49,
    );

    // Raised yellow-black Indian medians on all arms & central link
    const addMedian = (x: number, z: number, w: number, d: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), kerbMat);
      m.position.set(x, 0.12, z);
      m.castShadow = !this.isSoftwareGl;
      m.receiveShadow = true;
      this.scene.add(m);
    };

    // Central link median between INT-A East exit & INT-B West stop line
    const linkMedianLen = INT_B_X - STOP_LINE_DIST - (INT_A_X + EXIT_LINE_DIST);
    addMedian(0, 0, linkMedianLen, 0.9);
    // West outer median
    const outerWLen = outerAsphaltEdge - (INT_B_X + STOP_LINE_DIST);
    addMedian(INT_A_X - STOP_LINE_DIST - outerWLen / 2, 0, outerWLen, 0.9);
    // East outer median
    addMedian(INT_B_X + STOP_LINE_DIST + outerWLen / 2, 0, outerWLen, 0.9);
    // North & South medians for BOTH intersections
    const outerNSLen = OUTER_NS_EXTENT + 14 - STOP_LINE_DIST;
    for (const intDef of INTERSECTION_LIST) {
      addMedian(intDef.cx, -(STOP_LINE_DIST + outerNSLen / 2), 0.9, outerNSLen);
      addMedian(intDef.cx, STOP_LINE_DIST + outerNSLen / 2, 0.9, outerNSLen);
    }

    // Crisp dashed lane dividers (separating inner lane 0 & outer lane 1 on both sides)
    const dashDivOffset = (LANE_OFFSETS[0] + LANE_OFFSETS[1]) * 0.5; // 4.0m
    const dashGeoNS = new THREE.PlaneGeometry(0.18, 3.0);
    const dashGeoEW = new THREE.PlaneGeometry(3.0, 0.18);

    // EW link road dashes
    for (let x = INT_A_X + STOP_LINE_DIST + 3.5; x < INT_B_X - STOP_LINE_DIST - 2.5; x += 6.5) {
      for (const s of [-1, 1]) {
        const dm = new THREE.Mesh(dashGeoEW, whitePaint);
        dm.rotation.x = -Math.PI / 2;
        dm.position.set(x, 0.024, s * dashDivOffset);
        this.scene.add(dm);
      }
    }
    // EW outer arms dashes
    for (let d = STOP_LINE_DIST + 3.5; d < OUTER_EW_EXTENT - INT_B_X; d += 6.5) {
      for (const s of [-1, 1]) {
        const d1 = new THREE.Mesh(dashGeoEW, whitePaint);
        d1.rotation.x = -Math.PI / 2;
        d1.position.set(INT_A_X - d, 0.024, s * dashDivOffset);
        const d2 = new THREE.Mesh(dashGeoEW, whitePaint);
        d2.rotation.x = -Math.PI / 2;
        d2.position.set(INT_B_X + d, 0.024, s * dashDivOffset);
        this.scene.add(d1, d2);
      }
    }
    // NS arms dashes for both intersections
    for (const intDef of INTERSECTION_LIST) {
      for (let d = STOP_LINE_DIST + 3.5; d < OUTER_NS_EXTENT + 6; d += 6.5) {
        for (const s of [-1, 1]) {
          for (const xOff of [-dashDivOffset, dashDivOffset]) {
            const dm = new THREE.Mesh(dashGeoNS, whitePaint);
            dm.rotation.x = -Math.PI / 2;
            dm.position.set(intDef.cx + xOff, 0.024, s * d);
            this.scene.add(dm);
          }
        }
      }
    }

    // Shared directional road-arrow textures matching LHT lane rules
    const arrowRightMat = new THREE.MeshBasicMaterial({
      map: createRoadArrowTexture('straight-right', maxAniso),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const arrowLeftMat = new THREE.MeshBasicMaterial({
      map: createRoadArrowTexture('straight-left', maxAniso),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const arrowGeo = new THREE.PlaneGeometry(1.6, 3.6);
    const placeArrow = (x: number, z: number, rotZ: number, isInnerLane: boolean) => {
      const m = new THREE.Mesh(arrowGeo, isInnerLane ? arrowRightMat : arrowLeftMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rotZ;
      m.position.set(x, 0.032, z);
      this.scene.add(m);
    };

    // Build markings, crosswalks, tactile pads, vehicle gantries, and pedestrian signal poles for BOTH intersections
    const boxEdgeNS = new THREE.PlaneGeometry(roadW - 0.4, 0.24);
    const boxEdgeEW = new THREE.PlaneGeometry(0.24, roadW - 0.4);
    const stopGeoNS = new THREE.PlaneGeometry(roadW / 2 - 0.7, 0.46);
    const stopGeoEW = new THREE.PlaneGeometry(0.46, roadW / 2 - 0.7);
    const zebraNS = new THREE.PlaneGeometry(0.66, 2.65);
    const zebraEW = new THREE.PlaneGeometry(2.65, 0.66);
    const padGeo = new THREE.PlaneGeometry(2.4, 2.4);

    for (const intDef of INTERSECTION_LIST) {
      const cx = intDef.cx;

      // Yellow intersection box markings
      for (const s of [-1, 1]) {
        const b1 = new THREE.Mesh(boxEdgeNS, yellowPaint);
        b1.rotation.x = -Math.PI / 2;
        b1.position.set(cx, 0.026, s * (ROAD_HALF_WIDTH - 0.1));
        const b2 = new THREE.Mesh(boxEdgeEW, yellowPaint);
        b2.rotation.x = -Math.PI / 2;
        b2.position.set(cx + s * (ROAD_HALF_WIDTH - 0.1), 0.026, 0);
        this.scene.add(b1, b2);
      }

      // Subtle yellow junction box criss-cross hatching (authentic urban Indian junction marking)
      const hatchMat = new THREE.MeshBasicMaterial({
        color: 0xeab308,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      const hatchSpan = roadW * 1.18;
      const hatchGeo = new THREE.PlaneGeometry(hatchSpan, 0.14);
      for (const offset of [-3.8, 0, 3.8]) {
        const len = Math.max(4, hatchSpan - Math.abs(offset) * 1.35);
        const h1 = new THREE.Mesh(
          offset === 0 ? hatchGeo : new THREE.PlaneGeometry(len, 0.14),
          hatchMat,
        );
        h1.rotation.x = -Math.PI / 2;
        h1.rotation.z = Math.PI / 4;
        h1.position.set(cx + offset * 0.72, 0.022, -offset * 0.72);
        const h2 = h1.clone();
        h2.rotation.z = -Math.PI / 4;
        h2.position.set(cx + offset * 0.72, 0.022, offset * 0.72);
        this.scene.add(h1, h2);
      }

      // Stop lines aligned exactly with engine STOP_LINE_DIST (12.8m)
      const stopN = new THREE.Mesh(stopGeoNS, whitePaint);
      stopN.rotation.x = -Math.PI / 2;
      stopN.position.set(cx + ROAD_HALF_WIDTH / 2 + 0.1, 0.03, -STOP_LINE_DIST);
      const stopS = new THREE.Mesh(stopGeoNS, whitePaint);
      stopS.rotation.x = -Math.PI / 2;
      stopS.position.set(cx - ROAD_HALF_WIDTH / 2 - 0.1, 0.03, STOP_LINE_DIST);
      const stopW = new THREE.Mesh(stopGeoEW, whitePaint);
      stopW.rotation.x = -Math.PI / 2;
      stopW.position.set(cx - STOP_LINE_DIST, 0.03, -ROAD_HALF_WIDTH / 2 - 0.1);
      const stopE = new THREE.Mesh(stopGeoEW, whitePaint);
      stopE.rotation.x = -Math.PI / 2;
      stopE.position.set(cx + STOP_LINE_DIST, 0.03, ROAD_HALF_WIDTH / 2 + 0.1);
      this.scene.add(stopN, stopS, stopW, stopE);

      // Zebra crossings on all 4 approaches aligned with CROSSWALK_CENTER (10.75m)
      for (let off = -7.6; off <= 7.6; off += 1.52) {
        for (const s of [-1, 1]) {
          const zNS = new THREE.Mesh(zebraNS, whitePaint);
          zNS.rotation.x = -Math.PI / 2;
          zNS.position.set(cx + off, 0.027, s * CROSSWALK_CENTER);
          this.scene.add(zNS);

          const zEW = new THREE.Mesh(zebraEW, whitePaint);
          zEW.rotation.x = -Math.PI / 2;
          zEW.position.set(cx + s * CROSSWALK_CENTER, 0.027, off);
          this.scene.add(zEW);
        }
      }

      // Tactile pedestrian waiting pads on all 4 sidewalk corners
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pad = new THREE.Mesh(padGeo, tactilePadMat);
          pad.rotation.x = -Math.PI / 2;
          pad.position.set(cx + sx * (ROAD_HALF_WIDTH + 1.5), 0.225, sz * (ROAD_HALF_WIDTH + 1.5));
          this.scene.add(pad);
        }
      }

      // Painted directional arrows on all 4 incoming approaches
      // N approach (driving South +Z, lanes at cx + 2.25 / 5.75)
      placeArrow(cx + LANE_OFFSETS[0], -18.5, Math.PI, true);
      placeArrow(cx + LANE_OFFSETS[1], -18.5, Math.PI, false);
      // S approach (driving North -Z, lanes at cx - 2.25 / 5.75)
      placeArrow(cx - LANE_OFFSETS[0], 18.5, 0, true);
      placeArrow(cx - LANE_OFFSETS[1], 18.5, 0, false);
      // W approach (driving East +X, lanes at z = -2.25 / -5.75)
      placeArrow(cx - 18.5, -LANE_OFFSETS[0], -Math.PI / 2, true);
      placeArrow(cx - 18.5, -LANE_OFFSETS[1], -Math.PI / 2, false);
      // E approach (driving West -X, lanes at z = +2.25 / +5.75)
      placeArrow(cx + 18.5, LANE_OFFSETS[0], Math.PI / 2, true);
      placeArrow(cx + 18.5, LANE_OFFSETS[1], Math.PI / 2, false);

      // Overhead Indian green directional signal gantries (4 per intersection)
      // Each pole stands on the outer left sidewalk (±10.2m) and lamps strictly FACE approaching traffic!
      const isA = intDef.id === 'INT_A';
      // North approach (drives +Z South) -> lamps face -Z (rotY = Math.PI)
      this.buildSignalGantry(
        intDef.id,
        'NS',
        cx + 5.4,
        -11.4,
        Math.PI,
        createIndianSignTexture(isA ? 'BENZ CIRCLE · INT-A' : 'MG ROAD LINK · INT-B', maxAniso),
      );
      // South approach (drives -Z North) -> lamps face +Z (rotY = 0)
      this.buildSignalGantry(
        intDef.id,
        'NS',
        cx - 5.4,
        11.4,
        0,
        createIndianSignTexture(isA ? 'SOUTH CORRIDOR · INT-A' : 'STATION ROAD · INT-B', maxAniso),
      );
      // West approach (drives +X East) -> lamps face -X (rotY = -Math.PI / 2)
      this.buildSignalGantry(
        intDef.id,
        'EW',
        cx - 11.4,
        -5.4,
        -Math.PI / 2,
        createIndianSignTexture(isA ? 'WEST ARTERIAL · INT-A' : 'CENTRAL LINK · FROM A', maxAniso),
      );
      // East approach (drives -X West) -> lamps face +X (rotY = Math.PI / 2)
      this.buildSignalGantry(
        intDef.id,
        'EW',
        cx + 11.4,
        5.4,
        Math.PI / 2,
        createIndianSignTexture(isA ? 'CENTRAL LINK · TO B' : 'EAST BYPASS · INT-B', maxAniso),
      );

      // 4 corner pedestrian signal poles per intersection (walk / don't walk)
      this.buildPedestrianSignalPole(intDef.id, cx - 9.8, -9.8, Math.PI / 4);
      this.buildPedestrianSignalPole(intDef.id, cx + 9.8, -9.8, -Math.PI / 4);
      this.buildPedestrianSignalPole(intDef.id, cx - 9.8, 9.8, (3 * Math.PI) / 4);
      this.buildPedestrianSignalPole(intDef.id, cx + 9.8, 9.8, (-3 * Math.PI) / 4);
    }

    this.buildStreetLights();
    this.buildTrees();
    this.buildStreetProps();
    this.buildBuildings(maxAniso);
    this.buildOuterCityGrid(maxAniso, ewRoadMat, nsRoadMat);
    this.buildRealWorldLandmarks(maxAniso);
    this.buildDistantSkyline();
  }

  private buildSignalGantry(
    intersectionId: IntersectionId,
    axis: 'NS' | 'EW',
    x: number,
    z: number,
    rotY: number,
    signTex: THREE.CanvasTexture,
  ) {
    const group = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x5f6b7a,
      roughness: 0.42,
      metalness: 0.72,
    });
    // Realistic dark-grey signal housing
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x2b3038,
      roughness: 0.52,
      metalness: 0.3,
    });

    // Pole anchored at local x = -4.8 so it sits cleanly on the left outer sidewalk (±10.2m)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6.8, 10), steelMat);
    pole.position.set(-4.8, 3.4, 0);
    pole.castShadow = !this.isSoftwareGl;
    group.add(pole);

    // Cantilever arm extending from pole (-4.8) across both approaching lanes (+2.2)
    const arm = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.26, 0.26), steelMat);
    arm.position.set(-1.3, 6.5, 0);
    group.add(arm);

    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.12, 0.14),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.48, metalness: 0.12 }),
    );
    signBoard.position.set(-0.9, 7.18, 0.12);
    group.add(signBoard);

    // Primary VERTICAL traffic signal head (Top: RED, Middle: YELLOW, Bottom: GREEN)
    const vBox = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.84, 0.46), housingMat);
    vBox.position.set(0.45, 5.4, 0.18);
    group.add(vBox);

    // Auxiliary HORIZONTAL traffic signal head (Left: RED, Middle: YELLOW, Right: GREEN)
    const hBox = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.62, 0.44), housingMat);
    hBox.position.set(-2.35, 5.95, 0.18);
    group.add(hBox);

    const redMat = new THREE.MeshStandardMaterial({
      color: 0x3b0b0b,
      emissive: 0xff2020,
      emissiveIntensity: 0.04,
      roughness: 0.18,
    });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0x3d2a05,
      emissive: 0xffc928,
      emissiveIntensity: 0.04,
      roughness: 0.18,
    });
    const greenMat = new THREE.MeshStandardMaterial({
      color: 0x063016,
      emissive: 0x20e060,
      emissiveIntensity: 0.04,
      roughness: 0.18,
    });

    const lampGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
    lampGeo.rotateX(Math.PI / 2);
    // Vertical head lamps facing local +Z
    const rLamp = new THREE.Mesh(lampGeo, redMat);
    rLamp.position.set(0.45, 5.95, 0.42);
    const aLamp = new THREE.Mesh(lampGeo, amberMat);
    aLamp.position.set(0.45, 5.4, 0.42);
    const gLamp = new THREE.Mesh(lampGeo, greenMat);
    gLamp.position.set(0.45, 4.85, 0.42);
    group.add(rLamp, aLamp, gLamp);

    // Horizontal head lamps facing local +Z (strictly Left RED | Center YELLOW | Right GREEN)
    const hrLamp = new THREE.Mesh(lampGeo, redMat);
    hrLamp.position.set(-2.9, 5.95, 0.41);
    const haLamp = new THREE.Mesh(lampGeo, amberMat);
    haLamp.position.set(-2.35, 5.95, 0.41);
    const hgLamp = new THREE.Mesh(lampGeo, greenMat);
    hgLamp.position.set(-1.8, 5.95, 0.41);
    group.add(hrLamp, haLamp, hgLamp);

    // Projecting anti-glare signal visor hoods above each vertical & horizontal lens
    const visorGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.22, 12, 1, true, -Math.PI * 0.15, Math.PI * 1.3);
    visorGeo.rotateX(Math.PI / 2);
    visorGeo.rotateZ(Math.PI * 0.5);
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.72,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    for (const ly of [5.95, 5.4, 4.85]) {
      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(0.45, ly + 0.01, 0.5);
      group.add(visor);
    }
    for (const lx of [-2.9, -2.35, -1.8]) {
      const visor = new THREE.Mesh(visorGeo, visorMat);
      visor.position.set(lx, 5.96, 0.49);
      group.add(visor);
    }

    if (!this.signalGlowTex && typeof document !== 'undefined') {
      this.signalGlowTex = createGlowHaloTexture();
    }
    const makeHaloMat = (hex: number) => {
      const m = new THREE.MeshBasicMaterial({
        map: this.signalGlowTex,
        color: hex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.signalHaloMats.push(m);
      return m;
    };
    const redHalo = makeHaloMat(0xff2020);
    const amberHalo = makeHaloMat(0xffc928);
    const greenHalo = makeHaloMat(0x20e060);
    const haloGeo = new THREE.PlaneGeometry(0.98, 0.98);
    const rHalo = new THREE.Mesh(haloGeo, redHalo);
    rHalo.position.set(0.45, 5.95, 0.5);
    const aHalo = new THREE.Mesh(haloGeo, amberHalo);
    aHalo.position.set(0.45, 5.4, 0.5);
    const gHalo = new THREE.Mesh(haloGeo, greenHalo);
    gHalo.position.set(0.45, 4.85, 0.5);
    group.add(rHalo, aHalo, gHalo);

    const hHaloGeo = new THREE.PlaneGeometry(0.76, 0.76);
    const hrHalo = new THREE.Mesh(hHaloGeo, redHalo);
    hrHalo.position.set(-2.9, 5.95, 0.49);
    const haHalo = new THREE.Mesh(hHaloGeo, amberHalo);
    haHalo.position.set(-2.35, 5.95, 0.49);
    const hgHalo = new THREE.Mesh(hHaloGeo, greenHalo);
    hgHalo.position.set(-1.8, 5.95, 0.49);
    group.add(hrHalo, haHalo, hgHalo);

    this.vehicleSignalRigs.push({
      intersectionId,
      axis,
      red: redMat,
      amber: amberMat,
      green: greenMat,
      redHalo,
      amberHalo,
      greenHalo,
    });

    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    this.scene.add(group);
  }

  private buildPedestrianSignalPole(
    intersectionId: IntersectionId,
    x: number,
    z: number,
    rotY: number,
  ) {
    const group = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.45,
      metalness: 0.65,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.55,
      metalness: 0.35,
    });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.2, 8), poleMat);
    pole.position.y = 1.6;
    group.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.72, 0.28), headMat);
    head.position.y = 2.95;
    group.add(head);

    const stopMat = new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xef4444,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const walkMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 0.08,
      roughness: 0.2,
    });
    const lensGeo = new THREE.BoxGeometry(0.22, 0.22, 0.31);
    const stopLens = new THREE.Mesh(lensGeo, stopMat);
    stopLens.position.set(0, 3.12, 0);
    const walkLens = new THREE.Mesh(lensGeo, walkMat);
    walkLens.position.set(0, 2.78, 0);
    group.add(stopLens, walkLens);

    this.pedSignalRigs.push({ intersectionId, stopMat, walkMat });
    group.position.set(x, 0.22, z);
    group.rotation.y = rotY;
    this.scene.add(group);
  }

  private buildStreetLights() {
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.45,
      metalness: 0.65,
    });
    this.bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xffd175,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });

    const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 7.6, 8);
    const armGeo = new THREE.BoxGeometry(2.8, 0.12, 0.12);
    const lampGeo = new THREE.BoxGeometry(0.55, 0.12, 0.28);

    const coords: [number, number, number][] = [
      // Central link median lights
      [-14, 0, Math.PI / 2],
      [0, 0, Math.PI / 2],
      [14, 0, Math.PI / 2],
      // Outer EW medians
      [-64, 0, Math.PI / 2],
      [-80, 0, Math.PI / 2],
      [64, 0, Math.PI / 2],
      [80, 0, Math.PI / 2],
      // NS medians on both intersections
      [INT_A_X, -28, 0],
      [INT_A_X, -44, 0],
      [INT_A_X, 28, 0],
      [INT_A_X, 44, 0],
      [INT_B_X, -28, 0],
      [INT_B_X, -44, 0],
      [INT_B_X, 28, 0],
      [INT_B_X, 44, 0],
    ];

    // Procedural warm radial light-pool texture (fades in smoothly during Dusk/Night mood)
    const poolTex = createLightPoolTexture();
    this.lightPoolTex = poolTex;
    this.lightPoolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lampHaloSpriteMat = new THREE.SpriteMaterial({
      map: poolTex,
      color: 0xffd280,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const poolGeo = new THREE.PlaneGeometry(11.5, 11.5);

    for (const [x, z, rot] of coords) {
      const g = new THREE.Group();
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.y = 3.8;
      g.add(p);
      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.y = 7.55;
      g.add(arm);
      const l1 = new THREE.Mesh(lampGeo, this.bulbMat);
      l1.position.set(-1.2, 7.45, 0);
      const l2 = l1.clone();
      l2.position.x = 1.2;
      g.add(l1, l2);

      // Soft warm bloom halos around streetlamp fixtures at dusk/night
      const h1 = new THREE.Sprite(this.lampHaloSpriteMat);
      h1.position.set(-1.2, 7.4, 0);
      h1.scale.set(2.8, 2.8, 1);
      const h2 = new THREE.Sprite(this.lampHaloSpriteMat);
      h2.position.set(1.2, 7.4, 0);
      h2.scale.set(2.8, 2.8, 1);
      g.add(h1, h2);

      const pool = new THREE.Mesh(poolGeo, this.lightPoolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(0, 0.04, 0);
      g.add(pool);

      g.position.set(x, 0, z);
      g.rotation.y = rot;
      this.scene.add(g);
    }
  }

  private buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4f3928,
      roughness: 0.95,
      metalness: 0.02,
    });
    const foliageMats = [
      new THREE.MeshStandardMaterial({ color: 0x265c42, roughness: 0.86, metalness: 0.02 }),
      new THREE.MeshStandardMaterial({ color: 0x357a55, roughness: 0.84, metalness: 0.02 }),
      new THREE.MeshStandardMaterial({ color: 0x498448, roughness: 0.87, metalness: 0.02 }),
    ];

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 2.9, 8);
    const branchGeo = new THREE.CylinderGeometry(0.08, 0.14, 1.4, 6);
    const crownMainGeo = new THREE.IcosahedronGeometry(2.05, 1);
    const crownSideGeo = new THREE.IcosahedronGeometry(1.42, 1);
    const crownTopGeo = new THREE.IcosahedronGeometry(1.22, 1);

    const coords: [number, number][] = [
      [-19, -13], [-7, -13], [7, -13], [19, -13],
      [-19, 13], [-7, 13], [7, 13], [19, 13],
      [-55, -13], [-72, -13], [-55, 13], [-72, 13],
      [55, -13], [72, -13], [55, 13], [72, 13],
      [INT_A_X - 13, -24], [INT_A_X + 13, -24], [INT_A_X - 13, 24], [INT_A_X + 13, 24],
      [INT_B_X - 13, -24], [INT_B_X + 13, -24], [INT_B_X - 13, 24], [INT_B_X + 13, 24],
    ];

    const pitGeo = new THREE.CylinderGeometry(1.18, 1.28, 0.15, 12);
    const pitRimMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, metalness: 0.06 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x453526, roughness: 0.96, metalness: 0.01 });
    const soilGeo = new THREE.CylinderGeometry(0.96, 0.96, 0.17, 12);

    for (let i = 0; i < coords.length; i++) {
      const [x, z] = coords[i];
      const g = new THREE.Group();
      const s = 0.88 + (i % 4) * 0.11;

      const pit = new THREE.Mesh(pitGeo, pitRimMat);
      pit.position.y = 0.075;
      const soil = new THREE.Mesh(soilGeo, soilMat);
      soil.position.y = 0.085;

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.45;
      trunk.castShadow = !this.isSoftwareGl;

      const branch = new THREE.Mesh(branchGeo, trunkMat);
      branch.position.set(0.45, 2.35, 0.18);
      branch.rotation.z = -0.58;

      const m1 = new THREE.Mesh(crownMainGeo, foliageMats[i % 3]);
      m1.position.set(0, 3.85, 0);
      m1.scale.set(1.22, 0.78, 1.16);
      m1.castShadow = !this.isSoftwareGl;
      m1.receiveShadow = true;

      const m2 = new THREE.Mesh(crownSideGeo, foliageMats[(i + 1) % 3]);
      m2.position.set(1.25, 3.3, 0.55);
      m2.scale.set(1.1, 0.76, 1.05);

      const m3 = new THREE.Mesh(crownTopGeo, foliageMats[(i + 2) % 3]);
      m3.position.set(-0.92, 3.55, -0.58);
      m3.scale.set(1.08, 0.82, 1.08);

      const m4 = new THREE.Mesh(crownTopGeo, foliageMats[(i + 1) % 3]);
      m4.position.set(0.28, 4.55, -0.35);
      m4.scale.set(0.95, 0.68, 0.92);

      g.add(pit, soil, trunk, branch, m1, m2, m3, m4);
      g.position.set(x, 0.22, z);
      g.rotation.y = (i * 1.37) % (Math.PI * 2);
      g.scale.setScalar(s);
      this.scene.add(g);
    }

    // Tropical Royal Palm trees (GTA-6 coastal-smart-city avenue vibe)
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8b7662, roughness: 0.92, metalness: 0.02 });
    const palmFrondMat = new THREE.MeshStandardMaterial({ color: 0x2f854d, roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide });
    const gulmoharMat = new THREE.MeshStandardMaterial({ color: 0xe85d26, roughness: 0.82, metalness: 0.02 });
    const palmRingGeo = new THREE.CylinderGeometry(0.18, 0.3, 6.8, 7);
    const frondGeo = new THREE.ConeGeometry(0.52, 3.3, 4);
    frondGeo.scale(1, 1, 0.16);

    const palmCoords: [number, number][] = [
      [-13, -15], [0, -15], [13, -15],
      [-13, 15], [0, 15], [13, 15],
      [-50, -15], [-82, -15], [50, -15], [82, -15],
      [-50, 15], [-82, 15], [50, 15], [82, 15],
      [-23, -34], [-9, -34], [-22, -22], [-10, -22], // framing Central Fountain Park
      [-60, -64], [0, -64], [60, -64], [-60, 64], [0, 64], [60, 64],
    ];
    for (let i = 0; i < palmCoords.length; i++) {
      const [px, pz] = palmCoords[i];
      const pg = new THREE.Group();
      const trunk = new THREE.Mesh(palmRingGeo, palmTrunkMat);
      trunk.position.y = 3.4;
      trunk.rotation.z = ((i % 3) - 1) * 0.05;
      trunk.castShadow = !this.isSoftwareGl;
      pg.add(trunk);

      const crown = new THREE.Group();
      crown.position.set(Math.sin(trunk.rotation.z) * -3.4, 6.7, 0);
      for (let f = 0; f < 7; f++) {
        const frond = new THREE.Mesh(frondGeo, palmFrondMat);
        const angle = (f / 7) * Math.PI * 2 + i * 0.3;
        frond.rotation.y = angle;
        frond.rotation.z = 1.18 + (f % 2) * 0.14;
        frond.translateY(1.35);
        frond.castShadow = !this.isSoftwareGl;
        crown.add(frond);
      }
      pg.add(crown);
      pg.position.set(px, 0.22, pz);
      pg.scale.setScalar(0.9 + (i % 4) * 0.12);
      this.scene.add(pg);
    }

    // Vibrant orange-blossom Indian Gulmohar accent trees
    const gulCoords: [number, number][] = [
      [-25, -42], [24, -44], [-52, 46], [52, -46], [26, 46], [-26, 46],
    ];
    for (let i = 0; i < gulCoords.length; i++) {
      const [gx, gz] = gulCoords[i];
      const gg = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.45;
      const c1 = new THREE.Mesh(crownMainGeo, gulmoharMat);
      c1.position.set(0, 3.8, 0);
      c1.scale.set(1.25, 0.72, 1.18);
      c1.castShadow = !this.isSoftwareGl;
      const c2 = new THREE.Mesh(crownSideGeo, foliageMats[1]);
      c2.position.set(1.1, 3.2, -0.5);
      c2.scale.set(1.0, 0.7, 1.0);
      gg.add(trunk, c1, c2);
      gg.position.set(gx, 0.22, gz);
      gg.scale.setScalar(1.02 + (i % 2) * 0.15);
      this.scene.add(gg);
    }
  }

  private buildStreetProps() {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.78 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9ec5e6,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.48,
      clearcoat: 1.0,
    });
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.78, metalness: 0.08 });
    const yellowBandMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.12 });
    const grateMat = new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.72,
      metalness: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.busShelterGlowMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfff0c4,
      emissiveIntensity: 0.2,
      roughness: 0.28,
    });

    // Two sleek glass-and-steel urban bus shelters flanking the central corridor link
    const shelterPositions: [number, number, number][] = [
      [0, -(ROAD_HALF_WIDTH + 2.6), 0],
      [0, ROAD_HALF_WIDTH + 2.6, Math.PI],
    ];
    for (const [sx, sz, rot] of shelterPositions) {
      const sh = new THREE.Group();
      for (const px of [-2.8, 0, 2.8]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.9, 8), steelMat);
        post.position.set(px, 1.45, -0.75);
        post.castShadow = !this.isSoftwareGl;
        sh.add(post);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.14, 2.3), steelMat);
      roof.position.set(0, 2.92, 0);
      roof.castShadow = !this.isSoftwareGl;
      const backGlass = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.1, 0.08), glassMat);
      backGlass.position.set(0, 1.55, -0.74);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.12, 0.56), benchMat);
      bench.position.set(-0.4, 0.52, -0.3);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.45), steelMat);
      legL.position.set(-1.9, 0.25, -0.3);
      const legR = legL.clone();
      legR.position.x = 1.1;
      const mapBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.65, 0.12), this.busShelterGlowMat);
      mapBox.position.set(2.85, 1.5, -0.15);
      sh.add(roof, backGlass, bench, legL, legR, mapBox);
      sh.position.set(sx, 0.22, sz);
      sh.rotation.y = rot;
      this.scene.add(sh);
    }

    // Pedestrian safety bollards at all 4 corners of both intersections
    const bollardGeo = new THREE.CylinderGeometry(0.09, 0.1, 0.85, 8);
    const bandGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.12, 8);
    for (const intDef of INTERSECTION_LIST) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (const [ox, oz] of [
            [0.8, 3.0],
            [3.0, 0.8],
          ]) {
            const bg = new THREE.Group();
            const pole = new THREE.Mesh(bollardGeo, steelMat);
            pole.position.y = 0.425;
            const band = new THREE.Mesh(bandGeo, yellowBandMat);
            band.position.y = 0.68;
            bg.add(pole, band);
            bg.position.set(
              intDef.cx + sx * (ROAD_HALF_WIDTH + ox),
              0.22,
              sz * (ROAD_HALF_WIDTH + oz),
            );
            this.scene.add(bg);
          }
        }
      }
    }

    // Roadside storm drain grates flush with outer asphalt curbs
    const grateGeo = new THREE.PlaneGeometry(0.55, 1.25);
    for (const gx of [-22, -6, 6, 22, -56, 56]) {
      for (const side of [-1, 1]) {
        const g = new THREE.Mesh(grateGeo, grateMat);
        g.rotation.x = -Math.PI / 2;
        g.position.set(gx, 0.015, side * (ROAD_HALF_WIDTH - 0.52));
        this.scene.add(g);
      }
    }

    // Landscaped flowering central median planters (trimmed evergreen shrubs + marigold/bougainvillea accents)
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x286644, roughness: 0.88, metalness: 0.02 });
    const hedgeLightMat = new THREE.MeshStandardMaterial({ color: 0x3f8452, roughness: 0.86, metalness: 0.02 });
    const flowerPinkMat = new THREE.MeshStandardMaterial({ color: 0xd9467b, roughness: 0.72, metalness: 0.04 });
    const flowerAmberMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.72, metalness: 0.04 });
    const shrubGeo = new THREE.IcosahedronGeometry(0.46, 0);
    const bloomGeo = new THREE.DodecahedronGeometry(0.16, 0);
    const medianSpots: [number, number][] = [
      [-18, 0], [-10, 0], [-2, 0], [6, 0], [14, 0], [20, 0],
      [-58, 0], [-68, 0], [-78, 0], [58, 0], [68, 0], [78, 0],
      [INT_A_X, -24], [INT_A_X, -36], [INT_A_X, 24], [INT_A_X, 36],
      [INT_B_X, -24], [INT_B_X, -36], [INT_B_X, 24], [INT_B_X, 36],
    ];
    for (let i = 0; i < medianSpots.length; i++) {
      const [mx, mz] = medianSpots[i];
      const bush = new THREE.Mesh(shrubGeo, i % 2 === 0 ? hedgeMat : hedgeLightMat);
      bush.scale.set(1.25, 0.7, 1.0);
      bush.position.set(mx, 0.36, mz);
      this.scene.add(bush);
      if (i % 2 === 0) {
        const bloom = new THREE.Mesh(bloomGeo, i % 4 === 0 ? flowerPinkMat : flowerAmberMat);
        bloom.position.set(mx + 0.16, 0.62, mz - 0.1);
        this.scene.add(bloom);
      }
    }

    // Smart-city ITS dual CCTV sensor masts at key intersection corners
    const cctvBodyMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.3, metalness: 0.28 });
    const cctvLensMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.85 });
    const cctvSpots: [number, number, number][] = [
      [INT_A_X - 10.6, 10.6, -Math.PI * 0.25],
      [INT_B_X + 10.6, -10.6, Math.PI * 0.75],
    ];
    for (const [cx, cz, rot] of cctvSpots) {
      const pg = new THREE.Group();
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8), steelMat);
      mast.position.y = 3.1;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), steelMat);
      cross.position.set(0, 6.05, 0);
      const camL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.42), cctvBodyMat);
      camL.position.set(-0.46, 6.05, 0.16);
      const camR = camL.clone();
      camR.position.x = 0.46;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), cctvLensMat);
      dome.position.set(0, 5.88, 0);
      pg.add(mast, cross, camL, camR, dome);
      pg.position.set(cx, 0.22, cz);
      pg.rotation.y = rot;
      this.scene.add(pg);
    }
  }

  private buildBuildings(maxAniso: number) {
    const facadeConfigs: {
      style: BuildingStyle;
      base: string;
      lit: string;
      rough: number;
      metal: number;
      seed: number;
    }[] = [
      { style: 'modern_office', base: '#e8e2d5', lit: '#ffdfa6', rough: 0.76, metal: 0.14, seed: 11 }, // 0: Warm limestone
      { style: 'glass_tower', base: '#1a3652', lit: '#b8e1ff', rough: 0.24, metal: 0.74, seed: 23 },   // 1: Oceanic glass
      { style: 'terracotta', base: '#b8684b', lit: '#ffe0a3', rough: 0.86, metal: 0.06, seed: 31 },    // 2: Warm Indian terracotta
      { style: 'tech_park', base: '#d4e6ea', lit: '#a7f3d0', rough: 0.42, metal: 0.48, seed: 47 },     // 3: Pearl-teal tech park
      { style: 'corporate_bronze', base: '#3d332c', lit: '#ffd28a', rough: 0.34, metal: 0.62, seed: 59 }, // 4: Bronze glass atrium
      { style: 'residential', base: '#e9dfd1', lit: '#ffe4ad', rough: 0.82, metal: 0.06, seed: 73 },   // 5: Cream sandstone flat
    ];

    this.facadeMats = facadeConfigs.map((cfg) => {
      const set = createBuildingFacadeSet(cfg.style, cfg.base, cfg.lit, maxAniso, cfg.seed);
      set.map.wrapS = THREE.RepeatWrapping;
      set.map.wrapT = THREE.RepeatWrapping;
      set.roughnessMap.wrapS = THREE.RepeatWrapping;
      set.roughnessMap.wrapT = THREE.RepeatWrapping;
      set.emissiveMap.wrapS = THREE.RepeatWrapping;
      set.emissiveMap.wrapT = THREE.RepeatWrapping;
      set.bumpMap.wrapS = THREE.RepeatWrapping;
      set.bumpMap.wrapT = THREE.RepeatWrapping;
      return new THREE.MeshStandardMaterial({
        map: set.map,
        roughnessMap: set.roughnessMap,
        bumpMap: set.bumpMap,
        bumpScale: 0.09,
        emissive: new THREE.Color(0xfff0c2),
        emissiveMap: set.emissiveMap,
        emissiveIntensity: 0.08,
        roughness: cfg.rough,
        metalness: cfg.metal,
      });
    });

    const storefrontMats = [
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#0f766e', maxAniso, 1), roughness: 0.34, metalness: 0.42 }),
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#1e3a8a', maxAniso, 2), roughness: 0.3, metalness: 0.5 }),
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#9a3412', maxAniso, 3), roughness: 0.38, metalness: 0.3 }),
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#155e75', maxAniso, 4), roughness: 0.32, metalness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#4b3528', maxAniso, 5), roughness: 0.36, metalness: 0.38 }),
      new THREE.MeshStandardMaterial({ map: createStorefrontTexture('#3f6212', maxAniso, 6), roughness: 0.38, metalness: 0.28 }),
    ];

    const signLabels = [
      ['METRO PLAZA', '#0f766e', '#2dd4bf'],
      ['APEX TOWERS', '#0f2744', '#38bdf8'],
      ['TERRACOTTA SQUARE', '#7c2d12', '#fb923c'],
      ['CYBER CAMPUS', '#164e63', '#22d3ee'],
      ['BRONZE ATRIUM', '#292524', '#d97706'],
      ['GREENS RESIDENCY', '#14532d', '#4ade80'],
    ] as const;
    const signMats = signLabels.map(
      ([lbl, bg, acc]) =>
        new THREE.MeshStandardMaterial({
          map: createShopSignTexture(lbl, bg, acc, maxAniso),
          roughness: 0.35,
          metalness: 0.2,
        }),
    );

    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd5cfc4, roughness: 0.84, metalness: 0.05 });
    const slateTrimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.68 });
    const bronzeTrimMat = new THREE.MeshStandardMaterial({ color: 0x8a6542, roughness: 0.34, metalness: 0.72 });
    const roofDeckMat = new THREE.MeshStandardMaterial({ color: 0x76808b, roughness: 0.88, metalness: 0.08 });
    const greenPlanterMat = new THREE.MeshStandardMaterial({ color: 0x2f6f46, roughness: 0.9, metalness: 0.02 });
    const solarMat = new THREE.MeshPhysicalMaterial({ color: 0x0f2744, roughness: 0.16, metalness: 0.65, clearcoat: 0.9 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4, metalness: 0.14 });
    const beaconRedMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.2 });
    this.aviationBeaconMat = beaconRedMat;
    const glassRailMat = new THREE.MeshPhysicalMaterial({ color: 0x93c5fd, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.44 });
    const skylightMat = new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.65, clearcoat: 1.0 });
    const helipadMat = new THREE.MeshStandardMaterial({
      map: createHelipadTexture(maxAniso),
      roughness: 0.84,
      metalness: 0.06,
    });

    type ArchKind = 'chamfer_glass' | 'curved_bronze' | 'l_terracotta' | 'twin_tech' | 'stepped_office' | 'sandstone_res';
    const specs: [number, number, number, number, number, number, ArchKind][] = [
      // Central smart-city avenue between INT-A and INT-B (North; Fountain Park occupies [-16, -28])
      [7, -30, 22, 34, 16, 3, 'twin_tech'],
      [-6, -49, 26, 24, 15, 4, 'curved_bronze'],
      // Central avenue (South; Cafe/Bank occupies [-14, 28]; Palm Bay Hotel occupies [11, 28])
      [0, 49, 28, 20, 15, 0, 'stepped_office'],
      // West of INT-A (Apex Hospital occupies [-66, -29]; Fuel 24x7 Station occupies [-66, 29])
      [-86, -28, 17, 38, 16, 1, 'chamfer_glass'],
      [-86, 28, 18, 25, 16, 5, 'sandstone_res'],
      // East of INT-B (Fire Station 1 occupies [66, -29]; Nexus Mall & IMAX occupies [66, 29])
      [86, -28, 17, 40, 16, 1, 'chamfer_glass'],
      [86, 28, 19, 21, 16, 5, 'sandstone_res'],
    ];

    const tankGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.38, 12);
    const solarGeo = new THREE.BoxGeometry(2.8, 0.08, 1.65);

    for (let idx = 0; idx < specs.length; idx++) {
      const [x, z, w, h, d, mIdx, kind] = specs[idx];
      const baseY = 0.22;
      const g = new THREE.Group();
      g.position.set(x, baseY, z);
      const facingZ = z < 0 ? 1 : -1;

      // Ground-floor glazed retail / lobby podium with cantilevered canopy & illuminated fascia sign
      const lobbyH = 4.0;
      const lobbyGeo =
        kind === 'chamfer_glass'
          ? makeChamferedTowerGeo(w + 0.8, d + 0.8, lobbyH, 2.2)
          : kind === 'curved_bronze'
            ? makeCurvedTowerGeo(w + 0.8, d + 0.8, lobbyH)
            : new THREE.BoxGeometry(w + 0.5, lobbyH, d + 0.5);
      const lobby = new THREE.Mesh(lobbyGeo, storefrontMats[mIdx]);
      lobby.position.y = kind === 'chamfer_glass' || kind === 'curved_bronze' ? 0 : lobbyH * 0.5;
      lobby.castShadow = !this.isSoftwareGl;
      lobby.receiveShadow = true;
      g.add(lobby);

      const canopyMat = kind === 'curved_bronze' ? bronzeTrimMat : slateTrimMat;
      const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.24, 1.9), canopyMat);
      awning.position.set(0, lobbyH + 0.14, facingZ * (d * 0.5 + 0.78));
      awning.castShadow = !this.isSoftwareGl;
      g.add(awning);

      // Subtle architectural fascia sign facing the main road
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(Math.min(8.5, w * 0.52), 1.15, 0.16), signMats[mIdx]);
      signBoard.position.set(0, lobbyH + 0.92, facingZ * (d * 0.5 + 0.36));
      if (facingZ < 0) signBoard.rotation.y = Math.PI;
      g.add(signBoard);

      const shaftH = h - lobbyH;

      if (kind === 'chamfer_glass') {
        const shaft = new THREE.Mesh(
          makeChamferedTowerGeo(w, d, shaftH, 2.6),
          this.facadeMats[mIdx],
        );
        shaft.position.y = lobbyH;
        shaft.castShadow = !this.isSoftwareGl;
        shaft.receiveShadow = true;
        g.add(shaft);

        // Vertical exterior metallic curtain fins around the shaft
        for (const fx of [-w * 0.28, 0, w * 0.28]) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, shaftH + 0.8, d + 0.35), slateTrimMat);
          fin.position.set(fx, lobbyH + shaftH * 0.5 + 0.4, 0);
          g.add(fin);
        }

        // Recessed sky-deck crown & rooftop concrete helipad
        const crown = new THREE.Mesh(makeChamferedTowerGeo(w * 0.84, d * 0.84, 3.2, 2.0), concreteMat);
        crown.position.y = h;
        g.add(crown);
        const helipad = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w, d) * 0.62, Math.min(w, d) * 0.62), helipadMat);
        helipad.rotation.x = -Math.PI / 2;
        helipad.position.y = h + 3.36;
        g.add(helipad);

        // Aviation mast w/ blinking red beacon
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.18, 6.4, 6), slateTrimMat);
        mast.position.set(w * 0.26, h + 6.4, -d * 0.22);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), beaconRedMat);
        beacon.position.set(w * 0.26, h + 9.7, -d * 0.22);
        g.add(mast, beacon);
      } else if (kind === 'curved_bronze') {
        const lower = new THREE.Mesh(
          makeCurvedTowerGeo(w, d, shaftH * 0.66),
          this.facadeMats[mIdx],
        );
        lower.position.y = lobbyH;
        lower.castShadow = !this.isSoftwareGl;
        lower.receiveShadow = true;
        g.add(lower);

        // Bronze horizontal architectural louver bands
        for (let t = 1; t <= 3; t++) {
          const band = new THREE.Mesh(
            makeCurvedTowerGeo(w + 0.42, d + 0.42, 0.28),
            bronzeTrimMat,
          );
          band.position.y = lobbyH + (shaftH * 0.66 * t) / 4;
          g.add(band);
        }

        // Setback curved crown tier with glazed sky terrace
        const upperH = shaftH * 0.34;
        const upper = new THREE.Mesh(
          makeCurvedTowerGeo(w * 0.78, d * 0.78, upperH),
          this.facadeMats[mIdx],
        );
        upper.position.y = lobbyH + shaftH * 0.66;
        upper.castShadow = !this.isSoftwareGl;
        g.add(upper);

        const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.75, d * 0.94), glassRailMat);
        rail.position.y = lobbyH + shaftH * 0.66 + 0.4;
        g.add(rail);

        const dome = new THREE.Mesh(new THREE.SphereGeometry(w * 0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), skylightMat);
        dome.position.y = h + 0.1;
        g.add(dome);
      } else if (kind === 'twin_tech') {
        // Two offset towers connected by a sleek elevated glass skybridge
        const tw = w * 0.42;
        const td = d * 0.86;
        const h1 = shaftH;
        const h2 = shaftH * 0.82;
        const t1 = new THREE.Mesh(new THREE.BoxGeometry(tw, h1, td), this.facadeMats[mIdx]);
        t1.position.set(-w * 0.26, lobbyH + h1 * 0.5, -d * 0.04);
        t1.castShadow = !this.isSoftwareGl;
        t1.receiveShadow = true;
        const t2 = new THREE.Mesh(new THREE.BoxGeometry(tw, h2, td), this.facadeMats[mIdx]);
        t2.position.set(w * 0.26, lobbyH + h2 * 0.5, d * 0.06);
        t2.castShadow = !this.isSoftwareGl;
        t2.receiveShadow = true;
        g.add(t1, t2);

        // Glass skybridge linking both wings mid-air
        const bridge = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.28, 2.8, d * 0.44),
          skylightMat,
        );
        bridge.position.set(0, lobbyH + shaftH * 0.54, 0);
        const bridgeCap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, 0.28, d * 0.48), slateTrimMat);
        bridgeCap.position.set(0, lobbyH + shaftH * 0.54 + 1.5, 0);
        g.add(bridge, bridgeCap);

        // Landscaped green rooftop planters & solar panels on lower tower
        const garden = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.8, 0.32, td - 0.8), greenPlanterMat);
        garden.position.set(w * 0.26, lobbyH + h2 + 0.16, d * 0.06);
        const solar = new THREE.Mesh(solarGeo, solarMat);
        solar.position.set(-w * 0.26, lobbyH + h1 + 0.65, -d * 0.06);
        solar.rotation.x = 0.25;
        g.add(garden, solar);
      } else if (kind === 'l_terracotta') {
        const body = new THREE.Mesh(
          makeLShapeTowerGeo(w, d, shaftH),
          this.facadeMats[mIdx],
        );
        body.position.y = lobbyH;
        body.castShadow = !this.isSoftwareGl;
        body.receiveShadow = true;
        g.add(body);

        // Floor-by-floor projecting concrete balcony slabs + glass balustrades
        for (let t = 1; t <= 3; t++) {
          const ly = lobbyH + (shaftH * t) / 4;
          const ledge = new THREE.Mesh(makeLShapeTowerGeo(w + 0.65, d + 0.65, 0.28), concreteMat);
          ledge.position.y = ly;
          g.add(ledge);
        }

        // Shaded rooftop pergola & authentic blue overhead water tanks
        const pergola = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 0.16, d * 0.34), bronzeTrimMat);
        pergola.position.set(-w * 0.18, h + 2.1, -d * 0.22);
        for (const px of [-w * 0.36, 0]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.0, 0.24), bronzeTrimMat);
          post.position.set(px, h + 1.0, -d * 0.22);
          g.add(post);
        }
        const tank1 = new THREE.Mesh(tankGeo, tankMat);
        tank1.position.set(w * 0.24, h + 0.9, -d * 0.24);
        const tank2 = tank1.clone();
        tank2.scale.setScalar(0.8);
        tank2.position.set(w * 0.12, h + 0.78, -d * 0.24);
        const roofGarden = new THREE.Mesh(new THREE.BoxGeometry(w * 0.36, 0.32, d * 0.3), greenPlanterMat);
        roofGarden.position.set(-w * 0.2, h + 0.18, d * 0.26);
        g.add(pergola, tank1, tank2, roofGarden);
      } else {
        // Stepped modern limestone plaza / sandstone apartment tower (3 cascading tiers!)
        const h1 = shaftH * 0.56;
        const h2 = shaftH * 0.3;
        const h3 = shaftH * 0.14;
        const tier1 = new THREE.Mesh(new THREE.BoxGeometry(w, h1, d), this.facadeMats[mIdx]);
        tier1.position.y = lobbyH + h1 * 0.5;
        tier1.castShadow = !this.isSoftwareGl;
        tier1.receiveShadow = true;
        const slab1 = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, 0.34, d + 0.55), concreteMat);
        slab1.position.y = lobbyH + h1 + 0.16;

        const tier2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, h2, d * 0.82), this.facadeMats[mIdx]);
        tier2.position.y = lobbyH + h1 + h2 * 0.5;
        tier2.castShadow = !this.isSoftwareGl;
        const slab2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82 + 0.5, 0.3, d * 0.82 + 0.5), concreteMat);
        slab2.position.y = lobbyH + h1 + h2 + 0.15;

        const tier3 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, h3 + 1.8, d * 0.56), this.facadeMats[mIdx]);
        tier3.position.y = lobbyH + h1 + h2 + (h3 + 1.8) * 0.5;

        const garden = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.26, d * 0.9), greenPlanterMat);
        garden.position.y = lobbyH + h1 + 0.28;
        const tank = new THREE.Mesh(tankGeo, tankMat);
        tank.position.set(w * 0.2, h + 2.4, d * 0.16);
        const solar = new THREE.Mesh(solarGeo, solarMat);
        solar.position.set(-w * 0.14, h + 2.2, -d * 0.12);
        solar.rotation.x = 0.26;
        g.add(tier1, slab1, tier2, slab2, tier3, garden, tank, solar);
      }

      // Corner parapet base apron so every building looks rooted & flush
      const apron = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.24, d + 1.4), roofDeckMat);
      apron.position.y = 0.12;
      g.add(apron);

      this.scene.add(g);
    }
  }

  /**
   * Outer metropolitan boulevards, secondary avenues, and perimeter city blocks
   * that make the smart city feel genuinely expansive in every camera direction.
   */
  private buildOuterCityGrid(
    maxAniso: number,
    ewRoadMat: THREE.MeshStandardMaterial,
    nsRoadMat: THREE.MeshStandardMaterial,
  ) {
    const dashMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });
    const outerEwLength = 420;
    const outerNsLength = 340;
    const outerW = 12.6;

    for (const z of [-74, 74]) {
      const road = new THREE.Mesh(new THREE.PlaneGeometry(outerEwLength, outerW), ewRoadMat);
      road.rotation.x = -Math.PI / 2;
      road.position.set(0, -0.02, z);
      road.receiveShadow = true;
      this.scene.add(road);

      for (let x = -190; x <= 190; x += 14) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 0.26), dashMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x, 0.005, z);
        this.scene.add(dash);
      }
    }

    for (const x of [-114, 114]) {
      const road = new THREE.Mesh(new THREE.PlaneGeometry(outerW, outerNsLength), nsRoadMat);
      road.rotation.x = -Math.PI / 2;
      road.position.set(x, -0.015, 0);
      road.receiveShadow = true;
      this.scene.add(road);

      for (let z = -155; z <= 155; z += 14) {
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 5.5), dashMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x, 0.008, z);
        this.scene.add(dash);
      }
    }

    // Outer-ring city blocks (varied realistic mid/high-rise silhouettes along the ring avenues)
    const outerBlockSpecs: [number, number, number, number, number, number][] = [
      [-138, -28, 22, 34, 20, 1], [-138, 28, 20, 26, 20, 2], [-138, -96, 24, 42, 22, 3], [-138, 96, 22, 28, 22, 5],
      [138, -28, 22, 38, 20, 4], [138, 28, 20, 30, 20, 0], [138, -96, 24, 46, 22, 1], [138, 96, 22, 32, 22, 2],
      [-76, -96, 24, 36, 20, 0], [-36, -96, 22, 28, 20, 5], [16, -96, 26, 48, 22, 1], [68, -96, 24, 34, 20, 3],
      [-76, 96, 22, 24, 20, 2], [-22, 96, 26, 30, 20, 4], [26, 96, 24, 34, 20, 0], [74, 96, 22, 28, 20, 5],
      [-168, -56, 24, 52, 24, 1], [-168, 56, 22, 34, 22, 4], [168, -56, 24, 56, 24, 3], [168, 56, 22, 36, 22, 0],
    ];
    const concreteCap = new THREE.MeshStandardMaterial({ color: 0xcbc6bd, roughness: 0.86, metalness: 0.04 });
    for (let i = 0; i < outerBlockSpecs.length; i++) {
      const [bx, bz, bw, bh, bd, mIdx] = outerBlockSpecs[i];
      const mat = this.facadeMats[mIdx % this.facadeMats.length];
      const bg = new THREE.Group();
      const main = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
      main.position.y = bh * 0.5;
      main.receiveShadow = true;
      bg.add(main);
      const setbackH = 6 + (i % 4) * 3.5;
      const setback = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.66, setbackH, bd * 0.66), mat);
      setback.position.y = bh + setbackH * 0.5;
      bg.add(setback);
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.6, 0.5, bd + 0.6), concreteCap);
      parapet.position.y = bh + 0.25;
      bg.add(parapet);
      bg.position.set(bx, 0, bz);
      this.scene.add(bg);
    }

  }

  /**
   * Recognizable real-world Indian smart-city structures:
   * Apex Multi-Specialty Hospital, 24×7 Fuel & EV Station, City Central Fountain Park,
   * and Octagonal Traffic Police Booth + Overhead NH-65 Highway Gantry.
   */
  private buildRealWorldLandmarks(maxAniso: number) {
    // 1. APEX MULTI-SPECIALTY HOSPITAL at (-66, -29) facing INT-A/EW road
    {
      const g = new THREE.Group();
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58, metalness: 0.08 });
      const tealGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0d9488, roughness: 0.18, metalness: 0.52, clearcoat: 0.9 });
      const redCrossMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0xdc2626, emissiveIntensity: 0.85, roughness: 0.3 });
      const signMat = new THREE.MeshStandardMaterial({ map: createHospitalCrossTexture(maxAniso), roughness: 0.3 });
      const helipadMat = new THREE.MeshStandardMaterial({ map: createHelipadTexture(maxAniso), roughness: 0.84 });

      const wingMain = new THREE.Mesh(new THREE.BoxGeometry(19, 17, 13.5), whiteMat);
      wingMain.position.y = 8.5;
      wingMain.castShadow = !this.isSoftwareGl;
      wingMain.receiveShadow = true;
      g.add(wingMain);

      const glassBand = new THREE.Mesh(new THREE.BoxGeometry(19.2, 2.2, 13.7), tealGlassMat);
      for (const wy of [6.0, 10.2, 14.2]) {
        const b = glassBand.clone();
        b.position.y = wy;
        g.add(b);
      }

      // Ambulance curved drop-off canopy
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(12, 0.36, 4.2), tealGlassMat);
      canopy.position.set(0, 4.1, 8.8);
      for (const px of [-5.2, 5.2]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.1, 8), whiteMat);
        pillar.position.set(px, 2.05, 10.4);
        g.add(pillar);
      }
      g.add(canopy);

      // Glowing Red Cross emblem on facade & roof helipad
      const sign = new THREE.Mesh(new THREE.BoxGeometry(11.4, 2.4, 0.24), signMat);
      sign.position.set(0, 15.6, 6.9);
      g.add(sign);
      const rcV = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.2, 0.3), redCrossMat);
      rcV.position.set(-7.2, 12.2, 6.85);
      const rcH = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 0.3), redCrossMat);
      rcH.position.set(-7.2, 12.2, 6.85);
      g.add(rcV, rcH);

      const pad = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.18, 7.6), helipadMat);
      pad.position.set(3.2, 17.1, 0);
      g.add(pad);

      g.position.set(-66, 0.22, -29);
      this.scene.add(g);
    }

    // 2. INDIAN FUEL STATION / PETROL PUMP & EV CHARGER at (-66, 29)
    {
      const g = new THREE.Group();
      const slabMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.36, metalness: 0.45 });
      const fasciaMat = new THREE.MeshStandardMaterial({ map: createPetrolCanopyTexture(maxAniso), roughness: 0.3 });
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.5 });
      const pumpBodyMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.38, metalness: 0.35 });
      const evMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.5, roughness: 0.3 });
      const shopMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });

      const apron = new THREE.Mesh(new THREE.BoxGeometry(20, 0.16, 15.5), slabMat);
      apron.position.y = 0.08;
      apron.receiveShadow = true;
      g.add(apron);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.82, 10.6), canopyMat);
      canopy.position.set(0, 5.4, 1.0);
      canopy.castShadow = !this.isSoftwareGl;
      g.add(canopy);

      const fasciaFront = new THREE.Mesh(new THREE.BoxGeometry(15.7, 1.05, 0.16), fasciaMat);
      fasciaFront.position.set(0, 5.45, -4.38);
      fasciaFront.rotation.y = Math.PI;
      const fasciaBack = new THREE.Mesh(new THREE.BoxGeometry(15.7, 1.05, 0.16), fasciaMat);
      fasciaBack.position.set(0, 5.45, 6.38);
      g.add(fasciaFront, fasciaBack);

      for (const px of [-5.8, 0, 5.8]) {
        for (const pz of [-2.0, 4.0]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.2, 0.42), pillarMat);
          col.position.set(px, 2.6, pz);
          g.add(col);
        }
        // Fuel dispenser islands
        const island = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 4.2), slabMat);
        island.position.set(px, 0.26, 1.0);
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.65, 0.82), px === 5.8 ? evMat : pumpBodyMat);
        pump.position.set(px, 1.08, 1.0);
        g.add(island, pump);
      }

      // Convenience store kiosk at rear
      const kiosk = new THREE.Mesh(new THREE.BoxGeometry(11.5, 3.6, 4.0), shopMat);
      kiosk.position.set(-2, 1.8, -5.2);
      g.add(kiosk);

      // Tall illuminated price totem pylon
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7.6, 0.45), canopyMat);
      pylon.position.set(8.6, 3.8, -5.4);
      const pylonStripe = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.8, 0.48), pumpBodyMat);
      pylonStripe.position.set(8.6, 6.6, -5.4);
      g.add(pylon, pylonStripe);

      g.position.set(-66, 0.22, 29);
      this.scene.add(g);
    }

    // 3. CITY CENTRAL FOUNTAIN PARK at (-16, -28)
    {
      const g = new THREE.Group();
      const plazaMat = new THREE.MeshStandardMaterial({ color: 0xe7e5e4, roughness: 0.84 });
      const lawnMat = new THREE.MeshStandardMaterial({ color: 0x3b8c52, roughness: 0.92 });
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72, metalness: 0.08 });
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x22d3ee,
        emissive: 0x0891b2,
        emissiveIntensity: 0.28,
        roughness: 0.08,
        metalness: 0.22,
        transparent: true,
        opacity: 0.82,
        clearcoat: 1.0,
      });
      const benchMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.78 });

      const base = new THREE.Mesh(new THREE.BoxGeometry(19, 0.16, 17), lawnMat);
      base.position.y = 0.08;
      base.receiveShadow = true;
      g.add(base);

      const plaza = new THREE.Mesh(new THREE.CylinderGeometry(6.6, 6.8, 0.2, 24), plazaMat);
      plaza.position.y = 0.12;
      g.add(plaza);

      // Tiered stone fountain
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.1, 0.75, 24), stoneMat);
      basin.position.y = 0.55;
      const water = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.45, 0.18, 24), waterMat);
      water.position.y = 0.88;
      this.fountainWaterMesh = water;

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 2.2, 16), stoneMat);
      spire.position.y = 1.65;
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.75, 0.45, 18), stoneMat);
      bowl.position.y = 2.55;
      const ripple = new THREE.Mesh(
        new THREE.RingGeometry(0.9, 1.35, 24),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 1.0;
      this.fountainRippleMesh = ripple;
      g.add(basin, water, spire, bowl, ripple);

      // 4 park benches around plaza
      for (let b = 0; b < 4; b++) {
        const ang = (b * Math.PI) / 2 + Math.PI / 4;
        const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.42, 0.6), benchMat);
        bench.position.set(Math.cos(ang) * 5.2, 0.36, Math.sin(ang) * 5.2);
        bench.rotation.y = -ang + Math.PI / 2;
        g.add(bench);
      }

      g.position.set(-16, 0.22, -28);
      this.scene.add(g);
    }

    // 4. OVERHEAD INDIAN HIGHWAY DIRECTIONAL GANTRY (NH-65) across the central link at x=0
    {
      const g = new THREE.Group();
      const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.75 });
      const signMat = new THREE.MeshStandardMaterial({
        map: createHighwayGantryTexture(maxAniso),
        roughness: 0.32,
        metalness: 0.18,
      });
      const halfSpan = 10.6;
      for (const side of [-halfSpan, halfSpan]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8.2, 10), steelMat);
        col.position.set(0, 4.1, side);
        col.castShadow = !this.isSoftwareGl;
        g.add(col);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, halfSpan * 2 + 0.6), steelMat);
      beam.position.set(0, 7.6, 0);
      g.add(beam);

      const boardA = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.25, 13.8), signMat);
      boardA.position.set(0.32, 7.6, 0);
      const boardB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.25, 13.8), signMat);
      boardB.position.set(-0.32, 7.6, 0);
      boardB.rotation.y = Math.PI;
      g.add(boardA, boardB);

      this.scene.add(g);
    }

    // 5. OCTAGONAL TRAFFIC POLICE BOOTH at INT-A corner
    {
      const g = new THREE.Group();
      const blueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.25 });
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.52 });
      const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x93c5fd, roughness: 0.08, transparent: true, opacity: 0.55 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.55, 1.05, 8), blueMat);
      base.position.y = 0.525;
      const win = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.38, 1.25, 8), glassMat);
      win.position.y = 1.68;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.95, 0.9, 8), whiteMat);
      roof.position.y = 2.75;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.88, 1.88, 0.16, 8), blueMat);
      rim.position.y = 2.34;
      g.add(base, win, rim, roof);
      g.position.set(INT_A_X + 12.6, 0.22, 12.6);
      this.scene.add(g);
    }

    // 6. NEXUS MALL & IMAX MULTIPLEX at (66, 29)
    {
      const g = new THREE.Group();
      const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.62, metalness: 0.08 });
      const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.12, metalness: 0.55, clearcoat: 1.0 });
      const signTex = createMallSignTexture(maxAniso);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: new THREE.Color(0x06b6d4),
        emissiveMap: signTex,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      });
      this.billboardMats.push(signMat);

      const trimMat = new THREE.MeshStandardMaterial({
        color: 0x0d9488,
        roughness: 0.3,
        metalness: 0.45,
      });

      const podium = new THREE.Mesh(new THREE.BoxGeometry(20, 8.2, 15.5), limestoneMat);
      podium.position.y = 4.1;
      podium.castShadow = !this.isSoftwareGl;
      podium.receiveShadow = true;
      g.add(podium);

      const atrium = new THREE.Mesh(new THREE.BoxGeometry(15.5, 5.2, 12.5), glassMat);
      atrium.position.y = 10.6;
      atrium.castShadow = !this.isSoftwareGl;
      g.add(atrium);

      // Curved glass skylight dome
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(5.2, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshPhysicalMaterial({ color: 0x7dd3fc, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.72, clearcoat: 1.0 }),
      );
      dome.position.y = 13.1;
      g.add(dome);

      // Illuminated entrance fascia & neon trim strips
      const sign = new THREE.Mesh(new THREE.BoxGeometry(14.5, 2.7, 0.32), signMat);
      sign.position.set(0, 7.6, -7.9);
      sign.rotation.y = Math.PI;
      const signFront = sign.clone();
      signFront.position.set(0, 7.6, 7.9);
      signFront.rotation.y = 0;
      g.add(sign, signFront);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.26, 15.9), trimMat);
      strip.position.y = 8.2;
      g.add(strip);

      // Sweeping glass arrival canopy
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.32, 3.8), glassMat);
      canopy.position.set(0, 3.6, -9.2);
      g.add(canopy);

      g.position.set(66, 0.22, 29);
      this.scene.add(g);
    }

    // 7. CITY FIRE & RESCUE · STATION 1 at (66, -29)
    {
      const g = new THREE.Group();
      const brickMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.78, metalness: 0.06 });
      const concMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.68, metalness: 0.06 });
      const doorMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.35 });
      const apronMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88 });
      const beaconMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.4 });

      const signMat = new THREE.MeshStandardMaterial({ map: createFireStationSignTexture(maxAniso), roughness: 0.3 });

      const apron = new THREE.Mesh(new THREE.BoxGeometry(20, 0.14, 17), apronMat);
      apron.position.y = 0.07;
      apron.receiveShadow = true;
      g.add(apron);

      const hall = new THREE.Mesh(new THREE.BoxGeometry(17.5, 8.6, 11.5), brickMat);
      hall.position.set(0, 4.3, -1.2);
      hall.castShadow = !this.isSoftwareGl;
      hall.receiveShadow = true;
      g.add(hall);

      const cornice = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.7, 12.2), concMat);
      cornice.position.set(0, 8.75, -1.2);
      g.add(cornice);

      // 3 wide roll-up red garage bay doors facing south road
      for (const dx of [-5.2, 0, 5.2]) {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(4.1, 4.4, 0.25), concMat);
        frame.position.set(dx, 2.2, 4.6);
        const door = new THREE.Mesh(new THREE.BoxGeometry(3.6, 3.9, 0.22), doorMat);
        door.position.set(dx, 2.0, 4.7);
        g.add(frame, door);
      }

      // Hose-drying watch tower + rooftop beacon
      const tower = new THREE.Mesh(new THREE.BoxGeometry(3.6, 15.6, 3.6), brickMat);
      tower.position.set(7.2, 7.8, -4.4);
      tower.castShadow = !this.isSoftwareGl;
      const towerCap = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.55, 4.0), concMat);
      towerCap.position.set(7.2, 15.8, -4.4);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), beaconMat);
      beacon.position.set(7.2, 16.45, -4.4);
      g.add(tower, towerCap, beacon);

      const sign = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.0, 0.26), signMat);
      sign.position.set(0, 6.7, 4.72);
      g.add(sign);

      g.position.set(66, 0.22, -29);
      this.scene.add(g);
    }

    // 8. CITY CAFE · BAKERY · BANK (Corner Plaza) at (-14, 28)
    {
      const g = new THREE.Group();
      const creamMat = new THREE.MeshStandardMaterial({ color: 0xfbf8f3, roughness: 0.72 });
      const coralMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.56 });
      const tealMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45 });
      const awningMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.65 });
      const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1e40af, roughness: 0.14, metalness: 0.45, clearcoat: 0.8 });
      const signMat = new THREE.MeshStandardMaterial({ map: createCafeSignTexture(maxAniso), roughness: 0.3 });

      const body = new THREE.Mesh(new THREE.BoxGeometry(17.5, 11.2, 14), creamMat);
      body.position.y = 5.6;
      body.castShadow = !this.isSoftwareGl;
      body.receiveShadow = true;
      g.add(body);

      const crown = new THREE.Mesh(new THREE.BoxGeometry(18.2, 1.1, 14.7), coralMat);
      crown.position.y = 11.5;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.6, 5.2), tealMat);
      fin.position.set(-8.6, 12.6, 0);
      g.add(crown, fin);

      // Wrap-around window band & striped sidewalk awning
      const winBand = new THREE.Mesh(new THREE.BoxGeometry(17.7, 2.5, 14.2), glassMat);
      winBand.position.y = 2.4;
      const upperWin = new THREE.Mesh(new THREE.BoxGeometry(17.7, 2.0, 14.2), glassMat);
      upperWin.position.y = 7.4;
      const awning = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.25, 2.8), awningMat);
      awning.position.set(0, 3.6, -8.1);
      awning.rotation.x = 0.22;
      g.add(winBand, upperWin, awning);

      const sign = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.8, 0.24), signMat);
      sign.position.set(0, 5.0, -7.2);
      sign.rotation.y = Math.PI;
      g.add(sign);

      // 3 outdoor cafe umbrella tables on front patio
      for (const tx of [-5.2, 0, 5.2]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 6), tealMat);
        pole.position.set(tx, 1.05, -8.6);
        const umb = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.55, 8), tx === 0 ? coralMat : tealMat);
        umb.position.set(tx, 2.2, -8.6);
        g.add(pole, umb);
      }

      g.position.set(-14, 0.22, 28);
      this.scene.add(g);
    }

    // 9. GRAND CITY HOTEL (refined architectural glass & bronze tower) at (11, 28)
    {
      const g = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.56, metalness: 0.08 });
      const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x1e40af, roughness: 0.14, metalness: 0.62, clearcoat: 0.9 });
      const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x8a6542, roughness: 0.36, metalness: 0.68 });
      const slateMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.55 });

      const signTex = createHotelSignTexture(maxAniso);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: new THREE.Color(0x38bdf8),
        emissiveMap: signTex,
        emissiveIntensity: 0.18,
        roughness: 0.26,
      });
      this.billboardMats.push(signMat);

      const podium = new THREE.Mesh(new THREE.BoxGeometry(17.5, 5.2, 14), bodyMat);
      podium.position.y = 2.6;
      podium.castShadow = !this.isSoftwareGl;
      podium.receiveShadow = true;
      g.add(podium);

      const tower = new THREE.Mesh(new THREE.BoxGeometry(14.6, 25.5, 11.4), bodyMat);
      tower.position.y = 5.2 + 12.75;
      tower.castShadow = !this.isSoftwareGl;
      tower.receiveShadow = true;
      g.add(tower);

      for (let f = 1; f <= 5; f++) {
        const fy = 5.2 + f * 4.2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(14.8, 1.85, 11.6), glassMat);
        win.position.y = fy;
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(15.2, 0.24, 12.0),
          f % 2 === 0 ? bronzeMat : slateMat,
        );
        band.position.y = fy - 1.15;
        g.add(win, band);
      }

      const crown = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.0, 9.0), slateMat);
      crown.position.y = 32.2;
      const cornice = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.34, 9.6), bronzeMat);
      cornice.position.y = 33.8;
      g.add(crown, cornice);

      const sign = new THREE.Mesh(new THREE.BoxGeometry(12.0, 2.2, 0.26), signMat);
      sign.position.set(0, 6.2, -7.2);
      sign.rotation.y = Math.PI;
      const signBack = sign.clone();
      signBack.position.set(0, 6.2, 7.2);
      signBack.rotation.y = 0;
      g.add(sign, signBack);

      g.position.set(11, 0.22, 28);
      this.scene.add(g);
    }
  }

  /**
   * Distant metropolitan skyline ring encircling the city cleanly 360 degrees
   * and fading softly into atmospheric haze.
   */
  private buildDistantSkyline() {
    this.skylineMat = new THREE.MeshStandardMaterial({
      color: 0x8ea2b8,
      roughness: 0.9,
      metalness: 0.08,
    });
    const warmMat = new THREE.MeshStandardMaterial({
      color: 0xb8a898,
      roughness: 0.92,
      metalness: 0.04,
    });
    const count = 84;
    const radiusMin = 178;
    const radiusMax = 278;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.05;
      const dist = radiusMin + (((i * 37) % 100) / 100) * (radiusMax - radiusMin);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      const w = 16 + ((i * 19) % 24);
      const d = 15 + ((i * 23) % 18);
      const h = 26 + ((i * 47) % 74);
      const mat = i % 3 === 0 ? warmMat : this.skylineMat;
      const tg = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      base.position.y = h * 0.5 - 0.1;
      tg.add(base);
      if (i % 2 === 0) {
        const capH = 7 + (i % 5) * 4;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, capH, d * 0.62), mat);
        cap.position.y = h + capH * 0.5 - 0.1;
        tg.add(cap);
      }
      tg.position.set(x, 0, z);
      tg.rotation.y = (i * 0.27) % 0.6;
      this.scene.add(tg);
    }
  }

  private applySignalVisuals(metrics: TrafficMetricsSnapshot) {
    const haloPeak = this.isDusk ? 0.96 : 0.46;
    for (const rig of this.vehicleSignalRigs) {
      const snap = metrics.intersections[rig.intersectionId];
      const p: SignalPhase = rig.axis === 'NS' ? snap.nsPhase : snap.ewPhase;
      rig.red.emissiveIntensity = p === 'RED' ? 2.8 : 0.04;
      rig.amber.emissiveIntensity = p === 'AMBER' ? 2.8 : 0.04;
      rig.green.emissiveIntensity = p === 'GREEN' ? 2.8 : 0.04;
      rig.redHalo.opacity = p === 'RED' ? haloPeak : 0;
      rig.amberHalo.opacity = p === 'AMBER' ? haloPeak : 0;
      rig.greenHalo.opacity = p === 'GREEN' ? haloPeak : 0;
    }
    const isRunning = this.engine.runState === 'running';
    for (const rig of this.vehicleSignalRigs) {
      const snap = metrics.intersections[rig.intersectionId];
      const p: SignalPhase = rig.axis === 'NS' ? snap.nsPhase : snap.ewPhase;
      const key = `${rig.intersectionId}_${rig.axis}`;
      const prev = this.prevSignalPhases[key];
      if (isRunning && prev && prev !== p && p === 'GREEN') {
        const pan = rig.intersectionId === 'INT_A' ? -0.24 : 0.24;
        soundEngine.play('signalChime', { pan, gainScale: 0.55 });
      }
      this.prevSignalPhases[key] = p;
    }
    for (const rig of this.pedSignalRigs) {
      const ped: PedestrianSignal = metrics.intersections[rig.intersectionId].pedestrianSignal;
      const prev = this.prevPedSignals[rig.intersectionId];
      if (isRunning && prev && prev !== 'WALK' && ped === 'WALK') {
        const pan = rig.intersectionId === 'INT_A' ? -0.26 : 0.26;
        soundEngine.play('pedWalk', { pan, gainScale: 0.78 });
      }
      this.prevPedSignals[rig.intersectionId] = ped;

      rig.stopMat.emissiveIntensity = ped === 'DONT_WALK' ? 2.4 : 0.08;
      if (ped === 'CLEAR') {
        rig.stopMat.emissive.setHex(0xf59e0b);
        rig.stopMat.emissiveIntensity = Math.floor(this.blinkTimer * 3) % 2 === 0 ? 2.4 : 0.3;
      } else {
        rig.stopMat.emissive.setHex(0xef4444);
      }
      rig.walkMat.emissiveIntensity = ped === 'WALK' ? 2.6 : 0.08;
    }
  }

  private syncEntities(alpha: number, frameDt = 0) {
    const blinkOn = Math.floor(this.blinkTimer * 2.2) % 2 === 0;
    const strobeRed = Math.floor(this.blinkTimer * 7.5) % 2 === 0;
    const hazardOn = Math.floor(this.blinkTimer * 3.0) % 2 === 0;

    // Sync vehicles strictly from engine state (zero per-frame Set allocations)
    const activeVehIds = this._activeVehIds;
    activeVehIds.clear();
    const activeEmergs = this._activeEmergs;
    activeEmergs.length = 0;
    for (let vi = 0; vi < this.engine.vehicles.length; vi++) {
      const v = this.engine.vehicles[vi];
      activeVehIds.add(v.id);
      let mesh = this.vehicleMeshes.get(v.id);
      if (!mesh) {
        mesh = buildVehicleMesh(v.type, v.variant, v.emergencyCategory);
        attachTurnIndicators(mesh, v.width, v.length);
        this.vehicleMeshes.set(v.id, mesh);
        this.scene.add(mesh);
      }
      const pose = this.engine.getInterpolatedVehiclePose(v, alpha);
      mesh.position.set(pose.x, 0, pose.z);
      mesh.rotation.y = pose.heading;
      setVehicleBraking(mesh, v.braking);
      updateTurnIndicators(mesh, v.turnIntent, blinkOn);
      if (this.engine.runState === 'running' && frameDt > 0) {
        spinVehicleWheels(mesh, v.speed * frameDt);
      }

      if (v.type === 'Emergency') {
        activeEmergs.push(v);
        for (let i = 0; i < mesh.children.length; i++) {
          const child = mesh.children[i];
          if (child instanceof THREE.Mesh) {
            if (child.name === 'beacon_red') {
              child.material = strobeRed ? BEACON_RED_ON : BEACON_RED_OFF;
            } else if (child.name === 'beacon_blue') {
              child.material = strobeRed ? BEACON_BLUE_OFF : BEACON_BLUE_ON;
            }
          } else if (child instanceof THREE.Sprite) {
            if (child.name === 'beacon_halo_red') {
              child.visible = strobeRed;
            } else if (child.name === 'beacon_halo_blue') {
              child.visible = !strobeRed;
            }
          }
        }
      }
    }

    for (const [id, mesh] of this.vehicleMeshes.entries()) {
      if (!activeVehIds.has(id)) {
        this.scene.remove(mesh);
        this.vehicleMeshes.delete(id);
      }
    }

    // Sync lane blockage barricades strictly from engine state
    const activeBlockKeys = this._activeBlockKeys;
    activeBlockKeys.clear();
    for (const b of this.engine.getBlockedLanes()) {
      activeBlockKeys.add(b.key);
      let group = this.laneBlockageMeshes.get(b.key);
      if (!group) {
        group = buildLaneBlockageMesh();
        group.position.set(b.position.x, 0.02, b.position.z);
        group.rotation.y = b.heading;
        this.laneBlockageMeshes.set(b.key, group);
        this.scene.add(group);
      }
      const beacon = group.getObjectByName('hazard_beacon');
      if (beacon instanceof THREE.Mesh) {
        beacon.material = hazardOn ? HAZARD_AMBER_ON : HAZARD_AMBER_OFF;
      }
    }
    for (const [key, group] of this.laneBlockageMeshes.entries()) {
      if (!activeBlockKeys.has(key)) {
        this.scene.remove(group);
        this.laneBlockageMeshes.delete(key);
      }
    }

    // Visual route highlighting for active emergency vehicles
    const highlightKey = activeEmergs
      .map((v) => `${v.id}:${v.emergencyCategory ?? 'Amb'}:${v.route.join(',')}:${this.engine.isEmergencyPriorityPaused() ? 'P' : 'A'}`)
      .join('|');
    if (highlightKey !== this.lastHighlightKey) {
      this.lastHighlightKey = highlightKey;
      this.clearEmergencyRouteMeshes();
      const paused = this.engine.isEmergencyPriorityPaused();
      for (const em of activeEmergs) {
        const color = paused
          ? 0xf59e0b
          : em.emergencyCategory === 'Police'
            ? 0x2563eb
            : em.emergencyCategory === 'Fire and Rescue'
              ? 0xea580c
              : 0x0d9488;
        const ribbonMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: paused ? 0.25 : 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        let addedAny = false;
        for (const rId of em.route) {
          const road = ROADS[rId];
          if (!road) continue;
          const midX = (road.x0 + road.x1) * 0.5;
          const midZ = (road.z0 + road.z1) * 0.5;
          const isEw = Math.abs(road.tx) > Math.abs(road.tz);
          const geo = new THREE.PlaneGeometry(
            isEw ? road.length : 8.2,
            isEw ? 8.2 : road.length,
          );
          const strip = new THREE.Mesh(geo, ribbonMat);
          strip.rotation.x = -Math.PI / 2;
          strip.position.set(midX + road.tz * 4.0, 0.045, midZ - road.tx * 4.0);
          this.emergencyRouteGroup.add(strip);
          addedAny = true;
        }
        if (!addedAny) ribbonMat.dispose();
      }
    }

    // Sync pedestrians strictly from engine state
    const activePedIds = this._activePedIds;
    activePedIds.clear();
    for (const p of this.engine.pedestrians) {
      activePedIds.add(p.id);
      let entry = this.pedMeshes.get(p.id);
      if (!entry) {
        const group = new THREE.Group();
        const sh = new THREE.Mesh(PED_SHADOW_GEO, PED_SHADOW_MAT);
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = 0.015;
        const leftLeg = new THREE.Mesh(PED_LEG_GEO, PED_PANTS_MAT);
        leftLeg.position.set(-0.09, 0.34, 0);
        const rightLeg = new THREE.Mesh(PED_LEG_GEO, PED_PANTS_MAT);
        rightLeg.position.set(0.09, 0.34, 0);
        const torso = new THREE.Mesh(PED_TORSO_GEO, PED_SHIRT_MATS[p.shirtVariant]);
        torso.position.y = 0.98;
        torso.castShadow = !this.isSoftwareGl;
        const armL = new THREE.Mesh(PED_ARM_GEO, PED_SHIRT_MATS[p.shirtVariant]);
        armL.position.set(-0.24, 0.96, 0);
        const armR = armL.clone();
        armR.position.x = 0.24;
        const head = new THREE.Mesh(PED_HEAD_GEO, PED_SKIN_MAT);
        head.position.y = 1.46;
        const hair = new THREE.Mesh(PED_HAIR_GEO, PED_HAIR_MAT);
        hair.position.y = 1.48;
        group.add(sh, leftLeg, rightLeg, torso, armL, armR, head, hair);
        entry = { group, leftLeg, rightLeg };
        this.pedMeshes.set(p.id, entry);
        this.scene.add(group);
      }
      const pos = this.engine.getInterpolatedPedPosition(p, alpha);
      // Raised sidewalk height (0.22m) for footpath/curb/exit pedestrians; road level (0.02m) on zebra or road margin
      const groundY = p.state === 'crossing' || p.state === 'walking_shoulder' ? 0.02 : 0.22;
      entry.group.position.set(pos.x, groundY, pos.z);
      entry.group.rotation.y = p.heading;

      const isWalking =
        p.state === 'crossing' ||
        p.state === 'walking_footpath' ||
        p.state === 'walking_exit' ||
        p.state === 'walking_shoulder';
      if (isWalking) {
        const swing = Math.sin(p.progress * 3.8) * 0.42;
        entry.leftLeg.rotation.x = swing;
        entry.rightLeg.rotation.x = -swing;
      } else {
        entry.leftLeg.rotation.x = 0;
        entry.rightLeg.rotation.x = 0;
      }
    }

    for (const [id, entry] of this.pedMeshes.entries()) {
      if (!activePedIds.has(id)) {
        this.scene.remove(entry.group);
        this.pedMeshes.delete(id);
      }
    }
  }

  private emitSnapshot() {
    if (this.onSnapshot) {
      this.onSnapshot(this.engine.getMetrics(), this.engine.vehicles);
    }
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(this.clock.getDelta(), 0.08);
      this.blinkTimer += dt;

      const alpha = this.engine.advanceFrame(dt);
      const simDt =
        this.engine.runState === 'running' ? dt * this.engine.config.speedMultiplier : 0;
      this.syncEntities(this.engine.runState === 'running' ? alpha : 1, simDt);
      const metrics = this.engine.getMetrics();
      this.applySignalVisuals(metrics);

      // Subtle animated water shimmer & ripple pulse in Central Fountain Park
      if (this.fountainRippleMesh) {
        const s = 1 + ((this.blinkTimer * 0.85) % 1) * 1.45;
        this.fountainRippleMesh.scale.setScalar(s);
        const rMat = this.fountainRippleMesh.material as THREE.MeshBasicMaterial;
        rMat.opacity = Math.max(0, 0.72 * (1 - ((this.blinkTimer * 0.85) % 1)));
      }
      if (this.fountainWaterMesh) {
        this.fountainWaterMesh.rotation.y = this.blinkTimer * 0.4;
      }

      // Smoothly pulse rooftop aviation warning beacons (stronger contrast at dusk/night)
      if (this.aviationBeaconMat) {
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(this.blinkTimer * 3.1), 3);
        this.aviationBeaconMat.emissiveIntensity = this.isDusk
          ? 0.45 + pulse * 3.4
          : 0.2 + pulse * 1.1;
      }

      if (this.activePreset === 'cinematic') {
        const t = this.blinkTimer * 0.14;
        _targetPos.set(Math.sin(t) * 68, 30 + Math.sin(t * 1.4) * 8, Math.cos(t) * 62 + 12);
        _targetLook.set(Math.sin(t * 0.7) * 14, 2.2, 0);
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetPos.x, 2.2, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetPos.y, 2.2, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetPos.z, 2.2, dt);
        this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetLook.x, 2.4, dt);
        this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetLook.y, 2.4, dt);
        this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetLook.z, 2.4, dt);
      } else if (this.activePreset === 'follow') {
        const targetVeh =
          this.engine.vehicles.find((v) => v.type === 'Emergency') ??
          this.engine.vehicles.find((v) => v.type === 'Car' || v.type === 'Bus') ??
          this.engine.vehicles[0];
        if (targetVeh) {
          const p = this.engine.getInterpolatedVehiclePose(targetVeh, alpha);
          const fwdX = Math.sin(p.heading);
          const fwdZ = Math.cos(p.heading);
          _targetPos.set(p.x - fwdX * 13.5, 6.2, p.z - fwdZ * 13.5);
          _targetLook.set(p.x + fwdX * 6, 1.4, p.z + fwdZ * 6);
          this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetPos.x, 4.2, dt);
          this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetPos.y, 4.2, dt);
          this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetPos.z, 4.2, dt);
          this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetLook.x, 5.0, dt);
          this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetLook.y, 5.0, dt);
          this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetLook.z, 5.0, dt);
        }
      } else if (this.transitionActive) {
        this.transitionElapsed += dt;
        const u = Math.min(1, this.transitionElapsed / this.transitionDurationSec);
        // Smooth cubic ease-in-out (~1.0s) — never overlaps previous transition
        const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        this.camera.position.lerpVectors(this.transitionStartPos, this.transitionEndPos, eased);
        this.controls.target.lerpVectors(this.transitionStartTarget, this.transitionEndTarget, eased);
        if (u >= 1) {
          this.transitionActive = false;
        }
      }

      this.applyWasdFreeFly(dt);

      if (!this.rmbLooking) {
        this.controls.update();
      }
      this.renderer.render(this.scene, this.camera);

      // Live subtle 3D traffic ambience, polite horns (only on real blockage/queue), and emergency siren
      const isRunning = this.engine.runState === 'running';
      const vehicles = this.engine.vehicles;
      let speedSum = 0;
      let hasHeavyQueued = false;
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        speedSum += v.speed;
        if (v.speed < 0.5 && (v.type === 'Bus' || v.type === 'Truck')) {
          hasHeavyQueued = true;
        }
      }
      const avgSpeed = vehicles.length > 0 ? speedSum / vehicles.length : 0;
      soundEngine.updateTrafficAmbience(vehicles.length, avgSpeed, isRunning);

      if (isRunning) {
        this.hornCooldownSec = Math.max(0, this.hornCooldownSec - dt);

        const blockedCount = this.engine.getBlockedLanes().length;
        if (blockedCount > this.prevBlockedCount && this.hornCooldownSec <= 2.5) {
          soundEngine.play('carHorn', { pan: Math.random() * 0.5 - 0.25 });
          this.hornCooldownSec = 6.5;
        }
        this.prevBlockedCount = blockedCount;

        if (metrics.queuedVehicles >= 14 && this.hornCooldownSec <= 0) {
          const r = Math.random();
          const pan = r * 0.7 - 0.35;
          if (hasHeavyQueued && r > 0.62) {
            soundEngine.play('busHorn', { pan });
          } else if (r < 0.34) {
            soundEngine.play('autoHorn', { pan });
          } else {
            soundEngine.play('carHorn', { pan });
          }
          this.hornCooldownSec = 9.0 + Math.random() * 5.5;
        }
      }

      this.metricsTimer += dt;
      if (this.metricsTimer >= 0.25) {
        this.metricsTimer = 0;
        this.emitSnapshot();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (this.disposed || this.isEditableTarget(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const code = e.code;
    // Left / Right arrows switch ordered camera viewpoints when Free Camera mode is off
    if (!this.freeCameraEnabled && (code === 'ArrowLeft' || code === 'ArrowRight')) {
      e.preventDefault();
      this.stepCameraViewpoint(code === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (code === 'KeyR') {
      this.resetCamera();
      return;
    }
    if (!this.freeCameraEnabled) return;
    if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'KeyQ' ||
      code === 'KeyE' ||
      code === 'KeyC' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight'
    ) {
      if (code === 'Space' || code.startsWith('Arrow')) {
        e.preventDefault();
      }
      this.pressedKeys.add(code);
      if (
        code !== 'ShiftLeft' &&
        code !== 'ShiftRight' &&
        (this.activePreset !== 'fly' || this.transitionActive)
      ) {
        this.transitionActive = false;
        this.activePreset = 'fly';
        this.onFreeFlyActivate?.();
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.pressedKeys.delete(e.code);
  }

  private handlePointerDown(e: PointerEvent) {
    if (this.disposed || !this.freeCameraEnabled) return;
    if (e.button === 2) {
      // Roblox Studio-style Right-Mouse-Button freelook
      this.rmbLooking = true;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this.transitionActive = false;
      this.controls.enabled = false;
      this.renderer.domElement.style.cursor = 'grabbing';
      if (this.activePreset === 'cinematic' || this.activePreset === 'follow') {
        this.activePreset = 'fly';
        this.onFreeFlyActivate?.();
      }
      this.flyEuler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    }
  }

  private handlePointerMove(e: PointerEvent) {
    if (!this.rmbLooking || this.disposed) return;
    const dx = e.clientX - this.lastLookX;
    const dy = e.clientY - this.lastLookY;
    this.lastLookX = e.clientX;
    this.lastLookY = e.clientY;

    const sensitivity = 0.0038;
    this.flyEuler.y -= dx * sensitivity;
    this.flyEuler.x = THREE.MathUtils.clamp(
      this.flyEuler.x - dy * sensitivity,
      -Math.PI / 2 + 0.06,
      Math.PI / 2 - 0.06,
    );
    this.camera.quaternion.setFromEuler(this.flyEuler);

    // Keep OrbitControls target directly in front of camera so LMB orbit / zoom stay smooth
    this.flyForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const keepDist = THREE.MathUtils.clamp(
      this.camera.position.distanceTo(this.controls.target),
      18,
      90,
    );
    this.controls.target.copy(this.camera.position).addScaledVector(this.flyForward, keepDist);
  }

  private handlePointerUp(e: PointerEvent) {
    if (e.button === 2 && this.rmbLooking) {
      this.stopRmbLook();
    }
  }

  private stopRmbLook() {
    if (!this.rmbLooking) return;
    this.rmbLooking = false;
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
  }

  private applyWasdFreeFly(dt: number) {
    if (dt <= 0) return;
    let fwd = 0;
    let right = 0;
    let up = 0;

    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) fwd += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) fwd -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) right += 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) right -= 1;
    if (this.pressedKeys.has('KeyE') || this.pressedKeys.has('Space')) up += 1;
    if (this.pressedKeys.has('KeyQ') || this.pressedKeys.has('KeyC')) up -= 1;

    const boosting =
      this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight');
    const maxSpeed = boosting ? 105 : 42;

    this.flyWish.set(0, 0, 0);
    if (fwd !== 0 || right !== 0 || up !== 0) {
      this.camera.getWorldDirection(this.flyForward);
      if (!this.rmbLooking) {
        // Horizontal movement parallel to the ground feels super crisp while orbiting
        this.flyForward.y = 0;
      }
      if (this.flyForward.lengthSq() < 1e-6) {
        this.flyForward.set(0, 0, -1);
      } else {
        this.flyForward.normalize();
      }
      this.flyRight.crossVectors(this.flyForward, this.flyWorldUp).normalize();
      this.flyWish
        .addScaledVector(this.flyForward, fwd)
        .addScaledVector(this.flyRight, right)
        .addScaledVector(this.flyWorldUp, up);
      if (this.flyWish.lengthSq() > 1e-6) {
        this.flyWish.normalize().multiplyScalar(maxSpeed);
      }
    }

    const damping = fwd !== 0 || right !== 0 || up !== 0 ? 10.5 : 8.5;
    this.flyVelocity.x = THREE.MathUtils.damp(this.flyVelocity.x, this.flyWish.x, damping, dt);
    this.flyVelocity.y = THREE.MathUtils.damp(this.flyVelocity.y, this.flyWish.y, damping, dt);
    this.flyVelocity.z = THREE.MathUtils.damp(this.flyVelocity.z, this.flyWish.z, damping, dt);

    if (this.flyVelocity.lengthSq() < 0.0025) {
      this.flyVelocity.set(0, 0, 0);
      return;
    }

    const prevX = this.camera.position.x;
    const prevY = this.camera.position.y;
    const prevZ = this.camera.position.z;

    const nextX = THREE.MathUtils.clamp(prevX + this.flyVelocity.x * dt, -240, 240);
    const nextY = THREE.MathUtils.clamp(prevY + this.flyVelocity.y * dt, 2.2, 185);
    const nextZ = THREE.MathUtils.clamp(prevZ + this.flyVelocity.z * dt, -200, 200);

    const movedX = nextX - prevX;
    const movedY = nextY - prevY;
    const movedZ = nextZ - prevZ;

    this.camera.position.set(nextX, nextY, nextZ);
    this.controls.target.set(
      this.controls.target.x + movedX,
      THREE.MathUtils.clamp(this.controls.target.y + movedY, -4, 150),
      this.controls.target.z + movedZ,
    );
  }

  public setOnFreeFlyActivate(cb?: () => void) {
    this.onFreeFlyActivate = cb;
  }

  public setOnViewpointChange(cb?: (preset: NetworkCameraPreset, index: number) => void) {
    this.onViewpointChange = cb;
  }

  public setFreeCameraEnabled(enabled: boolean) {
    this.freeCameraEnabled = enabled;
    this.controls.enableRotate = enabled;
    this.controls.enablePan = enabled;
    this.controls.enableZoom = true;
    if (!enabled) {
      this.pressedKeys.clear();
      this.stopRmbLook();
      this.flyVelocity.set(0, 0, 0);
    }
  }

  public isFreeCameraEnabled(): boolean {
    return this.freeCameraEnabled;
  }

  public getCameraViewpointIndex(): number {
    const idx = ORDERED_CAMERA_VIEWPOINTS.findIndex((v) => v.id === this.activePreset);
    return idx >= 0 ? idx : 0;
  }

  public getCameraViewpointCount(): number {
    return ORDERED_CAMERA_VIEWPOINTS.length;
  }

  public stepCameraViewpoint(delta: 1 | -1) {
    const count = ORDERED_CAMERA_VIEWPOINTS.length;
    const current = this.getCameraViewpointIndex();
    const nextIdx = (current + delta + count) % count;
    const nextPreset = ORDERED_CAMERA_VIEWPOINTS[nextIdx].id;
    this.setCameraPreset(nextPreset);
  }

  public setCameraPreset(preset: NetworkCameraPreset) {
    const targetDef = CAMERA_PRESETS[preset];
    if (!targetDef) return;
    this.activePreset = preset;
    this.flyVelocity.set(0, 0, 0);
    if (preset === 'cinematic' || preset === 'follow') {
      this.transitionActive = false;
    } else {
      // Smooth 1.0s non-overlapping cubic ease transition from current pose to preset
      this.transitionStartPos.copy(this.camera.position);
      this.transitionStartTarget.copy(this.controls.target);
      this.transitionEndPos.set(...targetDef.pos);
      this.transitionEndTarget.set(...targetDef.target);
      this.transitionElapsed = 0;
      this.transitionActive = true;
    }
    const orderedIdx = ORDERED_CAMERA_VIEWPOINTS.findIndex((v) => v.id === preset);
    this.onViewpointChange?.(preset, orderedIdx >= 0 ? orderedIdx : 0);
  }

  public resetCamera() {
    this.setCameraPreset('main_junction');
  }

  public setLightingMood(mood: NetworkLightingMood) {
    if (mood === 'night') {
      this.scene.background = new THREE.Color(0x070d1f);
      (this.scene.fog as THREE.FogExp2).color.set(0x0c162d);
      (this.scene.fog as THREE.FogExp2).density = 0.0036;
      this.skyMat.map = this.skyNightTex;
      this.groundMat.color.set(0x283636);
      this.sidewalkMat.color.set(0x475569);
      this.skylineMat.color.set(0x162238);
      this.keyLight.color.set(0x8bb4f8);
      this.keyLight.intensity = 0.65;
      this.keyLight.position.set(60, 68, -42);
      this.hemiLight.color.set(0x3a5a8c);
      this.hemiLight.groundColor.set(0x0d1220);
      this.hemiLight.intensity = 0.52;
      this.fillLight.color.set(0x22d3ee);
      this.fillLight.intensity = 0.36;
      this.bulbMat.emissiveIntensity = 4.0;
      if (this.busShelterGlowMat) this.busShelterGlowMat.emissiveIntensity = 2.2;
      if (this.lightPoolMat) this.lightPoolMat.opacity = 0.64;
      if (this.lampHaloSpriteMat) this.lampHaloSpriteMat.opacity = 0.68;
      for (const m of this.facadeMats) m.emissiveIntensity = 1.65;
      for (const m of this.billboardMats) m.emissiveIntensity = 0.72;
      this.renderer.toneMappingExposure = 1.02;
      this.isDusk = true;
      setHeadlightBeamOpacity(0.62);
      setEmergencyHaloIntensity(true);
    } else if (mood === 'dusk') {
      this.scene.background = new THREE.Color(0x1c2242);
      (this.scene.fog as THREE.FogExp2).color.set(0x332e54);
      (this.scene.fog as THREE.FogExp2).density = 0.0034;
      this.skyMat.map = this.skyDuskTex;
      this.groundMat.color.set(0x525d57);
      this.sidewalkMat.color.set(0x7c869a);
      this.skylineMat.color.set(0x313958);
      this.keyLight.color.set(0xffaa6b);
      this.keyLight.intensity = 1.52;
      this.keyLight.position.set(88, 34, -36);
      this.hemiLight.color.set(0x889fd6);
      this.hemiLight.groundColor.set(0x211f32);
      this.hemiLight.intensity = 0.78;
      this.fillLight.color.set(0xf472b6);
      this.fillLight.intensity = 0.42;
      this.bulbMat.emissiveIntensity = 3.2;
      if (this.busShelterGlowMat) this.busShelterGlowMat.emissiveIntensity = 1.6;
      if (this.lightPoolMat) this.lightPoolMat.opacity = 0.48;
      if (this.lampHaloSpriteMat) this.lampHaloSpriteMat.opacity = 0.44;
      for (const m of this.facadeMats) m.emissiveIntensity = 1.18;
      for (const m of this.billboardMats) m.emissiveIntensity = 0.55;
      this.renderer.toneMappingExposure = 1.06;
      this.isDusk = true;
      setHeadlightBeamOpacity(0.42);
      setEmergencyHaloIntensity(true);
    } else if (mood === 'golden') {
      // GTA-6-inspired sunlit turquoise-to-coral coastal metropolis golden hour
      this.scene.background = new THREE.Color(0xdce3e8);
      (this.scene.fog as THREE.FogExp2).color.set(0xe9d2bd);
      (this.scene.fog as THREE.FogExp2).density = 0.0020;
      this.skyMat.map = this.skyGoldenTex;
      this.groundMat.color.set(0xfff4e6);
      this.sidewalkMat.color.set(0xefe6da);
      this.skylineMat.color.set(0x9caab8);
      this.keyLight.color.set(0xffcfa0);
      this.keyLight.intensity = 2.55;
      this.keyLight.position.set(92, 42, 48);
      this.hemiLight.color.set(0xbbe4f8);
      this.hemiLight.groundColor.set(0x6e5f50);
      this.hemiLight.intensity = 1.12;
      this.fillLight.color.set(0x7dd3fc);
      this.fillLight.intensity = 0.65;
      this.bulbMat.emissiveIntensity = 0.45;
      if (this.busShelterGlowMat) this.busShelterGlowMat.emissiveIntensity = 0.3;
      if (this.lightPoolMat) this.lightPoolMat.opacity = 0;
      if (this.lampHaloSpriteMat) this.lampHaloSpriteMat.opacity = 0;
      for (const m of this.facadeMats) m.emissiveIntensity = 0.14;
      for (const m of this.billboardMats) m.emissiveIntensity = 0.2;
      this.renderer.toneMappingExposure = 1.12;
      this.isDusk = false;
      setHeadlightBeamOpacity(0.08);
      setEmergencyHaloIntensity(false);
    } else {
      this.scene.background = new THREE.Color(0xd2e6f7);
      (this.scene.fog as THREE.FogExp2).color.set(0xd2e4f4);
      (this.scene.fog as THREE.FogExp2).density = 0.0021;
      this.skyMat.map = this.skyDayTex;
      this.groundMat.color.set(0xffffff);
      this.sidewalkMat.color.set(0xe6ebf0);
      this.skylineMat.color.set(0x8fa3b8);
      this.keyLight.color.set(0xfff3d9);
      this.keyLight.intensity = 2.2;
      this.keyLight.position.set(62, 82, 54);
      this.hemiLight.color.set(0xd9eeff);
      this.hemiLight.groundColor.set(0x5c685e);
      this.hemiLight.intensity = 1.08;
      this.fillLight.color.set(0x8ec5fc);
      this.fillLight.intensity = 0.58;
      this.bulbMat.emissiveIntensity = 0.35;
      if (this.busShelterGlowMat) this.busShelterGlowMat.emissiveIntensity = 0.2;
      if (this.lightPoolMat) this.lightPoolMat.opacity = 0;
      if (this.lampHaloSpriteMat) this.lampHaloSpriteMat.opacity = 0;
      for (const m of this.facadeMats) m.emissiveIntensity = 0.08;
      for (const m of this.billboardMats) m.emissiveIntensity = 0.14;
      this.renderer.toneMappingExposure = 1.08;
      this.isDusk = false;
      setHeadlightBeamOpacity(0);
      setEmergencyHaloIntensity(false);
    }
    this.applySignalVisuals(this.engine.getMetrics());
  }

  public start() {
    this.engine.start();
    this.emitSnapshot();
  }

  public pause() {
    this.engine.pause();
    this.emitSnapshot();
  }

  public resume() {
    this.engine.resume();
    this.emitSnapshot();
  }

  public reset(seed?: number) {
    this.engine.reset(seed, true);
    this.engine.start();
    this.syncEntities(1);
    this.applySignalVisuals(this.engine.getMetrics());
    this.emitSnapshot();
  }

  public updateConfig(patch: Partial<SimulationConfig>) {
    this.engine.updateConfig(patch);
    this.emitSnapshot();
  }

  public setSignalMode(mode: 'fixed' | 'adaptive') {
    this.engine.setSignalMode(mode);
    this.emitSnapshot();
  }

  public blockLane(roadId: string, lane: LaneIndex, reason?: string) {
    const ok = this.engine.blockLane(roadId, lane, reason);
    this.syncEntities(1);
    this.emitSnapshot();
    return ok;
  }

  public reopenLane(roadId: string, lane: LaneIndex) {
    const ok = this.engine.reopenLane(roadId, lane);
    this.syncEntities(1);
    this.emitSnapshot();
    return ok;
  }

  public clearAllLaneBlockages() {
    this.engine.clearAllLaneBlockages();
    this.syncEntities(1);
    this.emitSnapshot();
  }

  public triggerPedestrianRequest(intId: IntersectionId, side?: CardinalDir, count = 3) {
    const added = this.engine.triggerPedestrianRequest(intId, side, count);
    this.syncEntities(1);
    this.emitSnapshot();
    return added;
  }

  public dispatchEmergencyVehicle(
    originRoadId: 'A_W_IN' | 'A_N_IN' | 'A_S_IN' | 'B_E_IN' | 'B_N_IN' | 'B_S_IN' = 'A_W_IN',
    opts?: {
      category?: 'Ambulance' | 'Police' | 'Fire and Rescue';
      route?: string[];
      label?: string;
    },
  ) {
    const unit = this.engine.dispatchEmergencyVehicle(originRoadId, opts);
    this.syncEntities(1);
    this.emitSnapshot();
    return unit;
  }

  public setEmergencyPriorityPaused(paused: boolean) {
    this.engine.setEmergencyPriorityPaused(paused);
    this.emitSnapshot();
  }

  public endEmergencyVehicle(vehicleId?: string) {
    const removed = this.engine.endEmergencyVehicle(vehicleId);
    this.syncEntities(1);
    this.emitSnapshot();
    return removed;
  }

  public applyVolumePreset(level: Exclude<TrafficVolumeLevel, 'custom'>) {
    this.engine.applyVolumePreset(level);
    this.emitSnapshot();
  }

  public applyScenarioPreset(scenarioId: SimScenarioId) {
    this.engine.applyScenarioPreset(scenarioId);
    this.syncEntities(1);
    this.emitSnapshot();
  }

  private clearEmergencyRouteMeshes() {
    const mats = new Set<THREE.Material>();
    while (this.emergencyRouteGroup.children.length > 0) {
      const child = this.emergencyRouteGroup.children.pop();
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          for (const m of child.material) mats.add(m);
        } else if (child.material instanceof THREE.Material) {
          mats.add(child.material);
        }
      }
    }
    for (const m of mats) m.dispose();
  }

  public setRenderQuality(mode: NetworkRenderQuality) {
    this.renderQuality = mode;
    const lowCost = this.isSoftwareGl || mode === 'eco';
    this.renderer.setPixelRatio(lowCost ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !lowCost;
    this.keyLight.castShadow = !lowCost;
    if (!lowCost) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.controls.enableDamping = !lowCost;
    this.handleResize();
  }

  public dispose() {
    this.disposed = true;
    soundEngine.stopTrafficAmbience();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.clearEmergencyRouteMeshes();
    this.skyGoldenTex?.dispose();
    this.skyDayTex?.dispose();
    this.skyDuskTex?.dispose();
    this.skyNightTex?.dispose();
    this.lightPoolTex?.dispose();
    this.lightPoolTex = null;
    this.lightPoolMat?.dispose();
    this.lampHaloSpriteMat?.dispose();
    this.lampHaloSpriteMat = null;
    this.aviationBeaconMat?.dispose();
    this.aviationBeaconMat = null;
    this.signalGlowTex?.dispose();
    this.signalGlowTex = null;
    for (const m of this.signalHaloMats) m.dispose();
    this.signalHaloMats = [];
    const disposedGeoms = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTexs = new Set<THREE.Texture>();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !disposedGeoms.has(mesh.geometry)) {
        disposedGeoms.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (const mat of mats) {
        if (disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        const mRec = mat as unknown as Record<string, unknown>;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap']) {
          const tex = mRec[k];
          if (tex && tex instanceof THREE.Texture && !disposedTexs.has(tex)) {
            disposedTexs.add(tex);
            tex.dispose();
          }
        }
        mat.dispose();
      }
    });
    if (this.scene.environment) {
      this.scene.environment.dispose();
      this.scene.environment = null;
    }
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

export { INTERSECTIONS };
