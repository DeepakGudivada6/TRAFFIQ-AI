import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Cpu,
  Download,
  Film,
  Info,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  ScanText,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import {
  cancelCvJob,
  createSampleAnalysisJob,
  deleteCvJob,
  fetchCvJobResult,
  fetchCvJobStatus,
  fetchCvStatus,
  fetchSampleVideos,
  getCvJobExportUrl,
  uploadAndCreateAnalysisJob,
  validateLocalMp4File,
} from '../services/cvApi';
import type {
  CvAnalysisResult,
  CvJobStatus,
  CvPlateResult,
  CvPlateReviewStatus,
  CvSampleVideo,
  CvServiceStatus,
  CvToSimPayload,
} from '../types/cv';
import type { CameraFeed } from '../types/traffic';

interface DetectionPageProps {
  cameras: CameraFeed[];
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
  onSendToSimulation?: (payload: CvToSimPayload) => void;
}

type VideoViewMode = 'processed' | 'original' | 'side_by_side' | 'frames';
type PlateFilter = 'All' | CvPlateReviewStatus;

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str) && !/^[+-]?\d+(\.\d+)?%?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '—';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return mins > 0 ? `${mins}m ${String(rem).padStart(2, '0')}s` : `${sec.toFixed(1)}s`;
}

export function DetectionPage({ onNotify, onSendToSimulation }: DetectionPageProps) {
  // Backend runtime status
  const [status, setStatus] = useState<CvServiceStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [samples, setSamples] = useState<CvSampleVideo[]>([]);

  // Upload & preview state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedSample, setSelectedSample] = useState<CvSampleVideo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<{
    width: number;
    height: number;
    durationSec: number;
  } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Analysis parameters
  const [confThreshold, setConfThreshold] = useState(0.3);
  const [lineY, setLineY] = useState(0.62);
  const [sampleFps, setSampleFps] = useState(3);
  const [maxFrames, setMaxFrames] = useState(120);
  const [enablePlates, setEnablePlates] = useState(true);

  // Async job & result state
  const [activeJob, setActiveJob] = useState<CvJobStatus | null>(null);
  const [result, setResult] = useState<CvAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingJob, setDeletingJob] = useState(false);

  // Results display controls
  const [videoViewMode, setVideoViewMode] = useState<VideoViewMode>('processed');
  const [plateFilter, setPlateFilter] = useState<PlateFilter>('All');
  const [zoomPlate, setZoomPlate] = useState<CvPlateResult | null>(null);
  const [frameCursor, setFrameCursor] = useState(0);
  const [playingFrames, setPlayingFrames] = useState(false);
  const [processedVideoFailed, setProcessedVideoFailed] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  const clearPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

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
    return () => clearPolling();
  }, [loadEnvironment, clearPolling]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const activeJobId = activeJob?.jobId ?? null;
  const activeJobIsRunning = Boolean(
    activeJob &&
      (activeJob.status === 'queued' ||
        activeJob.status === 'validating' ||
        activeJob.status === 'processing' ||
        activeJob.status === 'encoding'),
  );

  // Poll job status while active
  useEffect(() => {
    if (!activeJobId || !activeJobIsRunning) {
      clearPolling();
      return;
    }

    let cancelled = false;
    clearPolling();
    pollTimerRef.current = window.setInterval(() => {
      void (async () => {
        try {
          const next = await fetchCvJobStatus(activeJobId);
          if (cancelled) return;
          setActiveJob(next);
          if (next.status === 'completed') {
            clearPolling();
            const fullResult = await fetchCvJobResult(activeJobId);
            if (cancelled) return;
            setResult(fullResult);
            setFrameCursor(0);
            setProcessedVideoFailed(false);
            setVideoViewMode(fullResult.processedVideo?.available ? 'processed' : 'frames');
            onNotify?.(
              `Analysis complete: ${fullResult.summary.uniqueTrackedVehicles} unique tracked vehicle IDs (${fullResult.summary.totalCrossedLine} crossed line).`,
              'success',
            );
          } else if (next.status === 'failed') {
            clearPolling();
            setAnalysisError(next.error || 'Analysis job failed.');
          } else if (next.status === 'cancelled') {
            clearPolling();
            onNotify?.('Video analysis cancelled.', 'info');
          }
        } catch (err) {
          if (cancelled) return;
          clearPolling();
          setAnalysisError(
            err instanceof Error
              ? err.message
              : 'Live Backend Not Connected while checking job progress.',
          );
        }
      })();
    }, 1100);

    return () => {
      cancelled = true;
      clearPolling();
    };
  }, [activeJobId, activeJobIsRunning, clearPolling, onNotify]);

  // Auto-playback for annotated preview frames fallback
  useEffect(() => {
    if (!playingFrames || !result || result.previewFrames.length <= 1) return;
    const t = window.setInterval(() => {
      setFrameCursor((prev) => (prev + 1) % result.previewFrames.length);
    }, 350);
    return () => clearInterval(t);
  }, [playingFrames, result]);

  const handleFilePick = (file: File | null) => {
    setValidationError(null);
    setAnalysisError(null);
    setUploadProgress(null);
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
    onNotify?.(`Loaded "${file.name}" for local preview.`, 'info');
  };

  const handleSelectSample = (sample: CvSampleVideo) => {
    setValidationError(null);
    setAnalysisError(null);
    setUploadProgress(null);
    setPlayingFrames(false);
    setVideoMeta(null);

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setSelectedSample(sample);
    setPreviewUrl(sample.url);
  };

  const handleRemoveVideo = () => {
    clearPolling();
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(null);
    setSelectedSample(null);
    setPreviewUrl(null);
    setVideoMeta(null);
    setValidationError(null);
    setAnalysisError(null);
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRunAnalysis = async () => {
    setAnalysisError(null);
    setValidationError(null);

    if (!selectedFile && !selectedSample) {
      setValidationError('Please upload an MP4 traffic video first.');
      return;
    }
    if (!status?.serviceOnline) {
      setAnalysisError('Live Backend Not Connected. Start the FastAPI CV backend to run real YOLO analysis.');
      return;
    }
    if (!status?.ready) {
      setAnalysisError(
        `Backend is connected, but detection model is not ready. Missing: ${(status.missingComponents ?? []).join(', ')}.`,
      );
      return;
    }

    clearPolling();
    setSubmitting(true);
    setResult(null);
    setActiveJob(null);
    setPlayingFrames(false);
    setProcessedVideoFailed(false);
    setUploadProgress(selectedFile ? 0 : null);

    try {
      const params = {
        conf: confThreshold,
        lineY,
        sampleFps,
        maxFrames,
        enablePlates,
      };
      const job = selectedFile
        ? await uploadAndCreateAnalysisJob(selectedFile, params, (pct) => setUploadProgress(pct))
        : await createSampleAnalysisJob(selectedSample!.filename, params);
      setActiveJob(job);
      setUploadProgress(null);
      onNotify?.(`Analysis job queued (${job.jobId.slice(0, 8)}).`, 'info');
    } catch (err) {
      setUploadProgress(null);
      setAnalysisError(err instanceof Error ? err.message : 'Live Backend Not Connected');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    try {
      const updated = await cancelCvJob(activeJob.jobId);
      setActiveJob(updated);
      onNotify?.('Cancellation requested.', 'info');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not cancel job.', 'info');
    }
  };

  const handleDeleteJobData = async () => {
    const jobId = result?.jobId ?? activeJob?.jobId;
    if (!jobId) {
      setResult(null);
      setActiveJob(null);
      return;
    }
    setDeletingJob(true);
    try {
      await deleteCvJob(jobId);
      clearPolling();
      setResult(null);
      setActiveJob(null);
      setProcessedVideoFailed(false);
      onNotify?.('Deleted uploaded video, processed clip, and plate crop data from backend.', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not delete job data.', 'info');
    } finally {
      setDeletingJob(false);
    }
  };

  const handleExportJson = () => {
    if (!result) return;
    if (result.jobId) {
      window.open(getCvJobExportUrl(result.jobId, 'json'), '_blank', 'noopener');
      onNotify?.('Downloading analysis JSON from backend.', 'success');
      return;
    }
    const withoutImages = { ...result, previewFrames: [] };
    downloadBlob(
      `traffiq-analysis-${result.filename.replace(/\.mp4$/i, '')}.json`,
      JSON.stringify(withoutImages, null, 2),
      'application/json',
    );
    onNotify?.('Exported analysis results (JSON).', 'success');
  };

  const handleExportCsv = () => {
    if (!result) return;
    if (result.jobId) {
      window.open(getCvJobExportUrl(result.jobId, 'csv'), '_blank', 'noopener');
      onNotify?.('Downloading analysis CSV from backend.', 'success');
      return;
    }
    const rows = [
      'RecordType,TrackID,VehicleCategory,PlateText,RawOcrText,OcrConfidence,ReviewStatus,TimestampSec,FrameIndex,Confidence,CrossedLine,CrossDirection',
      ...(result.plateResults ?? []).map((p) =>
        [
          'PLATE',
          p.trackId ?? '',
          p.vehicleCategory,
          p.plateText,
          p.rawOcrText,
          p.ocrConfidence,
          p.reviewStatus,
          p.timestampSec,
          p.frameIndex,
          p.detectorConfidence,
          '',
          '',
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
      ...result.frames.flatMap((fr) =>
        fr.detections.map((d) =>
          [
            'DETECTION',
            d.trackId ?? '',
            d.category,
            '',
            '',
            '',
            '',
            fr.timestampSec,
            fr.frameIndex,
            d.confidence,
            d.crossedLine ? 'yes' : 'no',
            d.crossDirection ?? '',
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ),
    ];
    downloadBlob(
      `traffiq-analysis-${result.filename.replace(/\.mp4$/i, '')}.csv`,
      rows.join('\n'),
      'text/csv;charset=utf-8',
    );
    onNotify?.('Exported analysis results (CSV).', 'success');
  };

  const isJobRunning =
    Boolean(activeJob) &&
    (activeJob?.status === 'queued' ||
      activeJob?.status === 'validating' ||
      activeJob?.status === 'processing' ||
      activeJob?.status === 'encoding');

  const activeVideoName = selectedFile?.name ?? selectedSample?.filename ?? null;
  const activePreview = result?.previewFrames[frameCursor] ?? null;
  const plateResults = useMemo(() => result?.plateResults ?? [], [result]);
  const filteredPlates = useMemo(
    () =>
      plateFilter === 'All'
        ? plateResults
        : plateResults.filter((p) => p.reviewStatus === plateFilter),
    [plateResults, plateFilter],
  );
  const uniqueByClass = result?.summary.uniqueByClass ?? result?.summary.crossedByClass;
  const processedVideoUrl = result?.processedVideo?.available ? result.processedVideo.url : null;
  const originalVideoUrl = result?.processedVideo?.originalUrl ?? previewUrl;

  return (
    <div className="space-y-5">
      {/* Header Status Bar */}
      <div className="panel-surface rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900">
                AI Vehicle Detection &amp; Number Plate Recognition
              </h2>
              {checkingStatus ? (
                <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  CHECKING BACKEND
                </span>
              ) : status?.ready ? (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  CONNECTED &amp; READY ({status.cudaAvailable ? 'CUDA GPU' : 'CPU'})
                </span>
              ) : status?.serviceOnline ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                  MODEL NOT INSTALLED
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Live Backend Not Connected
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Real Ultralytics YOLO inference, ByteTrack tracking, virtual-line counting, and
              number-plate OCR via the FastAPI CV service. No fabricated detections or owner lookups.
            </p>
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
            <span>Recheck Backend</span>
          </button>
        </div>

        {/* Capability strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 text-[11px] sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2">
            <div className="text-[10px] text-slate-500">Vehicle Model</div>
            <div className="truncate font-mono font-semibold text-slate-800">
              {status?.modelWeightsFound ? status.modelFilename : 'Unavailable'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2">
            <div className="text-[10px] text-slate-500">Tracker</div>
            <div className="font-mono font-semibold text-slate-800">
              {status?.trackerAvailable ? 'ByteTrack Ready' : status?.serviceOnline ? 'Detect Only' : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2">
            <div className="text-[10px] text-slate-500">Plate Detector</div>
            <div className="truncate font-mono font-semibold text-slate-800">
              {status?.plateModelAvailable ? status.plateModelFilename : status?.serviceOnline ? 'Not Installed' : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2">
            <div className="text-[10px] text-slate-500">OCR Engine</div>
            <div className="truncate font-mono font-semibold text-slate-800">
              {status?.ocrAvailable ? status.ocrEngine : status?.serviceOnline ? 'Not Installed' : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2">
            <div className="text-[10px] text-slate-500">Compute Device</div>
            <div className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800">
              <Cpu className="h-3 w-3 text-teal-600" aria-hidden="true" />
              {status?.cudaAvailable ? status.gpuName ?? 'CUDA' : status?.serviceOnline ? 'CPU' : 'Offline'}
            </div>
          </div>
        </div>

        {/* Honest offline disclosure */}
        {!checkingStatus && !status?.serviceOnline && (
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-300/80 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <div className="font-semibold">Live Backend Not Connected</div>
                <p className="mt-0.5 text-amber-900/90">
                  The Python FastAPI CV service could not be reached. You can still upload and
                  preview your MP4 video locally, but no detections or statistics will be generated
                  or simulated until the real backend is connected.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded border border-amber-300 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
              NO FAKE FALLBACK
            </span>
          </div>
        )}
      </div>

      {/* Upload + Settings + Video Preview */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left Column: Upload & Parameters */}
        <div className="space-y-4 xl:col-span-5">
          <div className="panel-surface rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900">
                1. Upload Traffic Footage (MP4)
              </h3>
              {activeVideoName && (
                <button
                  type="button"
                  onClick={handleRemoveVideo}
                  disabled={isJobRunning || submitting}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              MP4 only · Maximum 100 MB · Authorized traffic footage only. Original video is
              preserved for side-by-side review and automatically cleaned up after retention TTL.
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
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilePick(e.dataTransfer.files?.[0] ?? null);
              }}
              className={`mt-3 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-teal-500 bg-teal-50'
                  : 'border-slate-300 bg-[#F7F9FC] hover:border-teal-500 hover:bg-teal-50/40'
              }`}
            >
              <UploadCloud className="h-7 w-7 text-teal-600" aria-hidden="true" />
              <span className="mt-2 text-xs font-semibold text-slate-900">
                {activeVideoName ? 'Click or drag to replace MP4 video' : 'Click to select MP4 or drag & drop here'}
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500">
                H.264 / ISO BMFF MP4 · Max 100 MB
              </span>
            </button>

            {validationError && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{validationError}</span>
              </div>
            )}

            {activeVideoName && (
              <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/50 px-3 py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-slate-900">{activeVideoName}</span>
                  <span className="shrink-0 rounded border border-teal-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700">
                    {selectedSample ? 'SAMPLE' : 'UPLOADED'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums">
                  {selectedFile
                    ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                    : `${selectedSample?.sizeMb ?? 0} MB`}
                  {videoMeta
                    ? ` · ${videoMeta.width}×${videoMeta.height} · ${formatDuration(videoMeta.durationSec)}`
                    : ''}
                </div>
              </div>
            )}

            {uploadProgress !== null && (
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-slate-700">
                  <span>Uploading video to CV backend...</span>
                  <span className="font-mono tabular-nums">{uploadProgress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-teal-500 to-cyan-500 transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {samples.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <div className="text-[11px] font-semibold text-slate-700">
                  Sample MP4 Files (`public/videos/`)
                </div>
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
              </div>
            )}
          </div>

          {/* Pipeline Settings */}
          <div className="panel-surface rounded-xl p-5">
            <h3 className="font-display text-sm font-bold text-slate-900">
              2. Detection &amp; Plate OCR Settings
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
                  <span>Detection Confidence Threshold</span>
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
                    max={10}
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
                    max={360}
                    step={30}
                    value={maxFrames}
                    onChange={(e) => setMaxFrames(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </label>
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enablePlates}
                  onChange={(e) => setEnablePlates(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-teal-600"
                />
                <span>
                  <span className="block font-semibold text-slate-800">
                    Run Number Plate Detection &amp; OCR
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    Crops visible plates, runs OpenCV preprocessing + OCR, marks blurry/low-confidence
                    reads honestly as Unreadable or Needs Manual Review.
                  </span>
                </span>
              </label>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunAnalysis()}
                  disabled={submitting || isJobRunning || !activeVideoName || !status?.ready}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Uploading &amp; Starting Job...</span>
                    </>
                  ) : isJobRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Processing Video...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {!status?.serviceOnline
                          ? 'Live Backend Not Connected'
                          : !status?.ready
                            ? 'Model Not Installed'
                            : 'Start Real AI Analysis'}
                      </span>
                    </>
                  )}
                </button>
                {isJobRunning && (
                  <button
                    type="button"
                    onClick={() => void handleCancelJob()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>

              {/* Job Progress Card */}
              {activeJob && (
                <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{activeJob.stage}</span>
                    <span className="font-mono text-[11px] font-bold uppercase text-teal-700">
                      {activeJob.status}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all ${
                        activeJob.status === 'failed'
                          ? 'bg-rose-500'
                          : activeJob.status === 'cancelled'
                            ? 'bg-amber-500'
                            : 'bg-gradient-to-r from-teal-500 to-blue-500'
                      }`}
                      style={{ width: `${Math.max(4, activeJob.progressPct)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-2 font-mono text-[10px] text-slate-600 tabular-nums">
                    <span>{activeJob.message}</span>
                    <span>
                      {activeJob.progressPct.toFixed(0)}%
                      {activeJob.elapsedSec != null ? ` · ${activeJob.elapsedSec.toFixed(1)}s` : ''}
                    </span>
                  </div>
                </div>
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

        {/* Right Column: Original Preview OR Processed Video / Frame Player */}
        <div className="panel-surface flex flex-col rounded-xl p-5 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                {result ? 'Video Output Comparison' : 'Reference Video Preview'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {result
                  ? `${result.model} on ${result.device.toUpperCase()} · ${result.trackerName ?? 'ByteTrack'}${result.processedVideo?.available ? ` · ${result.processedVideo.codec.toUpperCase()} MP4` : ''}`
                  : 'Preview your uploaded MP4 locally and position the amber virtual counting line before analysis.'}
              </p>
            </div>

            {result && (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5 text-[11px] font-semibold">
                {processedVideoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoViewMode('processed')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      videoViewMode === 'processed' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Processed
                  </button>
                )}
                {originalVideoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoViewMode('original')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      videoViewMode === 'original' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Original
                  </button>
                )}
                {processedVideoUrl && originalVideoUrl && (
                  <button
                    type="button"
                    onClick={() => setVideoViewMode('side_by_side')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
                      videoViewMode === 'side_by_side' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Columns2 className="h-3 w-3" aria-hidden="true" />
                    Side-by-Side
                  </button>
                )}
                {result.previewFrames.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVideoViewMode('frames')}
                    className={`rounded-md px-2.5 py-1 cursor-pointer ${
                      videoViewMode === 'frames' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Frames ({result.previewFrames.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {result ? (
            videoViewMode === 'processed' && processedVideoUrl && !processedVideoFailed ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <video
                  key={processedVideoUrl}
                  src={processedVideoUrl}
                  controls
                  playsInline
                  onError={() => {
                    setProcessedVideoFailed(true);
                    setVideoViewMode('frames');
                  }}
                  className="max-h-[430px] w-full object-contain"
                />
              </div>
            ) : videoViewMode === 'original' && originalVideoUrl ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <video
                  key={originalVideoUrl}
                  src={originalVideoUrl}
                  controls
                  playsInline
                  className="max-h-[430px] w-full object-contain"
                />
              </div>
            ) : videoViewMode === 'side_by_side' && processedVideoUrl && originalVideoUrl ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-600">Original Video</div>
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                    <video src={originalVideoUrl} controls playsInline className="aspect-video w-full object-contain" />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-teal-700">Processed (Boxes + IDs)</div>
                  <div className="overflow-hidden rounded-xl border border-teal-300 bg-slate-950">
                    <video
                      src={processedVideoUrl}
                      controls
                      playsInline
                      onError={() => setProcessedVideoFailed(true)}
                      className="aspect-video w-full object-contain"
                    />
                  </div>
                </div>
              </div>
            ) : activePreview ? (
              <div className="space-y-3">
                {processedVideoFailed && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900">
                    Browser could not play the encoded MP4 stream directly — showing annotated JPEG frames below.
                  </div>
                )}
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
                      {playingFrames ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span>{playingFrames ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFrameCursor((p) => Math.max(0, p - 1))}
                      aria-label="Previous frame"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFrameCursor((p) => Math.min(result.previewFrames.length - 1, p + 1))
                      }
                      aria-label="Next frame"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, result.previewFrames.length - 1)}
                    value={frameCursor}
                    onChange={(e) => setFrameCursor(Number(e.target.value))}
                    className="flex-1 accent-teal-600"
                  />
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                    {frameCursor + 1}/{result.previewFrames.length} (t={activePreview.timestampSec}s)
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[280px] flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F7F9FC] p-6 text-xs text-slate-500">
                No annotated preview available for this job.
              </div>
            )
          ) : previewUrl ? (
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
              <video
                src={previewUrl}
                controls
                playsInline
                className="max-h-[420px] w-full object-contain"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setVideoMeta({
                    width: v.videoWidth,
                    height: v.videoHeight,
                    durationSec: v.duration,
                  });
                }}
                onError={() => {
                  setValidationError(
                    'Browser could not decode this MP4 video (file may be corrupted or use an unsupported codec).',
                  );
                }}
              />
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
            <div className="flex min-h-[340px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F7F9FC] p-6 text-center">
              <Film className="h-10 w-10 text-slate-300" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                No traffic video uploaded yet
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Upload an authorized MP4 traffic clip to preview it, position the virtual counting
                line, and run real YOLO vehicle detection, ByteTrack tracking, and number-plate OCR.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* RESULTS DASHBOARD (Only shown after real backend inference)          */}
      {/* =================================================================== */}
      {result && (
        <div className="space-y-5">
          {/* A. Video Analysis Summary + E. Export & Data Retention */}
          <div className="panel-surface rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  A. Video Analysis Summary
                </h3>
                <p className="text-[11px] text-slate-500">
                  Real inference output from backend job{' '}
                  <span className="font-mono text-slate-700">{result.jobId ?? 'sync'}</span> ·
                  Processed in {result.processingTimeSec}s on {result.device.toUpperCase()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export JSON
                </button>
                {onSendToSimulation && (
                  <button
                    type="button"
                    onClick={() => onSendToSimulation(result.simulationPayload)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <span>Send to 3D Simulation</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {result.jobId && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteJobData()}
                    disabled={deletingJob}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{deletingJob ? 'Deleting...' : 'Delete Stored Data'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3">
                <div className="text-[10px] font-semibold text-slate-500">Uploaded Filename</div>
                <div className="mt-1 truncate font-mono font-semibold text-slate-900">
                  {result.filename}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3">
                <div className="text-[10px] font-semibold text-slate-500">Video Duration</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {formatDuration(result.videoMetadata.durationSec)}
                </div>
                <div className="text-[10px] text-slate-500">
                  {result.videoMetadata.processedFrames} sampled frames ({result.videoMetadata.sampleFps} FPS)
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3">
                <div className="text-[10px] font-semibold text-slate-500">Resolution &amp; FPS</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  {result.videoMetadata.width}×{result.videoMetadata.height} @{' '}
                  {result.videoMetadata.sourceFps} FPS
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[10px] font-semibold text-emerald-800">Processing Status</div>
                <div className="mt-1 inline-flex items-center gap-1 font-mono font-bold text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Completed ({result.processingTimeSec}s)
                </div>
              </div>
            </div>
          </div>

          {/* B. Vehicle Statistics */}
          <div className="panel-surface rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  B. Vehicle Statistics
                </h3>
                <p className="text-[11px] text-slate-500">
                  Distinguishes ByteTrack unique vehicle estimates from verified virtual-line
                  crossings and raw per-frame detections.
                </p>
              </div>
              <span className="rounded border border-slate-200 bg-[#F7F9FC] px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                TRACKER: {result.trackerName ?? (result.trackingEnabled ? 'ByteTrack' : 'Detect Only')}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                <div className="text-[11px] font-semibold text-teal-800">
                  Total Unique Tracked
                </div>
                <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {result.summary.uniqueTrackedVehicles}
                </div>
                <div className="mt-0.5 text-[10px] text-teal-900/75">
                  Tracking estimate (distinct IDs)
                </div>
              </div>
              {(['Car', 'Motorcycle', 'Bus', 'Truck'] as const).map((cls) => (
                <div key={cls} className="rounded-xl border border-slate-200 bg-[#F7F9FC] p-4">
                  <div className="text-[11px] font-semibold text-slate-600">{cls}s</div>
                  <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                    {uniqueByClass?.[cls] ?? 0}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                    {result.summary.crossedByClass[cls]} line crossings ·{' '}
                    {result.summary.detectionsByClass[cls]} frame boxes
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-4 rounded-lg border border-slate-200 bg-[#F7F9FC] px-4 py-2.5 text-[11px] text-slate-600">
              <span>
                <strong className="text-slate-900 tabular-nums">
                  {result.summary.totalCrossedLine}
                </strong>{' '}
                verified line crossings (Down: {result.summary.crossedDown}, Up:{' '}
                {result.summary.crossedUp})
              </span>
              <span>·</span>
              <span>
                <strong className="text-slate-900 tabular-nums">
                  {result.summary.totalFrameDetections}
                </strong>{' '}
                total raw frame detections
              </span>
              <span>·</span>
              <span>
                Peak/frame:{' '}
                <strong className="text-slate-900 tabular-nums">
                  {result.summary.peakVehiclesInFrame}
                </strong>
              </span>
              <span>·</span>
              <span>
                Avg density:{' '}
                <strong className="text-teal-700 tabular-nums">
                  {result.summary.avgTrafficDensityPercent}%
                </strong>
              </span>
            </div>
          </div>

          {/* C. Number Plate Results */}
          <div className="panel-surface rounded-xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <ScanText className="h-4 w-4 text-teal-600" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    C. Number Plate Detection &amp; OCR Results ({plateResults.length})
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {result.platePipeline?.statusNote ?? 'Plate detection status unavailable.'} · No
                  government registry or owner lookup performed.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-[#EEF3F8] p-0.5 text-[11px] font-semibold">
                {(['All', 'Recognized (Verify)', 'Needs Manual Review', 'Unreadable'] as const).map(
                  (f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setPlateFilter(f)}
                      className={`rounded-md px-2.5 py-1 cursor-pointer whitespace-nowrap ${
                        plateFilter === f ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {f === 'Recognized (Verify)' ? 'Recognized' : f === 'Needs Manual Review' ? 'Manual Review' : f}
                    </button>
                  ),
                )}
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2 text-[11px] text-slate-600">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
              <span>
                <strong>Privacy &amp; Accuracy Safeguard:</strong> Unreadable or blurry plates are
                marked <code className="font-mono text-slate-800">Unreadable</code> without guessing.
                Low-confidence reads preserve exact OCR text for manual review. All plate crops are
                stored temporarily and can be deleted immediately above.
              </span>
            </div>

            {filteredPlates.length === 0 ? (
              <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-[#F7F9FC] px-4 py-8 text-center text-xs text-slate-500">
                <Info className="h-5 w-5 text-slate-400" aria-hidden="true" />
                <p className="mt-2 font-semibold text-slate-700">
                  {plateResults.length === 0
                    ? result.platePipeline?.ran
                      ? 'No visible number plates were detected in the sampled frames.'
                      : `Plate pipeline did not run: ${result.platePipeline?.statusNote ?? 'disabled or model missing'}.`
                    : `No plate records match "${plateFilter}".`}
                </p>
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="bg-[#EEF3F8] text-[11px] text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Track ID</th>
                      <th className="px-3 py-2 font-semibold">Vehicle</th>
                      <th className="px-3 py-2 font-semibold">Plate Text (Audit)</th>
                      <th className="px-3 py-2 font-semibold">OCR Conf.</th>
                      <th className="px-3 py-2 font-semibold">Timestamp</th>
                      <th className="px-3 py-2 font-semibold">Plate Crop</th>
                      <th className="px-3 py-2 font-semibold">Review Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPlates.map((p) => (
                      <tr key={p.plateId} className="hover:bg-[#F7F9FC]">
                        <td className="px-3 py-2.5 font-mono font-semibold text-teal-800">
                          {p.trackId !== null ? `#${p.trackId}` : 'Untracked'}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-800">
                          {p.vehicleCategory}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-sm font-bold text-slate-900">
                            {p.plateText}
                          </div>
                          {p.rawOcrText && p.rawOcrText !== p.plateText && (
                            <div className="font-mono text-[10px] text-slate-500">
                              Raw: {p.rawOcrText}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-500">{p.qualityNote}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700">
                          {Math.round(p.ocrConfidence * 100)}%
                          <div className="text-[10px] text-slate-400">
                            sharp {p.sharpness}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600">
                          {p.timestampSec.toFixed(2)}s
                          <div className="text-[10px] text-slate-400">frame #{p.frameIndex}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          {p.cropUrl ? (
                            <button
                              type="button"
                              onClick={() => setZoomPlate(p)}
                              className="overflow-hidden rounded border border-slate-200 bg-slate-900 p-0.5 hover:border-teal-500 cursor-pointer"
                              title="Click to inspect full plate crop"
                            >
                              <img
                                src={p.cropUrl}
                                alt={`Plate crop for ${p.plateId}`}
                                className="h-9 w-24 object-contain"
                              />
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${
                              p.reviewStatus === 'Recognized (Verify)'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : p.reviewStatus === 'Needs Manual Review'
                                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                                  : 'border-slate-300 bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.reviewStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Plate Crop Zoom Modal */}
      {zoomPlate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => setZoomPlate(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900">
                  Plate Crop Audit · {zoomPlate.plateId}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {zoomPlate.trackId !== null ? `Track #${zoomPlate.trackId}` : 'Untracked'} ·{' '}
                  {zoomPlate.vehicleCategory} · t={zoomPlate.timestampSec.toFixed(2)}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomPlate(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {zoomPlate.cropUrl && (
              <div className="mt-4 flex justify-center rounded-lg border border-slate-200 bg-slate-950 p-4">
                <img
                  src={zoomPlate.cropUrl}
                  alt={`Zoomed plate ${zoomPlate.plateId}`}
                  className="max-h-48 w-auto object-contain"
                />
              </div>
            )}
            <dl className="mt-4 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Recognized Text</dt>
                <dd className="font-mono font-bold text-slate-900">{zoomPlate.plateText}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Raw OCR Output</dt>
                <dd className="font-mono text-slate-700">{zoomPlate.rawOcrText || '(empty)'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">OCR Confidence</dt>
                <dd className="font-mono text-slate-700">
                  {(zoomPlate.ocrConfidence * 100).toFixed(1)}%
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Detector Confidence</dt>
                <dd className="font-mono text-slate-700">
                  {(zoomPlate.detectorConfidence * 100).toFixed(1)}%
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Engine / Variant</dt>
                <dd className="font-mono text-slate-700">
                  {zoomPlate.ocrEngine} ({zoomPlate.preprocessVariant})
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Crop Dimensions</dt>
                <dd className="font-mono text-slate-700">
                  {zoomPlate.cropSize.width}×{zoomPlate.cropSize.height}px
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Audit Note</dt>
                <dd className="text-right text-slate-600">{zoomPlate.qualityNote}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
