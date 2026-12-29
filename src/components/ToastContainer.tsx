import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const STYLES = {
  success: {
    border: 'border-[#00ffcc]/45',
    icon: CheckCircle2,
    iconColor: 'text-[#00ffcc]',
  },
  error: {
    border: 'border-red-500/45',
    icon: XCircle,
    iconColor: 'text-red-400',
  },
  warning: {
    border: 'border-amber-400/45',
    icon: AlertTriangle,
    iconColor: 'text-amber-300',
  },
  info: {
    border: 'border-sky-400/45',
    icon: Info,
    iconColor: 'text-sky-300',
  },
};

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
      role="region"
      aria-live="polite"
      aria-label="Notifications"
    >
      {toasts.map((t) => {
        const cfg = STYLES[t.type];
        const Icon = cfg.icon;
        return (
          <div
            key={t.id}
            className={`pointer-events-auto glass-card ${cfg.border} rounded-xl px-3.5 py-3 flex items-start gap-3 animate-slide-in`}
          >
            <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${cfg.iconColor}`} />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white">{t.title}</div>
              {t.description && (
                <div className="text-xs text-[#a3a3a3] mt-0.5 leading-snug">{t.description}</div>
              )}
              {t.actionLabel && t.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    t.onAction?.();
                    onDismiss(t.id);
                  }}
                  className="mt-2 text-xs font-bold uppercase tracking-wider text-[#00ffcc] hover:underline cursor-pointer"
                >
                  {t.actionLabel}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-neutral-500 hover:text-white p-0.5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
