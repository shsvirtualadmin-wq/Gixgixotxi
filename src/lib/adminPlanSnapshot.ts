import type { UserProfile } from '../types';
import { getSubscriptionPlan } from './planTier';

// Directory rows may be cached or supplemented by D1. Replace all plan fields,
// including absent ones, without overwriting directory-only identity or 2FA data.
export function withSavedPlan(row: UserProfile, saved: Partial<UserProfile>, now = Date.now()): UserProfile {
  const plan = getSubscriptionPlan({ ...saved, uid: row.uid }, now);
  return {
    ...row, plan, planTier: plan,
    planId: saved.planId ?? null, billingCycle: saved.billingCycle ?? null,
    premiumSource: saved.premiumSource ?? null,
    isPremium: plan !== 'free', isPro: plan === 'pro', isPlus: plan === 'plus', isMax: plan === 'max',
    planExpiresAt: saved.planExpiresAt ?? null, premiumExpiresAt: saved.premiumExpiresAt ?? null,
    proUntil: saved.proUntil ?? null, proPlanId: saved.proPlanId ?? null,
    plusUntil: saved.plusUntil ?? null, plusPlanId: saved.plusPlanId ?? null,
    maxUntil: saved.maxUntil ?? null, maxPlanId: saved.maxPlanId ?? null,
  };
}
