import { X } from 'lucide-react';

interface ProofLightboxProps {
  open: boolean;
  imageUrl?: string;
  title?: string;
  onClose: () => void;
}

export function ProofLightbox({ open, imageUrl, title, onClose }: ProofLightboxProps) {
  if (!open || !imageUrl) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Match proof screenshot'}
      onClick={onClose}
    >
      <div
        className="relative max-w-3xl w-full glass-card rounded-2xl overflow-hidden animate-slide-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#141414]">
          <span className="text-sm font-semibold text-white truncate">
            {title || 'Proof Screenshot'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white cursor-pointer"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-3 bg-[#090909] flex items-center justify-center max-h-[80vh] overflow-auto">
          <img
            src={imageUrl}
            alt={title || 'Proof screenshot'}
            className="max-w-full max-h-[72vh] rounded-lg object-contain"
          />
        </div>
      </div>
    </div>
  );
}
