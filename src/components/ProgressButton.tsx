import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';

interface ProgressButtonProps {
  onClick: () => Promise<void> | void;
  disabled?: boolean;
  progress?: number; // optional controlled 0..100
  busy?: boolean;
  idleIcon: React.ReactNode;
  label: string;
  busyLabel?: string;
  doneLabel?: string;
  className?: string;
}

/**
 * Button that smoothly morphs into a glowing progress bar while running
 * and pops into a checkmark confirmation when complete.
 */
export function ProgressButton({
  onClick,
  disabled,
  progress,
  busy = false,
  idleIcon,
  label,
  busyLabel = 'Working…',
  doneLabel = 'Saved!',
  className = '',
}: ProgressButtonProps) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [autoPct, setAutoPct] = useState(0);

  useEffect(() => {
    if (busy && phase !== 'running') {
      setPhase('running');
      setAutoPct(15);
    }
  }, [busy, phase]);

  useEffect(() => {
    if (phase !== 'running' || typeof progress === 'number') return;
    const t = window.setInterval(() => {
      setAutoPct((p) => (p >= 92 ? 92 : p + 18));
    }, 120);
    return () => window.clearInterval(t);
  }, [phase, progress]);

  async function handleClick() {
    if (disabled || phase === 'running') return;
    setPhase('running');
    setAutoPct(22);
    try {
      await onClick();
      setAutoPct(100);
      await new Promise((r) => setTimeout(r, 260));
      setPhase('done');
      await new Promise((r) => setTimeout(r, 950));
    } finally {
      setPhase('idle');
      setAutoPct(0);
    }
  }

  const pct = typeof progress === 'number' ? Math.max(0, Math.min(100, progress)) : autoPct;
  const activeRunning = busy || phase === 'running';

  return (
    <button
      type="button"
      disabled={disabled || activeRunning}
      onClick={handleClick}
      className={`squash-btn relative overflow-hidden py-3.5 px-4 rounded-xl text-sm font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-default ${
        phase === 'done'
          ? 'bg-[#00ffcc] text-black border border-[#00ffcc] shadow-[0_0_24px_rgba(0,255,204,0.45)]'
          : activeRunning
          ? 'bg-[#0d1f1b] text-[#00ffcc] border border-[#00ffcc]/50'
          : className
      }`}
    >
      {/* Morphing progress fill layer */}
      {activeRunning && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 progress-fill-animated opacity-30 transition-all duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      )}

      {/* Bottom razor progress bar line */}
      {activeRunning && (
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-0 h-[3px] progress-fill-animated transition-all duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      )}

      <span className="relative z-10 inline-flex items-center gap-2">
        {phase === 'done' ? (
          <>
            <Check className="w-4 h-4 animate-check-pop" />
            {doneLabel}
          </>
        ) : activeRunning ? (
          <>
            <span>{busyLabel}</span>
            <span className="font-mono text-xs">{Math.round(pct)}%</span>
          </>
        ) : (
          <>
            {idleIcon}
            {label}
          </>
        )}
      </span>
    </button>
  );
}
