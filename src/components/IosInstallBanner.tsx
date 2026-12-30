import { useState } from 'react';
import { PlusSquare, Share, X } from 'lucide-react';

const DISMISS_KEY = 'est_ios_install_dismissed_v1';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(nav.standalone) || window.matchMedia('(display-mode: standalone)').matches;
}

export function IosInstallBanner() {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (dismissed || isRunningStandalone()) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-3.5 pt-3">
      <div
        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border border-white/15"
        style={{
          background: 'rgba(44, 44, 46, 0.56)',
          WebkitBackdropFilter: 'saturate(180%) blur(20px)',
          backdropFilter: 'saturate(180%) blur(20px)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0 text-[12px] text-[#f5f5f7] leading-snug">
          <div className="w-8 h-8 rounded-[9px] bg-[#2ee5b5]/18 border border-[#2ee5b5]/40 flex items-center justify-center shrink-0">
            <PlusSquare className="w-4 h-4 text-[#2ee5b5]" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-white">Install on iPhone</div>
            <div className="text-[11px] text-white/60 flex items-center gap-1 flex-wrap">
              Tap <Share className="w-3 h-3 inline text-[#0a84ff]" /> Share →{' '}
              <strong className="text-white/90">Add to Home Screen</strong>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install tip"
          className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/70 shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
