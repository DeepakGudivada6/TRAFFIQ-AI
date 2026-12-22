import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  IntersectionSimEngine,
  type SignalControlMode,
  type SimulationMetrics,
} from '../simulation/intersectionEngine';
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

export type CameraPreset = 'aerial' | 'cctv' | 'ground' | 'corner';
export type LightingMood = 'daylight' | 'dusk';

interface SignalRig {
  axis: 'NS' | 'EW';
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  aerial: { pos: [34, 34, 38], target: [0, 0, 0] },
  cctv: { pos: [-19, 13, 27], target: [2, 1.2, -3] },
  ground: { pos: [11.5, 2.8, 28], target: [0, 2.2, -4] },
  corner: { pos: [-38, 18, -32], target: [0, 1, 0] },
};

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

export class IntersectionSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private engine: IntersectionSimEngine;
  private isSoftwareGl: boolean;
  private vehicleMeshes = new Map<number, THREE.Group>();
  private signalRigs: SignalRig[] = [];
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private fillLight!: THREE.DirectionalLight;
  private groundMat!: THREE.MeshStandardMaterial;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private speedMultiplier = 1;
  private activePreset: CameraPreset | null = null;
  private transitionActive = false;
  private metricsTimer = 0;
  private onMetrics?: (metrics: SimulationMetrics) => void;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private flashTimer = 0;

  constructor(
    container: HTMLElement,
    onMetrics?: (metrics: SimulationMetrics) => void,
  ) {
    this.container = container;
    this.onMetrics = onMetrics;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.engine = new IntersectionSimEngine();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcde2f2);
    this.scene.fog = new THREE.FogExp2(0xcde2f2, 0.0068);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.5, 260);
    this.camera.position.set(...CAMERA_PRESETS.aerial.pos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Studio environment reflections for vehicle glass, chrome rims, and asphalt sheen
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 95;
    this.controls.target.set(...CAMERA_PRESETS.aerial.target);
    this.controls.addEventListener('start', () => {
      this.transitionActive = false;
    });

    this.setupLighting();
    this.buildEnvironment();
    this.syncVehicles();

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

    this.emitMetrics();
    this.startLoop();
  }

  private setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x64748b, 1.05);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e0, 1.85);
    this.keyLight.position.set(36, 52, 28);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const d = 54;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 140;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    this.fillLight.position.set(-40, 26, -32);
    this.scene.add(this.fillLight);
  }

  private buildEnvironment() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const asphaltTex = createAsphaltTexture(maxAniso);
    const kerbTex = createKerbStripeTexture(maxAniso);

    // Base extended terrain plane (no floating box edges)
    this.groundMat = new THREE.MeshStandardMaterial({ color: 0x5c7c66, roughness: 0.94, metalness: 0.02 });
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 360),
      this.groundMat,
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.78,
      metalness: 0.08,
    });

    // North-South highway (width 18m, length 180m)
    const nsRoad = new THREE.Mesh(new THREE.PlaneGeometry(18, 180), roadMat);
    nsRoad.rotation.x = -Math.PI / 2;
    nsRoad.position.y = 0;
    nsRoad.receiveShadow = true;
    this.scene.add(nsRoad);

    // East-West highway (length 180m, width 18m)
    const ewRoad = new THREE.Mesh(new THREE.PlaneGeometry(180, 18), roadMat);
    ewRoad.rotation.x = -Math.PI / 2;
    ewRoad.position.y = 0.005;
    ewRoad.receiveShadow = true;
    this.scene.add(ewRoad);

    // Markings material with polygonOffset to avoid Z-fighting
    const whitePaint = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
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
      roughness: 0.75,
      metalness: 0.05,
    });

    // Central raised Indian yellow-black medians on each arm
    const medianGeoNS = new THREE.BoxGeometry(0.95, 0.24, 68);
    const medianN = new THREE.Mesh(medianGeoNS, kerbMat);
    medianN.position.set(0, 0.12, -49);
    const medianS = new THREE.Mesh(medianGeoNS, kerbMat);
    medianS.position.set(0, 0.12, 49);
    const medianGeoEW = new THREE.BoxGeometry(68, 0.24, 0.95);
    const medianW = new THREE.Mesh(medianGeoEW, kerbMat);
    medianW.position.set(-49, 0.12, 0);
    const medianE = new THREE.Mesh(medianGeoEW, kerbMat);
    medianE.position.set(49, 0.12, 0);
    this.scene.add(medianN, medianS, medianW, medianE);

    // Crisp dashed lane dividers (2 lanes each way)
    const dashGeoNS = new THREE.PlaneGeometry(0.18, 3.2);
    const dashGeoEW = new THREE.PlaneGeometry(3.2, 0.18);
    for (let d = 16; d < 78; d += 7) {
      for (const s of [-1, 1]) {
        for (const xOff of [-3.9, 3.9]) {
          const dm = new THREE.Mesh(dashGeoNS, whitePaint);
          dm.rotation.x = -Math.PI / 2;
          dm.position.set(xOff, 0.025, s * d);
          this.scene.add(dm);
        }
        for (const zOff of [-3.9, 3.9]) {
          const dm = new THREE.Mesh(dashGeoEW, whitePaint);
          dm.rotation.x = -Math.PI / 2;
          dm.position.set(s * d, 0.025, zOff);
          this.scene.add(dm);
        }
      }
    }

    // Center amber box markings inside intersection
    const boxEdgeNS = new THREE.PlaneGeometry(17.6, 0.24);
    const boxEdgeEW = new THREE.PlaneGeometry(0.24, 17.6);
    for (const s of [-1, 1]) {
      const m1 = new THREE.Mesh(boxEdgeNS, yellowPaint);
      m1.rotation.x = -Math.PI / 2;
      m1.position.set(0, 0.028, s * 8.9);
      const m2 = new THREE.Mesh(boxEdgeEW, yellowPaint);
      m2.rotation.x = -Math.PI / 2;
      m2.position.set(s * 8.9, 0.028, 0);
      this.scene.add(m1, m2);
    }

    // Stop lines (at ±12.5m) & Zebra crossings (between 9.6m and 12.1m)
    const stopGeoNS = new THREE.PlaneGeometry(7.9, 0.45);
    const stopGeoEW = new THREE.PlaneGeometry(0.45, 7.9);

    const stopN = new THREE.Mesh(stopGeoNS, whitePaint);
    stopN.rotation.x = -Math.PI / 2;
    stopN.position.set(4.5, 0.03, -12.5);
    const stopS = new THREE.Mesh(stopGeoNS, whitePaint);
    stopS.rotation.x = -Math.PI / 2;
    stopS.position.set(-4.5, 0.03, 12.5);
    const stopW = new THREE.Mesh(stopGeoEW, whitePaint);
    stopW.rotation.x = -Math.PI / 2;
    stopW.position.set(-12.5, 0.03, -4.5);
    const stopE = new THREE.Mesh(stopGeoEW, whitePaint);
    stopE.rotation.x = -Math.PI / 2;
    stopE.position.set(12.5, 0.03, 4.5);
    this.scene.add(stopN, stopS, stopW, stopE);

    const zebraNS = new THREE.PlaneGeometry(0.68, 2.7);
    const zebraEW = new THREE.PlaneGeometry(2.7, 0.68);
    for (let x = -7.6; x <= 7.6; x += 1.52) {
      for (const s of [-1, 1]) {
        const z1 = new THREE.Mesh(zebraNS, whitePaint);
        z1.rotation.x = -Math.PI / 2;
        z1.position.set(x, 0.028, s * 10.6);
        this.scene.add(z1);

        const z2 = new THREE.Mesh(zebraEW, whitePaint);
        z2.rotation.x = -Math.PI / 2;
        z2.position.set(s * 10.6, 0.028, x);
        this.scene.add(z2);
      }
    }

    // Painted directional lane arrows (left-hand traffic)
    const straightArrowMat = new THREE.MeshBasicMaterial({
      map: createRoadArrowTexture('straight', maxAniso),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const arrowGeo = new THREE.PlaneGeometry(1.7, 3.8);
    const addArrow = (x: number, z: number, rotY: number) => {
      const m = new THREE.Mesh(arrowGeo, straightArrowMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rotY;
      m.position.set(x, 0.035, z);
      this.scene.add(m);
    };
    addArrow(2.1, -18, Math.PI);
    addArrow(5.4, -18, Math.PI);
    addArrow(-2.1, 18, 0);
    addArrow(-5.4, 18, 0);
    addArrow(-18, -2.1, -Math.PI / 2);
    addArrow(-18, -5.4, -Math.PI / 2);
    addArrow(18, 2.1, Math.PI / 2);
    addArrow(18, 5.4, Math.PI / 2);

    // Corner concrete sidewalks with yellow-black edging
    this.sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.88, metalness: 0.03 });
    const cornerOffsets: [number, number][] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of cornerOffsets) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(58, 0.22, 58), this.sidewalkMat);
      sw.position.set(sx * 38.2, 0.11, sz * 38.2);
      sw.receiveShadow = true;
      this.scene.add(sw);
    }

    // Overhead Indian traffic signal gantries
    this.buildSignalGantry('NS', 4.6, -10.8, 0, createIndianSignTexture('BENZ CIRCLE · VIJAYAWADA', maxAniso));
    this.buildSignalGantry('NS', -4.6, 10.8, Math.PI, createIndianSignTexture('NH-16 URBAN CORRIDOR', maxAniso));
    this.buildSignalGantry('EW', -10.8, -4.6, Math.PI / 2, createIndianSignTexture('MG ROAD APPROACH', maxAniso));
    this.buildSignalGantry('EW', 10.8, 4.6, -Math.PI / 2, createIndianSignTexture('EAST BYPASS LINK', maxAniso));

    // Street lights along all 4 arms
    this.buildStreetLights();

    // Lush Indian rain trees along sidewalks
    this.buildTrees();

    // Mid-rise smart city buildings framing the intersection
    this.buildBuildings(maxAniso);

    // Standing pedestrians waiting near crosswalk corners
    this.buildPedestrians();
  }

  private buildSignalGantry(
    axis: 'NS' | 'EW',
    x: number,
    z: number,
    rotY: number,
    signTex: THREE.CanvasTexture,
  ) {
    const group = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.72 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.35 });

    // Side vertical pole
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 6.8, 10), steelMat);
    pole.position.set(4.9, 3.4, 0);
    pole.castShadow = true;
    group.add(pole);

    // Horizontal cantilever arm
    const arm = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 0.28), steelMat);
    arm.position.set(1.5, 6.5, 0);
    group.add(arm);

    // Indian green directional signboard
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.1, 0.14),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5, metalness: 0.15 }),
    );
    signBoard.position.set(0.7, 7.1, 0.12);
    group.add(signBoard);

    // Signal housing
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.75, 0.48), housingMat);
    box.position.set(2.2, 5.4, 0.16);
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

    const lampGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.12, 14);
    lampGeo.rotateX(Math.PI / 2);
    const rLamp = new THREE.Mesh(lampGeo, redMat);
    rLamp.position.set(2.2, 5.95, 0.42);
    const aLamp = new THREE.Mesh(lampGeo, amberMat);
    aLamp.position.set(2.2, 5.4, 0.42);
    const gLamp = new THREE.Mesh(lampGeo, greenMat);
    gLamp.position.set(2.2, 4.85, 0.42);
    group.add(rLamp, aLamp, gLamp);

    this.signalRigs.push({ axis, red: redMat, amber: amberMat, green: greenMat });

    group.position.set(x, 0, z);
    group.rotation.y = rotY;
    this.scene.add(group);
  }

  private buildStreetLights() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.65 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffd175,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });

    const poleGeo = new THREE.CylinderGeometry(0.1, 0.14, 7.6, 8);
    const armGeo = new THREE.BoxGeometry(2.6, 0.12, 0.12);
    const lampGeo = new THREE.BoxGeometry(0.55, 0.12, 0.26);

    const positions: [number, number, number][] = [];
    for (const d of [-46, -28, 28, 46]) {
      positions.push([0, d, 0]);
      positions.push([d, 0, Math.PI / 2]);
    }

    for (const [x, z, rot] of positions) {
      const g = new THREE.Group();
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.y = 3.8;
      g.add(p);

      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.y = 7.55;
      g.add(arm);

      const l1 = new THREE.Mesh(lampGeo, bulbMat);
      l1.position.set(-1.15, 7.45, 0);
      const l2 = l1.clone();
      l2.position.x = 1.15;
      g.add(l1, l2);

      g.position.set(x, 0, z);
      g.rotation.y = rot;
      this.scene.add(g);
    }
  }

  private buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.92, metalness: 0.02 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x1e4d3b, roughness: 0.88, metalness: 0.02 });

    const treeCoords: [number, number][] = [
      [-14, -14], [14, -14], [-14, 14], [14, 14],
      [-14, -30], [14, -30], [-14, 30], [14, 30],
      [-30, -14], [30, -14], [-30, 14], [30, 14],
      [-14, -48], [14, -48], [-48, -14], [48, 14],
    ];

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.8, 7);
    const crownGeo = new THREE.DodecahedronGeometry(2.2, 0);

    for (let i = 0; i < treeCoords.length; i++) {
      const [x, z] = treeCoords[i];
      const g = new THREE.Group();
      const s = 0.85 + (i % 4) * 0.12;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.4;
      trunk.castShadow = !this.isSoftwareGl;
      const crown = new THREE.Mesh(crownGeo, crownMat);
      crown.position.y = 3.6;
      crown.scale.set(1.15, 0.82, 1.15);
      crown.castShadow = !this.isSoftwareGl;
      g.add(trunk, crown);
      g.position.set(x, 0.2, z);
      g.scale.setScalar(s);
      this.scene.add(g);
    }
  }

  private buildBuildings(maxAniso: number) {
    const facadeMats = [
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#172235', '#f6d28b', maxAniso, 11),
        roughness: 0.55,
        metalness: 0.28,
      }),
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#132436', '#7dd3fc', maxAniso, 23),
        roughness: 0.42,
        metalness: 0.45,
      }),
      new THREE.MeshStandardMaterial({
        map: createBuildingFacadeTexture('#1f2633', '#fed7aa', maxAniso, 37),
        roughness: 0.65,
        metalness: 0.18,
      }),
    ];

    const specs: [number, number, number, number, number, number][] = [
      // [x, z, w, h, d, matIdx]
      [-28, -28, 16, 20, 14, 0],
      [-50, -30, 18, 28, 16, 1],
      [-28, -50, 16, 16, 18, 2],
      [28, -28, 16, 24, 16, 1],
      [50, -32, 18, 18, 16, 0],
      [30, -52, 18, 30, 16, 1],
      [-28, 28, 15, 18, 15, 2],
      [-50, 28, 18, 26, 16, 0],
      [-28, 52, 18, 22, 16, 1],
      [28, 28, 16, 15, 16, 0],
      [52, 30, 18, 32, 18, 1],
      [28, 52, 16, 21, 16, 2],
      // Distant skyline
      [-76, -64, 22, 38, 20, 1],
      [76, -68, 24, 42, 20, 0],
      [-76, 68, 24, 34, 22, 0],
      [78, 70, 22, 40, 20, 1],
    ];

    const roofMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85, metalness: 0.15 });
    for (const [x, z, w, h, d, mIdx] of specs) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMats[mIdx]);
      b.position.set(x, h / 2 + 0.15, z);
      b.castShadow = !this.isSoftwareGl;
      b.receiveShadow = true;
      this.scene.add(b);

      // Rooftop mechanical parapet
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 1.4, d * 0.45), roofMat);
      roof.position.set(x, h + 0.85, z);
      this.scene.add(roof);
    }
  }

  private buildPedestrians() {
    const bodyColors = [0x0ea5e9, 0xe11d48, 0xf59e0b, 0x10b981, 0xcbd5e1];
    const coords: [number, number][] = [
      [-11.2, 13.8], [-12.6, 14.5],
      [11.4, -13.6], [12.4, -14.4],
      [-13.5, -11.4], [13.8, 11.6],
    ];

    for (let i = 0; i < coords.length; i++) {
      const [x, z] = coords[i];
      const g = new THREE.Group();
      const torso = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.72, 0.24),
        new THREE.MeshStandardMaterial({ color: bodyColors[i % bodyColors.length], roughness: 0.85 }),
      );
      torso.position.y = 1.04;
      const legs = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.68, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 }),
      );
      legs.position.y = 0.34;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xd1a384, roughness: 0.8 }),
      );
      head.position.y = 1.56;
      g.add(legs, torso, head);
      g.position.set(x, 0.22, z);
      this.scene.add(g);
    }
  }

  private applySignalVisuals(nsPhase: SignalPhase, ewPhase: SignalPhase) {
    for (const rig of this.signalRigs) {
      const p = rig.axis === 'NS' ? nsPhase : ewPhase;
      rig.red.emissiveIntensity = p === 'RED' ? 2.6 : 0.08;
      rig.amber.emissiveIntensity = p === 'AMBER' ? 2.6 : 0.08;
      rig.green.emissiveIntensity = p === 'GREEN' ? 2.6 : 0.08;
    }
  }

  private syncVehicles() {
    const activeIds = new Set<number>();
    for (const v of this.engine.vehicles) {
      activeIds.add(v.id);
      let mesh = this.vehicleMeshes.get(v.id);
      if (!mesh) {
        mesh = buildVehicleMesh(v.kind, v.variant);
        this.vehicleMeshes.set(v.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(v.x, 0, v.z);
      mesh.rotation.y = v.heading;
      setVehicleBraking(mesh, v.braking);

      if (v.kind === 'Emergency') {
        const red = mesh.getObjectByName('beacon_red') as THREE.Mesh | undefined;
        const blue = mesh.getObjectByName('beacon_blue') as THREE.Mesh | undefined;
        const flip = Math.floor(this.flashTimer * 6) % 2 === 0;
        if (red && red.material instanceof THREE.MeshStandardMaterial) {
          red.material.emissiveIntensity = flip ? 3.2 : 0.3;
        }
        if (blue && blue.material instanceof THREE.MeshStandardMaterial) {
          blue.material.emissiveIntensity = flip ? 0.3 : 3.2;
        }
      }
    }

    for (const [id, mesh] of this.vehicleMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.vehicleMeshes.delete(id);
      }
    }
  }

  private emitMetrics() {
    if (this.onMetrics) {
      this.onMetrics(this.engine.getMetrics());
    }
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(this.clock.getDelta(), 0.08);
      this.flashTimer += dt;

      this.engine.step(dt * this.speedMultiplier);
      this.syncVehicles();

      const m = this.engine.getMetrics();
      this.applySignalVisuals(m.nsPhase, m.ewPhase);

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
        if (this.camera.position.distanceTo(_targetPos) < 0.25) {
          this.transitionActive = false;
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      this.metricsTimer += dt;
      if (this.metricsTimer >= 0.25) {
        this.metricsTimer = 0;
        this.emitMetrics();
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

  public setCameraPreset(preset: CameraPreset) {
    this.activePreset = preset;
    this.transitionActive = true;
  }

  public setPaused(paused: boolean) {
    this.engine.paused = paused;
    this.emitMetrics();
  }

  public setSpeed(multiplier: number) {
    this.speedMultiplier = multiplier;
  }

  public setDensity(multiplier: number) {
    this.engine.densityMultiplier = multiplier;
  }

  public setControlMode(mode: SignalControlMode) {
    this.engine.controlMode = mode;
    this.emitMetrics();
  }

  public setLightingMood(mood: LightingMood) {
    if (mood === 'dusk') {
      this.scene.background = new THREE.Color(0x0f1c30);
      (this.scene.fog as THREE.FogExp2).color.set(0x0f1c30);
      (this.scene.fog as THREE.FogExp2).density = 0.0082;
      this.groundMat.color.set(0x162426);
      this.sidewalkMat.color.set(0x334155);
      this.keyLight.color.set(0xffdfb0);
      this.keyLight.intensity = 1.25;
      this.hemiLight.color.set(0x6495c4);
      this.hemiLight.groundColor.set(0x1e293b);
      this.hemiLight.intensity = 0.82;
      this.fillLight.color.set(0x38bdf8);
      this.fillLight.intensity = 0.45;
    } else {
      this.scene.background = new THREE.Color(0xcde2f2);
      (this.scene.fog as THREE.FogExp2).color.set(0xcde2f2);
      (this.scene.fog as THREE.FogExp2).density = 0.0068;
      this.groundMat.color.set(0x5c7c66);
      this.sidewalkMat.color.set(0xcbd5e1);
      this.keyLight.color.set(0xfff5e0);
      this.keyLight.intensity = 1.85;
      this.hemiLight.color.set(0xdbeafe);
      this.hemiLight.groundColor.set(0x64748b);
      this.hemiLight.intensity = 1.05;
      this.fillLight.color.set(0x93c5fd);
      this.fillLight.intensity = 0.55;
    }
  }

  public triggerEmergency() {
    this.engine.forceEmergencyWave();
    this.emitMetrics();
  }

  public resetSimulation() {
    this.engine.reset();
    this.syncVehicles();
    this.emitMetrics();
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.controls.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
