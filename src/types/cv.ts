export type CvVehicleCategory = 'Car' | 'Motorcycle' | 'Bus' | 'Truck';

export interface OfficialModelInfo {
  filename: string;
  label: string;
  size: string;
  url: string;
  cli: string;
}

export interface CvServiceStatus {
  serviceOnline: boolean;
  ready: boolean;
  demoMode?: boolean;
  serviceConfigured?: boolean;
  statusLabel?: string;
  serviceUrl?: string;
  pythonVersion: string | null;
  os: string | null;
  opencvInstalled: boolean;
  opencvVersion: string | null;
  ultralyticsInstalled: boolean;
  ultralyticsVersion: string | null;
  torchInstalled: boolean;
  torchVersion: string | null;
  trackerAvailable: boolean;
  device: string;
  cudaAvailable: boolean;
  gpuName: string | null;
  gpuMemoryGb: number | null;
  modelWeightsFound: boolean;
  modelFilename: string;
  modelPath: string | null;
  modelsDir: string;
  missingComponents: string[];
  supportedClasses: CvVehicleCategory[];
  officialModels: OfficialModelInfo[];
}

export interface CvSampleVideo {
  filename: string;
  sizeBytes: number;
  sizeMb: number;
  url: string;
}

export interface CvDetectionItem {
  trackId: number | null;
  category: CvVehicleCategory;
  confidence: number;
  bboxNorm: { x1: number; y1: number; x2: number; y2: number };
  centroidNorm: { x: number; y: number };
  crossedLine: boolean;
  crossDirection: 'down' | 'up' | null;
}

export interface CvPreviewFrame {
  frameIndex: number;
  timestampSec: number;
  vehicleCount: number;
  densityPercent: number;
  cumulativeCrossed: number;
  imageDataUrl: string;
  detections: CvDetectionItem[];
}

export interface CvFrameRecord {
  frameIndex: number;
  timestampSec: number;
  vehicleCount: number;
  densityPercent: number;
  cumulativeCrossed: number;
  detections: CvDetectionItem[];
}

export interface CvToSimPayload {
  sourceLabel: string;
  vehicleArrivalRatePerMin: number;
  densityMultiplier: number;
  classCounts: Record<CvVehicleCategory, number>;
  sampleDurationSec: number;
  totalCounted: number;
  avgDensityPercent: number;
  arrivalEvents: Array<{
    timeSec: number;
    trackId: number;
    category: CvVehicleCategory;
    direction: 'down' | 'up';
  }>;
}

export interface CvAnalysisResult {
  dataSource: 'LOCAL_YOLO_OPENCV';
  filename: string;
  model: string;
  device: string;
  cudaUsed: boolean;
  gpuName: string | null;
  trackingEnabled: boolean;
  processingTimeSec: number;
  videoMetadata: {
    width: number;
    height: number;
    sourceFps: number;
    totalSourceFrames: number;
    durationSec: number;
    processedFrames: number;
    analyzedDurationSec: number;
    sampleFps: number;
  };
  parameters: {
    confidenceThreshold: number;
    countingLineY: number;
    maxFrames: number;
  };
  summary: {
    totalCrossedLine: number;
    crossedDown: number;
    crossedUp: number;
    crossedByClass: Record<CvVehicleCategory, number>;
    uniqueTrackedVehicles: number;
    totalFrameDetections: number;
    detectionsByClass: Record<CvVehicleCategory, number>;
    avgVehiclesPerFrame: number;
    peakVehiclesInFrame: number;
    avgTrafficDensityPercent: number;
    maxTrafficDensityPercent: number;
    estimatedArrivalRatePerMin: number;
  };
  simulationPayload: CvToSimPayload;
  previewFrames: CvPreviewFrame[];
  frames: CvFrameRecord[];
}

export interface CvAnalyzeParams {
  conf: number;
  lineY: number;
  sampleFps: number;
  maxFrames: number;
}
