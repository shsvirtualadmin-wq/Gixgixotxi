import type { PlanTier } from './planTier';

type VerifiedPlan = {
  effectiveTier: PlanTier;
  entitlementExpiresAtMs?: number | null;
  serverNowMs?: number;
  trial: { tier: PlanTier; active: boolean; expiresAt: number } | null;
};

/** The signed-in pricing check can confirm Max even before the live profile has it. */
export function resolveProfileMediaAccess(input: {
  ownRegisteredProfile: boolean;
  liveTier: PlanTier;
  liveLoaded: boolean;
  verified: VerifiedPlan | null;
  failed: boolean;
}): { tier: PlanTier; state: 'available' | 'locked' | 'checking' | 'unavailable' } {
  if (!input.ownRegisteredProfile) return { tier: 'free', state: 'locked' };
  if (input.liveTier !== 'free') return { tier: input.liveTier, state: 'available' };

  const status = input.verified;
  if (!input.failed && status?.effectiveTier === 'max') {
    const now = status.serverNowMs ?? Date.now();
    const end = status.trial?.active && status.trial.tier === 'max'
      ? status.trial.expiresAt
      : status.entitlementExpiresAtMs;
    if (end == null || end > now) return { tier: 'max', state: 'available' };
  }
  if (input.failed) return { tier: 'free', state: 'unavailable' };
  if (!input.liveLoaded || !status) return { tier: 'free', state: 'checking' };
  return { tier: 'free', state: 'locked' };
}
