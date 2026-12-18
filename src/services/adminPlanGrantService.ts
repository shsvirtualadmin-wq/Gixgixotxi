import { Timestamp } from 'firebase/firestore';
import { fetchVerifiedAdminMutation } from './adminVerificationService';
import type { RequestAdminVerification } from '@/lib/verifiedAdminMutation';
import type { UserProfile } from '@/types';
import type { PlanTier } from '@/lib/planTier';

export class AdminPlanConflict extends Error {}

export async function saveVerifiedAdminPlan(input: {
  student: UserProfile;
  plan: PlanTier;
  expectedPlan: PlanTier;
  expiresAtMs: number | null;
  billingCycle: 'monthly' | 'annual' | 'custom' | null;
}, prompt?: RequestAdminVerification): Promise<{ profile: UserProfile; email: 'queued' | 'failed' | 'skipped'; emailReason?: string }> {
  const { response, body } = await fetchVerifiedAdminMutation(
    `/api/admin/users/${encodeURIComponent(input.student.uid)}/plan`,
    {
      plan: input.plan, expectedPlan: input.expectedPlan, expiresAtMs: input.expiresAtMs,
      billingCycle: input.billingCycle, requestId: crypto.randomUUID(),
    },
    prompt,
  );
  if (response.status === 409) throw new AdminPlanConflict(body?.error);
  if (!response.ok || !body?.ok || body.user?.uid !== input.student.uid || body.user.plan !== input.plan ||
      body.user.planExpiresAtMs !== input.expiresAtMs || body.user.billingCycle !== input.billingCycle) {
    throw new Error(body?.error || 'The server did not verify the student’s new plan.');
  }
  const plan = input.plan;
  const billingCycle = input.billingCycle;
  const paid = plan !== 'free';
  const expires = input.expiresAtMs ? Timestamp.fromMillis(input.expiresAtMs) : null;
  const id = paid ? `${plan}_${billingCycle === 'annual' ? 'annual' : 'monthly'}` : null;
  return {
    email:body.email === 'queued' || body.email === 'failed' ? body.email : 'skipped',
    emailReason: typeof body.emailReason === 'string' ? body.emailReason : undefined,
    profile:{
      ...input.student, plan, planTier:plan, planId:id, billingCycle,
      planExpiresAt:expires, premiumExpiresAt:expires, premiumSource:paid ? 'admin_override' : null,
      isPremium:paid, isPro:plan==='pro', isPlus:plan==='plus', isMax:plan==='max',
      proUntil:plan==='pro' ? expires : null, proPlanId:plan==='pro' ? id : null,
      plusUntil:plan==='plus' ? expires : null, plusPlanId:plan==='plus' ? id : null,
      maxUntil:plan==='max' ? expires : null, maxPlanId:plan==='max' ? id : null,
    },
  };
}
