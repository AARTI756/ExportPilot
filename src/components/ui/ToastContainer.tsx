import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ToastType } from '../../types/buyer';

const ICONS: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />,
  warning: <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />,
  error: <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />,
  info: <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />,
};

const BORDER_MAP: Record<ToastType, string> = {
  success: 'border-emerald-200',
  warning: 'border-amber-200',
  error: 'border-rose-200',
  info: 'border-blue-200',
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto bg-white rounded-xl border ${BORDER_MAP[toast.type]} shadow-lg p-3.5 flex items-start gap-3`}
        >
          {ICONS[toast.type]}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-900">{toast.title}</p>
            {toast.message && (
              <p className="text-xs text-slate-600 mt-0.5">{toast.message}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="text-slate-400 hover:text-slate-600 p-0.5"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
