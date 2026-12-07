import React from 'react';
import { PlanSeal, type PaidPlanSealTier } from './PlanSeal';
import { ExaminerBadge } from './ExaminerBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useLiveUserProfile } from '@/hooks/useLiveUserProfile';
import type { PlanLikeUser, PlanTier } from '@/lib/planTier';
import { SafeComponentBoundary } from './SafeComponentBoundary';
import {
  isAdminRoleValue,
  isExaminerRoleValue,
  resolveUserBadgePlanTier,
  resolveUserBadges,
  type ResolvedUserBadges,
  type UserBadgeInput,
} from '@/lib/userBadges';

export {
  isAdminRoleValue,
  isExaminerRoleValue,
  resolveUserBadgePlanTier,
  resolveUserBadges,
  type PaidPlanSealTier,
  type ResolvedUserBadges,
  type UserBadgeInput,
};

export interface UserBadgesProps {
  /**
   * When provided (and `preferExplicitProps` is not true), badges are resolved at display time
   * from the user's current live plan & role — ignoring stale denormalized post/comment fields.
   */
  uid?: string | null;
  /** When true, always resolve from passed props instead of live UID lookup (e.g. admin edit preview). */
  preferExplicitProps?: boolean;
  /** Direct plan tier ('free' | 'pro' | 'plus' | 'max') when explicitly known. */
  planTier?: PlanTier | string | null;
  /** Optional user/profile object used to derive real paid plan & examiner status. */
  user?: (PlanLikeUser & {
    isExaminer?: boolean | null;
    isAdmin?: boolean | null;
    isAnonymous?: boolean | null;
  }) | null;
  /** Legacy numeric Plus badge ID (fallback only when no live user object is available). */
  plusBadgeId?: number | string | null;
  /** Legacy Pro badge design string (fallback only when no live user object is available). */
  proBadgeDesign?: string | null;
  /** Role string (used to detect admin -> Max seal, or captain/examiner -> ExaminerBadge). */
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

function renderBadgeElements(
  resolved: ResolvedUserBadges,
  size: number | 'xs' | 'sm' | 'md' | 'lg',
  showLabels: boolean,
  className: string
): React.ReactElement | null {
  if (!resolved.planTier && !resolved.isExaminer) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 shrink-0 align-middle ${className}`.trim()}
      data-user-badges="true"
    >
      {resolved.planTier && (
        <PlanSeal tier={resolved.planTier} size={size} showLabel={showLabels} />
      )}
      {resolved.isExaminer && <ExaminerBadge size={size} showLabel={showLabels} />}
    </span>
  );
}

function resolveBadgeSkeletonPx(size: number | 'xs' | 'sm' | 'md' | 'lg'): number {
  if (typeof size === 'number' && Number.isFinite(size) && size > 0) return size;
  switch (size) {
    case 'xs':
      return 15;
    case 'sm':
      return 18;
    case 'md':
      return 21;
    case 'lg':
      return 25;
    default:
      return 18;
  }
}

const OwnLiveUserBadges: React.FC<{
  isGuest: boolean;
  isAdmin: boolean;
  isExaminer: boolean;
  explicitExaminer?: boolean;
  size: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabels: boolean;
  className: string;
}> = React.memo(function OwnLiveUserBadges({
  isGuest,
  explicitExaminer,
  size,
  showLabels,
  className,
}) {
  const effectivePlan = useEffectivePlan();

  if (isGuest) return null;
  if (!effectivePlan || effectivePlan.badgeState === 'loading') {
    const px = resolveBadgeSkeletonPx(size);
    return (
      <span
        className={`inline-block rounded-full bg-[var(--border)]/70 animate-pulse shrink-0 align-middle ${className}`.trim()}
        style={
          showLabels
            ? { width: `${Math.max(44, Math.round(px * 2.6))}px`, height: `${Math.max(20, px + 4)}px` }
            : { width: `${px}px`, height: `${px}px` }
        }
        data-plan-badge-skeleton="true"
        aria-hidden="true"
      />
    );
  }

  const resolved = resolveUserBadges({
    planTier: effectivePlan.badgePlanTier ?? null,
    isAdmin: Boolean(effectivePlan.badgeIsAdmin),
    isExaminer:
      typeof explicitExaminer === 'boolean'
        ? explicitExaminer
        : Boolean(effectivePlan.badgeIsExaminer),
  });

  return renderBadgeElements(resolved, size, showLabels, className);
});

const OtherLiveUserBadges: React.FC<{
  uid: string;
  fallbackUser?: UserBadgesProps['user'];
  explicitExaminer?: boolean;
  size: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabels: boolean;
  className: string;
}> = React.memo(function OtherLiveUserBadges({
  uid,
  fallbackUser,
  explicitExaminer,
  size,
  showLabels,
  className,
}) {
  const { profile: liveProfile, loaded } = useLiveUserProfile(uid);

  if (liveProfile) {
    const resolved = resolveUserBadges({
      user: liveProfile,
      isExaminer: explicitExaminer === true ? true : undefined,
    });
    return renderBadgeElements(resolved, size, showLabels, className);
  }

  // Wait for live profile rather than flashing stale denormalized post/comment badges
  if (!loaded) return null;

  if (fallbackUser) {
    const resolved = resolveUserBadges({
      user: fallbackUser,
      isExaminer: explicitExaminer === true ? true : undefined,
    });
    return renderBadgeElements(resolved, size, showLabels, className);
  }

  if (explicitExaminer === true) {
    return renderBadgeElements(
      { planTier: null, isExaminer: true, isAdmin: false },
      size,
      showLabels,
      className
    );
  }

  return null;
});

const LiveUserBadges: React.FC<{
  uid: string;
  fallbackUser?: UserBadgesProps['user'];
  explicitExaminer?: boolean;
  size: number | 'xs' | 'sm' | 'md' | 'lg';
  showLabels: boolean;
  className: string;
}> = React.memo(function LiveUserBadges({
  uid,
  fallbackUser,
  explicitExaminer,
  size,
  showLabels,
  className,
}) {
  const authCtx = useAuth();
  const authUser = authCtx?.user ?? null;
  const isGuest = Boolean(authCtx?.isGuest);
  const isAdmin = Boolean(authCtx?.isAdmin);
  const isSuperAdmin = Boolean(authCtx?.isSuperAdmin);
  const isExaminer = Boolean(authCtx?.isExaminer);
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';

  if (!cleanUid || cleanUid === 'anonymous' || cleanUid.startsWith('guest_')) {
    return null;
  }

  if (authUser?.uid && authUser.uid === cleanUid) {
    return (
      <OwnLiveUserBadges
        isGuest={Boolean(isGuest)}
        isAdmin={Boolean(isAdmin || isSuperAdmin)}
        isExaminer={Boolean(isExaminer)}
        explicitExaminer={explicitExaminer}
        size={size}
        showLabels={showLabels}
        className={className}
      />
    );
  }

  return (
    <OtherLiveUserBadges
      uid={cleanUid}
      fallbackUser={fallbackUser}
      explicitExaminer={explicitExaminer}
      size={size}
      showLabels={showLabels}
      className={className}
    />
  );
});

/**
 * Single canonical badge renderer across Boardly.
 *
 * Rules:
 * 1. Plan Seal renders first (Pro / Plus / Max for real active paid plans; Free renders nothing; Admin/SuperAdmin renders Max).
 * 2. Examiner Badge renders strictly AFTER the Plan Seal ONLY when the user holds the Boardly Examiner role
 *    (never auto-granted to Admins or paid plans, and Examiner role never adds a fake Pro badge).
 * 3. When `uid` is passed, badges are resolved at display time from the user's current live plan & role.
 */
const UserBadgesInner: React.FC<UserBadgesProps> = React.memo(function UserBadgesInner({
  uid,
  preferExplicitProps = false,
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
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';

  if (cleanUid && !preferExplicitProps) {
    return (
      <LiveUserBadges
        uid={cleanUid}
        fallbackUser={user}
        explicitExaminer={isExaminer}
        size={size}
        showLabels={showLabels}
        className={className}
      />
    );
  }

  const resolved = resolveUserBadges({
    planTier,
    user,
    plusBadgeId,
    proBadgeDesign,
    role,
    isAdmin,
    isExaminer,
  });

  return renderBadgeElements(resolved, size, showLabels, className);
});

export const UserBadges: React.FC<UserBadgesProps> = React.memo(function UserBadges(props) {
  return (
    <SafeComponentBoundary name="UserBadges" fallback={null} resetKey={props.uid ?? null}>
      <UserBadgesInner {...props} />
    </SafeComponentBoundary>
  );
});

export default UserBadges;
