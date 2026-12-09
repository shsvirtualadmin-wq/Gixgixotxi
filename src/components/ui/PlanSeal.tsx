import React from 'react';
import { BOARDLY_PLANS, type PlanTier } from '@/lib/planTier';

export type PaidPlanSealTier = 'pro' | 'plus' | 'max';

export interface PlanSealProps {
  tier?: PlanTier | string | null;
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

function normalizeSealTier(tier?: PlanTier | string | null): PaidPlanSealTier | null {
  const clean = String(tier || '').trim().toLowerCase();
  if (
    clean === 'max' ||
    clean === 'boardly_max' ||
    clean === 'boardly max' ||
    clean === 'max_monthly' ||
    clean === 'max_annual'
  ) {
    return 'max';
  }
  if (
    clean === 'plus' ||
    clean === 'boardly_plus' ||
    clean === 'boardly plus' ||
    clean === 'plus_monthly' ||
    clean === 'plus_annual'
  ) {
    return 'plus';
  }
  if (
    clean === 'pro' ||
    clean === 'boardly_pro' ||
    clean === 'boardly pro' ||
    clean === 'pro_monthly' ||
    clean === 'pro_annual' ||
    clean === 'premium'
  ) {
    return 'pro';
  }
  return null;
}

function resolvePx(size?: number | 'xs' | 'sm' | 'md' | 'lg'): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return size;
  switch (size) {
    case 'xs':
      return 16;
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
    pillBg: string;
    pillBorder: string;
    pillText: string;
  }
> = {
  pro: {
    label: BOARDLY_PLANS.pro.name,
    shortLabel: BOARDLY_PLANS.pro.shortName.toUpperCase(),
    pillBg: 'var(--seal-pro-bg)',
    pillBorder: 'var(--seal-pro-border)',
    pillText: 'var(--seal-pro-text)',
  },
  plus: {
    label: BOARDLY_PLANS.plus.name,
    shortLabel: BOARDLY_PLANS.plus.shortName.toUpperCase(),
    pillBg: 'var(--seal-plus-bg)',
    pillBorder: 'var(--seal-plus-border)',
    pillText: 'var(--seal-plus-text)',
  },
  max: {
    label: BOARDLY_PLANS.max.name,
    shortLabel: BOARDLY_PLANS.max.shortName.toUpperCase(),
    pillBg: 'var(--seal-max-bg)',
    pillBorder: 'var(--seal-max-border)',
    pillText: 'var(--seal-max-text)',
  },
};

function renderSealGlyph(tier: PaidPlanSealTier): React.ReactNode {
  if (tier === 'pro') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          className="boardly-seal-p"
          d="M4.5 15.5 L12 8 L19.5 15.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (tier === 'plus') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          className="boardly-seal-c2"
          d="M5 11 L12 4 L19 11"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="boardly-seal-c1"
          d="M5 20 L12 13 L19 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="boardly-seal-star"
        d="M12 0.8 L13.12 3.66 L16.19 3.84 L13.81 5.79 L14.59 8.76 L12 7.1 L9.41 8.76 L10.19 5.79 L7.81 3.84 L10.88 3.66 Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        className="boardly-seal-m3"
        d="M6 15.5 L12 11 L18 15.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="boardly-seal-m2"
        d="M6 19.5 L12 15 L18 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        className="boardly-seal-m1"
        d="M6 23.5 L12 19 L18 23.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Animated round plan seal matching boardly_plan_badges.html:
 * - Pro: mint gradient disc, slow spinning ring, bobbing chevron
 * - Plus: pink-magenta disc, medium ring, climbing double chevrons
 * - Max: electric indigo shifting disc, fast ring, orbiting dot, 3 climbing chevrons + star
 */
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

  const sealNode = (
    <span
      className={`boardly-seal boardly-seal--${sealTier}`}
      style={{ ['--s' as string]: `${px}px` }}
      role={showLabel ? undefined : 'img'}
      aria-label={showLabel ? undefined : meta.label}
      aria-hidden={showLabel ? true : undefined}
    >
      <i className="boardly-seal-ring" aria-hidden="true" />
      <i className="boardly-seal-disc" aria-hidden="true" />
      {renderSealGlyph(sealTier)}
      <i className="boardly-seal-shine" aria-hidden="true" />
      {sealTier === 'max' && <i className="boardly-seal-orbit" aria-hidden="true" />}
    </span>
  );

  if (!showLabel) {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 ${className}`.trim()}
        title={meta.label}
        data-plan-seal={sealTier}
      >
        {sealNode}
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
      {sealNode}
      <span>{meta.shortLabel}</span>
    </span>
  );
});

export default PlanSeal;
