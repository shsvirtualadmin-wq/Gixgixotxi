import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
import { memo, useEffect, useRef, useState } from 'react';

export type DashboardIconName =
  | 'bell'
  | 'moon'
  | 'sun'
  | 'ai'
  | 'streak'
  | 'arrow'
  | 'dl'
  | 'share';

export const DashboardIcon = memo(function DashboardIcon({
  name,
  size = 20,
  className = '',
}: {
  name: DashboardIconName;
  size?: number;
  className?: string;
}) {
  if (name === 'ai') return <AiMentorIcon size={size} className={'db-i ' + className} />;
  return (
    <svg
      className={className ? `db-i ${className}` : 'db-i'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'bell' && (
        <path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15zM10 21h4" />
      )}
      {name === 'moon' && (
        <path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" />
      )}
      {name === 'sun' && (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </>
      )}
      {name === 'streak' && (
        <path d="M12 3c1 4 5 5.5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2-.5-3 0-5 1-8z" />
      )}
      {name === 'arrow' && <path d="M5 12h14M13 6l6 6-6 6" />}
      {name === 'dl' && <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />}
      {name === 'share' && (
        <>
          <circle cx="6" cy="12" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" />
        </>
      )}
    </svg>
  );
});

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce), (max-width: 1023px) and (pointer: coarse)').matches;
}

export const CountUpNumber = memo(function CountUpNumber({
  value,
  className = '',
  placeholder,
}: {
  value: number | null;
  className?: string;
  placeholder?: string;
}) {
  const safeTarget =
    value !== null && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
  const [displayValue, setDisplayValue] = useState<number>(() =>
    safeTarget === null ? 0 : prefersReducedMotion() ? safeTarget : 0
  );
  const elRef = useRef<HTMLSpanElement | null>(null);
  const animatedTargetRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (safeTarget === null) return;

    const runAnimation = () => {
      if (animatedTargetRef.current === safeTarget) return;
      animatedTargetRef.current = safeTarget;

      if (prefersReducedMotion() || safeTarget === 0) {
        setDisplayValue(safeTarget);
        return;
      }

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }

      const start = performance.now();
      const duration = 1100;
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        setDisplayValue(Math.round(safeTarget * eased));
        if (p < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
        }
      };
      rafRef.current = requestAnimationFrame(step);
    };

    const node = elRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      runAnimation();
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            runAnimation();
            observer.unobserve(entry.target);
            break;
          }
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);

    return () => {
      observer.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeTarget]);

  if (safeTarget === null) {
    return (
      <span ref={elRef} className={className}>
        {placeholder ?? '—'}
      </span>
    );
  }

  return (
    <span ref={elRef} className={className}>
      {displayValue.toLocaleString('en')}
    </span>
  );
});
