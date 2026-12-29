import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SlidingTabOption<T extends string | number> {
  id: T;
  label: string;
  dotColor?: 'mint' | 'gold' | null;
}

interface SlidingTabsProps<T extends string | number> {
  options: SlidingTabOption<T>[];
  value: T;
  onChange: (val: T) => void;
  variant?: 'underline' | 'pill';
  className?: string;
}

export function SlidingTabs<T extends string | number>({
  options,
  value,
  onChange,
  variant = 'pill',
  className = '',
}: SlidingTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Map<T, HTMLButtonElement>>(new Map());
  const [rect, setRect] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = () => {
    const container = containerRef.current;
    const btn = btnRefs.current.get(value);
    if (!container || !btn) return;
    setRect({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
  }, [value, options.length]);

  useEffect(() => {
    window.addEventListener('resize', measure);
    const ro =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(measure)
        : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [value, options.length]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={`relative flex overflow-x-auto select-none ${
        variant === 'pill'
          ? 'bg-[#101010] p-1 rounded-2xl border border-white/10'
          : 'bg-[#0f0f0f] border-b border-white/5'
      } ${className}`}
    >
      {/* Gliding indicator */}
      {rect.ready && (
        <div
          aria-hidden="true"
          className={`pill-glide pointer-events-none absolute ${
            variant === 'pill'
              ? 'top-1 bottom-1 rounded-xl bg-[#00ffcc] shadow-[0_0_18px_rgba(0,255,204,0.35)]'
              : 'bottom-0 h-[3px] rounded-full bg-[#00ffcc] shadow-[0_0_12px_rgba(0,255,204,0.65)]'
          }`}
          style={{
            width: `${rect.width}px`,
            transform: `translateX(${rect.left}px)`,
          }}
        />
      )}

      {variant === 'underline' && rect.ready && (
        <div
          aria-hidden="true"
          className="pill-glide pointer-events-none absolute inset-y-0 bg-[#00ffcc]/[0.08]"
          style={{
            width: `${rect.width}px`,
            transform: `translateX(${rect.left}px)`,
          }}
        />
      )}

      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={String(opt.id)}
            ref={(el) => {
              if (el) btnRefs.current.set(opt.id, el);
              else btnRefs.current.delete(opt.id);
            }}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`relative z-10 flex-1 min-w-[46px] py-3 px-2 text-xs font-extrabold uppercase tracking-wider cursor-pointer transition-colors duration-200 ${
              variant === 'pill'
                ? active
                  ? 'text-black'
                  : 'text-neutral-400 hover:text-white'
                : active
                ? 'text-[#00ffcc]'
                : 'text-neutral-500 hover:text-white'
            }`}
          >
            {opt.label}
            {opt.dotColor && (
              <span
                className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full transition-transform duration-300 ${
                  opt.dotColor === 'gold' ? 'bg-amber-400 scale-110' : 'bg-[#00ffcc]/80'
                }`}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
