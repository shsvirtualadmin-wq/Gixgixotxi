import React from 'react';

export interface ExaminerBadgeProps {
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

function resolvePx(size?: number | 'xs' | 'sm' | 'md' | 'lg'): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return size;
  switch (size) {
    case 'xs':
      return 15;
    case 'sm':
      return 18;
    case 'md':
      return 22;
    case 'lg':
      return 28;
    default:
      return 18;
  }
}

/**
 * Boardly Examiner verification seal.
 * Rendered strictly for verified Boardly Examiners (NEVER auto-granted to Admins or paid plans).
 */
export const ExaminerBadge: React.FC<ExaminerBadgeProps> = React.memo(function ExaminerBadge({
  size = 18,
  showLabel = false,
  className = '',
}) {
  const px = resolvePx(size);
  const gradId = `boardly-examiner-grad-${px}`;

  const svg = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={showLabel ? true : undefined}
      aria-label={showLabel ? undefined : 'Boardly Examiner'}
      className="shrink-0 select-none"
      style={{ filter: 'drop-shadow(0 1px 3px rgba(16, 185, 129, 0.3))' }}
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#047857" />
        </linearGradient>
      </defs>
      <path
        d="M12 2L20 5.4V11.3C20 16.5 16.6 20.6 12 22C7.4 20.6 4 16.5 4 11.3V5.4L12 2Z"
        fill="#06211A"
        stroke={`url(#${gradId})`}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M8.6 12.1L10.9 14.4L15.6 9.5"
        stroke="#A7F3D0"
        strokeWidth="2.1"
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
      className={`inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase text-emerald-600 dark:text-emerald-300 shrink-0 select-none ${className}`.trim()}
      title="Boardly Examiner"
      data-examiner-badge="true"
    >
      {svg}
      <span>Examiner</span>
    </span>
  );
});

export default ExaminerBadge;
