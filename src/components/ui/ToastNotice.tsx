import { CheckCircle2, Info, X } from 'lucide-react';

interface ToastNoticeProps {
  message: string | null;
  tone?: 'info' | 'success';
  onDismiss: () => void;
}

export function ToastNotice({ message, tone = 'info', onDismiss }: ToastNoticeProps) {
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-[0_12px_32px_rgba(15,23,42,0.14)]"
    >
      {tone === 'success' ? (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
      ) : (
        <Info className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
      )}
      <span className="flex-1 leading-snug">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
