import React, { useId } from 'react';

export interface ExaminerBadgeProps {
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

function resolvePx(size?: number | 'xs' | 'sm' | 'md' | 'lg'): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return size;
  switch (size) {
    case 'xs':
      return 16;
    case 'sm':
      return 18;
    case 'md':
      return 20;
    case 'lg':
      return 28;
    default:
      return 20;
  }
}

/**
 * Boardly Examiner verification badge matching boardly_badge.html:
 * Rounded hexagon, blue gradient (#4b93ff -> #1a6dff -> #0d2a6e), thin white rim,
 * soft top gloss, and bold white checkmark readable down to 16px.
 * Rendered strictly for verified Boardly Examiners (never auto-granted to Admins or paid plans).
 */
export const ExaminerBadge: React.FC<ExaminerBadgeProps> = React.memo(function ExaminerBadge({
  size = 20,
  showLabel = false,
  className = '',
}) {
  const px = resolvePx(size);
  const uid = useId().replace(/:/g, '');
  const bgId = `boardly-badge-bg-${uid}`;
  const glossId = `boardly-badge-gloss-${uid}`;
  const clipId = `boardly-badge-clip-${uid}`;

  const svg = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 100 100"
      xmlns="http://www.w3.org/2000/svg"
      role={showLabel ? undefined : 'img'}
      aria-hidden={showLabel ? true : undefined}
      aria-label={showLabel ? undefined : 'Boardly Examiner'}
      className="inline-block shrink-0 align-middle select-none"
      style={{
        filter:
          px >= 48
            ? 'drop-shadow(0 10px 24px rgba(26, 109, 255, 0.45))'
            : 'drop-shadow(0 1px 3px rgba(26, 109, 255, 0.35))',
      }}
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4b93ff" />
          <stop offset="0.55" stopColor="#1a6dff" />
          <stop offset="1" stopColor="#0d2a6e" />
        </linearGradient>
        <linearGradient id={glossId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={clipId}>
          <path d="M50 7 L87 28.5 V71.5 L50 93 L13 71.5 V28.5 Z" strokeLinejoin="round" />
        </clipPath>
      </defs>
      <path
        d="M50 7 L87 28.5 V71.5 L50 93 L13 71.5 V28.5 Z"
        fill={`url(#${bgId})`}
        stroke="#0d1b3e"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M50 7 L87 28.5 V71.5 L50 93 L13 71.5 V28.5 Z"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <g clipPath={`url(#${clipId})`}>
        <ellipse cx="50" cy="22" rx="46" ry="30" fill={`url(#${glossId})`} />
      </g>
      <path
        d="M33 51 L45 63 L68 37"
        fill="none"
        stroke="#ffffff"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );

  if (!showLabel) {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 ${className}`.trim()}
        title="Boardly Examiner"
        data-examiner-badge="true"
      >
        {svg}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--examiner-border)] bg-[var(--examiner-bg)] px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-[var(--examiner-text)] shrink-0 select-none ${className}`.trim()}
      title="Boardly Examiner"
      data-examiner-badge="true"
    >
      {svg}
      <span>Examiner</span>
    </span>
  );
});

export default ExaminerBadge;
