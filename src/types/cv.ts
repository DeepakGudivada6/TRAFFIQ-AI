export type CvVehicleCategory = 'Car' | 'Motorcycle' | 'Bus' | 'Truck';

export type CvJobState =
  | 'queued'
  | 'validating'
  | 'processing'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type CvPlateReviewStatus =
  | 'Recognized (Verify)'
  | 'Needs Manual Review'
  | 'Unreadable';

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
  ffmpegAvailable?: boolean;
  plateModelAvailable?: boolean;
  plateModelFilename?: string;
  ocrAvailable?: boolean;
  ocrEngine?: string;
  retentionSeconds?: number;
  authRequired?: boolean;
  device: string;
  cudaAvailable: boolean;
  gpuName: string | null;
  gpuMemoryGb: number | null;
  modelWeightsFound: boolean;
  modelFilename: string;
  modelPath?: string | null;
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

export interface CvPlateResult {
  plateId: string;
  trackId: number | null;
  vehicleCategory: string;
  plateText: string;
  rawOcrText: string;
  ocrConfidence: number;
  detectorConfidence: number;
  reviewStatus: CvPlateReviewStatus;
  needsManualReview: boolean;
  qualityNote: string;
  ocrEngine: string;
  preprocessVariant: string;
  timestampSec: number;
  frameIndex: number;
  sharpness: number;
  cropSize: { width: number; height: number };
  bboxNorm: { x1: number; y1: number; x2: number; y2: number };
  cropUrl: string | null;
  cropFilename: string;
  attemptsRecorded: number;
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
  plateDetectionsCount?: number;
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

export interface CvJobStatus {
  jobId: string;
  filename: string;
  fileSizeBytes: number;
  status: CvJobState;
  stage: string;
  progressPct: number;
  currentFrame: number;
  totalTargetFrames: number;
  message: string;
  error: string | null;
  parameters: {
    conf: number;
    lineY: number;
    sampleFps: number;
    maxFrames: number;
    enablePlates: boolean;
    model?: string;
  };
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
  elapsedSec: number | null;
  hasProcessedVideo: boolean;
  hasOriginalVideo: boolean;
  retentionExpiresAt: number;
  plateCount: number;
}

export interface CvAnalysisResult {
  dataSource: 'LOCAL_YOLO_OPENCV';
  jobId?: string | null;
  filename: string;
  model: string;
  device: string;
  cudaUsed: boolean;
  gpuName: string | null;
  trackingEnabled: boolean;
  trackerName?: string;
  processingTimeSec: number;
  processedVideo?: {
    available: boolean;
    codec: string;
    url: string | null;
    originalUrl: string | null;
  };
  platePipeline?: {
    enabled: boolean;
    ran: boolean;
    plateModelAvailable: boolean;
    plateModelFilename: string;
    ocrAvailable: boolean;
    ocrEngine: string;
    reviewConfidenceThreshold: number;
    totalPlateDetections: number;
    uniquePlateRecords: number;
    recognizedCount: number;
    needsManualReviewCount: number;
    unreadableCount: number;
    statusNote: string;
  };
  plateResults?: CvPlateResult[];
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
    sampleFps?: number;
    enablePlates?: boolean;
  };
  summary: {
    totalCrossedLine: number;
    crossedDown: number;
    crossedUp: number;
    crossedByClass: Record<CvVehicleCategory, number>;
    uniqueTrackedVehicles: number;
    uniqueByClass?: Record<CvVehicleCategory, number>;
    totalFrameDetections: number;
    detectionsByClass: Record<CvVehicleCategory, number>;
    avgVehiclesPerFrame: number;
    peakVehiclesInFrame: number;
    avgTrafficDensityPercent: number;
    maxTrafficDensityPercent: number;
    estimatedArrivalRatePerMin: number;
    countMethodNote?: string;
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
  enablePlates?: boolean;
}
