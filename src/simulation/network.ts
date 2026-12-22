export type IntersectionId = 'INT_A' | 'INT_B';
export type CardinalDir = 'N' | 'S' | 'E' | 'W';
export type TurnIntent = 'straight' | 'left' | 'right';
export type LaneIndex = 0 | 1; // 0 = inner (straight/right), 1 = outer (straight/left) for Indian LHT
export type SimVehicleType = 'Car' | 'Motorcycle' | 'Bus' | 'Truck' | 'Emergency';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Pose2D {
  x: number;
  z: number;
  heading: number; // Three.js rotation.y where 0 faces +Z
  tx: number;
  tz: number;
}

export interface RoadLinkDef {
  id: string;
  label: string;
  /** Origin point on centerline (x0, z0). */
  x0: number;
  z0: number;
  /** Destination point on centerline (x1, z1). */
  x1: number;
  z1: number;
  /** Unit travel tangent. */
  tx: number;
  tz: number;
  length: number;
  /** If true, vehicles enter the network at the start of this road. */
  isEntry: boolean;
  /** If true, vehicles leave the network at the end of this road. */
  isExit: boolean;
  /** Intersection encountered at the end of this road, if any. */
  toIntersection: IntersectionId | null;
  /** Approach side on `toIntersection` when arriving along this road. */
  toApproach: CardinalDir | null;
  /** Intersection from which this road departs, if any. */
  fromIntersection: IntersectionId | null;
  /** Exit side on `fromIntersection`. */
  fromSide: CardinalDir | null;
}

export interface IntersectionDef {
  id: IntersectionId;
  name: string;
  subtitle: string;
  cx: number;
  cz: number;
  incoming: Record<CardinalDir, string>;
  outgoing: Record<CardinalDir, string>;
}

export interface CrosswalkDef {
  id: string;
  intersectionId: IntersectionId;
  side: CardinalDir;
  /** Sidewalk waiting corner 0 (left side facing outward / start). */
  cornerA: Vec2;
  /** Sidewalk waiting corner 1 (opposite kerb / end). */
  cornerB: Vec2;
  /** Axis affected by this crosswalk (vehicle traffic crossing this zebra). */
  crossingAxis: 'NS' | 'EW';
  length: number;
}

export interface TurnConnector {
  key: string;
  intersectionId: IntersectionId;
  fromApproach: CardinalDir;
  toSide: CardinalDir;
  fromLane: LaneIndex;
  toLane: LaneIndex;
  turn: TurnIntent;
  fromRoadId: string;
  toRoadId: string;
  length: number;
  points: Vec2[];
  cumLen: number[];
  tangents: Vec2[];
}

export interface VehicleSpec {
  type: SimVehicleType;
  length: number;
  width: number;
  maxSpeed: number; // m/s
  accel: number; // m/s^2
  decel: number; // m/s^2
  comfortDecel: number; // m/s^2
  spawnWeight: number;
}

// ---------------------------------------------------------------------------
// Physical Geometry Constants (Meters) — Single Source of Truth for Engine & 3D
// ---------------------------------------------------------------------------

export const ROAD_HALF_WIDTH = 9.0; // Total carriageway width = 18m (4 lanes + median)
export const MEDIAN_HALF_WIDTH = 0.45;
export const LANE_OFFSETS: readonly [number, number] = [2.25, 5.75]; // inner, outer (Indian LHT)
export const BOX_HALF = 9.0;
export const CROSSWALK_INNER = 9.4;
export const CROSSWALK_OUTER = 12.1;
export const CROSSWALK_CENTER = (CROSSWALK_INNER + CROSSWALK_OUTER) * 0.5; // 10.75m
export const STOP_LINE_DIST = 12.8; // Distance from intersection center to stop line
export const EXIT_LINE_DIST = 12.8; // Distance from intersection center to end of turn connector
export const WAIT_AREA_OFFSET = 10.75; // Sidewalk waiting spot distance from center

export const INT_A_X = -38;
export const INT_B_X = 38;
export const OUTER_NS_EXTENT = 58;
export const OUTER_EW_EXTENT = 92;

export const VEHICLE_SPECS: Record<SimVehicleType, VehicleSpec> = {
  Car: {
    type: 'Car',
    length: 4.3,
    width: 1.82,
    maxSpeed: 12.5,
    accel: 3.6,
    decel: 7.5,
    comfortDecel: 4.2,
    spawnWeight: 0.42,
  },
  Motorcycle: {
    type: 'Motorcycle',
    length: 2.05,
    width: 0.8,
    maxSpeed: 11.8,
    accel: 4.4,
    decel: 8.5,
    comfortDecel: 5.0,
    spawnWeight: 0.30,
  },
  Bus: {
    type: 'Bus',
    length: 8.8,
    width: 2.5,
    maxSpeed: 9.2,
    accel: 2.1,
    decel: 5.8,
    comfortDecel: 3.2,
    spawnWeight: 0.14,
  },
  Truck: {
    type: 'Truck',
    length: 7.6,
    width: 2.42,
    maxSpeed: 8.2,
    accel: 1.9,
    decel: 5.4,
    comfortDecel: 3.0,
    spawnWeight: 0.14,
  },
  Emergency: {
    type: 'Emergency',
    length: 5.2,
    width: 2.15,
    maxSpeed: 14.5,
    accel: 4.5,
    decel: 8.5,
    comfortDecel: 5.0,
    spawnWeight: 0, // Spawned explicitly by emergency scenario controls
  },
};

export const VEHICLE_TYPES: readonly SimVehicleType[] = ['Car', 'Motorcycle', 'Bus', 'Truck'];

// ---------------------------------------------------------------------------
// Road Network Topology: Two Connected Four-Way Intersections
// ---------------------------------------------------------------------------

function makeRoad(
  id: string,
  label: string,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  opts: {
    isEntry?: boolean;
    isExit?: boolean;
    fromIntersection?: IntersectionId | null;
    fromSide?: CardinalDir | null;
    toIntersection?: IntersectionId | null;
    toApproach?: CardinalDir | null;
  },
): RoadLinkDef {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const length = Math.hypot(dx, dz);
  return {
    id,
    label,
    x0,
    z0,
    x1,
    z1,
    tx: dx / length,
    tz: dz / length,
    length,
    isEntry: Boolean(opts.isEntry),
    isExit: Boolean(opts.isExit),
    fromIntersection: opts.fromIntersection ?? null,
    fromSide: opts.fromSide ?? null,
    toIntersection: opts.toIntersection ?? null,
    toApproach: opts.toApproach ?? null,
  };
}

export const INTERSECTIONS: Record<IntersectionId, IntersectionDef> = {
  INT_A: {
    id: 'INT_A',
    name: 'Benz Circle (INT-A)',
    subtitle: 'West Four-Way Junction',
    cx: INT_A_X,
    cz: 0,
    incoming: { N: 'A_N_IN', S: 'A_S_IN', W: 'A_W_IN', E: 'LINK_BA' },
    outgoing: { N: 'A_N_OUT', S: 'A_S_OUT', W: 'A_W_OUT', E: 'LINK_AB' },
  },
  INT_B: {
    id: 'INT_B',
    name: 'MG Road Link (INT-B)',
    subtitle: 'East Four-Way Junction',
    cx: INT_B_X,
    cz: 0,
    incoming: { N: 'B_N_IN', S: 'B_S_IN', W: 'LINK_AB', E: 'B_E_IN' },
    outgoing: { N: 'B_N_OUT', S: 'B_S_OUT', W: 'LINK_BA', E: 'B_E_OUT' },
  },
};

export const INTERSECTION_LIST: readonly IntersectionDef[] = [
  INTERSECTIONS.INT_A,
  INTERSECTIONS.INT_B,
];

export const ROADS: Record<string, RoadLinkDef> = {
  // Intersection A outer approaches (incoming)
  A_N_IN: makeRoad('A_N_IN', 'NH-16 Northbound Approach (A)', INT_A_X, -OUTER_NS_EXTENT, INT_A_X, -STOP_LINE_DIST, {
    isEntry: true,
    toIntersection: 'INT_A',
    toApproach: 'N',
  }),
  A_S_IN: makeRoad('A_S_IN', 'South Corridor Approach (A)', INT_A_X, OUTER_NS_EXTENT, INT_A_X, STOP_LINE_DIST, {
    isEntry: true,
    toIntersection: 'INT_A',
    toApproach: 'S',
  }),
  A_W_IN: makeRoad('A_W_IN', 'West Arterial Approach (A)', -OUTER_EW_EXTENT, 0, INT_A_X - STOP_LINE_DIST, 0, {
    isEntry: true,
    toIntersection: 'INT_A',
    toApproach: 'W',
  }),

  // Intersection A outer exits (outgoing)
  A_N_OUT: makeRoad('A_N_OUT', 'NH-16 North Exit (A)', INT_A_X, -EXIT_LINE_DIST, INT_A_X, -OUTER_NS_EXTENT, {
    isExit: true,
    fromIntersection: 'INT_A',
    fromSide: 'N',
  }),
  A_S_OUT: makeRoad('A_S_OUT', 'South Corridor Exit (A)', INT_A_X, EXIT_LINE_DIST, INT_A_X, OUTER_NS_EXTENT, {
    isExit: true,
    fromIntersection: 'INT_A',
    fromSide: 'S',
  }),
  A_W_OUT: makeRoad('A_W_OUT', 'West Arterial Exit (A)', INT_A_X - EXIT_LINE_DIST, 0, -OUTER_EW_EXTENT, 0, {
    isExit: true,
    fromIntersection: 'INT_A',
    fromSide: 'W',
  }),

  // Connecting bidirectional corridor links between INT-A and INT-B
  LINK_AB: makeRoad('LINK_AB', 'Central Link Eastbound (A→B)', INT_A_X + EXIT_LINE_DIST, 0, INT_B_X - STOP_LINE_DIST, 0, {
    fromIntersection: 'INT_A',
    fromSide: 'E',
    toIntersection: 'INT_B',
    toApproach: 'W',
  }),
  LINK_BA: makeRoad('LINK_BA', 'Central Link Westbound (B→A)', INT_B_X - EXIT_LINE_DIST, 0, INT_A_X + STOP_LINE_DIST, 0, {
    fromIntersection: 'INT_B',
    fromSide: 'W',
    toIntersection: 'INT_A',
    toApproach: 'E',
  }),

  // Intersection B outer approaches (incoming)
  B_N_IN: makeRoad('B_N_IN', 'Civic Center Approach (B)', INT_B_X, -OUTER_NS_EXTENT, INT_B_X, -STOP_LINE_DIST, {
    isEntry: true,
    toIntersection: 'INT_B',
    toApproach: 'N',
  }),
  B_S_IN: makeRoad('B_S_IN', 'Station Road Approach (B)', INT_B_X, OUTER_NS_EXTENT, INT_B_X, STOP_LINE_DIST, {
    isEntry: true,
    toIntersection: 'INT_B',
    toApproach: 'S',
  }),
  B_E_IN: makeRoad('B_E_IN', 'East Bypass Approach (B)', OUTER_EW_EXTENT, 0, INT_B_X + STOP_LINE_DIST, 0, {
    isEntry: true,
    toIntersection: 'INT_B',
    toApproach: 'E',
  }),

  // Intersection B outer exits (outgoing)
  B_N_OUT: makeRoad('B_N_OUT', 'Civic Center Exit (B)', INT_B_X, -EXIT_LINE_DIST, INT_B_X, -OUTER_NS_EXTENT, {
    isExit: true,
    fromIntersection: 'INT_B',
    fromSide: 'N',
  }),
  B_S_OUT: makeRoad('B_S_OUT', 'Station Road Exit (B)', INT_B_X, EXIT_LINE_DIST, INT_B_X, OUTER_NS_EXTENT, {
    isExit: true,
    fromIntersection: 'INT_B',
    fromSide: 'S',
  }),
  B_E_OUT: makeRoad('B_E_OUT', 'East Bypass Exit (B)', INT_B_X + EXIT_LINE_DIST, 0, OUTER_EW_EXTENT, 0, {
    isExit: true,
    fromIntersection: 'INT_B',
    fromSide: 'E',
  }),
};

export const ENTRY_ROAD_IDS: readonly string[] = Object.values(ROADS)
  .filter((r) => r.isEntry)
  .map((r) => r.id);

export const EXIT_ROAD_IDS: readonly string[] = Object.values(ROADS)
  .filter((r) => r.isExit)
  .map((r) => r.id);

// ---------------------------------------------------------------------------
// Crosswalk & Pedestrian Waiting Area Geometry
// ---------------------------------------------------------------------------

function buildCrosswalks(intDef: IntersectionDef): CrosswalkDef[] {
  const { id, cx, cz } = intDef;
  const sideOffset = ROAD_HALF_WIDTH + 1.3; // Safe sidewalk waiting pocket outside carriageway
  return [
    {
      id: `${id}_CW_N`,
      intersectionId: id,
      side: 'N',
      cornerA: { x: cx - sideOffset, z: cz - CROSSWALK_CENTER },
      cornerB: { x: cx + sideOffset, z: cz - CROSSWALK_CENTER },
      crossingAxis: 'NS',
      length: sideOffset * 2,
    },
    {
      id: `${id}_CW_S`,
      intersectionId: id,
      side: 'S',
      cornerA: { x: cx + sideOffset, z: cz + CROSSWALK_CENTER },
      cornerB: { x: cx - sideOffset, z: cz + CROSSWALK_CENTER },
      crossingAxis: 'NS',
      length: sideOffset * 2,
    },
    {
      id: `${id}_CW_W`,
      intersectionId: id,
      side: 'W',
      cornerA: { x: cx - CROSSWALK_CENTER, z: cz + sideOffset },
      cornerB: { x: cx - CROSSWALK_CENTER, z: cz - sideOffset },
      crossingAxis: 'EW',
      length: sideOffset * 2,
    },
    {
      id: `${id}_CW_E`,
      intersectionId: id,
      side: 'E',
      cornerA: { x: cx + CROSSWALK_CENTER, z: cz - sideOffset },
      cornerB: { x: cx + CROSSWALK_CENTER, z: cz + sideOffset },
      crossingAxis: 'EW',
      length: sideOffset * 2,
    },
  ];
}

export const CROSSWALKS: readonly CrosswalkDef[] = [
  ...buildCrosswalks(INTERSECTIONS.INT_A),
  ...buildCrosswalks(INTERSECTIONS.INT_B),
];

export const CROSSWALKS_BY_INT: Record<IntersectionId, CrosswalkDef[]> = {
  INT_A: CROSSWALKS.filter((c) => c.intersectionId === 'INT_A'),
  INT_B: CROSSWALKS.filter((c) => c.intersectionId === 'INT_B'),
};

// ---------------------------------------------------------------------------
// Coordinate & Turn Connector Math (Indian Left-Hand Traffic)
// ---------------------------------------------------------------------------

/** Returns world pose at distance `s` along a directed road in lane `lane`. */
export function sampleRoadLanePose(roadId: string, lane: LaneIndex, s: number): Pose2D {
  const road = ROADS[roadId];
  const offset = LANE_OFFSETS[lane];
  // In Three.js Y-up right-handed coords (+X East, +Z South):
  // left unit vector of travel direction (tx, tz) is (tz, -tx).
  const lx = road.tz;
  const lz = -road.tx;
  const x = road.x0 + road.tx * s + lx * offset;
  const z = road.z0 + road.tz * s + lz * offset;
  const heading = Math.atan2(road.tx, road.tz);
  return { x, z, heading, tx: road.tx, tz: road.tz };
}

export function resolveExitSide(fromApproach: CardinalDir, turn: TurnIntent): CardinalDir {
  // Indian Left-Hand Traffic:
  // Approaching from N (going South +Z): straight->S, left->E, right->W
  const table: Record<CardinalDir, Record<TurnIntent, CardinalDir>> = {
    N: { straight: 'S', left: 'E', right: 'W' },
    S: { straight: 'N', left: 'W', right: 'E' },
    W: { straight: 'E', left: 'N', right: 'S' },
    E: { straight: 'W', left: 'S', right: 'N' },
  };
  return table[fromApproach][turn];
}

export function allowedTurnsForLane(lane: LaneIndex): readonly TurnIntent[] {
  // Lane 0 (inner kerb/median side): straight or right turn
  // Lane 1 (outer kerb side): straight or left turn
  return lane === 0 ? ['straight', 'right'] : ['straight', 'left'];
}

export function connectorKey(
  intersectionId: IntersectionId,
  fromApproach: CardinalDir,
  fromLane: LaneIndex,
  turn: TurnIntent,
): string {
  return `${intersectionId}:${fromApproach}:${fromLane}:${turn}`;
}

function buildConnector(
  intersectionId: IntersectionId,
  fromApproach: CardinalDir,
  fromLane: LaneIndex,
  turn: TurnIntent,
): TurnConnector {
  const intDef = INTERSECTIONS[intersectionId];
  const fromRoadId = intDef.incoming[fromApproach];
  const toSide = resolveExitSide(fromApproach, turn);
  const toRoadId = intDef.outgoing[toSide];
  const toLane: LaneIndex = fromLane;

  const fromRoad = ROADS[fromRoadId];
  const toRoad = ROADS[toRoadId];

  const p0Pose = sampleRoadLanePose(fromRoadId, fromLane, fromRoad.length);
  const p2Pose = sampleRoadLanePose(toRoadId, toLane, 0);
  const p0: Vec2 = { x: p0Pose.x, z: p0Pose.z };
  const p2: Vec2 = { x: p2Pose.x, z: p2Pose.z };

  // Compute intersection of entering line and exiting line for G1-continuous quadratic Bézier
  let p1: Vec2;
  if (turn === 'straight') {
    p1 = { x: (p0.x + p2.x) * 0.5, z: (p0.z + p2.z) * 0.5 };
  } else {
    // Solve p0 + t1 * v0 = p2 - t2 * v2
    const v0x = fromRoad.tx;
    const v0z = fromRoad.tz;
    const v2x = toRoad.tx;
    const v2z = toRoad.tz;
    const det = v0x * v2z - v0z * v2x;
    if (Math.abs(det) < 1e-4) {
      p1 = { x: (p0.x + p2.x) * 0.5, z: (p0.z + p2.z) * 0.5 };
    } else {
      const rx = p2.x - p0.x;
      const rz = p2.z - p0.z;
      const t1 = (rx * v2z - rz * v2x) / det;
      p1 = { x: p0.x + v0x * t1, z: p0.z + v0z * t1 };
    }
  }

  const samples = turn === 'straight' ? 8 : 24;
  const points: Vec2[] = [];
  const cumLen: number[] = [];
  const tangents: Vec2[] = [];

  let total = 0;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const mt = 1 - t;
    const x = mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x;
    const z = mt * mt * p0.z + 2 * mt * t * p1.z + t * t * p2.z;
    const dtx = 2 * mt * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
    const dtz = 2 * mt * (p1.z - p0.z) + 2 * t * (p2.z - p1.z);
    const mag = Math.hypot(dtx, dtz) || 1;
    points.push({ x, z });
    tangents.push({ x: dtx / mag, z: dtz / mag });
    if (i > 0) {
      total += Math.hypot(x - points[i - 1].x, z - points[i - 1].z);
    }
    cumLen.push(total);
  }

  return {
    key: connectorKey(intersectionId, fromApproach, fromLane, turn),
    intersectionId,
    fromApproach,
    toSide,
    fromLane,
    toLane,
    turn,
    fromRoadId,
    toRoadId,
    length: total,
    points,
    cumLen,
    tangents,
  };
}

export const TURN_CONNECTORS: Record<string, TurnConnector> = {};
for (const intDef of INTERSECTION_LIST) {
  for (const dir of ['N', 'S', 'E', 'W'] as CardinalDir[]) {
    for (const lane of [0, 1] as LaneIndex[]) {
      for (const turn of allowedTurnsForLane(lane)) {
        const c = buildConnector(intDef.id, dir, lane, turn);
        TURN_CONNECTORS[c.key] = c;
      }
    }
  }
}

/** Samples exact world pose at arc-length `s` along a precomputed turn connector. */
export function sampleConnectorPose(connector: TurnConnector, s: number): Pose2D {
  const clamped = Math.max(0, Math.min(connector.length, s));
  const { points, cumLen, tangents } = connector;
  let lo = 0;
  let hi = cumLen.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumLen[mid] <= clamped) lo = mid;
    else hi = mid;
  }
  const segLen = cumLen[hi] - cumLen[lo] || 1;
  const f = (clamped - cumLen[lo]) / segLen;
  const x = points[lo].x + (points[hi].x - points[lo].x) * f;
  const z = points[lo].z + (points[hi].z - points[lo].z) * f;
  const rawTx = tangents[lo].x + (tangents[hi].x - tangents[lo].x) * f;
  const rawTz = tangents[lo].z + (tangents[hi].z - tangents[lo].z) * f;
  const mag = Math.hypot(rawTx, rawTz) || 1;
  const tx = rawTx / mag;
  const tz = rawTz / mag;
  return { x, z, heading: Math.atan2(tx, tz), tx, tz };
}
