import React from 'react';
import { PlanSeal, type PaidPlanSealTier } from './PlanSeal';
import { ExaminerBadge } from './ExaminerBadge';
import { getPlan, normalizePlanTier, type PlanLikeUser, type PlanTier } from '@/lib/planTier';

export interface UserBadgesProps {
  /** Direct plan tier ('free' | 'pro' | 'plus' | 'max') when known. */
  planTier?: PlanTier | string | null;
  /** Optional user/profile object used to derive plan tier & examiner status. */
  user?: (PlanLikeUser & { isExaminer?: boolean | null; isAdmin?: boolean | null }) | null;
  /** Legacy numeric Plus badge ID from historical records (maps to 'plus' if no explicit tier). */
  plusBadgeId?: number | string | null;
  /** Legacy Pro badge design string from historical records (maps to 'pro' if no explicit tier). */
  proBadgeDesign?: string | null;
  /** Role string (used ONLY to detect admin -> Max seal, or captain/examiner -> ExaminerBadge). */
  role?: string | null;
  /** Explicit admin/superadmin flag (renders Max seal; NEVER grants ExaminerBadge). */
  isAdmin?: boolean;
  /** Explicit Examiner flag (strictly isolated from admin/plan). */
  isExaminer?: boolean;
  /** Seal size in px or token ('xs' | 'sm' | 'md' | 'lg'). */
  size?: number | 'xs' | 'sm' | 'md' | 'lg';
  /** Whether to show text pills beside icons (e.g. profile/header). */
  showLabels?: boolean;
  className?: string;
}

export function isExaminerRoleValue(role?: string | null): boolean {
  const clean = String(role || '').trim().toLowerCase();
  return (
    clean === 'captain' ||
    clean === 'examiner' ||
    clean === 'boardly_examiner' ||
    clean === 'boardly examiner' ||
    clean === 'nakama_captain' ||
    clean === 'nakama captain'
  );
}

export function isAdminRoleValue(role?: string | null): boolean {
  const clean = String(role || '').trim().toLowerCase();
  return clean === 'superadmin' || clean === 'super_admin' || clean === 'admin';
}

export function resolveUserBadgePlanTier(props: Pick<
  UserBadgesProps,
  'planTier' | 'user' | 'plusBadgeId' | 'proBadgeDesign' | 'role' | 'isAdmin'
>): PaidPlanSealTier | null {
  if (props.isAdmin || props.user?.isAdmin || props.user?.isSuperAdmin || props.user?.isSuperAdminClaim) {
    return 'max';
  }
  if (isAdminRoleValue(props.role) || isAdminRoleValue(props.user?.role)) {
    return 'max';
  }

  if (props.planTier) {
    const normalized = normalizePlanTier(props.planTier);
    if (normalized !== 'free') return normalized;
  }

  if (props.user) {
    const derived = getPlan(props.user);
    if (derived !== 'free') return derived;
  }

  if (props.plusBadgeId !== null && props.plusBadgeId !== undefined && props.plusBadgeId !== '') {
    const num = Number(props.plusBadgeId);
    if (Number.isFinite(num) && num > 0) return 'plus';
  }

  if (typeof props.proBadgeDesign === 'string' && props.proBadgeDesign.trim().length > 0) {
    const clean = props.proBadgeDesign.trim().toLowerCase();
    if (clean !== 'none' && clean !== 'null' && clean !== 'false') {
      if (clean.startsWith('max')) return 'max';
      if (clean.startsWith('plus')) return 'plus';
      return 'pro';
    }
  }

  return null;
}

/**
 * Single canonical badge renderer across Boardly.
 *
 * Rules:
 * 1. Plan Seal renders first (Pro / Plus / Max; Free renders nothing; Admin/SuperAdmin renders Max).
 * 2. Examiner Badge renders strictly AFTER the Plan Seal ONLY when the user holds the Boardly Examiner role
 *    (never auto-granted to Admins or paid plan tiers).
 * 3. Zero other badges (no custom role pills, no legacy Pro/Plus badges, no achievement badges).
 */
export const UserBadges: React.FC<UserBadgesProps> = React.memo(function UserBadges({
  planTier,
  user,
  plusBadgeId,
  proBadgeDesign,
  role,
  isAdmin,
  isExaminer,
  size = 18,
  showLabels = false,
  className = '',
}) {
  const sealTier = resolveUserBadgePlanTier({
    planTier,
    user,
    plusBadgeId,
    proBadgeDesign,
    role,
    isAdmin,
  });

  const showExaminer =
    typeof isExaminer === 'boolean'
      ? isExaminer
      : Boolean(
          user?.isExaminer === true ||
            user?.isCaptain === true ||
            isExaminerRoleValue(role) ||
            isExaminerRoleValue(user?.role)
        );

  if (!sealTier && !showExaminer) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 shrink-0 align-middle ${className}`.trim()}
      data-user-badges="true"
    >
      {sealTier && <PlanSeal tier={sealTier} size={size} showLabel={showLabels} />}
      {showExaminer && <ExaminerBadge size={size} showLabel={showLabels} />}
    </span>
  );
});

export default UserBadges;
