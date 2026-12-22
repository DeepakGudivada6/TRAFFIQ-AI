import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../utils/formatters';

interface AnimatedNumberProps {
  value: number;
  suffix?: string;
  decimals?: number;
  className?: string;
}

export function AnimatedNumber({
  value,
  suffix = '',
  decimals = 0,
  className = '',
}: AnimatedNumberProps) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    if (prefersReducedMotion()) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    const start = currentRef.current;
    const diff = value - start;
    if (Math.abs(diff) < 0.005) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    const duration = 480;
    const t0 = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const p = Math.min((now - t0) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = start + diff * eased;
      currentRef.current = next;
      setDisplay(next);
      if (p < 1) raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  const formatted =
    decimals > 0
      ? display.toFixed(decimals)
      : new Intl.NumberFormat('en-IN').format(Math.round(display));

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
}
