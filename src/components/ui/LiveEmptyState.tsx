import { Radio, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

interface LiveEmptyStateProps {
  title?: string;
  description?: string;
  variant?: 'waiting' | 'disconnected';
  compact?: boolean;
  action?: ReactNode;
}

export function LiveEmptyState({
  title,
  description,
  variant = 'waiting',
  compact = false,
  action,
}: LiveEmptyStateProps) {
  const isDisconnected = variant === 'disconnected';
  const Icon = isDisconnected ? WifiOff : Radio;
  const heading =
    title ?? (isDisconnected ? 'Live Backend Not Connected' : 'Waiting for Live Data');
  const body =
    description ??
    (isDisconnected
      ? 'Unable to reach the TRAFFIQ AI backend service. No fabricated data is displayed.'
      : 'No live source records are available yet. Connect an authorized feed or submit verified records.');

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-dashed text-center ${
        isDisconnected
          ? 'border-amber-300/80 bg-amber-50/45'
          : 'border-slate-200 bg-[#F7F9FC]'
      } ${compact ? 'px-4 py-6' : 'px-6 py-10'}`}
    >
      <span
        className={`flex h-10 w-10 items-center justify-center rounded-xl border bg-white shadow-xs ${
          isDisconnected
            ? 'border-amber-200 text-amber-600'
            : 'border-slate-200 text-teal-600'
        }`}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className="mt-3 font-display text-sm font-bold text-slate-900">{heading}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
