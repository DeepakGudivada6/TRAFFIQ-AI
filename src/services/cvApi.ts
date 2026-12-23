import type {
  CvAnalysisResult,
  CvAnalyzeParams,
  CvJobStatus,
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
      demoMode: false,
      serviceConfigured: false,
      statusLabel: 'Live Backend Not Connected',
      pythonVersion: null,
      os: null,
      opencvInstalled: false,
      opencvVersion: null,
      ultralyticsInstalled: false,
      ultralyticsVersion: null,
      torchInstalled: false,
      torchVersion: null,
      trackerAvailable: false,
      ffmpegAvailable: false,
      plateModelAvailable: false,
      plateModelFilename: 'license_plate_detector.pt',
      ocrAvailable: false,
      ocrEngine: 'none',
      device: 'cpu',
      cudaAvailable: false,
      gpuName: null,
      gpuMemoryGb: null,
      modelWeightsFound: false,
      modelFilename: 'yolo11n.pt',
      modelsDir: 'cv_service/models',
      missingComponents: ['CV backend is unreachable (Live Backend Not Connected)'],
      supportedClasses: ['Car', 'Motorcycle', 'Bus', 'Truck'],
      officialModels: [],
    };
  }
}

export async function fetchSampleVideos(): Promise<{ directory: string; videos: CvSampleVideo[] }> {
  try {
    const res = await fetch('/api/cv/sample-videos');
    if (!res.ok) {
      return { directory: 'public/videos', videos: [] };
    }
    return (await res.json()) as { directory: string; videos: CvSampleVideo[] };
  } catch {
    return { directory: 'public/videos', videos: [] };
  }
}

export function validateLocalMp4File(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith('.mp4') && file.type !== 'video/mp4') {
    return 'Only .mp4 video files are supported. Please select a valid MP4 traffic recording.';
  }
  if (file.size < 1024) {
    return 'The selected file is too small, empty, or corrupted.';
  }
  if (file.size > MAX_MP4_BYTES) {
    return `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 100 MB maximum upload limit.`;
  }
  return null;
}

export function uploadAndCreateAnalysisJob(
  file: File,
  params: CvAnalyzeParams,
  onUploadProgress?: (pct: number) => void,
): Promise<CvJobStatus> {
  const query = new URLSearchParams({
    conf: String(params.conf),
    lineY: String(params.lineY),
    sampleFps: String(params.sampleFps),
    maxFrames: String(params.maxFrames),
    enablePlates: params.enablePlates === false ? 'false' : 'true',
  });

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/cv/jobs?${query.toString()}`, true);
    xhr.setRequestHeader('Content-Type', 'video/mp4');
    xhr.setRequestHeader(
      'X-Video-Filename',
      file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 100),
    );

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onUploadProgress) {
        onUploadProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data: (CvJobStatus & { error?: string; detail?: string }) | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.jobId) {
        onUploadProgress?.(100);
        resolve(data);
        return;
      }
      const msg =
        data?.error ||
        data?.detail ||
        (xhr.status === 503
          ? 'Live Backend Not Connected'
          : `Upload failed (HTTP ${xhr.status})`);
      reject(new Error(msg));
    };

    xhr.onerror = () => {
      reject(new Error('Live Backend Not Connected. Unable to upload video.'));
    };

    xhr.onabort = () => {
      reject(new Error('Video upload was cancelled.'));
    };

    xhr.send(file);
  });
}

export async function createSampleAnalysisJob(
  filename: string,
  params: CvAnalyzeParams,
): Promise<CvJobStatus> {
  const res = await fetch('/api/cv/jobs/sample', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename,
      conf: params.conf,
      lineY: params.lineY,
      sampleFps: params.sampleFps,
      maxFrames: params.maxFrames,
      enablePlates: params.enablePlates !== false,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as CvJobStatus & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(
      data.error ||
        data.detail ||
        (res.status === 503 ? 'Live Backend Not Connected' : `Failed to start job (HTTP ${res.status})`),
    );
  }
  return data;
}

export async function fetchCvJobStatus(jobId: string): Promise<CvJobStatus> {
  const res = await fetch(`/api/cv/jobs/${encodeURIComponent(jobId)}`);
  const data = (await res.json().catch(() => ({}))) as CvJobStatus & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function fetchCvJobResult(jobId: string): Promise<CvAnalysisResult> {
  const res = await fetch(`/api/cv/jobs/${encodeURIComponent(jobId)}/result`);
  const data = (await res.json().catch(() => ({}))) as CvAnalysisResult & {
    error?: string;
    detail?: string;
    status?: string;
    stage?: string;
  };
  if (res.status === 202) {
    throw new Error(data.stage || `Analysis job is still ${data.status || 'processing'}.`);
  }
  if (!res.ok) {
    throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function cancelCvJob(jobId: string): Promise<CvJobStatus> {
  const res = await fetch(`/api/cv/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
  const data = (await res.json().catch(() => ({}))) as CvJobStatus & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  }
  return data;
}

export async function deleteCvJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/cv/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
    throw new Error(data.error || data.detail || `HTTP ${res.status}`);
  }
}

export function getCvJobExportUrl(jobId: string, format: 'csv' | 'json'): string {
  return `/api/cv/jobs/${encodeURIComponent(jobId)}/export?format=${format}`;
}

// Legacy synchronous helpers preserved for compatibility
export async function analyzeUploadedMp4(
  file: File,
  params: CvAnalyzeParams,
): Promise<CvAnalysisResult> {
  const query = new URLSearchParams({
    conf: String(params.conf),
    lineY: String(params.lineY),
    sampleFps: String(params.sampleFps),
    maxFrames: String(params.maxFrames),
    enablePlates: params.enablePlates === false ? 'false' : 'true',
  });

  const res = await fetch(`/api/cv/analyze?${query.toString()}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'video/mp4',
      'X-Video-Filename': file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 100),
    },
    body: file,
  });

  const data = (await res.json().catch(() => ({}))) as CvAnalysisResult & { error?: string; detail?: string };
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
      enablePlates: params.enablePlates !== false,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as CvAnalysisResult & { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Sample analysis failed (HTTP ${res.status})`);
  }
  return data;
}
