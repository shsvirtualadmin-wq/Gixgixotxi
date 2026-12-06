import React from 'react';
import type { PlanTier } from '@/lib/planTier';

export type PaidPlanSealTier = 'pro' | 'plus' | 'max';

export interface PlanSealProps {
  tier?: PlanTier | string | null;
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

function normalizeSealTier(tier?: PlanTier | string | null): PaidPlanSealTier | null {
  const clean = String(tier || '').trim().toLowerCase();
  if (clean === 'max' || clean === 'boardly_max' || clean === 'boardly max' || clean === 'max_monthly' || clean === 'max_annual') {
    return 'max';
  }
  if (clean === 'plus' || clean === 'boardly_plus' || clean === 'boardly plus' || clean === 'plus_monthly' || clean === 'plus_annual') {
    return 'plus';
  }
  if (clean === 'pro' || clean === 'boardly_pro' || clean === 'boardly pro' || clean === 'pro_monthly' || clean === 'pro_annual' || clean === 'premium') {
    return 'pro';
  }
  return null;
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

const SEAL_META: Record<
  PaidPlanSealTier,
  {
    label: string;
    shortLabel: string;
    ringFrom: string;
    ringTo: string;
    coreBg: string;
    accent: string;
    glow: string;
    pillBg: string;
    pillBorder: string;
    pillText: string;
  }
> = {
  pro: {
    label: 'Boardly Pro',
    shortLabel: 'PRO',
    ringFrom: '#FF4B55',
    ringTo: '#B80E16',
    coreBg: '#19090B',
    accent: '#FFFFFF',
    glow: 'rgba(215, 25, 33, 0.32)',
    pillBg: 'rgba(215, 25, 33, 0.12)',
    pillBorder: 'rgba(215, 25, 33, 0.34)',
    pillText: '#E11D2E',
  },
  plus: {
    label: 'Boardly Plus',
    shortLabel: 'PLUS',
    ringFrom: '#38BDF8',
    ringTo: '#6366F1',
    coreBg: '#0B1226',
    accent: '#E0F2FE',
    glow: 'rgba(99, 102, 241, 0.34)',
    pillBg: 'rgba(99, 102, 241, 0.12)',
    pillBorder: 'rgba(99, 102, 241, 0.35)',
    pillText: '#6366F1',
  },
  max: {
    label: 'Boardly Max',
    shortLabel: 'MAX',
    ringFrom: '#FBBF24',
    ringTo: '#D97706',
    coreBg: '#14110B',
    accent: '#FEF3C7',
    glow: 'rgba(245, 158, 11, 0.38)',
    pillBg: 'rgba(245, 158, 11, 0.14)',
    pillBorder: 'rgba(245, 158, 11, 0.42)',
    pillText: '#D97706',
  },
};

export const PlanSeal: React.FC<PlanSealProps> = React.memo(function PlanSeal({
  tier,
  size = 18,
  showLabel = false,
  className = '',
}) {
  const sealTier = normalizeSealTier(tier);
  if (!sealTier) return null;

  const px = resolvePx(size);
  const meta = SEAL_META[sealTier];
  const gradId = `boardly-seal-grad-${sealTier}-${px}`;

  const svg = (
    <svg
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={showLabel ? true : undefined}
      aria-label={showLabel ? undefined : meta.label}
      className="shrink-0 select-none"
      style={{ filter: `drop-shadow(0 1px 3px ${meta.glow})` }}
    >
      <defs>
        <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={meta.ringFrom} />
          <stop offset="100%" stopColor={meta.ringTo} />
        </linearGradient>
      </defs>

      {sealTier === 'pro' && (
        <>
          <polygon
            points="12,1.5 21,6.75 21,17.25 12,22.5 3,17.25 3,6.75"
            fill={meta.coreBg}
            stroke={`url(#${gradId})`}
            strokeWidth="2"
          />
          <polygon
            points="12,5.2 17.8,8.6 17.8,15.4 12,18.8 6.2,15.4 6.2,8.6"
            fill={`url(#${gradId})`}
            opacity="0.22"
          />
          <path
            d="M9.5 16V8.2H12.9C14.45 8.2 15.4 9.05 15.4 10.4C15.4 11.75 14.45 12.6 12.9 12.6H11.25V16H9.5ZM11.25 11.15H12.65C13.3 11.15 13.68 10.85 13.68 10.4C13.68 9.95 13.3 9.65 12.65 9.65H11.25V11.15Z"
            fill={meta.accent}
          />
        </>
      )}

      {sealTier === 'plus' && (
        <>
          <rect
            x="3.2"
            y="3.2"
            width="17.6"
            height="17.6"
            rx="5.2"
            fill={meta.coreBg}
            stroke={`url(#${gradId})`}
            strokeWidth="2"
          />
          <path
            d="M12 6.6V17.4M6.6 12H17.4"
            stroke={`url(#${gradId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="1.7" fill={meta.accent} />
        </>
      )}

      {sealTier === 'max' && (
        <>
          <path
            d="M12 1.6L15.1 4.2L19.1 4.9L19.8 8.9L22.4 12L19.8 15.1L19.1 19.1L15.1 19.8L12 22.4L8.9 19.8L4.9 19.1L4.2 15.1L1.6 12L4.2 8.9L4.9 4.9L8.9 4.2L12 1.6Z"
            fill={meta.coreBg}
            stroke={`url(#${gradId})`}
            strokeWidth="1.9"
          />
          <path
            d="M7.6 15.6L9.1 9.4L12 12.6L14.9 9.4L16.4 15.6H7.6Z"
            fill={`url(#${gradId})`}
          />
          <circle cx="12" cy="7.4" r="1.2" fill={meta.accent} />
        </>
      )}
    </svg>
  );

  if (!showLabel) {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 ${className}`.trim()}
        title={meta.label}
        data-plan-seal={sealTier}
      >
        {svg}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-extrabold tracking-wider uppercase shrink-0 select-none ${className}`.trim()}
      style={{
        backgroundColor: meta.pillBg,
        borderColor: meta.pillBorder,
        color: meta.pillText,
      }}
      title={meta.label}
      data-plan-seal={sealTier}
    >
      {svg}
      <span>{meta.shortLabel}</span>
    </span>
  );
});

export default PlanSeal;
