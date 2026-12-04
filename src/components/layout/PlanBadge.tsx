import React from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { usePlusBadge } from '@/contexts/PlusBadgeContext';
import { useProBadge } from '@/contexts/ProBadgeContext';
import { PlusBadge } from '@/components/ui/PlusBadge';
import { ProBadge } from '@/components/ui/ProBadge';
import { DEFAULT_PLUS_BADGE_ID } from '@/lib/plusBadgeDesigns';
import { DEFAULT_PRO_BADGE_DESIGN } from '@/lib/proBadgeDesigns';

export type PlanBadgeTier = 'free' | 'pro' | 'plus';

export interface PlanBadgeProps {
  /**
   * Optional explicit tier override ('free' | 'pro' | 'plus').
   * When omitted, reads the real signed-in user's effective plan and chosen badge automatically.
   */
  plan?: PlanBadgeTier | string | null;
  className?: string;
  /** Play the entrance pop animation (default: true). */
  animateEntrance?: boolean;
  /** Size variant for the shared badge component (default: 'sm' for header/sidebar alignment). */
  size?: 'sm' | 'md' | 'lg';
}

function normalizeTier(raw?: string | null): PlanBadgeTier {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'plus' || val === 'boardly_plus' || val === 'boardly plus') {
    return 'plus';
  }
  if (val === 'pro' || val === 'boardly_pro' || val === 'boardly pro') {
    return 'pro';
  }
  return 'free';
}

/**
 * Shared header & sidebar PlanBadge wrapper:
 * - Delegates directly to the single shared <PlusBadge /> (for active Plus members)
 *   or <ProBadge /> (for active Pro / Nakama Captain members) using the user's saved customization.
 * - Free / Guest / hidden badge users render nothing.
 */
export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge({
  plan,
  className = '',
  size = 'sm',
}) {
  const { isGuest } = useAuth();
  const effectivePlan = useEffectivePlan();
  const { effectivePlusBadgeId, plusBadgeVisible } = usePlusBadge();
  const { effectiveProBadge, settings: proSettings } = useProBadge();

  let tier: PlanBadgeTier = 'free';
  if (plan !== undefined) {
    tier = normalizeTier(plan);
  } else if (!isGuest) {
    if (effectivePlan.isPlus || effectivePlan.plan === 'plus') {
      tier = 'plus';
    } else if (effectivePlan.isPro || effectivePlan.plan === 'pro') {
      tier = 'pro';
    }
  }

  if (tier === 'free') {
    return null;
  }

  if (tier === 'plus') {
    // Explicit override (e.g. static showcase) renders canonical default badge; live user respects saved choice + visibility
    if (plan === undefined) {
      if (!plusBadgeVisible) return null;
      return (
        <PlusBadge
          id={effectivePlusBadgeId}
          entitled={true}
          visible={plusBadgeVisible}
          fallbackToDefault={true}
          size={size}
          priority
          className={`shrink-0 ${className}`.trim()}
        />
      );
    }
    return (
      <PlusBadge
        id={DEFAULT_PLUS_BADGE_ID}
        entitled={true}
        visible={true}
        fallbackToDefault={true}
        size={size}
        priority
        className={`shrink-0 ${className}`.trim()}
      />
    );
  }

  if (plan === undefined) {
    if (!proSettings.visible) return null;
    return (
      <ProBadge
        design={effectiveProBadge || DEFAULT_PRO_BADGE_DESIGN}
        size={size}
        priority
        className={`shrink-0 ${className}`.trim()}
      />
    );
  }

  return (
    <ProBadge
      design={DEFAULT_PRO_BADGE_DESIGN}
      size={size}
      priority
      className={`shrink-0 ${className}`.trim()}
    />
  );
});

export default PlanBadge;
