import { AdminVerificationDialog } from './AdminVerificationDialog';
import { AdminVerificationCancelled } from '@/lib/verifiedAdminMutation';
import { useAdminVerificationPrompt } from '@/hooks/useAdminVerificationPrompt';
import { withSavedPlan } from '@/lib/adminPlanSnapshot';
import { AdminPlanConflict, saveVerifiedAdminPlan } from '@/services/adminPlanGrantService';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  X,
  AlertTriangle,
  Clock,
  Trash2,
  Shield,
  Lock,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type { UserProfile, UserRole, UserTwoFactorSummary } from '@/types';
import {
  updateUserOverride,
  deleteUserAccount,
  fetchUserRecentAttempts,
  getUserDisplayName,
  normalizeTwoFactorSummary,
  getCachedAdminUsersState,
  updateCachedAdminUser2fa,
  fetchAdminJsonWithRetry,
} from '@/services/adminService';
import { maskEmail } from '@/utils/privacy';
import { doc, getDocFromServer, Timestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { showApiToast } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  SYSTEM_ROLE_SELECTOR_ORDER,
  normalizeCanonicalRole,
  type CanonicalUserRole,
  type PermissionKey,
} from '@/constants/permissions';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { RequestAccessSheet } from './RequestAccessSheet';
import { getSubscriptionPlan, parsePlanExpiryMs, type PlanTier } from '@/lib/planTier';
import { BOARDLY_PLANS, PLANS } from '@/config/plans';
import { UserBadges, isExaminerRoleValue } from '@/components/ui/UserBadges';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { DotHeading, Pill, Skeleton } from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from './AdminThemeContext';
import { formatAuditActionLabel, formatRoleLabel, pluralize } from '@/utils/adminLabels';

export type UserOverrideSection = 'top' | 'plan' | 'role' | 'attempts' | 'security';

interface RecentAttemptItem {
  id: string;
  subject?: string;
  title?: string;
  score?: number;
  totalQuestions?: number;
}

interface UserOverrideDrawerProps {
  user: UserProfile | null;
  adminEmail: string;
  initialSection?: UserOverrideSection;
  initialTwoFactorStatus?: Partial<UserTwoFactorSummary> | null;
  onUpdate2faStatus?: (uid: string, status: UserTwoFactorSummary) => void;
  onUserUpdated?: (updatedUser: UserProfile) => void;
  onClose: () => void;
  onSuccess: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseExpiryDate(val: any): Date | null {
  if (!val) return null;
  if (typeof val.toDate === 'function') {
    return val.toDate();
  }
  if (typeof val.toMillis === 'function') {
    return new Date(val.toMillis());
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') {
    return new Date(val.seconds * 1000);
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
}

function formatPlanExpiry(plan?: string, planExpiresAt?: unknown): string {
  if (plan !== 'pro' && plan !== 'plus' && plan !== 'max') {
    return BOARDLY_PLANS.free.shortName;
  }
  const label = BOARDLY_PLANS[plan].shortName;
  const date = parseExpiryDate(planExpiresAt);
  if (!date) {
    return `${label} (Active)`;
  }
  const dateStr = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (date.getTime() < Date.now()) {
    return `${label} (Expired ${dateStr})`;
  }
  return `${label}, expires ${dateStr}`;
}

export function UserOverrideDrawer({
  user,
  adminEmail,
  initialSection = 'top',
  initialTwoFactorStatus,
  onUpdate2faStatus,
  onUserUpdated,
  onClose,
  onSuccess,
}: UserOverrideDrawerProps) {
  const { isSuperAdmin: authIsSuperAdmin, hasPermission, refreshActiveGrants } = useAuth();
  const { theme } = useAdminTheme();
  const glassEnabled = false;
  // SECURITY: SuperAdmin comes strictly from verified Firebase Auth custom claims (token.superAdmin === true)
  const isSuperAdmin = Boolean(authIsSuperAdmin);

  useBodyScrollLock(Boolean(user), 'user-override-drawer');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const planSectionRef = useRef<HTMLElement | null>(null);
  const roleSectionRef = useRef<HTMLElement | null>(null);
  const attemptsSectionRef = useRef<HTMLElement | null>(null);
  const securitySectionRef = useRef<HTMLElement | null>(null);
  const [activeJumpChip, setActiveJumpChip] = useState<UserOverrideSection>(initialSection || 'top');

  const scrollToSection = useCallback(
    (section: UserOverrideSection, behavior: ScrollBehavior = 'smooth') => {
      setActiveJumpChip(section);
      const container = scrollContainerRef.current;
      if (!container) return;
      if (section === 'top') {
        container.scrollTo({ top: 0, behavior });
        return;
      }
      const refMap: Record<Exclude<UserOverrideSection, 'top'>, HTMLElement | null> = {
        plan: planSectionRef.current,
        role: roleSectionRef.current,
        attempts: attemptsSectionRef.current,
        security: securitySectionRef.current,
      };
      const targetEl = refMap[section];
      if (targetEl) {
        targetEl.scrollIntoView({ behavior, block: 'start' });
      }
    },
    []
  );

  const canChangePlan = isSuperAdmin && hasPermission('users.plan', user?.uid);
  const canChangeRole = isSuperAdmin && hasPermission('users.role', user?.uid);
  const canSuspendUser = hasPermission('users.suspend', user?.uid);
  const canDeleteUser = hasPermission('users.delete', user?.uid);
  const canResetSecurity = hasPermission('security.reset', user?.uid);

  type SelectedPlanPreset =
    | 'pro_monthly'
    | 'pro_annual'
    | 'pro_custom'
    | 'plus_monthly'
    | 'plus_annual'
    | 'plus_custom'
    | 'max_monthly'
    | 'max_annual'
    | 'max_custom'
    | 'free';

  const [role, setRole] = useState<CanonicalUserRole>('student');
  const [plan, setPlan] = useState<PlanTier>('free');
  const [selectedPlan, setSelectedPlan] = useState<SelectedPlanPreset>('free');
  const [baselineSelectedPlan, setBaselineSelectedPlan] = useState<SelectedPlanPreset>('free');
  const [planTouched, setPlanTouched] = useState<boolean>(false);
  const [extendMonths, setExtendMonths] = useState<number>(0);
  const [customDays, setCustomDays] = useState<number>(30);
  const [explicitExpiryDate, setExplicitExpiryDate] = useState<string>('');
  const [isSuspended, setIsSuspended] = useState<boolean>(false);

  // Baseline values for dirty-state detection so "Save changes" is disabled until something changed
  const [baselineRole, setBaselineRole] = useState<CanonicalUserRole>('student');
  const [baselinePlan, setBaselinePlan] = useState<PlanTier>('free');
  const [baselineSuspended, setBaselineSuspended] = useState<boolean>(false);

  // Track which UID has been initialized so background 2FA or list refetches never overwrite unsaved edits!
  const initializedUidRef = useRef<string | null>(null);

  const [recentAttempts, setRecentAttempts] = useState<RecentAttemptItem[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);
  const [attemptsError, setAttemptsError] = useState<string | null>(null);

  const loadRecentAttemptsForUid = useCallback((uid: string) => {
    if (!uid) return;
    setLoadingAttempts(true);
    setAttemptsError(null);
    fetchUserRecentAttempts(uid, 5)
      .then((attempts) => {
        setRecentAttempts(attempts);
        setAttemptsError(null);
      })
      .catch((err) => {
        setRecentAttempts([]);
        setAttemptsError(err instanceof Error ? err.message : "Couldn't load");
      })
      .finally(() => setLoadingAttempts(false));
  }, []);

  const { verificationClient, openVerification, finishVerification } = useAdminVerificationPrompt(user?.uid);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Destructive action confirmation dialogs
  const [confirmAction, setConfirmAction] = useState<
    'role' | 'suspend' | 'delete' | null
  >(null);
  const [pendingRole, setPendingRole] = useState<CanonicalUserRole | null>(null);
  const [deleteInProgress, setDeleteInProgress] = useState(false);

  // Access request modal for limited admins
  const [requestAccessModal, setRequestAccessModal] = useState<{
    permission: PermissionKey;
    actionLabel: string;
  } | null>(null);

  const [verifiedNotice, setVerifiedNotice] = useState<string | null>(null);

  type Admin2faActionType = 'reset' | 'approve_recovery' | 'cancel_recovery' | 'enable_email_2fa';
  interface AdminAuditLogEntry {
    id: string;
    userId: string;
    actorId: string;
    eventType: string;
    details: Record<string, any>;
    createdAt: number;
  }

  const resolveSeedTwoFactorStatus = useCallback(
    (
      targetUser: UserProfile | null,
      seedOverride?: Partial<UserTwoFactorSummary> | null
    ): UserTwoFactorSummary => {
      if (!targetUser) return normalizeTwoFactorSummary(null);
      const cachedEntry = getCachedAdminUsersState()?.user2faMap?.[targetUser.uid];
      return normalizeTwoFactorSummary(
        seedOverride || targetUser.twoFactorStatus || cachedEntry || null
      );
    },
    []
  );

  const [twoFactorStatus, setTwoFactorStatus] = useState<UserTwoFactorSummary>(() =>
    resolveSeedTwoFactorStatus(user, initialTwoFactorStatus)
  );
  const [securityAuditLogs, setSecurityAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [canManage2fa, setCanManage2fa] = useState<boolean>(false);
  const [canModifyTarget2fa, setCanModifyTarget2fa] = useState<boolean>(false);
  const [targetIsSuperAdmin2fa, setTargetIsSuperAdmin2fa] = useState<boolean>(false);
  const [targetIsSelf2fa, setTargetIsSelf2fa] = useState<boolean>(false);
  const [callerHas2fa, setCallerHas2fa] = useState<boolean>(false);

  const [pending2faAction, setPending2faAction] = useState<Admin2faActionType | null>(null);
  const [admin2faReason, setAdmin2faReason] = useState<string>('');
  const [admin2faIdentityVerified, setAdmin2faIdentityVerified] = useState<boolean>(false);
  const [admin2faPassword, setAdmin2faPassword] = useState<string>('');
  const [admin2faCode, setAdmin2faCode] = useState<string>('');
  const [admin2faModalError, setAdmin2faModalError] = useState<string | null>(null);
  const [submitting2faAction, setSubmitting2faAction] = useState<boolean>(false);

  const activeUserUid = user?.uid || '';

  // Hide floating bottom nav while sheet is open and scroll to initial section (or top)
  useEffect(() => {
    if (!activeUserUid) return;
    document.body.setAttribute('data-fullscreen-modal-open', 'true');
    window.dispatchEvent(new CustomEvent('boardly:modal-change'));
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    setActiveJumpChip(initialSection || 'top');
    let rafId = 0;
    if (initialSection && initialSection !== 'top') {
      rafId = window.requestAnimationFrame(() => {
        scrollToSection(initialSection, 'auto');
      });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !pending2faAction && !confirmAction && !requestAccessModal) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      document.body.removeAttribute('data-fullscreen-modal-open');
      window.dispatchEvent(new CustomEvent('boardly:modal-change'));
    };
  }, [activeUserUid, initialSection, scrollToSection, saving, pending2faAction, confirmAction, requestAccessModal, onClose]);

  const initializePlan = useCallback((user: UserProfile) => {
    const initialPlan: PlanTier = getSubscriptionPlan(user);
    const rawExp =
      initialPlan === 'max'
        ? (user as any).maxUntil || user.planExpiresAt || user.premiumExpiresAt
        : initialPlan === 'plus'
          ? (user as any).plusUntil || user.planExpiresAt || user.premiumExpiresAt
          : (user as any).proUntil || user.planExpiresAt || user.premiumExpiresAt;
    const expDate = parseExpiryDate(rawExp);
    const daysRemaining = expDate ? Math.round((expDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000)) : 0;
    const rawCycle = String(
      user.billingCycle ||
        (initialPlan === 'max'
          ? user.maxPlanId
          : initialPlan === 'plus'
            ? user.plusPlanId
            : user.proPlanId) ||
        user.planId ||
        ''
    ).toLowerCase();
    const isAnnualInitial = rawCycle.includes('annual') || (!rawCycle && daysRemaining > 60);
    const initialPreset: SelectedPlanPreset =
      initialPlan !== 'free' && rawCycle === 'custom'
        ? `${initialPlan}_custom`
        : initialPlan === 'max'
        ? isAnnualInitial
          ? 'max_annual'
          : 'max_monthly'
        : initialPlan === 'plus'
          ? isAnnualInitial
            ? 'plus_annual'
            : 'plus_monthly'
          : initialPlan === 'pro'
            ? isAnnualInitial
              ? 'pro_annual'
              : 'pro_monthly'
            : 'free';

    setBaselinePlan(initialPlan);
    setPlan(initialPlan);
    setSelectedPlan(initialPreset);
    setBaselineSelectedPlan(initialPreset);
    setPlanTouched(false);
    setExtendMonths(0);
    setCustomDays(30);
    setExplicitExpiryDate(expDate ? expDate.toISOString().slice(0, 10) : '');
  }, []);

  // Initialize form state ONLY when opening a different user (prevents background refetches from snapping plan back to Free)
  useEffect(() => {
    if (!user) {
      initializedUidRef.current = null;
      return;
    }
    if (initializedUidRef.current === user.uid) {
      return;
    }
    initializedUidRef.current = user.uid;

    const initialCanonicalRole = normalizeCanonicalRole(
      user.isExaminer ? 'examiner' : user.role
    );
    const initialSusp = Boolean(user.suspended || user.isSuspended);
    setRole(initialCanonicalRole);
    initializePlan(user);
    setIsSuspended(initialSusp);

    setBaselineRole(initialCanonicalRole);
    setBaselineSuspended(initialSusp);

    setError(null);
    setVerifiedNotice(null);
    setConfirmAction(null);

    setTwoFactorStatus(resolveSeedTwoFactorStatus(user, initialTwoFactorStatus));

    loadRecentAttemptsForUid(user.uid);
  }, [user, initializePlan, initialTwoFactorStatus, resolveSeedTwoFactorStatus, loadRecentAttemptsForUid]);

  const targetUid = user?.uid || '';
  const targetIsGuest = Boolean(user?.isGuest || user?.accountType === 'guest');

  const [planReload, setPlanReload] = useState(0);
  const [checkingPlan, setCheckingPlan] = useState(canChangePlan && !targetIsGuest);
  const [planReadFailed, setPlanReadFailed] = useState(false);
  const latest = useRef({ user, onUserUpdated });
  useEffect(() => { latest.current = { user, onUserUpdated }; }, [user, onUserUpdated]);

  // Read the same document as the grant transaction. A 409 triggers a new
  // read and explicit review, never a replay against a different subscription.
  useEffect(() => {
    if (!targetUid || targetIsGuest || !canChangePlan) {
      setCheckingPlan(false);
      return;
    }
    let cancelled = false;
    setCheckingPlan(true);
    setPlanReadFailed(false);
    getDocFromServer(doc(db, 'users', targetUid)).then(snapshot => {
      const current = latest.current;
      if (cancelled || current.user?.uid !== targetUid) return;
      if (!snapshot.exists()) throw new Error('Missing student');
      const refreshed = withSavedPlan(current.user, snapshot.data());
      initializePlan(refreshed);
      current.onUserUpdated?.(refreshed);
      if (planReload) setError('The saved subscription was refreshed. Review it before making another change.');
    }).catch(() => {
      if (!cancelled) setPlanReadFailed(true);
    }).finally(() => {
      if (!cancelled) setCheckingPlan(false);
    });
    return () => { cancelled = true; };
  }, [targetUid, targetIsGuest, canChangePlan, planReload, initializePlan]);

  const fetchUser2faDetails = useCallback(async () => {
    if (!targetUid || targetIsGuest) {
      return;
    }
    try {
      const { ok, data } = await fetchAdminJsonWithRetry<any>(
        `/api/auth/admin/2fa-status?uid=${encodeURIComponent(targetUid)}`,
        { credentials: 'include' }
      );
      if (ok && data?.ok) {
        const s = data.userStatus || data.statusByUid?.[targetUid] || data;
        const normalized = normalizeTwoFactorSummary({
          totpEnabled: Boolean(s.totpEnabled),
          email2faEnabled: Boolean(s.email2faEnabled),
          twoFactorEnabled: Boolean(s.twoFactorEnabled ?? (s.totpEnabled || s.email2faEnabled)),
          recoveryPending: Boolean(s.recoveryPending),
          recoveryRequestedAt: s.recoveryRequestedAt ? Number(s.recoveryRequestedAt) : null,
          recoveryDisableAt: s.recoveryDisableAt ? Number(s.recoveryDisableAt) : null,
          backupCodesRemaining: Number(s.backupCodesRemaining ?? s.remainingBackupCodes ?? 0),
          trustedDevicesCount: Number(s.trustedDevicesCount ?? 0),
          lastChangedAt: s.lastChangedAt
            ? Number(s.lastChangedAt)
            : s.updatedAt
            ? Number(s.updatedAt)
            : null,
          badgeLabel: s.badgeLabel,
        });
        setTwoFactorStatus(normalized);
        updateCachedAdminUser2fa(targetUid, normalized);
        onUpdate2faStatus?.(targetUid, normalized);

        setSecurityAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
        setCanManage2fa(Boolean(data.canManage2fa ?? isSuperAdmin));
        setCanModifyTarget2fa(
          data.canModifyTarget !== undefined
            ? Boolean(data.canModifyTarget)
            : Boolean(isSuperAdmin && auth.currentUser?.uid !== targetUid)
        );
        setTargetIsSuperAdmin2fa(Boolean(data.targetIsSuperAdmin));
        setTargetIsSelf2fa(Boolean(data.targetIsSelf || auth.currentUser?.uid === targetUid));
        setCallerHas2fa(Boolean(data.callerHas2fa));
      }
    } catch (err) {
      console.warn('[UserOverrideDrawer] Background 2FA detail refresh warning:', err);
    }
  }, [targetUid, targetIsGuest, isSuperAdmin, onUpdate2faStatus]);

  useEffect(() => {
    void fetchUser2faDetails();
  }, [fetchUser2faDetails]);

  const isDirty = useMemo(() => {
    if (role !== baselineRole) return true;
    if (plan !== baselinePlan) return true;
    if (selectedPlan !== baselineSelectedPlan) return true;
    if (planTouched) return true;
    if ((plan === 'pro' || plan === 'plus' || plan === 'max') && extendMonths > 0) return true;
    if (isSuspended !== baselineSuspended) return true;
    return false;
  }, [
    role,
    baselineRole,
    plan,
    baselinePlan,
    selectedPlan,
    baselineSelectedPlan,
    planTouched,
    extendMonths,
    isSuspended,
    baselineSuspended,
  ]);

  const open2faActionModal = (action: Admin2faActionType) => {
    if (!canResetSecurity) {
      const targetLabel = user ? getUserDisplayName(user) : 'user';
      setRequestAccessModal({
        permission: 'security.reset',
        actionLabel: `Reset 2FA / Security (${action}) for ${targetLabel}`,
      });
      return;
    }
    setPending2faAction(action);
    setAdmin2faReason('');
    setAdmin2faIdentityVerified(false);
    setAdmin2faPassword('');
    setAdmin2faCode('');
    setAdmin2faModalError(null);
  };

  const handleExecute2faAction = async () => {
    if (!user || !pending2faAction || submitting2faAction) return;
    if (admin2faReason.trim().length < 3) {
      setAdmin2faModalError('A reason is required before running this security action.');
      return;
    }
    if (!admin2faIdentityVerified) {
      setAdmin2faModalError(
        "Please tick the identity checklist (\"I verified the person's identity by another method\")."
      );
      return;
    }
    if (!admin2faPassword.trim()) {
      setAdmin2faModalError('Please re-enter your admin password to confirm.');
      return;
    }
    if (callerHas2fa && !admin2faCode.trim()) {
      setAdmin2faModalError(
        'Your admin account has two-step verification enabled. Please enter your 6-digit authenticator or 2FA code.'
      );
      return;
    }

    setSubmitting2faAction(true);
    setAdmin2faModalError(null);
    setError(null);
    setVerifiedNotice(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const res = await fetch('/api/auth/admin/reset-2fa', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: pending2faAction,
          targetUid: user.uid,
          targetEmail: user.email || '',
          reason: admin2faReason.trim(),
          identityVerified: admin2faIdentityVerified,
          checklist: ["I verified the person's identity by another method"],
          adminPassword: admin2faPassword,
          adminTwoFactorCode: admin2faCode.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setAdmin2faModalError(data?.error || 'Could not complete two-step verification action.');
      } else {
        setPending2faAction(null);
        refreshActiveGrants().catch(() => {});
        await fetchUser2faDetails();
        const noticeMap: Record<Admin2faActionType, string> = {
          reset:
            'Two-step verification reset (all 2FA methods, backup codes, trusted devices, and active sessions cleared; user notified by email).',
          approve_recovery:
            'Pending recovery approved immediately (two-step verification reset and user notified by email).',
          cancel_recovery:
            'Pending 24-hour recovery request cancelled (logged in security history and user notified by email).',
          enable_email_2fa:
            'Email code verification turned on for this user (logged in security history and user notified by email).',
        };
        setVerifiedNotice(noticeMap[pending2faAction]);
        showApiToast(noticeMap[pending2faAction], 'success');
        onSuccess();
      }
    } catch {
      setAdmin2faModalError('Network error while executing two-step verification action.');
    } finally {
      setSubmitting2faAction(false);
    }
  };

  if (!user) return null;

  const savedPlan = getSubscriptionPlan(user);
  const displayName = getUserDisplayName(user);
  const userInitial = (displayName || user.email || 'U').charAt(0).toUpperCase();

  const handleApplyOverrides = async () => {
    if (!isDirty || saving || checkingPlan || (planReadFailed && planTouched)) return;
    setSaving(true);
    setError(null);
    setVerifiedNotice(null);

    try {
      const updates: Partial<UserProfile> & { extendMonths?: number } = {
        role: role as UserRole,
        isExaminer: role === 'examiner',
        isCaptain: role === 'examiner',
        customRole:
          role === 'super_admin'
            ? 'Super Admin'
            : role === 'admin'
              ? 'Admin'
              : role === 'examiner'
                ? 'Boardly Examiner'
                : null,
        plan,
        suspended: isSuspended,
        isSuspended: isSuspended,
        extendMonths,
      };

      if (plan === 'pro' || plan === 'plus' || plan === 'max') {
        const isAnnualPreset = selectedPlan.endsWith('_annual');
        const isCustomPreset = selectedPlan.endsWith('_custom');
        const cycle: 'monthly' | 'annual' | 'custom' = isAnnualPreset
          ? 'annual'
          : isCustomPreset
            ? 'custom'
            : 'monthly';
        const canonicalPlanId = `${plan}_${isAnnualPreset ? 'annual' : 'monthly'}`;

        updates.isPremium = true;
        updates.planTier = plan;
        updates.planId = canonicalPlanId;
        updates.billingCycle = cycle;
        updates.isPro = plan === 'pro';
        updates.isPlus = plan === 'plus';
        updates.isMax = plan === 'max';
        updates.proPlanId = plan === 'pro' ? canonicalPlanId : null;
        updates.plusPlanId = plan === 'plus' ? canonicalPlanId : null;
        updates.maxPlanId = plan === 'max' ? canonicalPlanId : null;
        updates.premiumSource = 'admin_override';

        const currentExpMs = parsePlanExpiryMs(
          plan === 'max'
            ? (user as any).maxUntil || user.planExpiresAt || user.premiumExpiresAt
            : plan === 'plus'
              ? (user as any).plusUntil || user.planExpiresAt || user.premiumExpiresAt
              : (user as any).proUntil || user.planExpiresAt || user.premiumExpiresAt
        );
        const isCurrentActive = Boolean(currentExpMs && currentExpMs > Date.now());
        const sameTierActive = isCurrentActive && baselinePlan === plan;

        let targetMillis: number;
        if (explicitExpiryDate && planTouched && isCustomPreset) {
          const parsedExplicit = Date.parse(`${explicitExpiryDate}T23:59:59.999+05:00`);
          if (!Number.isFinite(parsedExplicit) || parsedExplicit <= Date.now()) {
            setError('Choose a custom expiry date in the future.');
            scrollToSection('top');
            return;
          }
          targetMillis = parsedExplicit;
        } else if (isAnnualPreset) {
          const baseTime = sameTierActive && currentExpMs ? currentExpMs : Date.now();
          targetMillis = baseTime + 365 * 24 * 60 * 60 * 1000;
          updates.extendMonths = 12;
        } else if (isCustomPreset) {
          const safeDays = Math.max(1, Math.min(1825, Math.round(Number(customDays) || 30)));
          const baseTime = sameTierActive && currentExpMs ? currentExpMs : Date.now();
          targetMillis = baseTime + safeDays * 24 * 60 * 60 * 1000;
          updates.extendMonths = Math.max(1, Math.round(safeDays / 30));
        } else if (extendMonths > 0) {
          const baseTime = sameTierActive && currentExpMs ? currentExpMs : Date.now();
          targetMillis =
            sameTierActive
              ? baseTime + extendMonths * 30 * 24 * 60 * 60 * 1000
              : Date.now() + (1 + extendMonths) * 30 * 24 * 60 * 60 * 1000;
        } else {
          if (!sameTierActive || planTouched) {
            targetMillis = Date.now() + 30 * 24 * 60 * 60 * 1000;
          } else {
            targetMillis = currentExpMs!;
          }
        }

        const exp = Timestamp.fromMillis(targetMillis);
        updates.premiumExpiresAt = exp;
        updates.planExpiresAt = exp;
        updates.proUntil = plan === 'pro' ? exp : null;
        updates.plusUntil = plan === 'plus' ? exp : null;
        updates.maxUntil = plan === 'max' ? exp : null;
      } else {
        updates.planTier = 'free';
        updates.planId = null;
        updates.billingCycle = null;
        updates.isPremium = false;
        updates.isPro = false;
        updates.isPlus = false;
        updates.isMax = false;
        updates.proPlanId = null;
        updates.plusPlanId = null;
        updates.maxPlanId = null;
        updates.premiumSource = null;
        updates.premiumExpiresAt = null;
        updates.planExpiresAt = null;
        updates.proUntil = null;
        updates.plusUntil = null;
        updates.maxUntil = null;
      }

      const previous: Partial<UserProfile> = {
        role: user.role,
        isExaminer: user.isExaminer,
        isCaptain: user.isCaptain,
        plan: user.plan,
        planTier: user.planTier,
        planId: user.planId,
        billingCycle: user.billingCycle,
        isPremium: user.isPremium,
        isPro: user.isPro,
        isPlus: user.isPlus,
        isMax: user.isMax,
        suspended: user.suspended,
        isSuspended: user.isSuspended,
        targetUniversity: user.targetUniversity,
        targetTestDate: user.targetTestDate,
        planExpiresAt: user.planExpiresAt,
        premiumExpiresAt: user.premiumExpiresAt,
        proUntil: user.proUntil,
        plusUntil: user.plusUntil,
        maxUntil: user.maxUntil,
      };

      const changePlan = planTouched || plan !== baselinePlan || selectedPlan !== baselineSelectedPlan || extendMonths > 0;
      if (changePlan && (role !== baselineRole || isSuspended !== baselineSuspended)) {
        setError('Save the plan change separately from role or suspension changes.');
        return;
      }
      const planResult = changePlan
        ? await saveVerifiedAdminPlan({
            student: user,
            plan,
            expectedPlan: baselinePlan,
            expiresAtMs: parsePlanExpiryMs(updates.planExpiresAt),
            billingCycle: (updates.billingCycle ?? null) as 'monthly' | 'annual' | 'custom' | null,
          }, openVerification)
        : null;
      const roleUpdates: Partial<UserProfile> = {};
      if (role !== baselineRole) {
        Object.assign(roleUpdates, {
          role: updates.role,
          isExaminer: updates.isExaminer,
          isCaptain: updates.isCaptain,
          customRole: updates.customRole,
        });
      }
      if (isSuspended !== baselineSuspended) {
        Object.assign(roleUpdates, {
          suspended: updates.suspended,
          isSuspended: updates.isSuspended,
        });
      }
      const updatedProfile = planResult?.profile ?? await updateUserOverride(
        adminEmail, user.uid, user.email, roleUpdates, previous
      );
      refreshActiveGrants().catch(() => {});

      const resolvedPlan: PlanTier = getSubscriptionPlan(updatedProfile);
      const emailReasons: Record<string, string> = {
        unchanged_plan: 'No confirmation email: subscription is unchanged.',
        account_not_found: 'No confirmation email: Firebase account was not found.',
        account_disabled: 'No confirmation email: student account is disabled.',
        invalid_email: 'No confirmation email: student email is invalid.',
        email_unverified: 'No confirmation email: student must verify their email address.',
        account_lookup_failed: 'Plan saved. Firebase email lookup failed.',
        delivery_failed: 'Plan saved. Email provider did not accept the message.',
        notification_check_failed: 'Plan saved. Email verification or notification service unavailable.',
      };
      const grantEmailNote = !planResult ? '' : planResult.email === 'queued'
        ? ' Confirmation email queued.'
        : ' ' + (emailReasons[planResult.emailReason || ''] ||
          (planResult.email === 'failed' ? 'Plan saved. Email failed.' : 'No confirmation email sent.'));
      const resolvedRole = normalizeCanonicalRole(
        updatedProfile.isExaminer ? 'examiner' : updatedProfile.role
      );
      const resolvedSusp = Boolean(updatedProfile.suspended || updatedProfile.isSuspended);
      const resolvedPreset: SelectedPlanPreset =
        resolvedPlan === 'max'
          ? selectedPlan.startsWith('max_')
            ? selectedPlan
            : 'max_monthly'
          : resolvedPlan === 'plus'
            ? selectedPlan.startsWith('plus_')
              ? selectedPlan
              : 'plus_monthly'
            : resolvedPlan === 'pro'
              ? selectedPlan.startsWith('pro_')
                ? selectedPlan
                : 'pro_monthly'
              : 'free';

      setPlan(resolvedPlan);
      setSelectedPlan(resolvedPreset);
      setBaselineSelectedPlan(resolvedPreset);
      setPlanTouched(false);
      setRole(resolvedRole);
      setIsSuspended(resolvedSusp);
      setExtendMonths(0);

      setBaselinePlan(resolvedPlan);
      setBaselineRole(resolvedRole);
      setBaselineSuspended(resolvedSusp);

      onUserUpdated?.(updatedProfile);

      const newExpDate =
        resolvedPlan !== 'free'
          ? parseExpiryDate(
              (resolvedPlan === 'max'
                ? updatedProfile.maxUntil
                : resolvedPlan === 'plus'
                  ? updatedProfile.plusUntil
                  : updatedProfile.proUntil) ||
                updatedProfile.planExpiresAt ||
                updatedProfile.premiumExpiresAt ||
                updates.planExpiresAt
            )
          : null;
      if (newExpDate) {
        setExplicitExpiryDate(newExpDate.toISOString().slice(0, 10));
      } else {
        setExplicitExpiryDate('');
      }
      const formattedExp = newExpDate
        ? newExpDate.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })
        : null;

      const planLabelMap: Record<SelectedPlanPreset, string> = {
        pro_monthly: 'Monthly Plus',
        pro_annual: 'Annual Plus',
        pro_custom: `Custom Plus (+${customDays}d)`,
        plus_monthly: 'Monthly Pro',
        plus_annual: 'Annual Pro',
        plus_custom: `Custom Pro (+${customDays}d)`,
        max_monthly: 'Monthly Max',
        max_annual: 'Annual Max',
        max_custom: `Custom Max (+${customDays}d)`,
        free: 'Free',
      };

      const successText =
        resolvedPlan !== 'free'
          ? `Saved changes: ${planLabelMap[resolvedPreset]} active until ${formattedExp || '30 days'}`
          : 'Saved changes: Plan set to Free';

      if (planResult) {
        setVerifiedNotice(successText + grantEmailNote);
        scrollToSection('top');
      } else {
        showApiToast(successText, 'success');
        onSuccess();
      }
    } catch (err: any) {
      if (err instanceof AdminVerificationCancelled) return;
      if (err instanceof AdminPlanConflict) {
        setCheckingPlan(true);
        setPlanReload(n => n + 1);
      } else {
        setError(err?.message || 'Unable to save changes. Please try again.');
      }
      scrollToSection('top');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectPlanPreset = (preset: SelectedPlanPreset) => {
    const nextPlan: PlanTier =
      preset === 'free'
        ? 'free'
        : preset.startsWith('max_')
          ? 'max'
          : preset.startsWith('plus_')
            ? 'plus'
            : 'pro';
    const actionNames: Record<SelectedPlanPreset, string> = {
      pro_monthly: 'Monthly Plus (30d)',
      pro_annual: 'Annual Plus (365d)',
      pro_custom: 'Custom Plus',
      plus_monthly: 'Monthly Pro (30d)',
      plus_annual: 'Annual Pro (365d)',
      plus_custom: 'Custom Pro',
      max_monthly: 'Monthly Max (30d)',
      max_annual: 'Annual Max (365d)',
      max_custom: 'Custom Max',
      free: 'Revoke / Free',
    };
    if (!isSuperAdmin) {
      setError('A Super Admin must save live subscription changes.');
      return;
    }
    if (!canChangePlan) {
      setRequestAccessModal({
        permission: 'users.plan',
        actionLabel: `Change subscription plan to ${actionNames[preset]} for ${displayName}`,
      });
      return;
    }
    setSelectedPlan(preset);
    setPlan(nextPlan);
    setPlanTouched(true);
    if (preset === 'free' || preset.endsWith('_monthly')) {
      setExtendMonths(0);
    } else if (preset.endsWith('_annual')) {
      setExtendMonths(12);
    } else {
      setExtendMonths(1);
    }
  };

  const handleInitiateRoleChange = (newRole: CanonicalUserRole) => {
    if (newRole === 'super_admin') {
      showApiToast('Nobody can grant superAdmin from the app. superAdmin is reserved for OWNER_EMAIL.', 'error');
      return;
    }
    if (!canChangeRole) {
      setRequestAccessModal({
        permission: 'users.role',
        actionLabel: `Assign role "${newRole}" to ${displayName}`,
      });
      return;
    }
    if (newRole === role) return;
    setPendingRole(newRole);
    setConfirmAction('role');
  };

  const handleConfirmRoleChange = () => {
    if (pendingRole) {
      setRole(pendingRole);
    }
    setConfirmAction(null);
    setPendingRole(null);
  };

  const handleInitiateSuspend = () => {
    if (!canSuspendUser) {
      setRequestAccessModal({
        permission: 'users.suspend',
        actionLabel: `${isSuspended ? 'Unsuspend' : 'Suspend'} user ${displayName}`,
      });
      return;
    }
    setConfirmAction('suspend');
  };

  const handleConfirmSuspend = () => {
    setIsSuspended((prev) => !prev);
    setConfirmAction(null);
  };

  const handleInitiateDelete = () => {
    if (!canDeleteUser) {
      setRequestAccessModal({
        permission: 'users.delete',
        actionLabel: `Permanently delete account ${displayName}`,
      });
      return;
    }
    setConfirmAction('delete');
  };

  const handleConfirmDelete = async () => {
    if (!canDeleteUser) return;
    setDeleteInProgress(true);
    setError(null);
    try {
      const result = await deleteUserAccount(adminEmail, user.uid, user.email, openVerification);
      refreshActiveGrants().catch(() => {});
      setConfirmAction(null);
      showApiToast(`Deleted account for ${displayName}.`, 'success');
      onSuccess();
      if (result && !result.firebaseAuthDeleted && result.warning) {
        setError(
          `Account records removed. Authentication notice: ${result.warning}`
        );
      } else {
        onClose();
      }
    } catch (err: unknown) {
      if (err instanceof AdminVerificationCancelled) return;
      setConfirmAction(null);
      setError((err as Error).message || 'Failed to delete user');
      scrollToSection('top');
    } finally {
      setDeleteInProgress(false);
    }
  };

  // Nobody can grant superAdmin from the app; only show super_admin pill if target is already super_admin
  const visibleRoleOptions = SYSTEM_ROLE_SELECTOR_ORDER.filter((opt) => {
    if (opt.key === 'super_admin') {
      return role === 'super_admin';
    }
    return true;
  });

  const selectedRoleOption =
    SYSTEM_ROLE_SELECTOR_ORDER.find((opt) => opt.key === role) ||
    SYSTEM_ROLE_SELECTOR_ORDER[0];

  return (
    <div
      data-testid="user-override-drawer"
      data-admin-sheet="user-override"
      data-admin-portal="true"
      data-admin-theme={theme}
      className="fixed inset-0 z-[10010] flex items-end md:items-stretch md:justify-end"
    >
      {verificationClient && <AdminVerificationDialog client={verificationClient} onFinish={finishVerification} />}
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50"
        onClick={() => !saving && onClose()}
      />

      {/* Flex Column Sheet: Fixed Header + Quick-Jump Chips + Scrollable Body + Sticky Footer using dvh */}
      <div
        style={{ backgroundColor: 'var(--card)', backdropFilter: 'none' }}
        className={`relative w-full md:max-w-[720px] max-h-[90dvh] md:max-h-[100dvh] md:h-[100dvh] rounded-t-[24px] md:rounded-none flex flex-col z-10 overflow-hidden shadow-2xl ${
          glassEnabled
            ? 'ag-sheet-panel border-t md:border-t-0 md:border-l'
            : 'bg-[var(--card)] border-t md:border-t-0 md:border-l border-[var(--border)]'
        }`}
      >
        {/* Mobile grab handle 36x4px */}
        <div className="md:hidden w-9 h-1 bg-[var(--border)] rounded-full mx-auto mt-2.5 shrink-0" />

        {/* 1. FIXED HEADER */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-col gap-2.5 shrink-0 bg-transparent">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[var(--bg)]/80 border border-[var(--border)] flex items-center justify-center font-heading font-bold text-[15px] text-[var(--text)] shrink-0">
                {userInitial}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <DotHeading as="h2" size="section" className="truncate">
                    {displayName}
                  </DotHeading>
                  <UserBadges
                    preferExplicitProps
                    user={{
                      ...(user as any),
                      plan: savedPlan,
                      planTier: savedPlan,
                      role,
                      isExaminer: isExaminerRoleValue(role),
                    }}
                    planTier={savedPlan}
                    role={role}
                    isExaminer={isExaminerRoleValue(role)}
                    size={16}
                  />
                  <Pill tone="neutral" className="shrink-0">
                    {formatRoleLabel(selectedRoleOption.key)}
                  </Pill>
                </div>
                <p className="font-heading text-[12px] text-[var(--text-muted)] truncate">
                  {user.username ? `@${String(user.username).replace(/^@/, '')} · ` : ''}
                  {isSuperAdmin ? user.email || 'No email' : maskEmail(user.email)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="ag-ios-btn ag-ios-btn--icon !w-10 !h-10 !min-w-[40px] !min-h-[40px] shrink-0"
              aria-label="Close user detail sheet"
            >
              <span className="boardly-close-word" aria-hidden="true">Close</span>
            </button>
          </div>

          {/* Pill Tab Bar (Plan, Role, Test attempts, Security) */}
          <div
            data-testid="user-override-quick-jump-chips"
            role="tablist"
            className="ag-segmented overflow-x-auto no-scrollbar max-w-full"
          >
            {(
              [
                { id: 'plan', label: 'Plan' },
                { id: 'role', label: 'Role' },
                { id: 'attempts', label: 'Test attempts' },
                ...(!targetIsGuest ? [{ id: 'security', label: 'Security' } as const] : []),
              ] as const
            ).map((chip) => {
              const isActive = activeJumpChip === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`user-override-jump-${chip.id}`}
                  onClick={() => scrollToSection(chip.id, 'smooth')}
                  className={
                    glassEnabled
                      ? 'ag-segmented-item !min-h-[38px] !py-1.5 !px-3.5 shrink-0'
                      : `px-3 py-1.5 rounded-full text-[12px] font-heading font-semibold border transition-colors shrink-0 cursor-pointer ${
                          isActive
                            ? 'border-[var(--accent)] bg-[var(--sa-pr1,#6c4dff)] text-white'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`
                  }
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. SCROLLABLE BODY (padded for sticky footer + safe-area-inset-bottom) */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-4 pb-[calc(92px+env(safe-area-inset-bottom,0px))] space-y-5"
        >
          {error && (
            <div
              role="alert"
              data-testid="user-override-error"
              className="p-3 rounded-[12px] bg-[var(--card-2)] border border-[var(--red)]/40 text-[var(--red)] text-[12px] font-heading flex items-start gap-2"
            >
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {verifiedNotice && (
            <div
              role="status"
              data-testid="user-override-success"
              className="p-3 rounded-[12px] bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success)] text-[12px] font-heading flex items-start gap-2"
            >
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <span>{verifiedNotice}</span>
            </div>
          )}

          {/* SECTION 1: ACCOUNT INFO */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-heading uppercase tracking-wider text-[var(--muted)] font-semibold">
              Account info
            </h3>
            <div className="p-4 rounded-[16px] bg-[var(--card-2)] border border-[var(--border)] space-y-2.5 text-[12px] font-heading">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Subscription</span>
                <span
                  data-testid="user-current-subscription-label"
                  className="text-[var(--text)] font-semibold text-right inline-flex items-center gap-1.5"
                >
                  {checkingPlan ? 'Checking saved plan…' : planReadFailed ? 'Unverified' : (
                    <>
                      {savedPlan !== 'free' && <PlanSeal tier={savedPlan} size={15} />}
                      <span>{formatPlanExpiry(savedPlan,
                        (savedPlan === 'max' ? user.maxUntil : savedPlan === 'plus' ? user.plusUntil : user.proUntil)
                          || user.planExpiresAt || user.premiumExpiresAt
                      )}</span>
                    </>
                  )}
                </span>
              </div>
              {isSuperAdmin && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--muted)]">User ID</span>
                  <span className="text-[var(--text)] font-mono text-[11px] truncate max-w-[220px]">
                    {user.uid}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--muted)]">Account status</span>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                    isSuspended
                      ? 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]'
                      : 'border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]'
                  }`}
                >
                  {isSuspended ? 'Suspended' : 'Active'}
                </span>
              </div>
            </div>
          </section>

          {/* SECTION 2: SUBSCRIPTION PLAN */}
          <section ref={planSectionRef} className="space-y-3 pt-1 border-t border-[var(--border)] scroll-mt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-heading uppercase tracking-wider text-[var(--text-muted)] font-semibold">
                Subscription plan
              </h3>
              <span className="text-[11px] font-heading text-[var(--text-muted)]">
                {selectedPlan.endsWith('_annual')
                  ? '365 days access'
                  : selectedPlan.endsWith('_custom')
                    ? `+${customDays} days / custom expiry`
                    : selectedPlan.endsWith('_monthly')
                      ? '30 days / month'
                      : 'No recurring fee'}
              </span>
            </div>

            {planReadFailed && (
              <div role="alert" className="text-sm text-[var(--red)]">
                Could not load the saved subscription.{' '}
                <button type="button" className="underline" onClick={() => setPlanReload(n => n + 1)}>Retry</button>
              </div>
            )}
            <fieldset disabled={checkingPlan || saving || planReadFailed} className="min-w-0 space-y-3 disabled:opacity-60">
            <div className="space-y-2.5">
              {(
                [
                  {
                    tier: 'pro' as const,
                    monthlyKey: 'pro_monthly' as const,
                    annualKey: 'pro_annual' as const,
                    customKey: 'pro_custom' as const,
                    monthlyTestId: 'plan-option-pro',
                    annualTestId: 'plan-option-annual',
                    customTestId: 'plan-option-custom',
                    monthlyPrice: PLANS.pro_monthly.price_pkr,
                    annualPrice: PLANS.pro_annual.price_pkr,
                    credits: BOARDLY_PLANS.pro.limits.aiCreditsPerMonth,
                    testsPerDay: BOARDLY_PLANS.pro.limits.testsPerDay,
                    activeClass: 'border-[var(--accent)] bg-[var(--sa-pr1,#6c4dff)] text-white shadow-sm',
                    inactiveClass: 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--accent)]/60',
                  },
                  {
                    tier: 'plus' as const,
                    monthlyKey: 'plus_monthly' as const,
                    annualKey: 'plus_annual' as const,
                    customKey: 'plus_custom' as const,
                    monthlyTestId: 'plan-option-plus-monthly',
                    annualTestId: 'plan-option-plus-annual',
                    customTestId: 'plan-option-plus-custom',
                    monthlyPrice: PLANS.plus_monthly.price_pkr,
                    annualPrice: PLANS.plus_annual.price_pkr,
                    credits: BOARDLY_PLANS.plus.limits.aiCreditsPerMonth,
                    testsPerDay: BOARDLY_PLANS.plus.limits.testsPerDay,
                    activeClass: 'border-amber-500 bg-amber-500 text-black shadow-sm',
                    inactiveClass: 'border-amber-500/35 bg-amber-500/5 text-[var(--text)] hover:bg-amber-500/15',
                  },
                  {
                    tier: 'max' as const,
                    monthlyKey: 'max_monthly' as const,
                    annualKey: 'max_annual' as const,
                    customKey: 'max_custom' as const,
                    monthlyTestId: 'plan-option-max-monthly',
                    annualTestId: 'plan-option-max-annual',
                    customTestId: 'plan-option-max-custom',
                    monthlyPrice: PLANS.max_monthly.price_pkr,
                    annualPrice: PLANS.max_annual.price_pkr,
                    credits: BOARDLY_PLANS.max.limits.aiCreditsPerMonth,
                    testsPerDay: BOARDLY_PLANS.max.limits.testsPerDay,
                    activeClass: 'border-violet-600 bg-violet-600 text-white shadow-sm',
                    inactiveClass: 'border-violet-500/35 bg-violet-500/5 text-[var(--text)] hover:bg-violet-500/15',
                  },
                ] as const
              ).map((group) => (
                <div
                  key={group.tier}
                  className="p-2.5 rounded-[14px] bg-[var(--card-2)] border border-[var(--border)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-heading font-bold text-[var(--text)]">
                      <PlanSeal tier={group.tier} size={15} />
                      <span>{BOARDLY_PLANS[group.tier].name}</span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      PKR {group.monthlyPrice.toLocaleString()}/mo · {group.credits.toLocaleString()} AI/mo · {group.testsPerDay} tests/d
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { key: group.monthlyKey, label: 'Monthly', sub: `PKR ${group.monthlyPrice.toLocaleString()}`, testId: group.monthlyTestId },
                        { key: group.annualKey, label: 'Annual', sub: `PKR ${group.annualPrice.toLocaleString()}`, testId: group.annualTestId },
                        { key: group.customKey, label: 'Custom', sub: 'Days / date', testId: group.customTestId },
                      ] as const
                    ).map((btn) => {
                      const isSelected = selectedPlan === btn.key;
                      return (
                        <button
                          key={btn.key}
                          type="button"
                          data-testid={btn.testId}
                          aria-pressed={isSelected}
                          onClick={() => handleSelectPlanPreset(btn.key)}
                          className={`py-2 px-2.5 rounded-[10px] border text-center font-heading transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                            isSelected ? group.activeClass : group.inactiveClass
                          }`}
                        >
                          <span className="text-[12px] font-semibold inline-flex items-center gap-1">
                            {!canChangePlan && <Lock size={11} className="shrink-0" />}
                            <span>{btn.label}</span>
                          </span>
                          <span className={`text-[10px] font-mono ${isSelected ? 'opacity-90' : 'text-[var(--text-muted)]'}`}>
                            {btn.sub}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              data-testid="plan-option-free"
              aria-pressed={selectedPlan === 'free'}
              onClick={() => handleSelectPlanPreset('free')}
              className={`w-full py-2 px-3 rounded-[12px] border text-[12px] font-heading font-semibold transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                selectedPlan === 'free'
                  ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)] shadow-sm'
                  : 'border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {!canChangePlan && <Lock size={12} className="text-[var(--warning)]" />}
              <span>Revoke / Set to Free</span>
            </button>

            {(plan === 'pro' || plan === 'plus' || plan === 'max') && (
              <div className="mt-2 p-3 rounded-[12px] bg-[var(--card-2)] border border-[var(--border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-heading text-[var(--muted)]">
                    {selectedPlan.endsWith('_custom') ? 'Custom duration / Expiry date' : 'Extend by'}
                  </span>
                  <span
                    className={`text-[11px] font-heading font-semibold ${
                      plan === 'max'
                        ? 'text-violet-600 dark:text-violet-400'
                        : plan === 'plus'
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--accent-text)]'
                    }`}
                  >
                    {selectedPlan.endsWith('_annual')
                      ? '365 days (1 Year)'
                      : selectedPlan.endsWith('_custom')
                        ? explicitExpiryDate
                          ? `Until ${explicitExpiryDate}`
                          : `+${customDays} days`
                        : extendMonths === 0
                          ? 'Standard (30 days)'
                          : `+${extendMonths * 30} days`}
                  </span>
                </div>
                {selectedPlan.endsWith('_custom') && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={1}
                      max={1825}
                      value={customDays}
                      onChange={(e) => {
                        setCustomDays(Math.max(1, Number(e.target.value) || 30));
                        setExplicitExpiryDate('');
                        setPlanTouched(true);
                      }}
                      placeholder="Days"
                      className="w-full px-3 py-1.5 rounded-[10px] bg-[var(--card)] border border-[var(--border)] text-[13px] font-mono text-[var(--text)] focus:outline-none"
                    />
                    <input
                      type="date"
                      value={explicitExpiryDate}
                      onChange={(e) => {
                        setExplicitExpiryDate(e.target.value);
                        setPlanTouched(true);
                      }}
                      aria-label="Explicit expiry date"
                      className="w-full px-3 py-1.5 rounded-[10px] bg-[var(--card)] border border-[var(--border)] text-[12px] font-mono text-[var(--text)] focus:outline-none"
                    />
                  </div>
                )}
                <div className="grid grid-cols-4 gap-1.5">
                  {([0, 1, 2, 3] as const).map((months) => (
                    <button
                      key={months}
                      type="button"
                      data-testid={`plan-extend-${months}`}
                      onClick={() => {
                        setExtendMonths(months);
                        if (selectedPlan.endsWith('_custom') && months > 0) {
                          setCustomDays(months * 30);
                          setExplicitExpiryDate('');
                        }
                        setPlanTouched(true);
                      }}
                      className={`py-1.5 px-2 rounded-[8px] border text-[11px] font-heading font-medium transition-colors cursor-pointer ${
                        extendMonths === months && !selectedPlan.endsWith('_annual')
                          ? plan === 'max'
                            ? 'border-violet-600 bg-violet-600 text-white font-semibold'
                            : plan === 'plus'
                              ? 'border-amber-500 bg-amber-500 text-black font-semibold'
                              : 'border-[var(--accent)] bg-[var(--sa-pr1,#6c4dff)] text-white font-semibold'
                          : 'border-[var(--border)] bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {months === 0 ? 'Standard' : `+${months} mo`}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-[var(--muted)] font-heading">
                  {selectedPlan.endsWith('_annual')
                    ? `Grants 365 days (1 full year) of ${BOARDLY_PLANS[plan].name} (${BOARDLY_PLANS[plan].limits.aiCreditsPerMonth.toLocaleString()} AI credits/mo, ${BOARDLY_PLANS[plan].limits.testsPerDay} tests/day).`
                    : selectedPlan.endsWith('_custom')
                      ? explicitExpiryDate
                        ? `Sets ${BOARDLY_PLANS[plan].name} active until ${explicitExpiryDate}.`
                        : `Grants +${customDays} days of ${BOARDLY_PLANS[plan].name} access.`
                      : extendMonths === 0
                        ? `Sets plan to ${BOARDLY_PLANS[plan].name} with 30 days of active access (${BOARDLY_PLANS[plan].limits.aiCreditsPerMonth.toLocaleString()} AI credits/mo).`
                        : `Extends ${BOARDLY_PLANS[plan].name} expiry by +${extendMonths * 30} days.`}
                </p>
              </div>
            )}
            </fieldset>
          </section>

          {/* SECTION 3: SYSTEM ROLE */}
          <section ref={roleSectionRef} className="space-y-2.5 pt-1 border-t border-[var(--border)] scroll-mt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-heading uppercase tracking-wider text-[var(--muted)] font-semibold">
                System role
              </h3>
              {!isSuperAdmin && (
                <span className="inline-flex items-center gap-1 text-[11px] font-heading text-[var(--warning)]">
                  <Lock size={11} />
                  <span>Super Admin only</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {visibleRoleOptions.map((opt) => {
                const isSelected = role === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`role-option-${opt.key}`}
                    onClick={() => handleInitiateRoleChange(opt.key)}
                    className={`py-2.5 px-3 rounded-[12px] border text-[12px] font-heading font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? opt.key === 'super_admin'
                          ? 'border-[var(--accent)] bg-[var(--sa-pr1,#6c4dff)] text-white'
                          : 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                        : 'border-[var(--border)] bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                    } ${!canChangeRole ? 'opacity-70' : ''}`}
                  >
                    {!canChangeRole && <Lock size={11} className="text-[var(--warning)] shrink-0" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Role Description Card */}
            <div className="p-3 rounded-[14px] ag-flat-card space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-bold text-[var(--text)]">
                  {selectedRoleOption.label}
                </span>
              </div>
              <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                {selectedRoleOption.description}
              </p>
            </div>
          </section>

          {/* SECTION 4: TEST ATTEMPTS */}
          <section ref={attemptsSectionRef} className="space-y-2 pt-1 border-t border-[var(--border)] scroll-mt-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-heading uppercase tracking-wider text-[var(--muted)] font-semibold">
                Test attempts
              </h3>
              {!loadingAttempts && recentAttempts.length > 0 && (
                <span className="text-[11px] font-mono text-[var(--muted)]">
                  {pluralize(recentAttempts.length, 'attempt')}
                </span>
              )}
            </div>
            {loadingAttempts ? (
              <div className="p-3 rounded-[16px] ag-flat-card space-y-2">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-32" />
              </div>
            ) : attemptsError ? (
              <div className="p-4 rounded-[16px] bg-[var(--card-2)] border border-[var(--border)] flex items-center justify-between gap-2 text-[12px] font-heading text-[var(--muted)]">
                <span>Couldn&apos;t load test attempts</span>
                <button
                  type="button"
                  onClick={() => user?.uid && loadRecentAttemptsForUid(user.uid)}
                  className="px-2.5 py-1 rounded-[10px] bg-[var(--card)] hover:bg-[var(--surface-hover)] border border-[var(--border)] text-[var(--text)] text-[11px] font-semibold transition-colors"
                >
                  Retry
                </button>
              </div>
            ) : recentAttempts.length === 0 ? (
              <div className="p-4 rounded-[16px] bg-[var(--card-2)] border border-[var(--border)] text-center text-[12px] font-heading text-[var(--muted)]">
                No recorded test attempts
              </div>
            ) : (
              <div className="space-y-1.5">
                {recentAttempts.map((att, idx) => (
                  <div
                    key={att.id || idx}
                    className="p-3 rounded-[12px] bg-[var(--card-2)] border border-[var(--border)] flex items-center justify-between text-[12px] font-heading"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock size={13} className="text-[var(--muted)] shrink-0" />
                      <span className="text-[var(--text)] font-medium truncate">
                        {att.subject || att.title || 'Practice test'}
                      </span>
                    </div>
                    <span className="text-[var(--muted)] shrink-0 ml-2">
                      {typeof att.score === 'number'
                        ? `${att.score}/${att.totalQuestions || 20}`
                        : 'Completed'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* SECTION 5: SECURITY (2FA) */}
          {!user.isGuest && user.accountType !== 'guest' && (
            <section ref={securitySectionRef} className="pt-1 border-t border-[var(--border)] space-y-3 scroll-mt-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-heading uppercase tracking-wider font-semibold text-[var(--muted)]">
                  <Shield size={13} className="text-[var(--muted)]" />
                  <span>Security (2FA)</span>
                </h3>
                <span
                  className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${
                    twoFactorStatus.badgeLabel === 'Recovery pending'
                      ? 'bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)] font-semibold'
                      : twoFactorStatus.badgeLabel !== 'Off'
                      ? 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)] font-semibold'
                      : 'border-[var(--border)] text-[var(--muted)]'
                  }`}
                >
                  2FA: {twoFactorStatus.badgeLabel}
                </span>
              </div>

              <div className="p-3.5 rounded-[14px] bg-[var(--card-2)] border border-[var(--border)] space-y-2.5 text-[12px] font-heading">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-[10px] bg-[var(--card)] border border-[var(--border)]">
                    <span className="block text-[10px] font-heading uppercase text-[var(--muted)]">
                      Authenticator App
                    </span>
                    <span
                      className={`font-mono font-bold text-[12px] ${
                        twoFactorStatus.totpEnabled ? 'text-[var(--success)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {twoFactorStatus.totpEnabled ? 'On' : 'Off'}
                    </span>
                  </div>
                  <div className="p-2 rounded-[10px] bg-[var(--card)] border border-[var(--border)]">
                    <span className="block text-[10px] font-heading uppercase text-[var(--muted)]">
                      Email Code
                    </span>
                    <span
                      className={`font-mono font-bold text-[12px] ${
                        twoFactorStatus.email2faEnabled ? 'text-[var(--success)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {twoFactorStatus.email2faEnabled ? 'On' : 'Off'}
                    </span>
                  </div>
                  <div className="p-2 rounded-[10px] bg-[var(--card)] border border-[var(--border)]">
                    <span className="block text-[10px] font-heading uppercase text-[var(--muted)]">
                      Backup Codes Left
                    </span>
                    <span className="font-mono font-bold text-[12px] text-[var(--text)]">
                      {twoFactorStatus.backupCodesRemaining}
                    </span>
                  </div>
                  <div className="p-2 rounded-[10px] bg-[var(--card)] border border-[var(--border)]">
                    <span className="block text-[10px] font-heading uppercase text-[var(--muted)]">
                      Trusted Devices
                    </span>
                    <span className="font-mono font-bold text-[12px] text-[var(--text)]">
                      {twoFactorStatus.trustedDevicesCount}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--muted)] pt-1 border-t border-[var(--border)]/60">
                  <span>Recovery request:</span>
                  <span
                    className={`font-mono ${
                      twoFactorStatus.recoveryPending
                        ? 'text-[var(--warning)] font-semibold'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {twoFactorStatus.recoveryPending && twoFactorStatus.recoveryDisableAt
                      ? `Pending (${new Date(twoFactorStatus.recoveryDisableAt).toLocaleString(
                          'en-GB'
                        )})`
                      : 'None'}
                  </span>
                </div>

                <div className="pt-2.5 border-t border-[var(--border)] space-y-2">
                  {targetIsSelf2fa || targetIsSuperAdmin2fa ? (
                    <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                      Super Admin accounts (including your own) cannot be reset through this panel.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => open2faActionModal('reset')}
                        className="w-full py-2 px-3 rounded-[10px] border border-[var(--danger-border)] text-[var(--danger)] hover:bg-[var(--card)] text-[12px] font-heading font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                      >
                        {!canResetSecurity && <Lock size={12} className="text-[var(--warning)]" />}
                        <span>Reset two-step verification</span>
                      </button>

                      {twoFactorStatus.recoveryPending && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => open2faActionModal('approve_recovery')}
                            className="py-2 px-2.5 rounded-[10px] border border-[var(--success-border)] text-[var(--success)] hover:bg-[var(--card)] text-[11px] font-heading font-semibold transition-colors cursor-pointer"
                          >
                            Approve recovery
                          </button>
                          <button
                            type="button"
                            onClick={() => open2faActionModal('cancel_recovery')}
                            className="py-2 px-2.5 rounded-[10px] border border-[var(--warning-border)] text-[var(--warning)] hover:bg-[var(--card)] text-[11px] font-heading font-semibold transition-colors cursor-pointer"
                          >
                            Cancel recovery
                          </button>
                        </div>
                      )}

                      {!twoFactorStatus.email2faEnabled && (
                        <button
                          type="button"
                          onClick={() => open2faActionModal('enable_email_2fa')}
                          className="w-full py-2 px-3 rounded-[10px] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--card)] text-[12px] font-heading font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                        >
                          {!canResetSecurity && <Lock size={12} className="text-[var(--warning)]" />}
                          <span>Turn on email code verification</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {securityAuditLogs.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-heading uppercase tracking-wider text-[var(--muted)]">
                    Security history ({securityAuditLogs.length})
                  </span>
                  <div className="max-h-[160px] overflow-y-auto space-y-1.5 pr-1">
                    {securityAuditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded-[10px] ag-list-row text-[11px] font-heading space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[11px] text-[var(--text)]">
                            {formatAuditActionLabel(log.eventType)}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--muted)]">
                            {new Date(log.createdAt).toLocaleString('en-GB')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* SECTION 6: DANGER ZONE (Suspend + Separated Permanent Delete) */}
          <section className="pt-2 border-t border-[var(--border)] space-y-3">
            <h3 className="text-[11px] font-heading uppercase tracking-wider text-[var(--red)] font-semibold">
              Danger zone
            </h3>

            {/* Suspend / Unsuspend */}
            <div className="p-3.5 rounded-[14px] bg-[var(--card-2)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-bold text-[var(--text)]">
                    {isSuspended ? 'Account is suspended' : 'Suspend user account'}
                  </div>
                  <p className="text-[11px] text-[var(--muted)]">
                    {isSuspended
                      ? 'Unsuspend to restore student access. Click Save changes to persist.'
                      : 'Blocks this user from signing in or taking tests.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-suspend-btn"
                onClick={handleInitiateSuspend}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-[12px] border border-[var(--border)] hover:bg-[var(--surface-hover)] text-[13px] font-heading font-semibold text-[var(--text)] transition-colors cursor-pointer"
              >
                {!canSuspendUser && <Lock size={13} className="text-[var(--warning)]" />}
                <span>{isSuspended ? 'Unsuspend account' : 'Suspend account'}</span>
              </button>
            </div>

            {/* Separated Permanent Delete Account */}
            <div className="p-3.5 rounded-[14px] bg-[var(--danger-bg)] border border-[var(--danger-border)] space-y-2.5">
              <div>
                <div className="text-[12px] font-bold text-[var(--danger)]">
                  Permanent account deletion
                </div>
                <p className="text-[11px] text-[var(--muted)]">
                  Permanently erases this account and all associated records. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                data-testid="delete-account-permanently-btn"
                onClick={handleInitiateDelete}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-[12px] border border-[var(--danger-border)] text-[var(--danger)] hover:bg-[var(--surface)] text-[13px] font-heading font-semibold transition-colors cursor-pointer"
              >
                {canDeleteUser ? <Trash2 size={14} /> : <Lock size={13} className="text-[var(--warning)]" />}
                <span>Delete account permanently</span>
              </button>
            </div>
          </section>
        </div>

        {/* 3. STICKY FOOTER (Always visible, Save disabled until dirty, shows loading state) */}
        <div
          data-testid="user-override-sticky-footer"
          className={`sticky bottom-0 left-0 right-0 px-4 sm:px-5 py-3.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-[var(--border)] flex items-center justify-between gap-2.5 shrink-0 z-20 ${
            glassEnabled ? 'ag-sticky-bar rounded-none border-x-0 border-b-0' : 'bg-[var(--card)]'
          }`}
        >
          <span className="text-[11px] font-heading text-[var(--muted)]">
            {isDirty ? 'Unsaved changes' : 'No pending changes'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="user-override-cancel-btn"
              onClick={onClose}
              disabled={saving}
              className={
                glassEnabled
                  ? 'ag-ios-btn ag-ios-btn--secondary !min-h-[42px] !py-2 !px-4 !text-[13px]'
                  : 'min-h-[42px] px-4 py-2 rounded-[12px] border border-[var(--border)] text-[13px] font-heading font-semibold text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer disabled:opacity-50'
              }
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="user-override-save-btn"
              onClick={handleApplyOverrides}
              disabled={!isDirty || saving || checkingPlan || (planReadFailed && planTouched)}
              className="ag-ios-btn ag-ios-btn--accent !min-h-[42px] !py-2 !px-5 !text-[13px]"
            >
              {saving && <Loader2 size={14} className="animate-spin shrink-0" />}
              <span>{saving ? 'Saving changes...' : 'Save changes'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── ADMIN 2FA STEP-UP CONFIRMATION MODAL (Opaque brand surface) ─────── */}
      {pending2faAction && (
        <div className="fixed inset-0 z-[10030] flex items-center justify-center p-4">
          <div
            className="ag-overlay-backdrop"
            onClick={() => !submitting2faAction && setPending2faAction(null)}
          />
          <div className="ag-overlay-panel w-full max-w-[420px] rounded-[24px] p-5 space-y-4">
            <h3 className="font-bold text-[16px] text-[var(--text-primary)]">
              {pending2faAction === 'reset' && 'Reset two-step verification?'}
              {pending2faAction === 'approve_recovery' && 'Approve pending recovery now?'}
              {pending2faAction === 'cancel_recovery' && 'Cancel pending recovery request?'}
              {pending2faAction === 'enable_email_2fa' && 'Turn on email code verification?'}
            </h3>

            {admin2faModalError && (
              <div className="p-2.5 rounded-[10px] bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[12px] font-heading text-[var(--danger)]">
                {admin2faModalError}
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-heading uppercase text-[var(--muted)] mb-1">
                  Reason (Required — saved in security audit log)
                </label>
                <textarea
                  rows={2}
                  value={admin2faReason}
                  onChange={(e) => setAdmin2faReason(e.target.value)}
                  placeholder="Describe why this action is needed and how identity was verified..."
                  className="w-full px-3 py-2 rounded-[10px] bg-[var(--card-2)] border border-[var(--border)] text-[12px] font-heading text-[var(--text)] focus:outline-none focus:border-[var(--text)]"
                />
              </div>

              <label className="flex items-start gap-2.5 p-2.5 rounded-[10px] bg-[var(--card-2)] border border-[var(--border)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={admin2faIdentityVerified}
                  onChange={(e) => setAdmin2faIdentityVerified(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-[12px] font-heading text-[var(--text)] leading-snug">
                  I verified the person&apos;s identity by another method
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-heading uppercase text-[var(--muted)] mb-1">
                  Your Admin Password (Step-up check)
                </label>
                <input
                  type="password"
                  value={admin2faPassword}
                  onChange={(e) => setAdmin2faPassword(e.target.value)}
                  placeholder="Enter your admin password"
                  className="w-full px-3 py-2 rounded-[10px] bg-[var(--card-2)] border border-[var(--border)] text-[12px] font-heading text-[var(--text)] focus:outline-none focus:border-[var(--text)]"
                />
              </div>

              {callerHas2fa && (
                <div>
                  <label className="block text-[11px] font-heading uppercase text-[var(--muted)] mb-1">
                    Your Admin 2FA / Authenticator Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={admin2faCode}
                    onChange={(e) => setAdmin2faCode(e.target.value)}
                    placeholder="6-digit code or backup code"
                    className="w-full px-3 py-2 rounded-[10px] bg-[var(--card-2)] border border-[var(--border)] text-[12px] font-mono text-[var(--text)] focus:outline-none focus:border-[var(--text)]"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={submitting2faAction}
                onClick={() => setPending2faAction(null)}
                className="ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-2 !px-4 !text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting2faAction}
                onClick={handleExecute2faAction}
                className="ag-ios-btn ag-ios-btn--primary !min-h-[40px] !py-2 !px-4 !text-[13px]"
              >
                {submitting2faAction ? 'Verifying & applying...' : 'Confirm action'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── CONFIRMATION MODALS FOR DESTRUCTIVE ACTIONS (Opaque brand surface) ─── */}
      {confirmAction && (
        <div className="fixed inset-0 z-[10030] flex items-center justify-center p-4">
          <div
            className="ag-overlay-backdrop"
            onClick={() => setConfirmAction(null)}
          />
          <div className="ag-overlay-panel w-full max-w-[400px] rounded-[24px] p-5 space-y-4">
            {confirmAction === 'role' && (
              <>
                <h3 className="font-bold text-[16px] text-[var(--text-primary)]">
                  Change role to{' '}
                  {SYSTEM_ROLE_SELECTOR_ORDER.find((r) => r.key === pendingRole)?.label ||
                    pendingRole}
                  ?
                </h3>
                <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                  You are about to select the role{' '}
                  <strong className="text-[var(--text-primary)]">
                    {SYSTEM_ROLE_SELECTOR_ORDER.find((r) => r.key === pendingRole)?.label ||
                      pendingRole}
                  </strong>{' '}
                  for {displayName}. Click <strong>Save changes</strong> in the footer to persist.
                </p>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-role-change-btn"
                    onClick={handleConfirmRoleChange}
                    className="ag-ios-btn ag-ios-btn--primary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    Select role
                  </button>
                </div>
              </>
            )}

            {confirmAction === 'suspend' && (
              <>
                <h3 className="font-bold text-[16px] text-[var(--text-primary)]">
                  {isSuspended ? 'Unsuspend account?' : 'Suspend account?'}
                </h3>
                <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                  {isSuspended
                    ? `This will mark ${displayName} for unsuspension. Click Save changes to apply.`
                    : `This will mark ${displayName} for suspension. Click Save changes to apply.`}
                </p>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-suspend-btn"
                    onClick={handleConfirmSuspend}
                    className="ag-ios-btn ag-ios-btn--primary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    {isSuspended ? 'Confirm unsuspend' : 'Confirm suspend'}
                  </button>
                </div>
              </>
            )}

            {confirmAction === 'delete' && (
              <>
                <h3 className="font-bold text-[16px] text-[var(--danger)]">
                  Delete user account permanently?
                </h3>
                <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">
                  This action is irreversible. All profile data and permissions for{' '}
                  <strong className="text-[var(--text-primary)]">{displayName}</strong> will be permanently
                  erased.
                </p>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    disabled={deleteInProgress}
                    className="ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="confirm-permanent-delete-btn"
                    onClick={handleConfirmDelete}
                    disabled={deleteInProgress}
                    className="ag-ios-btn ag-ios-btn--primary !min-h-[40px] !py-2 !px-4 !text-[13px]"
                  >
                    {deleteInProgress ? 'Deleting...' : 'Delete permanently'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {requestAccessModal && (
        <RequestAccessSheet
          open={Boolean(requestAccessModal)}
          onClose={() => setRequestAccessModal(null)}
          permission={requestAccessModal.permission}
          actionLabel={requestAccessModal.actionLabel}
          targetId={user.uid}
          targetLabel={`${displayName} (${user.uid})`}
        />
      )}
    </div>
  );
}

export default UserOverrideDrawer;
