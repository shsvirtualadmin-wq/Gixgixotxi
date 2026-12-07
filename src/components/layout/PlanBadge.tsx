import React from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { UserBadges } from '@/components/ui/UserBadges';
import type { PlanTier } from '@/lib/planTier';

export type PlanBadgeTier = PlanTier;

export interface PlanBadgeProps {
  /** Optional explicit tier override ('free' | 'pro' | 'plus' | 'max'). */
  plan?: PlanBadgeTier | string | null;
  /** Compact mode renders icon seals without text labels. */
  compact?: boolean;
  /** When true, also renders ExaminerBadge after PlanSeal if current user is a Boardly Examiner. */
  showExaminerBadge?: boolean;
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_TO_PX: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 15,
  sm: 18,
  md: 21,
  lg: 25,
};

export const PlanBadgeSkeleton: React.FC<{
  compact?: boolean;
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}> = React.memo(function PlanBadgeSkeleton({ compact = false, size = 'sm', className = '' }) {
  const px =
    typeof size === 'number' && Number.isFinite(size) && size > 0
      ? size
      : SIZE_TO_PX[size as 'xs' | 'sm' | 'md' | 'lg'] ?? 18;

  if (compact) {
    return (
      <span
        className={`inline-block rounded-full bg-[var(--border)]/70 animate-pulse shrink-0 align-middle ${className}`.trim()}
        style={{ width: `${px}px`, height: `${px}px` }}
        data-plan-badge-skeleton="true"
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className={`inline-block rounded-full bg-[var(--border)]/70 animate-pulse shrink-0 align-middle ${className}`.trim()}
      style={{ width: `${Math.max(44, Math.round(px * 2.6))}px`, height: `${Math.max(20, px + 4)}px` }}
      data-plan-badge-skeleton="true"
      aria-hidden="true"
    />
  );
});

import { SafeComponentBoundary } from '@/components/ui/SafeComponentBoundary';

/**
 * Header / Sidebar / Drawer plan seal wrapper backed by UserBadges.
 * - Renders immediately from localStorage cache on load when available.
 * - Shows a neutral skeleton when no cache exists and Firestore profile hasn't arrived yet.
 * - Never renders a default tier (e.g. "PRO") before profile data resolves.
 * - Free users show nothing once resolved; Pro / Plus / Max users show their PlanSeal (Admins/SuperAdmins show Max).
 * - Examiners optionally show ExaminerBadge after PlanSeal when `showExaminerBadge` is true.
 */
const PlanBadgeInner: React.FC<PlanBadgeProps> = React.memo(function PlanBadgeInner({
  plan,
  compact = false,
  showExaminerBadge = false,
  className = '',
  size = 'sm',
}) {
  const authCtx = useAuth();
  const user = authCtx?.user ?? null;
  const isGuest = Boolean(authCtx?.isGuest);
  const authStatus = authCtx?.authStatus ?? 'loading';
  const effectivePlan = useEffectivePlan();
  const px = SIZE_TO_PX[size] ?? 18;

  if (plan !== undefined) {
    return (
      <UserBadges
        preferExplicitProps
        planTier={plan}
        isExaminer={false}
        size={px}
        showLabels={!compact}
        className={className}
      />
    );
  }

  if (isGuest) return null;
  if (authStatus === 'unauthenticated' && !user) return null;

  const badgeState = effectivePlan?.badgeState ?? 'loading';
  if (badgeState === 'loading') {
    return <PlanBadgeSkeleton compact={compact} size={size} className={className} />;
  }

  return (
    <UserBadges
      preferExplicitProps
      planTier={effectivePlan?.badgePlanTier ?? null}
      isAdmin={Boolean(effectivePlan?.badgeIsAdmin)}
      isExaminer={showExaminerBadge ? Boolean(effectivePlan?.badgeIsExaminer) : false}
      size={px}
      showLabels={!compact}
      className={className}
    />
  );
});

export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge(props) {
  return (
    <SafeComponentBoundary name="PlanBadge" fallback={null}>
      <PlanBadgeInner {...props} />
    </SafeComponentBoundary>
  );
});

export default PlanBadge;
