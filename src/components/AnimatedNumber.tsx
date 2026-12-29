import { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  duration?: number;
  className?: string;
  pulse?: boolean;
}

export function AnimatedNumber({ value, duration = 550, className = '', pulse = true }: AnimatedNumberProps) {
  const [display, setDisplay] = useState(value);
  const [isPulsing, setIsPulsing] = useState(false);
  const prevRef = useRef(value);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === value) return;
    prevRef.current = value;

    if (pulse) {
      setIsPulsing(false);
      requestAnimationFrame(() => setIsPulsing(true));
    }

    let rafId = 0;
    let startTs: number | null = null;

    const step = (ts: number) => {
      if (startTs === null) startTs = ts;
      const progress = Math.min((ts - startTs) / duration, 1);
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setDisplay(Math.round(ease * (value - startVal) + startVal));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    const pulseTimer = setTimeout(() => setIsPulsing(false), 480);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(pulseTimer);
    };
  }, [value, duration, pulse]);

  return (
    <span className={`${className} ${isPulsing ? 'pulse-anim' : ''}`}>
      {display}
    </span>
  );
}
