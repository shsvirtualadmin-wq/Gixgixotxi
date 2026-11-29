import React from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';

export type PlanBadgeTier = 'free' | 'pro' | 'plus';

export interface PlanBadgeProps {
  /**
   * Optional explicit tier override ('free' | 'pro' | 'plus').
   * When omitted, reads the real signed-in user's effective plan automatically.
   */
  plan?: PlanBadgeTier | string | null;
  className?: string;
  /** Play the entrance pop animation (default: true). */
  animateEntrance?: boolean;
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
 * Single shared Boardly PlanBadge component matching Boardly_Dashboard.html:
 * - Free / Guest: renders nothing.
 * - Pro (#ff3b43) & Plus (#e6a800): 26px dot-matrix pill (dark in light mode, inverted light in dark mode),
 *   subtle accent border, 7px pulsing glowing dot, and Doto 14px weight-900 label.
 * - Zero gradients, zero star/bolt icons, zero shine animation, zero corner fold.
 */
export const PlanBadge: React.FC<PlanBadgeProps> = React.memo(function PlanBadge({
  plan,
  className = '',
  animateEntrance = true,
}) {
  const { isGuest } = useAuth();
  const effectivePlan = useEffectivePlan();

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

  const isPlus = tier === 'plus';

  return (
    <span
      className={`bpb ${isPlus ? 'bpb--plus' : 'bpb--pro'}${animateEntrance ? ' bpb--pop' : ''}${
        className ? ` ${className}` : ''
      }`}
      aria-label={isPlus ? 'Boardly Plus plan' : 'Boardly Pro plan'}
    >
      <i className="bpb-dot" aria-hidden="true" />
      <b className="bpb-label">{isPlus ? 'PLUS' : 'PRO'}</b>
    </span>
  );
});

export default PlanBadge;
