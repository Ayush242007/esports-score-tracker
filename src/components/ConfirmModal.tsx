import { AlertTriangle } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm glass-card neon-top-edge rounded-2xl p-5 animate-slide-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={`p-2 rounded-xl border shrink-0 ${
              danger
                ? 'bg-red-500/10 border-red-500/30 text-red-400'
                : 'bg-[#00ffcc]/10 border-[#00ffcc]/30 text-[#00ffcc]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 id="confirm-modal-title" className="text-base font-bold text-white">
              {title}
            </h3>
            <p className="text-sm text-[#a3a3a3] mt-1 leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex gap-2.5 mt-5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-sm font-semibold text-white cursor-pointer transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 py-2.5 px-4 rounded-xl text-sm font-bold cursor-pointer transition ${
              danger
                ? 'bg-red-500/90 hover:bg-red-500 text-white'
                : 'bg-[#00ffcc] hover:bg-[#33ffd6] text-black'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
