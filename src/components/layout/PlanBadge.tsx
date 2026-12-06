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

/**
 * Header / Sidebar / Drawer plan seal wrapper backed by UserBadges.
 * - Free users show nothing.
 * - Pro / Plus / Max users show their PlanSeal (Admins/SuperAdmins show Max).
 * - Examiners optionally show ExaminerBadge after PlanSeal when `showExaminerBadge` is true.
 */
export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge({
  plan,
  compact = false,
  showExaminerBadge = false,
  className = '',
  size = 'sm',
}) {
  const { user, isGuest, isAdmin, isSuperAdmin, isExaminer } = useAuth();
  const effectivePlan = useEffectivePlan();

  if (plan !== undefined) {
    return (
      <UserBadges
        preferExplicitProps
        planTier={plan}
        isExaminer={false}
        size={SIZE_TO_PX[size]}
        showLabels={!compact}
        className={className}
      />
    );
  }

  if (isGuest || !user) return null;
  if (effectivePlan.loading && !effectivePlan.planLoaded) return null;

  return (
    <UserBadges
      preferExplicitProps
      planTier={effectivePlan.subscriptionPlan}
      isAdmin={Boolean(isAdmin || isSuperAdmin)}
      isExaminer={showExaminerBadge ? isExaminer : false}
      size={SIZE_TO_PX[size]}
      showLabels={!compact}
      className={className}
    />
  );
});

export default PlanBadge;
