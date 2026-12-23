import type {
  CvAnalysisResult,
  CvAnalyzeParams,
  CvSampleVideo,
  CvServiceStatus,
} from '../types/cv';

export const MAX_MP4_BYTES = 100 * 1024 * 1024; // 100 MB

export async function fetchCvStatus(): Promise<CvServiceStatus> {
  try {
    const res = await fetch('/api/cv/status');
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as CvServiceStatus;
  } catch {
    return {
      serviceOnline: false,
      ready: false,
      demoMode: true,
      serviceConfigured: false,
      statusLabel: 'Simulated Demo Mode',
      pythonVersion: null,
      os: null,
      opencvInstalled: false,
      opencvVersion: null,
      ultralyticsInstalled: false,
      ultralyticsVersion: null,
      torchInstalled: false,
      torchVersion: null,
      trackerAvailable: false,
      device: 'cpu',
      cudaAvailable: false,
      gpuName: null,
      gpuMemoryGb: null,
      modelWeightsFound: false,
      modelFilename: 'yolo11n.pt',
      modelPath: null,
      modelsDir: 'cv_service/models',
      missingComponents: [],
      supportedClasses: ['Car', 'Motorcycle', 'Bus', 'Truck'],
      officialModels: [],
    };
  }
}

export async function fetchSampleVideos(): Promise<{ directory: string; videos: CvSampleVideo[] }> {
  const res = await fetch('/api/cv/sample-videos');
  if (!res.ok) {
    return { directory: 'public/videos', videos: [] };
  }
  return (await res.json()) as { directory: string; videos: CvSampleVideo[] };
}

export function validateLocalMp4File(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.mp4') && file.type !== 'video/mp4') {
    return 'Only .mp4 video files are accepted. Please select an MP4 traffic recording.';
  }
  if (file.size < 1024) {
    return 'The selected file is too small or empty.';
  }
  if (file.size > MAX_MP4_BYTES) {
    return `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 100 MB limit.`;
  }
  return null;
}

export async function analyzeUploadedMp4(
  file: File,
  params: CvAnalyzeParams,
): Promise<CvAnalysisResult> {
  const query = new URLSearchParams({
    conf: String(params.conf),
    lineY: String(params.lineY),
    sampleFps: String(params.sampleFps),
    maxFrames: String(params.maxFrames),
  });

  const res = await fetch(`/api/cv/analyze?${query.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'video/mp4',
      'X-Video-Filename': file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 100),
    },
    body: file,
  });

  const data = (await res.json()) as CvAnalysisResult & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Analysis failed (HTTP ${res.status})`);
  }
  return data;
}

export async function analyzeSampleMp4(
  filename: string,
  params: CvAnalyzeParams,
): Promise<CvAnalysisResult> {
  const res = await fetch('/api/cv/analyze-sample', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename,
      conf: params.conf,
      lineY: params.lineY,
      sampleFps: params.sampleFps,
      maxFrames: params.maxFrames,
    }),
  });

  const data = (await res.json()) as CvAnalysisResult & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Sample analysis failed (HTTP ${res.status})`);
  }
  return data;
}
