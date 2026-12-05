import React, { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan, warnIfPlanSourcesDisagree } from '@/hooks/useEffectivePlan';
import { usePlusBadge } from '@/contexts/PlusBadgeContext';
import { useProBadge } from '@/contexts/ProBadgeContext';

export type PlanBadgeTier = 'free' | 'pro' | 'plus';

export interface PlanBadgeProps {
  /**
   * Optional explicit tier override ('free' | 'pro' | 'plus').
   * When omitted, reads strictly from the signed-in user's live profile record via useEffectivePlan().
   */
  plan?: PlanBadgeTier | string | null;
  /** When true, renders the canonical Free pill for free users; otherwise returns null for free tier in compact headers. */
  showFree?: boolean;
  className?: string;
  /** Size variant for the shared badge component (default: 'sm' for header/sidebar alignment). */
  size?: 'sm' | 'md' | 'lg';
}

function normalizeTier(raw?: string | null): PlanBadgeTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'plus' || val === 'boardly_plus' || val === 'boardly plus') {
    return 'plus';
  }
  if (val === 'pro' || val === 'boardly_pro' || val === 'boardly pro' || val === 'premium') {
    return 'pro';
  }
  return 'free';
}

const SIZE_DIMENSIONS: Record<'sm' | 'md' | 'lg', { height: number; minWidth: number; fontSize: number; iconSize: number; px: number; gap: number }> = {
  sm: { height: 22, minWidth: 58, fontSize: 10.5, iconSize: 11, px: 8, gap: 4 },
  md: { height: 26, minWidth: 66, fontSize: 11.5, iconSize: 12, px: 10, gap: 5 },
  lg: { height: 30, minWidth: 76, fontSize: 12.5, iconSize: 14, px: 12, gap: 6 },
};

function StarIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M8 1.2l2.06 4.18 4.61.67-3.34 3.25.79 4.59L8 11.72 3.88 13.89l.79-4.59L1.33 6.05l4.61-.67L8 1.2z" />
    </svg>
  );
}

function CrownIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M1.8 12.2h12.4l.9-7-3.7 2.5L8 3.2 4.6 7.7.9 5.2l.9 7zm.7 1.3h11v1.2h-11v-1.2z" />
    </svg>
  );
}

/**
 * Single canonical PlanBadge used everywhere (AppHeader, DashboardSidebar, Profile menu, Commons, Settings).
 *
 * Rules:
 * 1. Single source of truth: reads the current subscription plan strictly from useEffectivePlan()
 *    (backed by the user's live Firestore users/{uid} profile record).
 * 2. Neutral placeholder of identical size while the live plan is still loading — never renders a fallback like "Pro".
 * 3. One consistent design per plan (Free, Plus, Pro) everywhere — Plus keeps the pink/red gradient pill with the star.
 *    Never swaps styles between loading, pull-to-refresh, or page reload.
 * 4. Logs a console warning if badge contexts disagree with the live profile plan.
 */
export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge({
  plan,
  showFree = false,
  className = '',
  size = 'sm',
}) {
  const { user, authStatus, isGuest } = useAuth();
  const effectivePlan = useEffectivePlan();
  const { isActivePlus: plusCtxActive, known: plusCtxKnown } = usePlusBadge();
  const { isActivePro: proCtxActive, known: proCtxKnown } = useProBadge();

  const dims = SIZE_DIMENSIONS[size];

  // Log console warning if badge contexts disagree with the live profile plan
  useEffect(() => {
    if (plan !== undefined || !user?.uid || isGuest || !effectivePlan.planLoaded) return;
    if (plusCtxKnown && plusCtxActive && effectivePlan.plan !== 'plus') {
      warnIfPlanSourcesDisagree({
        uid: user.uid,
        livePlan: effectivePlan.plan,
        sourceName: 'PlusBadgeContext',
        otherPlan: 'plus',
      });
    }
    if (proCtxKnown && proCtxActive && effectivePlan.plan === 'free') {
      warnIfPlanSourcesDisagree({
        uid: user.uid,
        livePlan: effectivePlan.plan,
        sourceName: 'ProBadgeContext',
        otherPlan: 'pro',
      });
    }
  }, [
    plan,
    user?.uid,
    isGuest,
    effectivePlan.planLoaded,
    effectivePlan.plan,
    plusCtxKnown,
    plusCtxActive,
    proCtxKnown,
    proCtxActive,
  ]);

  const isLoadingLivePlan =
    plan === undefined &&
    !isGuest &&
    (authStatus === 'loading' || effectivePlan.loading || !effectivePlan.planLoaded) &&
    Boolean(user?.uid || authStatus === 'loading');

  // Neutral placeholder of the exact same size while live plan loads — never show a fallback plan
  if (isLoadingLivePlan) {
    return (
      <span
        aria-hidden="true"
        data-plan-badge="loading"
        data-plan-badge-size={size}
        style={{
          height: dims.height,
          minWidth: dims.minWidth,
          width: dims.minWidth,
        }}
        className={`inline-flex items-center justify-center rounded-full shrink-0 bg-black/10 dark:bg-white/10 animate-pulse select-none ${className}`.trim()}
      />
    );
  }

  let tier: PlanBadgeTier = 'free';
  if (plan !== undefined) {
    tier = normalizeTier(plan);
  } else if (!isGuest && user?.uid) {
    tier = effectivePlan.plan;
  }

  if (tier === 'plus') {
    return (
      <span
        role="img"
        aria-label="Boardly Plus plan"
        title="Boardly Plus"
        data-plan-badge="plus"
        data-plan-badge-size={size}
        style={{
          height: dims.height,
          minWidth: dims.minWidth,
          paddingInline: dims.px,
          gap: dims.gap,
          fontSize: dims.fontSize,
          background: 'linear-gradient(135deg, #ff3377 0%, #d71921 100%)',
          color: '#ffffff',
          border: '1px solid rgba(255, 255, 255, 0.28)',
          boxShadow: '0 2px 8px rgba(215, 25, 33, 0.28)',
        }}
        className={`inline-flex items-center justify-center rounded-full shrink-0 font-bold tracking-[0.06em] uppercase leading-none whitespace-nowrap select-none dark-surface-preserve ${className}`.trim()}
      >
        <StarIcon size={dims.iconSize} />
        <span>PLUS</span>
      </span>
    );
  }

  if (tier === 'pro') {
    return (
      <span
        role="img"
        aria-label="Boardly Pro plan"
        title="Boardly Pro"
        data-plan-badge="pro"
        data-plan-badge-size={size}
        style={{
          height: dims.height,
          minWidth: dims.minWidth,
          paddingInline: dims.px,
          gap: dims.gap,
          fontSize: dims.fontSize,
          background: '#141416',
          color: '#ffffff',
          border: '1px solid rgba(215, 25, 33, 0.65)',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.2)',
        }}
        className={`inline-flex items-center justify-center rounded-full shrink-0 font-bold tracking-[0.06em] uppercase leading-none whitespace-nowrap select-none dark-surface-preserve ${className}`.trim()}
      >
        <span style={{ color: '#ff3b43', display: 'inline-flex' }}>
          <CrownIcon size={dims.iconSize} />
        </span>
        <span>PRO</span>
      </span>
    );
  }

  if (!showFree) {
    return null;
  }

  return (
    <span
      role="img"
      aria-label="Boardly Free plan"
      title="Free plan"
      data-plan-badge="free"
      data-plan-badge-size={size}
      style={{
        height: dims.height,
        minWidth: dims.minWidth,
        paddingInline: dims.px,
        gap: dims.gap,
        fontSize: dims.fontSize,
      }}
      className={`inline-flex items-center justify-center rounded-full shrink-0 font-semibold tracking-[0.05em] uppercase leading-none whitespace-nowrap select-none bg-black/[0.06] dark:bg-white/[0.09] text-neutral-700 dark:text-neutral-200 border border-black/10 dark:border-white/15 ${className}`.trim()}
    >
      <span>FREE</span>
    </span>
  );
});

export default PlanBadge;
