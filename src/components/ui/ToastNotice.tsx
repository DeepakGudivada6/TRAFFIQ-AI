import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, X } from 'lucide-react';

interface ToastNoticeProps {
  message: string | null;
  tone?: 'info' | 'success';
  onDismiss: () => void;
}

export function ToastNotice({ message, tone = 'info', onDismiss }: ToastNoticeProps) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key={message}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.97 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="fixed right-5 bottom-5 z-50 flex max-w-sm overflow-hidden rounded-xl border border-slate-200/90 bg-white/98 text-sm text-slate-800 shadow-[0_14px_38px_-6px_rgba(15,23,42,0.16)] backdrop-blur-sm"
        >
          <span
            aria-hidden="true"
            className={`w-1 shrink-0 ${
              tone === 'success'
                ? 'bg-gradient-to-b from-teal-500 to-emerald-500'
                : 'bg-gradient-to-b from-sky-500 to-blue-600'
            }`}
          />
          <div className="flex flex-1 items-center gap-3 px-4 py-3">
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
        </motion.div>
      )}
    </AnimatePresence>
  );
}
