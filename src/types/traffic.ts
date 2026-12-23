export type NavPageId =
  | 'overview'
  | 'monitoring'
  | 'simulation'
  | 'comparison'
  | 'detection'
  | 'violations'
  | 'challan'
  | 'emergency'
  | 'routes'
  | 'analytics'
  | 'reports'
  | 'administration'
  | 'settings';

export type SignalPhase = 'GREEN' | 'AMBER' | 'RED';

export type CongestionLevel = 'Smooth' | 'Moderate' | 'Heavy' | 'Congested';

export type VehicleClass = 'Car' | 'Motorcycle' | 'Auto-Rickshaw' | 'Bus' | 'Truck' | 'Emergency';

export interface VehicleBreakdown {
  cars: number;
  motorcycles: number;
  autoRickshaws: number;
  buses: number;
  trucks: number;
}

export interface DetectionBox {
  id: string;
  label: VehicleClass;
  confidence: number; // simulated demo confidence 0-1
  x: number; // % from left
  y: number; // % from top
  width: number; // % width
  height: number; // % height
  speedKmh: number;
}

export interface CameraFeed {
  id: string;
  name: string;
  code: string;
  city: string;
  intersection: string;
  corridor: string;
  status: 'Active' | 'Maintenance' | 'Standby';
  densityPercent: number;
  congestion: CongestionLevel;
  avgWaitSec: number;
  vehicleCountHour: number;
  signalPhase: SignalPhase;
  signalRemainingSec: number;
  signalMode: 'Adaptive Demo' | 'Fixed Timing';
  resolution: string;
  fps: number;
  imageKey: 'benz_circle' | 'beach_road' | 'mg_road' | 'alipiri' | 'city_aerial' | 'daylight_amaravati';
  breakdown: VehicleBreakdown;
  demoBoxes: DetectionBox[];
  lastUpdated: string;
  dataSource: 'SIMULATED_DEMO' | 'AWAITING_FEED' | 'LIVE';
}

export interface TrafficAlert {
  id: string;
  severity: 'High' | 'Medium' | 'Info';
  title: string;
  location: string;
  city: string;
  timestamp: string;
  status: 'Open' | 'Monitoring' | 'Resolved';
  description: string;
}

export interface HourlyFlowPoint {
  hour: string;
  cars: number;
  motorcycles: number;
  buses: number;
  trucks: number;
  autoRickshaws: number;
  total: number;
  avgDelaySec: number;
  adaptiveDelaySec: number;
}

export type ViolationCategory =
  | 'Red Signal Jump'
  | 'Stop Line Breach'
  | 'Missing Helmet'
  | 'Possible Triple-Riding'
  | 'Wrong-Way Movement'
  | 'Wrong Lane'
  | 'Overspeed Alert';

export type ViolationReviewStatus =
  | 'Pending Review'
  | 'Needs Evidence'
  | 'Verified Demo'
  | 'Dismissed';

export type HelmetCheckStatus =
  | 'Detected'
  | 'Possible Missing (Review)'
  | 'Model Not Installed'
  | 'Not Applicable';

export interface ViolationRecord {
  id: string;
  referenceCode: string;
  demoVehicleId: string; // strictly fictional e.g. DEMO-AP-39-0148
  vehicleClass: VehicleClass;
  type: ViolationCategory;
  cameraId: string;
  cameraCode?: string;
  location: string;
  city: string;
  date: string; // YYYY-MM-DD (demo date)
  timestamp: string; // HH:MM:SS IST
  severity: 'High' | 'Medium' | 'Low';
  reviewStatus: ViolationReviewStatus;
  suggestedFineInr: number;
  notes: string;
  // Evidence & AI-assisted review metadata
  evidenceRef: string;
  evidenceFrameIndex?: number;
  evidenceImageUrl?: string | null;
  evidenceType: 'SNAPSHOT_DEMO' | 'LOCAL_CV_FRAME';
  signalStateAtEvent?: SignalPhase;
  confidenceScore?: number; // 0..1 (uncertain detections never auto-penalize)
  riderCount?: number;
  helmetStatus?: HelmetCheckStatus;
  requiresHumanReview: true;
  dataSource: 'DEMO_DATA' | 'LOCAL_CV_REVIEW';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewerRemarks?: string;
  challanId?: string;
}

export interface DemoVehicleRecord {
  demoRegId: string; // strictly fictional non-government identifier
  vehicleClass: VehicleClass;
  bodyCategory: string;
  color: string;
  fuelCategory: 'Petrol (Sample)' | 'Diesel (Sample)' | 'Electric (Sample)' | 'CNG (Sample)';
  zoneLabel: string;
  complianceStatus: 'Active (DEMO)' | 'Flagged for Review (DEMO)';
  privacyNotice: 'No personal owner name, phone, email, or address stored.';
  dataSource: 'DEMO_DATA';
}

export interface DemoChallanRecord {
  challanId: string;
  violationId: string;
  referenceCode: string;
  demoRegId: string;
  vehicleClass: VehicleClass;
  violationCategory: ViolationCategory;
  date: string;
  time: string;
  cameraId: string;
  location: string;
  city: string;
  demoFineInr: number;
  evidenceRef: string;
  reviewStatus: 'Verified Demo';
  status: 'DEMO_DRAFT' | 'DEMO_ISSUED' | 'DEMO_CANCELLED';
  issuedByOfficer: string;
  issuedAt: string;
  remarks: string;
  dataSource: 'DEMO_DATA';
}

export type EmergencyCategory = 'Ambulance' | 'Police' | 'Fire and Rescue';

export type EmergencyEventStatus =
  | 'Standby'
  | 'Active Simulation'
  | 'Paused'
  | 'Completed'
  | 'Ended';

export interface EmergencyCorridor {
  id: string;
  unitCode: string;
  unitType: EmergencyCategory | 'Fire Tender' | 'Police Escort';
  category?: EmergencyCategory;
  incidentTitle?: string;
  origin: string;
  destination: string;
  currentLocation?: string;
  city: string;
  intersectionsCount: number;
  baselineEtaMin: number;
  greenCorridorEtaMin: number;
  status: EmergencyEventStatus;
  signalStatus?: string;
  queueCountAhead?: number;
  corridorNodes: string[];
  routeKey?: string;
  activatedAt?: string;
  pausedAt?: string;
  endedAt?: string;
  dataSource?: 'DEMO_DATA';
}

export interface SmartRoute {
  id: string;
  name: string;
  city: string;
  distanceKm: number;
  normalTimeMin: number;
  currentTimeMin: number;
  congestion: CongestionLevel;
  densityPercent: number;
  recommendedAlternate: string;
  savingsMin: number;
  incidentsCount: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface OverviewPayload {
  dataSource: 'SIMULATED_DEMO' | 'LIVE_BACKEND';
  mode?: 'LIVE' | 'DEMO';
  dataAvailable?: boolean;
  generatedAt: string;
  summary: {
    totalVehiclesPerHour: number;
    activeCameras: number;
    totalCameras: number;
    avgWaitTimeSec: number;
    avgDensityPercent: number;
    activeAlertsCount: number;
    congestionStatus: CongestionLevel;
    adaptiveDelayReductionPct: number;
  };
  breakdown: VehicleBreakdown;
  hourlyFlow: HourlyFlowPoint[];
  alerts: TrafficAlert[];
  featuredCameraId: string | null;
  cameras: CameraFeed[];
}

export interface AppSettings {
  showDemoOverlayOnOverview: boolean;
  simulationSpeedMultiplier: number;
  reducedMotionOverride: boolean;
  autoCycleSignals: boolean;
  defaultCityFilter: string;
  refreshIntervalSec: number;
  showDataSourceNotice: boolean;
  renderQuality?: 'standard' | 'eco';
  soundEnabled?: boolean;
  soundVolume?: number;
  sirensEnabled?: boolean;
  musicEnabled?: boolean;
  musicVolume?: number;
  musicTheme?: MusicThemeId;
}

export type MusicThemeId = 'horizon' | 'night_pulse' | 'calm_focus';

export interface AdminOperator {
  id: string;
  name: string;
  role: 'Control Lead' | 'Signal Engineer' | 'Monitoring Analyst' | 'Viewer';
  assignedCity: string;
  shift: 'Morning' | 'Afternoon' | 'Night';
  accessLevel: string;
}
