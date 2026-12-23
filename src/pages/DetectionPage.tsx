import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Info,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Terminal,
  UploadCloud,
} from 'lucide-react';
import { CameraViewport } from '../components/ui/CameraViewport';
import {
  analyzeSampleMp4,
  analyzeUploadedMp4,
  fetchCvStatus,
  fetchSampleVideos,
  validateLocalMp4File,
} from '../services/cvApi';
import type {
  CvAnalysisResult,
  CvSampleVideo,
  CvServiceStatus,
  CvToSimPayload,
} from '../types/cv';
import type { CameraFeed, DetectionBox, VehicleClass } from '../types/traffic';

interface DetectionPageProps {
  cameras: CameraFeed[];
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
  onSendToSimulation?: (payload: CvToSimPayload) => void;
}

const DEMO_CLASSES: (VehicleClass | 'All')[] = [
  'All',
  'Car',
  'Motorcycle',
  'Auto-Rickshaw',
  'Bus',
  'Truck',
];

const WIN_CUDA_CMD = `cd cv_service
py -3.11 -m venv .venv
.venv\\Scripts\\Activate.ps1
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
pip install -r requirements.txt`;

const CPU_FALLBACK_CMD = `cd cv_service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt`;

const MODEL_DL_CMD = `mkdir -p cv_service/models
curl -L -o cv_service/models/yolo11n.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt`;

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DetectionPage({
  cameras,
  onNotify,
  onSendToSimulation,
}: DetectionPageProps) {
  const [viewMode, setViewMode] = useState<'local_cv' | 'demo_sim'>('demo_sim');

  // --- Local CV state ---
  const [status, setStatus] = useState<CvServiceStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [samples, setSamples] = useState<CvSampleVideo[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSample, setSelectedSample] = useState<CvSampleVideo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<{
    width: number;
    height: number;
    durationSec: number;
  } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  // CV analysis parameters
  const [confThreshold, setConfThreshold] = useState(0.3);
  const [lineY, setLineY] = useState(0.62);
  const [sampleFps, setSampleFps] = useState(3);
  const [maxFrames, setMaxFrames] = useState(120);

  // Real analysis result & frame playback state
  const [result, setResult] = useState<CvAnalysisResult | null>(null);
  const [frameCursor, setFrameCursor] = useState(0);
  const [playingFrames, setPlayingFrames] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- Simulated camera demo state (preserved completely) ---
  const [cameraId, setCameraId] = useState(cameras[0]?.id ?? '');
  const [showBoxes, setShowBoxes] = useState(true);
  const [selectedClass, setSelectedClass] = useState<VehicleClass | 'All'>('All');
  const [minConfidence, setMinConfidence] = useState(0.8);
  const [selectedBox, setSelectedBox] = useState<DetectionBox | null>(null);

  const camera = cameras.find((c) => c.id === cameraId) ?? cameras[0];

  const matchingBoxes = useMemo(
    () =>
      camera.demoBoxes.filter(
        (b) =>
          (selectedClass === 'All' || b.label === selectedClass) &&
          b.confidence >= minConfidence,
      ),
    [camera.demoBoxes, selectedClass, minConfidence],
  );

  const loadEnvironment = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const [st, smp] = await Promise.all([fetchCvStatus(), fetchSampleVideos()]);
      setStatus(st);
      setSamples(smp.videos);
    } catch {
      setStatus(null);
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadEnvironment();
  }, [loadEnvironment]);

  // Revoke object URL when changed or unmounted
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Optional auto-playback across annotated real output frames
  useEffect(() => {
    if (!playingFrames || !result || result.previewFrames.length <= 1) return;
    const t = window.setInterval(() => {
      setFrameCursor((prev) => (prev + 1) % result.previewFrames.length);
    }, 350);
    return () => clearInterval(t);
  }, [playingFrames, result]);

  const copyCommand = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.(`Copied ${label} command to clipboard.`, 'success');
    } catch {
      onNotify?.(`Could not copy automatically — select the text manually.`, 'info');
    }
  };

  const handleFilePick = (file: File | null) => {
    setValidationError(null);
    setAnalysisError(null);
    setResult(null);
    setPlayingFrames(false);
    setVideoMeta(null);

    if (!file) return;
    const err = validateLocalMp4File(file);
    if (err) {
      setValidationError(err);
      return;
    }

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedSample(null);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    onNotify?.(`Loaded local MP4 "${file.name}" for preview and validation.`, 'info');
  };

  const handleSelectSample = (sample: CvSampleVideo) => {
    setValidationError(null);
    setAnalysisError(null);
    setResult(null);
    setPlayingFrames(false);
    setVideoMeta(null);

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setSelectedSample(sample);
    setPreviewUrl(sample.url);
  };

  const handleRunAnalysis = async () => {
    setAnalysisError(null);
    if (!selectedFile && !selectedSample) {
      setValidationError('Please upload an MP4 video or choose a sample file first.');
      return;
    }
    if (!status?.serviceOnline) {
      if (status?.demoMode || !status?.serviceConfigured) {
        setViewMode('demo_sim');
        onNotify?.(
          'Switched to Simulated Camera Feed Demo mode. Optional Python CV backend is not required.',
          'info',
        );
        return;
      }
      setAnalysisError(
        'The configured CV_SERVICE_URL is unreachable. Your MP4 preview remains available locally, or switch to the Simulated Camera Feed Demo tab.',
      );
      return;
    }
    if (!status?.ready) {
      setAnalysisError(
        'Model Not Installed. The optional local CV backend is connected, but OpenCV/YOLO dependencies or official weights are missing.',
      );
      return;
    }

    setAnalyzing(true);
    setResult(null);
    setPlayingFrames(false);
    try {
      const params = { conf: confThreshold, lineY, sampleFps, maxFrames };
      const data = selectedFile
        ? await analyzeUploadedMp4(selectedFile, params)
        : await analyzeSampleMp4(selectedSample!.filename, params);
      setResult(data);
      setFrameCursor(0);
      onNotify?.(
        `Analysis complete: ${data.summary.totalCrossedLine} vehicles crossed the counting line (${data.device.toUpperCase()}).`,
        'success',
      );
    } catch (err) {
      setAnalysisError(
        err instanceof Error
          ? err.message
          : 'Could not run local CV analysis. Confirm cv_service/server.py is running.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExportJson = () => {
    if (!result) return;
    const withoutImages = { ...result, previewFrames: [] };
    downloadBlob(
      `traffiq-cv-${result.filename.replace(/\.mp4$/i, '')}.json`,
      JSON.stringify(withoutImages, null, 2),
      'application/json',
    );
    onNotify?.('Exported real CV detection summary (JSON).', 'success');
  };

  const handleExportCsv = () => {
    if (!result) return;
    const rows = [
      'FrameIndex,TimestampSec,TrackID,Category,Confidence,CrossedLine,Direction,DensityPercent',
      ...result.frames.flatMap((fr) =>
        fr.detections.map((d) =>
          [
            fr.frameIndex,
            fr.timestampSec,
            d.trackId ?? '',
            d.category,
            d.confidence,
            d.crossedLine ? 'yes' : 'no',
            d.crossDirection ?? '',
            fr.densityPercent,
          ].join(','),
        ),
      ),
    ];
    downloadBlob(
      `traffiq-cv-${result.filename.replace(/\.mp4$/i, '')}.csv`,
      rows.join('\n'),
      'text/csv;charset=utf-8',
    );
    onNotify?.('Exported real CV detection log (CSV).', 'success');
  };

  const activePreview = result?.previewFrames[frameCursor] ?? null;
  const activeVideoName = selectedFile?.name ?? selectedSample?.filename ?? null;

  return (
    <div className="space-y-5">
      {/* Top Mode Switcher — Defaults to working Simulated Demo Mode; keeps optional Local CV ready */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-[#EEF3F8] p-1">
          <button
            type="button"
            onClick={() => setViewMode('demo_sim')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'demo_sim'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Simulated Camera Feed Demo</span>
            <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-teal-700 border border-teal-200">
              DEMO
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('local_cv')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === 'local_cv'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Optional Local CV Backend (OpenCV + YOLO)</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadEnvironment()}
          disabled={checkingStatus}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-teal-600 ${checkingStatus ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>
            {status?.serviceOnline ? 'Recheck Local CV Status' : 'Check Optional CV Backend'}
          </span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* MODE 1: LOCAL VIDEO ANALYSIS (REAL PYTHON + OPENCV + YOLO)          */}
      {/* =================================================================== */}
      {viewMode === 'local_cv' && (
        <div className="space-y-5">
          {/* Source authenticity notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-2.5 text-xs text-slate-700">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <p>
                <strong className="font-semibold text-slate-900">
                  Uploaded footage mode (100% local):
                </strong>{' '}
                All video decoding, YOLO vehicle detection, ByteTrack ID tracking, and line
                counting run on your local machine via Python + OpenCV. No paid APIs, cloud uploads,
                or fabricated detections are ever used.
              </p>
            </div>
            <span className="shrink-0 rounded border border-teal-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
              SOURCE: UPLOADED MP4
            </span>
          </div>

          {/* Local Service & Model Readiness Card */}
          <div className="panel-surface rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Optional Computer Vision Backend Status
                  </h2>
                  {checkingStatus ? (
                    <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      CHECKING...
                    </span>
                  ) : status?.ready ? (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      READY ({status.cudaAvailable ? 'CUDA GPU' : 'CPU'})
                    </span>
                  ) : status?.serviceOnline ? (
                    <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      MODEL NOT INSTALLED
                    </span>
                  ) : status?.serviceConfigured ? (
                    <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                      OPTIONAL CV SERVICE UNREACHABLE
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-800">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      SIMULATED DEMO MODE ACTIVE
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {status?.serviceOnline ? (
                    <>
                      Connected to optional local endpoint:{' '}
                      <span className="font-mono text-slate-700">
                        {status?.serviceUrl ?? 'http://127.0.0.1:8001'}
                      </span>{' '}
                      · Supported classes: Car, Motorcycle, Bus, Truck
                    </>
                  ) : (
                    <>
                      No <span className="font-mono text-slate-700">CV_SERVICE_URL</span> required —
                      upload &amp; preview MP4 videos with the counting line locally, or connect the
                      optional Python FastAPI backend later for YOLO inference.
                    </>
                  )}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-1.5">
                  <div className="text-[10px] text-slate-500">OpenCV</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {status?.opencvInstalled ? status.opencvVersion : 'Optional'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-1.5">
                  <div className="text-[10px] text-slate-500">Ultralytics YOLO</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {status?.ultralyticsInstalled ? status.ultralyticsVersion : 'Optional'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-1.5">
                  <div className="text-[10px] text-slate-500">Compute Device</div>
                  <div className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800">
                    <Cpu className="h-3 w-3 text-teal-600" aria-hidden="true" />
                    {status?.cudaAvailable ? status.gpuName ?? 'NVIDIA CUDA' : 'Demo / CPU'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-1.5">
                  <div className="text-[10px] text-slate-500">Model Weights</div>
                  <div className="font-mono font-semibold text-slate-800">
                    {status?.modelWeightsFound ? status.modelFilename : 'Optional'}
                  </div>
                </div>
              </div>
            </div>

            {/* Collapsible installation instructions when optional service is not running */}
            {!checkingStatus && !status?.ready && (
              <details
                open={Boolean(status?.serviceOnline || status?.serviceConfigured)}
                className="mt-4 rounded-xl border border-slate-200 bg-[#F7F9FC] p-4 text-xs text-slate-800"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-slate-900">
                  <span className="inline-flex items-center gap-2">
                    <Terminal className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                    {status?.serviceOnline
                      ? 'Optional Local CV backend connected — install missing OpenCV / YOLO model weights'
                      : 'Optional: How to connect the Python FastAPI + YOLO backend later'}
                  </span>
                  <span className="text-[11px] font-medium text-teal-700">
                    Expand / Collapse
                  </span>
                </summary>
                <p className="mt-2 text-slate-600">
                  TRAFFIQ AI works completely in simulated demo mode without this service. You can
                  also upload and preview MP4 videos and adjust the virtual counting line right here.
                  To enable real local YOLO detection on your own machine later:
                </p>

                <div className="mt-3 space-y-3">

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        1. Windows + NVIDIA GPU (CUDA)
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyCommand('Windows CUDA setup', WIN_CUDA_CMD)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                      {WIN_CUDA_CMD}
                    </pre>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        2. CPU-Only Fallback (Any OS)
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyCommand('CPU setup', CPU_FALLBACK_CMD)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                      {CPU_FALLBACK_CMD}
                    </pre>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        3. Official Weights + Start Server
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyCommand('model download', MODEL_DL_CMD)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded bg-slate-900 p-2 font-mono text-[10px] leading-relaxed text-slate-100">
                      {`${MODEL_DL_CMD}\npython cv_service/server.py`}
                    </pre>
                  </div>
                </div>

                {/* Official model downloads */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Official Ultralytics Downloads:
                  </span>
                  {(status?.officialModels ?? []).map((m) => (
                    <a
                      key={m.filename}
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:border-blue-300 hover:bg-blue-50"
                    >
                      <span>{m.filename}</span>
                      <span className="font-mono text-[10px] text-slate-500">({m.size})</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ))}
                </div>
                </div>
              </details>
            )}
          </div>

          {/* Upload + Parameters + Local Preview */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* Left: Upload, Sample Test Mode & Controls */}
            <div className="space-y-4 xl:col-span-5">
              <div className="panel-surface rounded-xl p-5">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  1. Upload Traffic Footage (MP4)
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Validated locally for MP4 container header and max 100 MB size limit.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,.mp4"
                  className="hidden"
                  onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleFilePick(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className="mt-3 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-[#F7F9FC] px-4 py-6 text-center transition-colors hover:border-teal-500 hover:bg-teal-50/40 cursor-pointer"
                >
                  <UploadCloud className="h-7 w-7 text-teal-600" aria-hidden="true" />
                  <span className="mt-2 text-xs font-semibold text-slate-900">
                    Click to select MP4 or drag & drop here
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500">
                    MP4 only · Maximum 100 MB · Processed locally
                  </span>
                </button>

                {validationError && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{validationError}</span>
                  </div>
                )}

                {activeVideoName && (
                  <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900">
                        {activeVideoName}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-teal-700">
                        VALID MP4
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums">
                      {selectedFile
                        ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                        : `${selectedSample?.sizeMb ?? 0} MB (sample)`}
                      {videoMeta
                        ? ` · ${videoMeta.width}×${videoMeta.height} · ${videoMeta.durationSec.toFixed(1)}s`
                        : ''}
                    </div>
                  </div>
                )}

                {/* Sample Videos Test Mode */}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Sample Traffic Videos (Test Mode)
                  </div>
                  {samples.length > 0 ? (
                    <div className="mt-2 space-y-1.5">
                      {samples.map((s) => (
                        <button
                          key={s.filename}
                          type="button"
                          onClick={() => handleSelectSample(s)}
                          className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs cursor-pointer ${
                            selectedSample?.filename === s.filename
                              ? 'border-teal-500 bg-teal-50 text-teal-900'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="truncate font-medium">{s.filename}</span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {s.sizeMb} MB
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                      No local sample `.mp4` files found in{' '}
                      <span className="font-mono text-slate-700">public/videos/</span>. Place any
                      real traffic MP4 clip there to enable one-click test mode, or upload a file
                      above.
                    </p>
                  )}
                </div>
              </div>

              {/* Analysis Parameters */}
              <div className="panel-surface rounded-xl p-5">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  2. Detection & Counting Line Settings
                </h3>
                <div className="mt-3 space-y-3 text-xs">
                  <label className="block">
                    <div className="mb-1 flex justify-between text-slate-600">
                      <span>Virtual Counting Line (vertical position)</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {Math.round(lineY * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={0.85}
                      step={0.01}
                      value={lineY}
                      onChange={(e) => setLineY(Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                  </label>

                  <label className="block">
                    <div className="mb-1 flex justify-between text-slate-600">
                      <span>Minimum Confidence Score</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {Math.round(confThreshold * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={0.9}
                      step={0.05}
                      value={confThreshold}
                      onChange={(e) => setConfThreshold(Number(e.target.value))}
                      className="w-full accent-teal-600"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <div className="mb-1 flex justify-between text-slate-600">
                        <span>Sample FPS</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {sampleFps}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        step={1}
                        value={sampleFps}
                        onChange={(e) => setSampleFps(Number(e.target.value))}
                        className="w-full accent-blue-600"
                      />
                    </label>
                    <label className="block">
                      <div className="mb-1 flex justify-between text-slate-600">
                        <span>Max Frames</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {maxFrames}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={300}
                        step={30}
                        value={maxFrames}
                        onChange={(e) => setMaxFrames(Number(e.target.value))}
                        className="w-full accent-blue-600"
                      />
                    </label>
                  </div>

                  {status?.ready ? (
                    <button
                      type="button"
                      onClick={() => void handleRunAnalysis()}
                      disabled={analyzing || !activeVideoName}
                      className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 cursor-pointer"
                    >
                      {analyzing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Running Local YOLO Inference...</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4" aria-hidden="true" />
                          <span>Analyze Video Locally</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setViewMode('demo_sim')}
                      className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-700 cursor-pointer"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {status?.serviceOnline
                          ? 'Use Simulated Detection Demo (Weights Pending)'
                          : 'Open Simulated Camera Feed Demo'}
                      </span>
                    </button>
                  )}

                  {analysisError && (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{analysisError}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Local Video Preview OR Real Annotated YOLO Frame Player */}
            <div className="panel-surface flex flex-col rounded-xl p-5 xl:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    {activePreview
                      ? 'Annotated Detection Output (Real Local YOLO)'
                      : 'Local Video Preview & Counting Line Setup'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {activePreview
                      ? `Frame #${activePreview.frameIndex} · t=${activePreview.timestampSec}s · ${result!.model} on ${result!.device.toUpperCase()}`
                      : 'Preview runs locally in your browser; amber line shows where crossing vehicles will be counted.'}
                  </p>
                </div>
                {activePreview && (
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                    TRACKING: {result?.trackingEnabled ? 'BYTETRACK ON' : 'DETECT ONLY'}
                  </span>
                )}
              </div>

              {activePreview ? (
                <div className="space-y-3">
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                    <img
                      src={activePreview.imageDataUrl}
                      alt={`Annotated frame ${activePreview.frameIndex}`}
                      className="h-auto w-full object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPlayingFrames((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        {playingFrames ? (
                          <Pause className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Play className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{playingFrames ? 'Pause' : 'Play'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFrameCursor((p) =>
                            Math.max(0, p - 1),
                          )
                        }
                        aria-label="Previous frame"
                        className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFrameCursor((p) =>
                            Math.min(result!.previewFrames.length - 1, p + 1),
                          )
                        }
                        aria-label="Next frame"
                        className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, result!.previewFrames.length - 1)}
                      value={frameCursor}
                      onChange={(e) => setFrameCursor(Number(e.target.value))}
                      className="flex-1 accent-teal-600"
                    />
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                      {frameCursor + 1}/{result!.previewFrames.length}
                    </span>
                  </div>
                </div>
              ) : previewUrl ? (
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                  <video
                    src={previewUrl}
                    controls
                    className="max-h-[380px] w-full object-contain"
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      setVideoMeta({
                        width: v.videoWidth,
                        height: v.videoHeight,
                        durationSec: v.duration,
                      });
                    }}
                  />
                  {/* Interactive Virtual Counting Line Overlay */}
                  <div
                    className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-amber-400"
                    style={{ top: `${lineY * 100}%` }}
                  >
                    <span className="ml-2 -mt-5 inline-block rounded bg-slate-900/85 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      Virtual Counting Line ({Math.round(lineY * 100)}%)
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F7F9FC] p-6 text-center">
                  <Film className="h-10 w-10 text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">
                    No traffic footage selected
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    Upload an MP4 file on the left to preview frames locally, position the virtual
                    counting line, and analyze vehicles with OpenCV + YOLO.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Real Detection Results Summary & Simulation Integration */}
          {result && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="panel-surface rounded-xl p-4">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Crossed Counting Line
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {result.summary.totalCrossedLine}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    Down: {result.summary.crossedDown} · Up: {result.summary.crossedUp}
                  </div>
                </div>

                <div className="panel-surface rounded-xl p-4">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Unique Tracked IDs
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {result.summary.uniqueTrackedVehicles}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    Peak/frame: {result.summary.peakVehiclesInFrame}
                  </div>
                </div>

                <div className="panel-surface rounded-xl p-4">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Approx. Traffic Density
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-teal-700 tabular-nums">
                    {result.summary.avgTrafficDensityPercent}%
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    Peak: {result.summary.maxTrafficDensityPercent}%
                  </div>
                </div>

                <div className="panel-surface rounded-xl p-4">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Measured Arrival Rate
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold text-blue-700 tabular-nums">
                    {result.summary.estimatedArrivalRatePerMin}{' '}
                    <span className="text-xs font-medium text-slate-500">veh/min</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    Over {result.videoMetadata.analyzedDurationSec}s ({result.processingTimeSec}s compute)
                  </div>
                </div>
              </div>

              <div className="panel-surface rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Vehicle Class Breakdown & Simulation Handoff
                    </h3>
                    <p className="text-xs text-slate-500">
                      Send the measured arrival rate and density directly into the 3D Traffic
                      Simulation engine without changing the optimization algorithm.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      JSON
                    </button>
                    {onSendToSimulation && (
                      <button
                        type="button"
                        onClick={() => onSendToSimulation(result.simulationPayload)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        <span>Send Counts to 3D Simulation</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(['Car', 'Motorcycle', 'Bus', 'Truck'] as const).map((cls) => (
                    <div
                      key={cls}
                      className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs tabular-nums"
                    >
                      <div className="font-semibold text-slate-700">{cls}</div>
                      <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                        {result.summary.crossedByClass[cls]}
                        <span className="ml-1 text-[10px] font-normal text-slate-500">crossed</span>
                      </div>
                      <div className="font-mono text-[10px] text-slate-500">
                        {result.summary.detectionsByClass[cls]} frame detections
                      </div>
                    </div>
                  ))}
                </div>

                {/* Current frame detection inspector table */}
                {activePreview && (
                  <div className="mt-4 max-h-56 overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left font-mono text-[11px] tabular-nums">
                      <thead className="sticky top-0 bg-[#EEF3F8] text-slate-600">
                        <tr>
                          <th className="px-3 py-1.5 font-semibold">Track ID</th>
                          <th className="px-3 py-1.5 font-semibold">Category</th>
                          <th className="px-3 py-1.5 font-semibold">Confidence</th>
                          <th className="px-3 py-1.5 font-semibold">BBox (norm)</th>
                          <th className="px-3 py-1.5 font-semibold">Line Crossed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-800">
                        {activePreview.detections.map((d, idx) => (
                          <tr key={`${d.trackId ?? 'na'}-${idx}`}>
                            <td className="px-3 py-1.5 font-semibold text-teal-800">
                              {d.trackId !== null ? `#${d.trackId}` : '—'}
                            </td>
                            <td className="px-3 py-1.5">{d.category}</td>
                            <td className="px-3 py-1.5">{Math.round(d.confidence * 100)}%</td>
                            <td className="px-3 py-1.5 text-slate-500">
                              [{d.bboxNorm.x1.toFixed(2)}, {d.bboxNorm.y1.toFixed(2)},{' '}
                              {d.bboxNorm.x2.toFixed(2)}, {d.bboxNorm.y2.toFixed(2)}]
                            </td>
                            <td className="px-3 py-1.5">
                              {d.crossedLine ? (
                                <span className="font-semibold text-emerald-700">
                                  YES ({d.crossDirection})
                                </span>
                              ) : (
                                <span className="text-slate-400">No</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {activePreview.detections.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                              No vehicles detected in this frame at{' '}
                              {Math.round(result.parameters.confidenceThreshold * 100)}% threshold.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 2: PRESERVED SIMULATED CAMERA FEED DEMO                        */}
      {/* =================================================================== */}
      {viewMode === 'demo_sim' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-slate-700">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong className="font-semibold text-slate-900">
                  Simulated camera feed demo:
                </strong>{' '}
                Bounding boxes, labels, and confidence values below are synthetic demonstration
                annotations — not outputs from the uploaded video or live YOLO inference.
              </p>
            </div>
            <span className="shrink-0 rounded border border-blue-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-800">
              SOURCE: SIMULATED DEMO
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Select reference camera"
                value={camera.id}
                onChange={(e) => {
                  setCameraId(e.target.value);
                  setSelectedBox(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
              >
                {cameras.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-1">
                {DEMO_CLASSES.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelectedClass(cls)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      selectedClass === cls
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cls}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                <span>Min confidence</span>
                <input
                  type="range"
                  min={0.7}
                  max={0.95}
                  step={0.01}
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  className="w-24 accent-teal-600"
                />
                <span className="w-10 font-mono font-semibold tabular-nums text-slate-900">
                  {Math.round(minConfidence * 100)}%
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowBoxes((v) => !v)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {showBoxes ? (
                  <Eye className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                )}
                <span>{showBoxes ? 'Overlay On' : 'Overlay Off'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="xl:col-span-8">
              <CameraViewport
                camera={camera}
                showDemoBoxes={showBoxes}
                filteredClass={selectedClass}
                minConfidence={minConfidence}
                onSelectBox={(b) => setSelectedBox(b)}
              />
            </div>

            <div className="panel-surface rounded-xl p-5 xl:col-span-4">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Annotation inspector ({matchingBoxes.length})
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Click any bounding box on the scene or a row below to inspect simulated attributes.
              </p>

              {selectedBox ? (
                <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/50 p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-slate-900">
                      {selectedBox.label}
                    </span>
                    <span className="font-mono font-semibold text-teal-700">
                      {Math.round(selectedBox.confidence * 100)}% demo
                    </span>
                  </div>
                  <dl className="mt-3 space-y-2 text-slate-700">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Object ID</dt>
                      <dd className="font-mono font-semibold">{selectedBox.id.toUpperCase()}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Estimated speed (sim)</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {selectedBox.speedKmh} km/h
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Bounding region</dt>
                      <dd className="font-mono tabular-nums">
                        {selectedBox.x}%, {selectedBox.y}%
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="mt-4 rounded-lg border border-slate-200 bg-[#EEF3F8] p-4 text-xs text-slate-500">
                  No box selected yet.
                </div>
              )}

              <div className="mt-4 max-h-64 overflow-y-auto">
                {matchingBoxes.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No demo annotations match the current filter.
                  </p>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 font-semibold">Class</th>
                        <th className="py-2 text-right font-semibold">Conf.</th>
                        <th className="py-2 text-right font-semibold">Speed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {matchingBoxes.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => setSelectedBox(b)}
                          className={`cursor-pointer transition-colors hover:bg-[#F7F9FC] ${
                            selectedBox?.id === b.id ? 'bg-teal-50 text-teal-900' : 'text-slate-700'
                          }`}
                        >
                          <td className="py-2 font-semibold">{b.label}</td>
                          <td className="py-2 text-right font-mono tabular-nums">
                            {Math.round(b.confidence * 100)}%
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums">
                            {b.speedKmh} km/h
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
