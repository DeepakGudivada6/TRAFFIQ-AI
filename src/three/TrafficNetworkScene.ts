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
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createIndianSignTexture,
  createKerbStripeTexture,
  createRoadArrowTexture,
} from './textures';
import { buildVehicleMesh, setVehicleBraking } from './vehicles';
import { detectSoftwareWebGL } from '../utils/formatters';
import type { SignalPhase } from '../types/traffic';

export type NetworkCameraPreset =
  | 'corridor'
  | 'junction_a'
  | 'junction_b'
  | 'link'
  | 'crosswalk'
  | 'topdown';

export type NetworkLightingMood = 'daylight' | 'dusk';
export type NetworkRenderQuality = 'standard' | 'eco';

interface VehicleSignalRig {
  intersectionId: IntersectionId;
  axis: 'NS' | 'EW';
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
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
  corridor: { pos: [4, 58, 92], target: [0, 0, -2] },
  junction_a: { pos: [INT_A_X + 26, 26, 30], target: [INT_A_X, 0.5, 0] },
  junction_b: { pos: [INT_B_X - 24, 26, 30], target: [INT_B_X, 0.5, 0] },
  link: { pos: [INT_A_X - 6, 13, 24], target: [16, 1.5, 0] },
  crosswalk: { pos: [INT_A_X - 22, 5.2, 21.5], target: [INT_A_X + 2, 1.4, -4] },
  topdown: { pos: [0, 118, 8], target: [0, 0, 0] },
};

const PED_SHIRT_COLORS = [0x0d9488, 0x2563eb, 0xe11d48, 0xd97706, 0x7c3aed, 0x475569];
const PED_LEG_GEO = new THREE.BoxGeometry(0.14, 0.66, 0.16);
const PED_TORSO_GEO = new THREE.BoxGeometry(0.38, 0.68, 0.22);
const PED_HEAD_GEO = new THREE.SphereGeometry(0.15, 10, 10);
const PED_SKIN_MAT = new THREE.MeshStandardMaterial({ color: 0xc89a78, roughness: 0.82 });
const PED_PANTS_MAT = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
const PED_SHIRT_MATS = PED_SHIRT_COLORS.map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82, metalness: 0.04 }),
);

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
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private activePreset: NetworkCameraPreset | null = null;
  private transitionActive = false;
  private metricsTimer = 0;
  private blinkTimer = 0;
  private onSnapshot?: (metrics: TrafficMetricsSnapshot, vehicles: SimVehicleEntity[]) => void;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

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
    this.scene.fog = new THREE.FogExp2(0xcde2f2, 0.0038);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 420);
    this.camera.position.set(...CAMERA_PRESETS.corridor.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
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
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 175;
    this.controls.target.set(...CAMERA_PRESETS.corridor.target);
    this.controls.addEventListener('start', () => {
      this.transitionActive = false;
    });

    this.setupLighting();
    this.buildCorridorEnvironment();
    this.scene.add(this.emergencyRouteGroup);
    this.syncEntities(1);
    this.applySignalVisuals(this.engine.getMetrics());

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onResizeBound);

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
    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x64748b, 1.05);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff6e3, 1.9);
    this.keyLight.position.set(55, 86, 48);
    this.keyLight.castShadow = !this.isSoftwareGl && this.renderQuality !== 'eco';
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const d = 105;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = 75;
    this.keyLight.shadow.camera.bottom = -75;
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 230;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.52);
    this.fillLight.position.set(-70, 42, -55);
    this.scene.add(this.fillLight);
  }

  private buildCorridorEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const asphaltTex = createAsphaltTexture(maxAniso);
    asphaltTex.repeat.set(10, 2);
    const asphaltTexNS = createAsphaltTexture(maxAniso);
    asphaltTexNS.repeat.set(2, 7);
    const kerbTex = createKerbStripeTexture(maxAniso);

    // Extended outdoor terrain plane (no floating edges)
    this.groundMat = new THREE.MeshStandardMaterial({
      color: 0x6f8f72,
      roughness: 0.94,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(540, 380), this.groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const ewRoadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.8,
      metalness: 0.07,
    });
    const nsRoadMat = new THREE.MeshStandardMaterial({
      map: asphaltTexNS,
      roughness: 0.8,
      metalness: 0.07,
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
      color: 0xd8dee6,
      roughness: 0.88,
      metalness: 0.02,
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
      const isA = intDef.id === 'INT_A';
      this.buildSignalGantry(
        intDef.id,
        'NS',
        cx + 4.8,
        -11.4,
        0,
        createIndianSignTexture(isA ? 'BENZ CIRCLE · INT-A' : 'MG ROAD LINK · INT-B', maxAniso),
      );
      this.buildSignalGantry(
        intDef.id,
        'NS',
        cx - 4.8,
        11.4,
        Math.PI,
        createIndianSignTexture(isA ? 'SOUTH CORRIDOR · INT-A' : 'STATION ROAD · INT-B', maxAniso),
      );
      this.buildSignalGantry(
        intDef.id,
        'EW',
        cx - 11.4,
        -4.8,
        Math.PI / 2,
        createIndianSignTexture(isA ? 'WEST ARTERIAL · INT-A' : 'CENTRAL LINK · FROM A', maxAniso),
      );
      this.buildSignalGantry(
        intDef.id,
        'EW',
        cx + 11.4,
        4.8,
        -Math.PI / 2,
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
    this.buildBuildings(maxAniso);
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
      color: 0x64748b,
      roughness: 0.42,
      metalness: 0.72,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.55,
      metalness: 0.35,
    });

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6.8, 10), steelMat);
    pole.position.set(4.8, 3.4, 0);
    pole.castShadow = !this.isSoftwareGl;
    group.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.26, 0.26), steelMat);
    arm.position.set(1.4, 6.5, 0);
    group.add(arm);

    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 1.15, 0.14),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.48, metalness: 0.12 }),
    );
    signBoard.position.set(0.6, 7.15, 0.12);
    group.add(signBoard);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.78, 0.48), housingMat);
    box.position.set(2.2, 5.4, 0.18);
    group.add(box);

    const redMat = new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xef4444,
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });
    const amberMat = new THREE.MeshStandardMaterial({
      color: 0x451a03,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });
    const greenMat = new THREE.MeshStandardMaterial({
      color: 0x052e16,
      emissive: 0x22c55e,
      emissiveIntensity: 0.1,
      roughness: 0.2,
    });

    const lampGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12);
    lampGeo.rotateX(Math.PI / 2);
    const rLamp = new THREE.Mesh(lampGeo, redMat);
    rLamp.position.set(2.2, 5.95, 0.43);
    const aLamp = new THREE.Mesh(lampGeo, amberMat);
    aLamp.position.set(2.2, 5.4, 0.43);
    const gLamp = new THREE.Mesh(lampGeo, greenMat);
    gLamp.position.set(2.2, 4.85, 0.43);
    group.add(rLamp, aLamp, gLamp);

    this.vehicleSignalRigs.push({
      intersectionId,
      axis,
      red: redMat,
      amber: amberMat,
      green: greenMat,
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
      g.position.set(x, 0, z);
      g.rotation.y = rot;
      this.scene.add(g);
    }
  }

  private buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x5c4330,
      roughness: 0.94,
      metalness: 0.02,
    });
    const foliageMats = [
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.88, metalness: 0.02 }),
      new THREE.MeshStandardMaterial({ color: 0x40916c, roughness: 0.86, metalness: 0.02 }),
    ];

    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 2.7, 7);
    const crownMainGeo = new THREE.DodecahedronGeometry(2.1, 0);
    const crownSideGeo = new THREE.DodecahedronGeometry(1.45, 0);

    const coords: [number, number][] = [
      // Along central corridor sidewalks
      [-19, -13], [-7, -13], [7, -13], [19, -13],
      [-19, 13], [-7, 13], [7, 13], [19, 13],
      // Outer West
      [-55, -13], [-72, -13], [-55, 13], [-72, 13],
      // Outer East
      [55, -13], [72, -13], [55, 13], [72, 13],
      // Outer NS arms
      [INT_A_X - 13, -24], [INT_A_X + 13, -24], [INT_A_X - 13, 24], [INT_A_X + 13, 24],
      [INT_B_X - 13, -24], [INT_B_X + 13, -24], [INT_B_X - 13, 24], [INT_B_X + 13, 24],
    ];

    for (let i = 0; i < coords.length; i++) {
      const [x, z] = coords[i];
      const g = new THREE.Group();
      const s = 0.86 + (i % 4) * 0.1;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.35;
      trunk.castShadow = !this.isSoftwareGl;
      const m1 = new THREE.Mesh(crownMainGeo, foliageMats[i % 2]);
      m1.position.y = 3.6;
      m1.scale.set(1.15, 0.82, 1.15);
      m1.castShadow = !this.isSoftwareGl;
      const m2 = new THREE.Mesh(crownSideGeo, foliageMats[(i + 1) % 2]);
      m2.position.set(1.2, 3.1, 0.5);
      g.add(trunk, m1, m2);
      g.position.set(x, 0.22, z);
      g.scale.setScalar(s);
      this.scene.add(g);
    }
  }

  private buildBuildings(maxAniso: number) {
    const facadeMats = [
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#e2e8f0', '#93c5fd', maxAniso, 11),
        roughness: 0.52,
        metalness: 0.25,
      }),
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#cbd5e1', '#7dd3fc', maxAniso, 23),
        roughness: 0.42,
        metalness: 0.42,
      }),
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#e7e0d5', '#fde68a', maxAniso, 37),
        roughness: 0.68,
        metalness: 0.12,
      }),
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#d5e3e8', '#5eead4', maxAniso, 47),
        roughness: 0.48,
        metalness: 0.32,
      }),
    ];
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.85,
      metalness: 0.15,
    });

    const specs: [number, number, number, number, number, number][] = [
      // Central smart-city campus & civic plaza between INT-A and INT-B (North)
      [-15, -28, 16, 22, 15, 1],
      [6, -30, 20, 28, 16, 3],
      [-6, -48, 28, 18, 14, 0],
      // Central blocks (South)
      [-13, 28, 18, 16, 15, 2],
      [11, 28, 18, 24, 15, 1],
      [0, 48, 30, 14, 14, 3],
      // West of INT-A
      [-66, -29, 18, 26, 16, 0],
      [-66, 29, 18, 19, 16, 2],
      [-86, -28, 16, 32, 16, 1],
      [-86, 28, 16, 22, 16, 3],
      // East of INT-B
      [66, -29, 18, 24, 16, 3],
      [66, 29, 18, 21, 16, 0],
      [86, -28, 16, 34, 16, 1],
      [86, 28, 16, 18, 16, 2],
    ];

    for (const [x, z, w, h, d, mIdx] of specs) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMats[mIdx]);
      b.position.set(x, h / 2 + 0.22, z);
      b.castShadow = !this.isSoftwareGl;
      b.receiveShadow = true;
      this.scene.add(b);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.56, 1.3, d * 0.48), roofMat);
      roof.position.set(x, h + 0.85, z);
      this.scene.add(roof);
    }
  }

  private applySignalVisuals(metrics: TrafficMetricsSnapshot) {
    for (const rig of this.vehicleSignalRigs) {
      const snap = metrics.intersections[rig.intersectionId];
      const p: SignalPhase = rig.axis === 'NS' ? snap.nsPhase : snap.ewPhase;
      rig.red.emissiveIntensity = p === 'RED' ? 2.6 : 0.08;
      rig.amber.emissiveIntensity = p === 'AMBER' ? 2.6 : 0.08;
      rig.green.emissiveIntensity = p === 'GREEN' ? 2.6 : 0.08;
    }
    for (const rig of this.pedSignalRigs) {
      const ped: PedestrianSignal = metrics.intersections[rig.intersectionId].pedestrianSignal;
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

  private syncEntities(alpha: number) {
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
        const leftLeg = new THREE.Mesh(PED_LEG_GEO, PED_PANTS_MAT);
        leftLeg.position.set(-0.09, 0.33, 0);
        const rightLeg = new THREE.Mesh(PED_LEG_GEO, PED_PANTS_MAT);
        rightLeg.position.set(0.09, 0.33, 0);
        const torso = new THREE.Mesh(PED_TORSO_GEO, PED_SHIRT_MATS[p.shirtVariant]);
        torso.position.y = 0.99;
        torso.castShadow = !this.isSoftwareGl;
        const head = new THREE.Mesh(PED_HEAD_GEO, PED_SKIN_MAT);
        head.position.y = 1.48;
        group.add(leftLeg, rightLeg, torso, head);
        entry = { group, leftLeg, rightLeg };
        this.pedMeshes.set(p.id, entry);
        this.scene.add(group);
      }
      const pos = this.engine.getInterpolatedPedPosition(p, alpha);
      const groundY = p.state === 'waiting' ? 0.22 : 0.02;
      entry.group.position.set(pos.x, groundY, pos.z);
      entry.group.rotation.y = p.heading;

      if (p.state === 'crossing') {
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
      this.syncEntities(this.engine.runState === 'running' ? alpha : 1);
      const metrics = this.engine.getMetrics();
      this.applySignalVisuals(metrics);

      if (this.transitionActive && this.activePreset) {
        const preset = CAMERA_PRESETS[this.activePreset];
        _targetPos.set(...preset.pos);
        _targetLook.set(...preset.target);
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetPos.x, 5, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetPos.y, 5, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetPos.z, 5, dt);
        this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetLook.x, 5, dt);
        this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetLook.y, 5, dt);
        this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetLook.z, 5, dt);
        if (this.camera.position.distanceTo(_targetPos) < 0.35) {
          this.transitionActive = false;
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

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

  public setCameraPreset(preset: NetworkCameraPreset) {
    this.activePreset = preset;
    this.transitionActive = true;
  }

  public setLightingMood(mood: NetworkLightingMood) {
    if (mood === 'dusk') {
      this.scene.background = new THREE.Color(0x0f1c30);
      (this.scene.fog as THREE.FogExp2).color.set(0x0f1c30);
      (this.scene.fog as THREE.FogExp2).density = 0.0052;
      this.groundMat.color.set(0x1f2f2b);
      this.sidewalkMat.color.set(0x475569);
      this.keyLight.color.set(0xffdfb0);
      this.keyLight.intensity = 1.15;
      this.hemiLight.color.set(0x6495c4);
      this.hemiLight.groundColor.set(0x1e293b);
      this.hemiLight.intensity = 0.78;
      this.fillLight.color.set(0x38bdf8);
      this.fillLight.intensity = 0.48;
      this.bulbMat.emissiveIntensity = 2.4;
    } else {
      this.scene.background = new THREE.Color(0xcde2f2);
      (this.scene.fog as THREE.FogExp2).color.set(0xcde2f2);
      (this.scene.fog as THREE.FogExp2).density = 0.0038;
      this.groundMat.color.set(0x6f8f72);
      this.sidewalkMat.color.set(0xd8dee6);
      this.keyLight.color.set(0xfff6e3);
      this.keyLight.intensity = 1.9;
      this.hemiLight.color.set(0xe0f2fe);
      this.hemiLight.groundColor.set(0x64748b);
      this.hemiLight.intensity = 1.05;
      this.fillLight.color.set(0x93c5fd);
      this.fillLight.intensity = 0.52;
      this.bulbMat.emissiveIntensity = 0.35;
    }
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
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.clearEmergencyRouteMeshes();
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
