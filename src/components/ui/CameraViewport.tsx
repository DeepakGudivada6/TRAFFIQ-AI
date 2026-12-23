import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { MEDIA_ASSETS } from '../../data/mediaAssets';
import type { CameraFeed, DetectionBox, VehicleClass } from '../../types/traffic';
import { congestionLightOverlayClass, signalLightOverlayClass } from '../../utils/formatters';

interface CameraViewportProps {
  camera: CameraFeed;
  showDemoBoxes?: boolean;
  filteredClass?: VehicleClass | 'All';
  minConfidence?: number;
  aspectClass?: string;
  compact?: boolean;
  onSelectBox?: (box: DetectionBox) => void;
}

const BOX_COLORS: Record<VehicleClass, string> = {
  Car: '#0D9488',
  Motorcycle: '#2563EB',
  'Auto-Rickshaw': '#F59E0B',
  Bus: '#4F46E5',
  Truck: '#EA580C',
  Emergency: '#DC2626',
};

export function CameraViewport({
  camera,
  showDemoBoxes = false,
  filteredClass = 'All',
  minConfidence = 0.5,
  aspectClass = 'aspect-[16/9]',
  compact = false,
  onSelectBox,
}: CameraViewportProps) {
  const [imgError, setImgError] = useState(false);
  const src = MEDIA_ASSETS[camera.imageKey];

  useEffect(() => {
    setImgError(false);
  }, [camera.id, src]);

  const visibleBoxes = showDemoBoxes
    ? camera.demoBoxes.filter(
        (b) =>
          (filteredClass === 'All' || b.label === filteredClass) && b.confidence >= minConfidence,
      )
    : [];

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-900 shadow-sm ${aspectClass}`}
    >
      {camera.dataSource === 'AWAITING_FEED' ? (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-6 text-center text-slate-200">
          <Camera className="mb-2.5 h-8 w-8 text-teal-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-white">Waiting for Live Data</p>
          <p className="mt-1 max-w-xs text-xs text-slate-400">
            No live CCTV stream connected for {camera.name}. Connect an authorized stream gateway or optional CV backend to view video frames.
          </p>
        </div>
      ) : imgError ? (
        <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-blue-50 to-teal-50 p-6 text-center text-slate-600">
          <Camera className="mb-2 h-8 w-8 text-teal-600" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">{camera.name}</p>
          <p className="mt-1 text-xs text-slate-500">{camera.intersection} · {camera.city}</p>
        </div>
      ) : (
        <img
          src={src}
          alt={`${camera.name} reference traffic scene in ${camera.city}`}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      )}

      {/* Measured contrast scrims ensuring >=4.5:1 overlay legibility across daylight & dusk imagery */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-22 bg-gradient-to-b from-slate-950/85 via-slate-950/45 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent" />

      {/* Demo simulated bounding boxes */}
      {visibleBoxes.map((box) => {
        const stroke = BOX_COLORS[box.label];
        const boxStyle = {
          left: `${box.x}%`,
          top: `${box.y}%`,
          width: `${box.width}%`,
          height: `${box.height}%`,
          border: `2px solid ${stroke}`,
          backgroundColor: `${stroke}20`,
        };
        const labelEl = !compact ? (
          <span
            className="pointer-events-none absolute -top-5 left-0 whitespace-nowrap rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-white shadow-sm"
            style={{ backgroundColor: stroke }}
          >
            {box.label} {Math.round(box.confidence * 100)}%
          </span>
        ) : null;

        if (!onSelectBox) {
          return (
            <div
              key={box.id}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-[2px]"
              style={boxStyle}
            >
              {labelEl}
            </div>
          );
        }

        return (
          <button
            key={box.id}
            type="button"
            onClick={() => onSelectBox(box)}
            title={`${box.label} · ${Math.round(box.confidence * 100)}% simulated overlay`}
            className="absolute cursor-pointer rounded-[2px] transition-opacity hover:opacity-100"
            style={boxStyle}
          >
            {labelEl}
          </button>
        );
      })}

      {/* Top overlay metadata (unboxed clean typography) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 px-4 py-3 text-xs">
        <div className="min-w-0">
          <div className="truncate font-display text-sm font-semibold text-white">
            {camera.name}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-200">
            <span className="font-mono">{camera.code}</span>
            <span aria-hidden="true">·</span>
            <span>{camera.city}</span>
            {!compact && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {camera.dataSource === 'LIVE'
                    ? 'Live stream'
                    : camera.dataSource === 'AWAITING_FEED'
                      ? 'Waiting for live stream'
                      : 'Reference scene (not live CCTV)'}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums">
          <div className={signalLightOverlayClass(camera.signalPhase)}>
            {camera.signalPhase} {camera.signalRemainingSec}s
          </div>
          {showDemoBoxes && (
            <div className="mt-0.5 text-teal-200">DEMO overlay</div>
          )}
        </div>
      </div>

      {/* Bottom overlay summary */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-100 tabular-nums">
          <span>
            Density <strong className="font-mono text-white">{camera.densityPercent}%</strong>
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className={`font-semibold ${congestionLightOverlayClass(camera.congestion)}`}>
            {camera.congestion}
          </span>
          {!compact && (
            <>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>
                Wait <strong className="font-mono text-white">{camera.avgWaitSec}s</strong>
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span>{camera.signalMode}</span>
            </>
          )}
        </div>
        {!compact && (
          <div className="shrink-0 font-mono text-[11px] tabular-nums text-slate-200">
            {camera.vehicleCountHour.toLocaleString('en-IN')} veh/hr
          </div>
        )}
      </div>
    </div>
  );
}
