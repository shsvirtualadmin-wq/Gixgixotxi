import {
  getSubscriptionPlan,
  isExaminerUser,
  isSuperAdminUser,
  normalizePlanTier,
  type PlanLikeUser,
  type PlanTier,
} from './planTier';

export type PaidPlanSealTier = 'pro' | 'plus' | 'max';

export interface UserBadgeInput {
  /** Direct plan tier ('free' | 'pro' | 'plus' | 'max') when explicitly known. */
  planTier?: PlanTier | string | null;
  /** Optional live user/profile object used to derive real paid plan & examiner status. */
  user?: (PlanLikeUser & {
    isExaminer?: boolean | null;
    isAdmin?: boolean | null;
    isAnonymous?: boolean | null;
  }) | null;
  /** Role string (used to detect admin -> Max seal, or captain/examiner -> ExaminerBadge). */
  role?: string | null;
  /** Explicit admin/superadmin flag (renders Max seal; NEVER grants ExaminerBadge). */
  isAdmin?: boolean;
  /** Explicit Examiner flag (strictly isolated from admin/plan). */
  isExaminer?: boolean;
  /** Explicit Guest flag (guests never display badges). */
  isGuest?: boolean;
  /** Legacy numeric Plus badge ID — used ONLY as fallback when no live user object is available. */
  plusBadgeId?: number | string | null;
  /** Legacy Pro badge design string — used ONLY as fallback when no live user object is available. */
  proBadgeDesign?: string | null;
}

export interface ResolvedUserBadges {
  /** Active paid plan seal ('pro' | 'plus' | 'max') or null for Free/Guest/Bot. */
  planTier: PaidPlanSealTier | null;
  /** True ONLY when the user currently holds the Boardly Examiner role. */
  isExaminer: boolean;
  /** True when the user is Admin or SuperAdmin. */
  isAdmin: boolean;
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

function isBotOrGuestUser(input: UserBadgeInput): boolean {
  if (input.isGuest) return true;
  const u = input.user;
  if (u?.isAnonymous) return true;
  if (u?.isGuest || (u?.uid && String(u.uid).startsWith('guest_'))) return true;
  const roleStr = String(input.role ?? u?.role ?? '').trim().toLowerCase();
  return roleStr === 'guest' || roleStr === 'bot';
}

/**
 * Single source of truth for resolving a user's badges across every Boardly screen
 * (Profile header, Posts, Comments, Examiner/Admin lists, Leaderboards, Chat, Sidebar).
 *
 * Rules:
 * 1. Guests, anonymous users, and bots NEVER show badges.
 * 2. Plan Seal reflects ONLY the user's real active paid plan ('pro' | 'plus' | 'max'),
 *    or 'max' for Admin/SuperAdmin. Being an Examiner does NOT add a Pro badge unless
 *    the user actually has an active paid Pro plan.
 * 3. Examiner Badge renders strictly when the user currently holds the Boardly Examiner role
 *    (role 'examiner'/'captain' or isExaminer/isCaptain/captainStatus active).
 * 4. An Examiner on a paid plan shows BOTH their real paid Plan Seal AND the Examiner Badge.
 */
export function resolveUserBadges(
  input: UserBadgeInput | null | undefined,
  nowMs: number = Date.now()
): ResolvedUserBadges {
  if (!input || isBotOrGuestUser(input)) {
    return { planTier: null, isExaminer: false, isAdmin: false };
  }

  const u = input.user;

  const isAdmin = Boolean(
    input.isAdmin === true ||
      (input.isAdmin !== false &&
        (isAdminRoleValue(input.role) || isSuperAdminUser(u)))
  );

  const isExaminer =
    typeof input.isExaminer === 'boolean'
      ? input.isExaminer
      : Boolean(isExaminerRoleValue(input.role) || isExaminerUser(u));

  let planTier: PaidPlanSealTier | null = null;

  if (isAdmin) {
    planTier = 'max';
  } else if (input.planTier !== undefined && input.planTier !== null && input.planTier !== '') {
    const normalized = normalizePlanTier(input.planTier);
    planTier = normalized === 'free' ? null : normalized;
  } else if (u) {
    const derived = getSubscriptionPlan(u, nowMs);
    planTier = derived === 'free' ? null : derived;
  } else {
    // Legacy fallback ONLY when no live user object and no explicit planTier were supplied
    if (input.plusBadgeId !== null && input.plusBadgeId !== undefined && input.plusBadgeId !== '') {
      const num = Number(input.plusBadgeId);
      if (Number.isFinite(num) && num > 0) {
        planTier = 'plus';
      }
    }
    if (!planTier && typeof input.proBadgeDesign === 'string' && input.proBadgeDesign.trim().length > 0) {
      const clean = input.proBadgeDesign.trim().toLowerCase();
      if (clean !== 'none' && clean !== 'null' && clean !== 'false') {
        if (clean.startsWith('max')) planTier = 'max';
        else if (clean.startsWith('plus')) planTier = 'plus';
        else planTier = 'pro';
      }
    }
  }

  return { planTier, isExaminer, isAdmin };
}

export function resolveUserBadgePlanTier(
  props: UserBadgeInput,
  nowMs: number = Date.now()
): PaidPlanSealTier | null {
  return resolveUserBadges(props, nowMs).planTier;
}
