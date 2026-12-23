import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ArrowRight, Film, Pause, Play, Siren, Trash2, Upload } from 'lucide-react';
import { CameraViewport } from '../components/ui/CameraViewport';
import { LiveEmptyState } from '../components/ui/LiveEmptyState';
import { useTrafficSimulation } from '../context/TrafficSimulationContext';
import type { CameraFeed, NavPageId } from '../types/traffic';
import { congestionColorClass, signalColorClass } from '../utils/formatters';

interface MonitoringPageProps {
  cameras: CameraFeed[];
  selectedCameraId: string;
  onSelectCamera: (id: string) => void;
  onToggleCameraStatus: (cam: CameraFeed) => void;
  onNavigate?: (page: NavPageId) => void;
  onNotify: (msg: string, tone?: 'info' | 'success') => void;
}

export function MonitoringPage({
  cameras,
  selectedCameraId,
  onSelectCamera,
  onToggleCameraStatus,
  onNavigate,
  onNotify,
}: MonitoringPageProps) {
  const sim = useTrafficSimulation();
  const [cityFilter, setCityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | CameraFeed['status']>('All');
  const [showDemoBoxes, setShowDemoBoxes] = useState(false);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [uploadedVideoName, setUploadedVideoName] = useState<string | null>(null);
  const [viewSource, setViewSource] = useState<'cameras' | 'upload'>('cameras');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    };
  }, [uploadedVideoUrl]);

  const cities = useMemo(
    () => ['All', ...Array.from(new Set(cameras.map((c) => c.city)))],
    [cameras],
  );

  const filteredCameras = useMemo(
    () =>
      cameras.filter(
        (c) =>
          (cityFilter === 'All' || c.city === cityFilter) &&
          (statusFilter === 'All' || c.status === statusFilter),
      ),
    [cameras, cityFilter, statusFilter],
  );

  const selectedCamera =
    cameras.find((c) => c.id === selectedCameraId) ?? filteredCameras[0] ?? cameras[0];
  const hasDemoBoxes = useMemo(() => cameras.some((c) => c.demoBoxes.length > 0), [cameras]);

  const handleVideoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      onNotify('Please choose a valid video file (MP4, WebM, or MOV).');
      return;
    }
    if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    const url = URL.createObjectURL(file);
    setUploadedVideoUrl(url);
    setUploadedVideoName(file.name);
    setViewSource('upload');
    onNotify(`Loaded "${file.name}" locally for future vision processing.`, 'success');
  };

  const clearUploadedVideo = () => {
    if (uploadedVideoUrl) URL.revokeObjectURL(uploadedVideoUrl);
    setUploadedVideoUrl(null);
    setUploadedVideoName(null);
    setViewSource('cameras');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Live synchronized intersection states from shared TrafficNetworkEngine */}
      <section className="panel-surface rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Live corridor intersections (synced with 3D Simulation)
            </h2>
            <p className="text-[11px] text-slate-500">
              Real-time signal phases, vehicle queues, pedestrian requests, and emergency priority
              from the shared simulation engine (t={sim.metrics.simTimeSec.toFixed(1)}s ·{' '}
              {sim.signalMode === 'adaptive' ? 'Adaptive' : 'Fixed-Time'}).
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('simulation')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:border-teal-500/40 cursor-pointer whitespace-nowrap"
            >
              <span>Inspect in 3D</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(['INT_A', 'INT_B'] as const).map((id) => {
            const intSnap = sim.metrics.intersections[id];
            const selected = sim.selectedIntersection === id;
            const avgDens = Math.round(
              ((intSnap.approachMetrics.N.density +
                intSnap.approachMetrics.S.density +
                intSnap.approachMetrics.E.density +
                intSnap.approachMetrics.W.density) /
                4) *
                100,
            );
            return (
              <button
                key={id}
                type="button"
                onClick={() => sim.setSelectedIntersection(id)}
                className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-teal-600 bg-teal-50/40'
                    : 'border-slate-200 bg-[#F7F9FC] hover:border-slate-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-xs font-bold text-slate-900">
                    {intSnap.name}
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[10px] font-semibold">
                    {intSnap.emergencyPriorityAxis && (
                      <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-rose-700">
                        <Siren className="h-3 w-3" aria-hidden="true" />
                        {intSnap.emergencyPriorityAxis} PRIORITY
                      </span>
                    )}
                    <span className="rounded bg-white px-2 py-0.5 text-slate-700 border border-slate-200">
                      {avgDens}% density
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                  <div className="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200">
                    <div className="text-[10px] text-slate-500">N–S Phase</div>
                    <div className={`font-mono font-bold ${signalColorClass(intSnap.nsPhase)}`}>
                      {intSnap.nsPhase}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200">
                    <div className="text-[10px] text-slate-500">E–W Phase</div>
                    <div className={`font-mono font-bold ${signalColorClass(intSnap.ewPhase)}`}>
                      {intSnap.ewPhase}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200">
                    <div className="text-[10px] text-slate-500">Queues (NS/EW)</div>
                    <div className="font-mono font-bold tabular-nums text-slate-800">
                      {intSnap.nsQueue} / {intSnap.ewQueue}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white px-2.5 py-1.5 border border-slate-200">
                    <div className="text-[10px] text-slate-500">Pedestrian</div>
                    <div
                      className={`font-mono font-bold ${
                        intSnap.pedestrianSignal === 'WALK'
                          ? 'text-emerald-700'
                          : intSnap.pedestrianSignal === 'CLEAR'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {intSnap.pedestrianSignal === 'DONT_WALK' ? 'WAIT' : intSnap.pedestrianSignal}{' '}
                      ({intSnap.waitingPedestrians})
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-[#EEF3F8] p-1">
            {(['cameras', 'upload'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewSource(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  viewSource === mode
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode === 'cameras' ? 'Camera Feeds' : 'Uploaded Video Player'}
              </button>
            ))}
          </div>

          {viewSource === 'cameras' && (
            <>
              <select
                aria-label="Filter by city"
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              >
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c === 'All' ? 'All Cities' : c}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by camera status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'All' | CameraFeed['status'])}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              >
                <option value="All">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Standby">Standby</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={sim.toggleRun}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            {sim.runState === 'running' ? (
              <Pause className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{sim.runState === 'running' ? 'Live Engine: Running' : 'Live Engine: Paused'}</span>
          </button>

          {hasDemoBoxes && (
            <button
              type="button"
              onClick={() => setShowDemoBoxes((v) => !v)}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                showDemoBoxes
                  ? 'border-teal-600/35 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {showDemoBoxes ? 'Hide Detection Boxes' : 'Show Detection Boxes'}
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            onChange={handleVideoUpload}
            className="sr-only"
            id="traffic-video-upload"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-700 cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload Traffic Video</span>
          </button>
        </div>
      </div>

      {viewSource === 'upload' ? (
        <section className="panel-surface rounded-xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Local video intake (ready for future computer vision)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Videos play locally inside your browser only. No file leaves your device, and live
                AI detection is not yet connected in this build.
              </p>
            </div>
            {uploadedVideoUrl && (
              <button
                type="button"
                onClick={clearUploadedVideo}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove Video</span>
              </button>
            )}
          </div>

          {uploadedVideoUrl ? (
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
              <video
                src={uploadedVideoUrl}
                controls
                className="aspect-[16/9] max-h-[560px] w-full object-contain"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
                <span className="truncate font-semibold text-slate-900">{uploadedVideoName}</span>
                <span>Playback mode · Computer vision pipeline pending integration</span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-5 flex aspect-[16/7] w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-[#EEF3F8]/70 p-8 text-center transition-colors hover:border-teal-500 hover:bg-teal-50/40 cursor-pointer"
            >
              <Film className="mb-3 h-9 w-9 text-teal-600" aria-hidden="true" />
              <div className="font-display text-base font-bold text-slate-900">
                Select a traffic video file from your computer
              </div>
              <p className="mt-1.5 max-w-md text-xs text-slate-500">
                Supports MP4, WebM, or MOV. Kept strictly inside your browser session to prepare
                for future vehicle detection model integration.
              </p>
            </button>
          )}
        </section>
      ) : (
        <>
          {selectedCamera && (
            <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="xl:col-span-8">
                <CameraViewport
                  camera={selectedCamera}
                  showDemoBoxes={showDemoBoxes}
                  aspectClass="aspect-[16/9]"
                />
              </div>
              <div className="panel-surface flex flex-col justify-between rounded-xl p-5 xl:col-span-4">
                <div>
                  <div className="text-xs font-medium text-slate-500">
                    {selectedCamera.code} · {selectedCamera.city}
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-slate-900">
                    {selectedCamera.name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedCamera.intersection} · {selectedCamera.corridor}
                  </p>

                  <dl className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Feed status</dt>
                      <dd className="font-semibold text-slate-900">{selectedCamera.status}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Source label</dt>
                      <dd className="font-medium text-teal-700">
                        {selectedCamera.dataSource === 'LIVE'
                          ? 'Live Stream'
                          : selectedCamera.dataSource === 'AWAITING_FEED'
                            ? 'Waiting for Live Data'
                            : 'Reference Scene'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Traffic density</dt>
                      <dd className={`font-mono font-semibold tabular-nums ${congestionColorClass(selectedCamera.congestion)}`}>
                        {selectedCamera.densityPercent}% ({selectedCamera.congestion})
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Vehicles / hour (sim)</dt>
                      <dd className="font-mono font-semibold tabular-nums text-slate-900">
                        {selectedCamera.vehicleCountHour.toLocaleString('en-IN')}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Average waiting time</dt>
                      <dd className="font-mono font-semibold tabular-nums text-slate-900">
                        {selectedCamera.avgWaitSec}s
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Signal status</dt>
                      <dd className={`font-mono font-semibold tabular-nums ${signalColorClass(selectedCamera.signalPhase)}`}>
                        {selectedCamera.signalPhase} · {selectedCamera.signalRemainingSec}s
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Resolution / rate</dt>
                      <dd className="font-mono tabular-nums text-slate-700">
                        {selectedCamera.resolution} · {selectedCamera.fps} fps
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-5 flex gap-2.5 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => onToggleCameraStatus(selectedCamera)}
                    className="flex-1 rounded-lg border border-slate-200 bg-[#EEF3F8] px-3 py-2 text-xs font-semibold text-slate-800 hover:border-teal-500/50 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
                  >
                    {selectedCamera.status === 'Active' ? 'Set Standby' : 'Set Active'}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Camera wall grid */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Camera wall ({filteredCameras.length} of {cameras.length})
              </h3>
              <span className="text-xs text-slate-500">Select any panel to inspect details</span>
            </div>

            {cameras.length === 0 ? (
              <LiveEmptyState
                variant="waiting"
                title="Waiting for Live Data — No CCTV Feeds Connected"
                description="No live camera nodes are connected in this environment. You can register camera metadata in Administration, play a local MP4 using the Uploaded Video Player tab, or inspect the interactive 3D Traffic Simulation."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('administration')}
                        className="rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                      >
                        Register Camera Node
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setViewSource('upload')}
                      className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Open Local Video Player
                    </button>
                  </div>
                }
              />
            ) : filteredCameras.length === 0 ? (
              <div className="panel-surface rounded-xl p-10 text-center text-sm text-slate-500">
                No cameras match the selected filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredCameras.map((cam) => {
                  const selected = cam.id === selectedCamera?.id;
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => onSelectCamera(cam.id)}
                      className={`group rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-teal-600 bg-teal-50/50 shadow-md'
                          : 'border-slate-200 bg-white shadow-xs hover:border-slate-300 hover:shadow-sm'
                      }`}
                    >
                      <CameraViewport
                        camera={cam}
                        showDemoBoxes={showDemoBoxes}
                        compact
                        aspectClass="aspect-[16/9]"
                      />
                      <div className="flex items-center justify-between gap-2 px-1 pt-2.5 pb-0.5 text-xs">
                        <span className="truncate font-medium text-slate-800">{cam.intersection}</span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">
                          {cam.status} · {cam.vehicleCountHour.toLocaleString('en-IN')}/hr
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
