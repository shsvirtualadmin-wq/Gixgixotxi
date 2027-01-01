import { usePKTDate } from '@/hooks/usePKTDate';
import { PlanPicker } from '@/components/plans/PlanPicker';
import { AiMentorIcon } from '@/components/ai/AiMentorIcon';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileDown,
  FileText,
  Lock,
  Palette,
  PenSquare,
  X,
} from 'lucide-react';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from '@/hooks/useUserProfile';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { usePlansConfig } from '@/hooks/usePlansConfig';
import { useWallet } from '@/hooks/useWallet';
import { useAiCredits } from '@/hooks/useAiCredits';
import { useDailyPostQuota } from '@/hooks/useDailyPostQuota';
import {
  DAILY_TEST_LIMITS,
  HOURLY_PDF_LIMITS,
} from '@/constants/limits';
import {
  fetchDailyUsageFromServer,
  getLocalDailyTestsUsed,
} from '@/services/testLimits';
import {
  fetchFormulaPdfQuota,
  getLocalPdfDownloadTimestamps,
} from '@/services/formulaVaultService';
import {
  buildPlanComparisonRows,
  buildPlansCatalog,
  evaluatePlanPurchaseEligibility,
  catalogAnnualPkrSavingsLabel, annualPkrSavingsLabel,
  getBasePlansDisplay,
  formatProExpiryDate,
  type ProPlanId,
} from '@/config/plans';
import { ProCheckoutSheet } from '@/components/plans/ProCheckoutSheet';
import { PlanTrialCardAction, TrialStartSheet, useTrialStatus } from '@/components/plans/PlanTrial';
import { GetKobansModal } from '@/components/koban/GetKobansModal';
import { fetchStudentProRequests } from '@/services/proSubscriptionService';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { PageMeta } from '@/components/ui/PageMeta';
import { getDisplayName } from '@/utils/displayName';
import {
  measureRequest,
  readSwrCache,
  writeSwrCache,
} from '@/utils/userStateSource';
import type { PaymentRequest } from '@/types';
import { useLanguage } from '@/contexts/LanguageContext';
import {
  BOARDLY_PLANS,
  formatPlanLabel,
  type PaidPlanTier,
  type PlanTier,
} from '@/lib/planTier';
import { navigateToParentRoute } from '@/utils/navigationParentMap';

const TIER_VISUAL: Record<
  PlanTier,
  {
    borderColor: string;
    checkColor: string;
    btnStyle?: React.CSSProperties;
    accentText: string;
    chipBg: string;
    chipBorder: string;
  }
> = {
  free: {
    borderColor: 'var(--border)',
    checkColor: 'var(--text-muted)',
    accentText: 'var(--text-muted)',
    chipBg: 'var(--bg)',
    chipBorder: 'var(--border)',
  },
  pro: {
    borderColor: 'var(--seal-pro-border)',
    checkColor: 'var(--seal-pro-text)',
    btnStyle: { background: 'var(--accent)', color: 'var(--text-on-accent)' },
    accentText: 'var(--seal-pro-text)',
    chipBg: 'var(--seal-pro-bg)',
    chipBorder: 'var(--seal-pro-border)',
  },
  plus: {
    borderColor: 'var(--seal-plus-border)',
    checkColor: 'var(--seal-plus-text)',
    btnStyle: { background: 'var(--accent)', color: 'var(--text-on-accent)' },
    accentText: 'var(--seal-plus-text)',
    chipBg: 'var(--seal-plus-bg)',
    chipBorder: 'var(--seal-plus-border)',
  },
  max: {
    borderColor: 'var(--seal-max-border)',
    checkColor: 'var(--seal-max-text)',
    btnStyle: {
      background: 'var(--accent)',
      color: 'var(--text-on-accent)',
    },
    accentText: 'var(--seal-max-text)',
    chipBg: 'var(--seal-max-bg)',
    chipBorder: 'var(--seal-max-border)',
  },
};

export function PlansBillingPage() {
  const { user, authStatus, isGuest, profileError, retryProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [trialTier, setTrialTier] = useState<PaidPlanTier | null>(null);
  const trial = useTrialStatus();
  const { profile, error: userProfileError, retryFetch: retryUserProfileFetch } = useUserProfile();
  const { config: plansConfig } = usePlansConfig();
  const {
    activeTrial,
    plan: currentPlan,
    planStatus,
    loading: planLoading,
    planLoaded,
    status: planResolveStatus,
    error: planError,
    paymentRequests: streamedPaymentRequests,
    refreshPlanStatus,
  } = useEffectivePlan();
  const { t, formatPKR, formatNumber } = useLanguage();
  const { kobanBalance, balanceLoaded, refreshWallet } = useWallet();
  const aiCredits = useAiCredits();
  const { quota: postQuota, quotaReady: postQuotaReady } = useDailyPostQuota(!isGuest && Boolean(user?.uid));

  const usageDateKey = usePKTDate();
  const [testsUsedToday, setTestsUsedToday] = useState<number>(() =>
    getLocalDailyTestsUsed(user?.uid)
  );
  const [pdfsUsedThisHour, setPdfsUsedThisHour] = useState<number>(() =>
    getLocalPdfDownloadTimestamps(user?.uid).length
  );
  const [pdfNextInMin, setPdfNextInMin] = useState<number>(0);

  const catalog = useMemo(() => buildPlansCatalog(plansConfig), [plansConfig]);
  const basePlans = useMemo(() => getBasePlansDisplay(plansConfig), [plansConfig]);
  const comparisonRows = useMemo(() => buildPlanComparisonRows(plansConfig), [plansConfig]);
  const annualSavings = catalogAnnualPkrSavingsLabel(catalog);

  const [selectedTier, setSelectedTier] = useState<PlanTier | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedCheckoutPlan, setSelectedCheckoutPlan] = useState<ProPlanId>('pro_monthly');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  const [getKobansOpen, setGetKobansOpen] = useState(false);
  const [getKobansInitialAmount, setGetKobansInitialAmount] = useState<number | undefined>(
    undefined
  );

  const cacheKey = user?.uid ? `plans:requests:${user.uid}` : '';
  const [studentProRequests, setStudentProRequests] = useState<PaymentRequest[]>(
    () => (cacheKey ? readSwrCache<PaymentRequest[]>(cacheKey) : null) || []
  );
  const [requestsError, setRequestsError] = useState<string | null>(null);

  useEffect(() => {
    if (Array.isArray(streamedPaymentRequests) && streamedPaymentRequests.length > 0) {
      setStudentProRequests(streamedPaymentRequests);
      if (cacheKey) writeSwrCache(cacheKey, streamedPaymentRequests);
    }
  }, [streamedPaymentRequests, cacheKey]);

  const loadProRequests = useCallback(async () => {
    if (!user?.uid || isGuest) return;
    setRequestsError(null);
    try {
      const [, list] = await measureRequest(
        'plans:status-and-requests',
        () => Promise.all([refreshPlanStatus(), fetchStudentProRequests(user.uid)]),
        8000
      );
      setStudentProRequests(list);
      writeSwrCache(`plans:requests:${user.uid}`, list);
    } catch (err: any) {
      setRequestsError(err?.message || t('plans.refreshStatusError'));
    }
  }, [user?.uid, isGuest, refreshPlanStatus, t]);

  useEffect(() => {
    if (!user?.uid || isGuest) return;
    void loadProRequests();
    const onFocusOrRefresh = () => {
      void loadProRequests();
    };
    window.addEventListener('focus', onFocusOrRefresh);
    window.addEventListener('boardly:plan-refresh', onFocusOrRefresh);
    return () => {
      window.removeEventListener('focus', onFocusOrRefresh);
      window.removeEventListener('boardly:plan-refresh', onFocusOrRefresh);
    };
  }, [user?.uid, isGuest, loadProRequests]);

  const rawExpiresAt =
    (profile as any)?.maxUntil ??
    (profile as any)?.plusUntil ??
    profile?.planExpiresAt ??
    (profile as any)?.premiumExpiresAt ??
    (profile as any)?.proUntil ??
    null;

  const isPlanKnown = Boolean(
    isGuest ||
      authStatus === 'unauthenticated' ||
      (planLoaded && !planLoading && planResolveStatus !== 'error' && !planError)
  );
  const isWaitingForPlan =
    !isGuest &&
    (authStatus === 'loading' ||
      (Boolean(user?.uid) && !isPlanKnown && !planError && !profileError && !userProfileError));

  const [planLoadTimedOut, setPlanLoadTimedOut] = useState(false);
  useEffect(() => {
    if (!isWaitingForPlan) {
      setPlanLoadTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setPlanLoadTimedOut(true);
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [isWaitingForPlan]);

  const hasPlanLoadError = Boolean(
    !isGuest && !isPlanKnown && (planError || profileError || userProfileError || planLoadTimedOut)
  );

  const handleRetryPlanLoad = useCallback(() => {
    setPlanLoadTimedOut(false);
    retryProfile();
    retryUserProfileFetch();
    void refreshPlanStatus();
  }, [retryProfile, retryUserProfileFetch, refreshPlanStatus]);

  const isPendingVerification = planStatus.state === 'pending';
  const knownTier = trial.status?.reason === 'existing-plan' ? trial.status.effectiveTier : 'free';
  const isPersonalMax = activeTrial?.tier === 'max' || knownTier === 'max' || planStatus.isPersonalMax || planStatus.isSuperAdmin;
  const isPersonalPlusOnly = (activeTrial?.tier === 'plus' || knownTier === 'plus' || planStatus.isPersonalPlus) && !isPersonalMax;
  const isPersonalProOnly = (activeTrial?.tier === 'pro' || knownTier === 'pro' || planStatus.isPersonalPro) && !isPersonalPlusOnly && !isPersonalMax;

  const pendingProRequest = useMemo(
    () =>
      studentProRequests.find((r) => r.status === 'pending' && r.plan !== 'large_crew') || null,
    [studentProRequests]
  );

  const latestRejectedProRequest = useMemo(
    () =>
      studentProRequests.find((r) => r.status === 'rejected' && r.plan !== 'large_crew') || null,
    [studentProRequests]
  );

  const activePlanIdForTier = useCallback(
    (tier: PaidPlanTier): ProPlanId => {
      if (tier === 'max') return billingCycle === 'annual' ? 'max_annual' : 'max_monthly';
      if (tier === 'plus') return billingCycle === 'annual' ? 'plus_annual' : 'plus_monthly';
      return billingCycle === 'annual' ? 'pro_annual' : 'pro_monthly';
    },
    [billingCycle]
  );

  const currentPersonalTier: PlanTier = isPersonalMax
    ? 'max'
    : isPersonalPlusOnly
      ? 'plus'
      : isPersonalProOnly
        ? 'pro'
        : 'free';

  const showPlans = !isPendingVerification && isPlanKnown;
  useEffect(() => {
    if (!showPlans) return;
    const target = (['free', 'pro', 'plus', 'max'] as const)
      .find(tier => location.hash === `#boardly-${tier}-card`);
    if (!target) return;
    setSelectedTier(target);
    const frame = requestAnimationFrame(() => {
      document.getElementById('billing-plan-options')?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        block: 'start',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.hash, showPlans]);
  const visibleTier = selectedTier ?? currentPersonalTier;

  useEffect(() => {
    if (!user?.uid || isGuest) return;
    let active = true;
    setTestsUsedToday(getLocalDailyTestsUsed(user.uid, usageDateKey));
    setPdfsUsedThisHour(getLocalPdfDownloadTimestamps(user.uid).length);

    void fetchDailyUsageFromServer(user.uid)
      .then((usage) => {
        if (!active || !usage || usage.dateKey !== usageDateKey) return;
        setTestsUsedToday(usage.testsStarted);
      })
      .catch(() => {});

    void fetchFormulaPdfQuota(currentPersonalTier)
      .then((pdfQ) => {
        if (!active || !pdfQ) return;
        setPdfsUsedThisHour(pdfQ.used);
        setPdfNextInMin(pdfQ.nextInMin || 0);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [user?.uid, isGuest, currentPersonalTier, usageDateKey]);

  const handleBack = () => {
    navigateToParentRoute(navigate, location.pathname);
  };

  const openCheckout = (planId: ProPlanId) => {
    if (!user || isGuest) {
      navigate('/login?redirect=' + encodeURIComponent('/dashboard/plan'));
      return;
    }
    if (!isPlanKnown) return;
    const check = evaluatePlanPurchaseEligibility(planStatus, planId, plansConfig);
    if (!check.allowed) return;
    setSelectedCheckoutPlan(planId);
    setCheckoutOpen(true);
  };

  const displayName = getDisplayName(
    {
      display_name: profile?.display_name ?? profile?.displayName,
      realName: profile?.realName ?? profile?.name ?? user?.displayName,
      username: profile?.username,
    },
    ''
  );

  const currentMonthlyCredits =
    currentPersonalTier === 'max'
      ? plansConfig.max.aiCreditsPerMonth
      : currentPersonalTier === 'plus'
        ? plansConfig.plus.aiCreditsPerMonth
        : currentPersonalTier === 'pro'
          ? plansConfig.pro.aiCreditsPerMonth
          : plansConfig.free.aiCreditsPerMonth;

  // Membership and quota must always use the same plan and pricing configuration.
  const aiCreditsLimit = currentMonthlyCredits;
  const hasMatchingCredits = aiCredits.plan === currentPersonalTier && aiCredits.monthlyLimit === aiCreditsLimit;
  const aiCreditsRemaining = hasMatchingCredits ? Math.max(0, Math.min(aiCreditsLimit, aiCredits.remaining)) : null;

  const dailyTestsLimit = DAILY_TEST_LIMITS[currentPersonalTier];
  const dailyTestsLeft = Math.max(0, dailyTestsLimit - testsUsedToday);

  const dailyPostsLimit = postQuota.limit ?? BOARDLY_PLANS[currentPersonalTier].limits.commonsPostsPerDay;
  const dailyPostsLeft = Math.max(0, postQuota.remaining ?? dailyPostsLimit - postQuota.usedToday);

  const hourlyPdfLimit = HOURLY_PDF_LIMITS[currentPersonalTier];
  const hourlyPdfLeft = hourlyPdfLimit > 0 ? Math.max(0, hourlyPdfLimit - pdfsUsedThisHour) : 0;

  const viewUpgrades = () => {
    setSelectedTier('pro');
    document.getElementById('billing-plan-options')?.scrollIntoView({ block: 'start' });
  };
  const paidTiers: PaidPlanTier[] = ['pro', 'plus', 'max'];
  const showTrialOffer = currentPersonalTier === 'free' && trial.offerTrial;
  const showTrialRetry = currentPersonalTier === 'free' && trial.failed;
  const showTrialPending = currentPersonalTier === 'free' && trial.checking;
  const hasTrialAction = showTrialOffer || showTrialRetry || showTrialPending;
  const confirmedPaidExpiry = trial.status?.reason === 'existing-plan' &&
    trial.status.effectiveTier === currentPersonalTier && !trial.failed
    ? trial.status.entitlementExpiresAtMs : null;
  const shownExpiry = activeTrial?.expiresAt ?? confirmedPaidExpiry ?? planStatus.expiryMs;
  // Only show the recorded billing cycle. Resolved plan IDs may infer a duration for
  // eligibility, so they are not proof that an administrator-granted pass renews.
  const recordedBilling = profile?.billingCycle?.trim().toLowerCase();
  const billingLabel = planStatus.isSuperAdmin
    ? 'Included with administrator access'
    : activeTrial
      ? 'Trial pass'
      : currentPersonalTier === 'free'
        ? 'No paid pass'
        : planStatus.planName?.includes('Examiner')
          ? 'Included with Examiner access'
          : recordedBilling === 'monthly'
            ? 'Monthly pass'
            : recordedBilling === 'annual' || recordedBilling === 'yearly'
              ? 'Yearly pass'
              : recordedBilling === 'custom'
                ? 'Custom pass'
                : 'Not recorded';
  const expiryLabel = planStatus.isSuperAdmin || currentPersonalTier === 'free'
    ? 'Not applicable'
    : shownExpiry
      ? formatProExpiryDate(shownExpiry)
      : planStatus.planName?.includes('Examiner')
        ? 'Included with Examiner access'
        : 'Not recorded';

  return (
    <SettingsPage title={t('plans.title')} onBack={handleBack} contentWidthClassName="max-w-[720px] xl:max-w-[1160px]">
      <PageMeta
        title={`${t('plans.title')} — Boardly`}
        description="Review your current Boardly plan, remaining usage, and payment options."
      />

      {trialTier && <TrialStartSheet key={trialTier} tier={trialTier} onClose={() => setTrialTier(null)} />}

      {!isGuest && <>
      {/* Inline Retry Error Banner */}
      {requestsError && (
        <div
          role="alert"
          className="mb-6 flex items-center justify-between gap-3 rounded-[24px] px-5 py-4"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--danger-border)',
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0" style={{ color: 'var(--danger)' }} />
            <p className="text-[14px] leading-snug" style={{ color: 'var(--text)' }}>
              {requestsError}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadProRequests()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--bg)',
              border: '1px solid var(--border)',
              color: 'var(--accent)',
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start" data-testid="billing-account-overview">
      {hasPlanLoadError ? (
        <section className="mb-6" data-testid="your-plan-error-card">
          <div
            className="rounded-[28px] p-5 flex items-center justify-between gap-3"
            style={{
              backgroundColor: 'var(--card)',
              border: '1.5px solid var(--danger-border, var(--border))',
              boxShadow: 'var(--settings-card-shadow)',
            }}
          >
            <div className="min-w-0">
              <div className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
                {t('common.somethingWrong')}
              </div>
              <p className="mt-1 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                {planError ||
                  profileError?.message ||
                  userProfileError?.message ||
                  'Could not verify your current plan. Please retry.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryPlanLoad}
              className="inline-flex items-center gap-1.5 shrink-0 rounded-full px-4 py-2.5 text-[13.5px] font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <span>{t('common.retry')}</span>
            </button>
          </div>
        </section>
      ) : !isPlanKnown ? (
        <section className="mb-6" data-testid="your-plan-loading-card">
          <h2
            className="mb-2 text-base font-bold leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('plans.yourPlan')}
          </h2>
          <div
            className="rounded-[24px] p-4 sm:p-5 motion-safe:animate-pulse space-y-3"
            style={{
              backgroundColor: 'var(--card)',
              border: '1.5px solid var(--border)',
              boxShadow: 'var(--settings-card-shadow)',
            }}
            aria-busy="true"
            aria-label={t('common.loading')}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="h-6 w-40 rounded-full bg-[var(--border)]" />
              <div className="h-6 w-20 rounded-full bg-[var(--border)]" />
            </div>
            <div className="h-4 w-56 max-w-full rounded-full bg-[var(--border)]" />
            <div className="h-12 w-full rounded-2xl bg-[var(--border)]" />
          </div>
        </section>
      ) : (
        <section className="billing-summary mb-6" data-testid="your-plan-card">
          <h2
            className="mb-2 text-base font-bold leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('plans.yourPlan')}
          </h2>
          <div
            className="rounded-[24px] p-4 sm:p-5"
            style={{
              backgroundColor: 'var(--card)',
              border: `1.5px solid ${TIER_VISUAL[currentPersonalTier].borderColor}`,
              boxShadow: 'var(--settings-card-shadow)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  {currentPersonalTier !== 'free' && (
                    <PlanSeal tier={currentPersonalTier} size={26} />
                  )}
                  <div className="text-[22px] font-bold tracking-tight" style={{ color: 'var(--text)' }}>
                    {planStatus.isSuperAdmin
                      ? 'Boardly Max (Admin)'
                      : formatPlanLabel(currentPersonalTier, { freeLabel: t('plans.freeTier') })}
                  </div>
                </div>
                <p className="mt-1 text-[14px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {planStatus.isSuperAdmin
                    ? t('plans.superadminSubtitle')
                    : currentPersonalTier !== 'free'
                      ? `${formatNumber(currentMonthlyCredits)} AI credits/month included`
                      : 'Your starter plan. Review what you have left below.'}
                </p>
              </div>
              <span
                className="shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold"
                style={{
                  backgroundColor: TIER_VISUAL[currentPersonalTier].chipBg,
                  border: `1px solid ${TIER_VISUAL[currentPersonalTier].chipBorder}`,
                  color: TIER_VISUAL[currentPersonalTier].accentText,
                }}
              >
                {activeTrial && !planStatus.isSuperAdmin ? 'Trial' : t('plans.current')}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2" data-testid="active-billing-details">
              <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{t('plans.billingCycle')}</dt>
                <dd className="mt-1 break-words text-sm font-semibold text-[var(--text)]">{billingLabel}</dd>
              </div>
              <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <dt className="text-xs text-[var(--text-muted)]">{activeTrial ? 'Trial ends' : 'Access expiry'}</dt>
                <dd className="mt-1 break-words text-sm font-semibold text-[var(--text)]">
                  {shownExpiry && currentPersonalTier !== 'free' && !planStatus.isSuperAdmin
                    ? <time dateTime={new Date(shownExpiry).toISOString()}>{expiryLabel}</time>
                    : expiryLabel}
                </dd>
              </div>
            </dl>

            {latestRejectedProRequest && currentPersonalTier === 'free' && (
              <div
                className="mt-3 rounded-2xl px-3.5 py-2.5 text-[13px]"
                style={{
                  backgroundColor: 'var(--tag-danger-bg)',
                  border: '1px solid var(--danger-border)',
                  color: 'var(--danger)',
                }}
              >
                {t('plans.rejectedNotice', { tid: latestRejectedProRequest.TID || 'N/A' })}
              </div>
            )}

            {isPersonalMax ? (
              <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-[var(--seal-max-text)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" /> {t('plans.highestTier')}
              </p>
            ) : !isPendingVerification ? (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() =>
                    currentPersonalTier === 'free'
                      ? viewUpgrades()
                      : openCheckout(activePlanIdForTier(isPersonalPlusOnly ? 'max' : 'plus'))
                  }
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-5 text-[15px] font-bold text-white cursor-pointer transition-opacity hover:opacity-95"
                  style={
                    isPersonalPlusOnly
                      ? TIER_VISUAL.max.btnStyle
                      : isPersonalProOnly
                        ? TIER_VISUAL.plus.btnStyle
                        : TIER_VISUAL.pro.btnStyle
                  }
                >
                  <span>
                    {isPersonalPlusOnly
                      ? 'Upgrade to Max'
                      : isPersonalProOnly
                        ? 'Upgrade to Pro'
                        : 'View plans'}
                  </span>
                </button>
              </div>
            ) : null}
          </div>
        </section>
      )}

      {/* Remaining activity is shown beside the current plan on wider screens. */}
      {isPlanKnown && <section className="billing-usage mb-6" data-testid="plans-usage-card">
        <h2
          className="mb-2 text-base font-bold leading-snug"
          style={{ color: 'var(--text-muted)' }}
        >
          Remaining usage
        </h2>
        <div
          className="rounded-[24px] p-4 sm:p-5 space-y-3"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              {currentPersonalTier !== 'free' && (
                <PlanSeal tier={currentPersonalTier} size={18} />
              )}
              <span className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                {BOARDLY_PLANS[currentPersonalTier].name} quotas
              </span>
            </div>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: TIER_VISUAL[currentPersonalTier].chipBg,
                border: `1px solid ${TIER_VISUAL[currentPersonalTier].chipBorder}`,
                color: TIER_VISUAL[currentPersonalTier].accentText,
              }}
            >
              {BOARDLY_PLANS[currentPersonalTier].limits.historyDays} days history
            </span>
          </div>

          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {[
              {
                key: 'credits',
                label: 'AI Mentor credits',
                cadence: `This month · Resets ${aiCredits.resetCountdown}`,
                left: aiCredits.loading ? null : aiCreditsRemaining,
                limit: aiCreditsLimit,
                icon: <AiMentorIcon className="h-4 w-4 shrink-0" style={{ color: TIER_VISUAL[currentPersonalTier].checkColor }} />,
                locked: false,
              },
              {
                key: 'tests',
                label: 'Practice tests',
                cadence: 'Today · Resets 12:00 AM PKT',
                left: dailyTestsLeft,
                limit: dailyTestsLimit,
                icon: <FileText className="h-4 w-4 shrink-0" style={{ color: TIER_VISUAL[currentPersonalTier].checkColor }} />,
                locked: false,
              },
              {
                key: 'posts',
                label: 'Commons posts',
                cadence: `Today · Resets ${postQuota.resetTimeLabel}`,
                left: postQuotaReady ? dailyPostsLeft : null,
                limit: dailyPostsLimit,
                icon: <PenSquare className="h-4 w-4 shrink-0" style={{ color: TIER_VISUAL[currentPersonalTier].checkColor }} />,
                locked: false,
              },
              {
                key: 'pdfs',
                label: 'PDF downloads',
                cadence:
                  hourlyPdfLimit === 0
                    ? 'Locked on Free · Upgrade to Plus, Pro, or Max'
                    : hourlyPdfLeft === 0 && pdfNextInMin > 0
                      ? `This hour · Next in ${pdfNextInMin} min`
                      : 'This hour · Rolling 60-min window',
                left: hourlyPdfLeft,
                limit: hourlyPdfLimit,
                icon:
                  hourlyPdfLimit === 0 ? (
                    <Lock className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <FileDown className="h-4 w-4 shrink-0" style={{ color: TIER_VISUAL[currentPersonalTier].checkColor }} />
                  ),
                locked: hourlyPdfLimit === 0,
              },
            ].map((item) => {
              const pct =
                item.left !== null && item.limit > 0
                  ? Math.max(0, Math.min(100, Math.round((item.left / item.limit) * 100)))
                  : 0;
              return (
                <div
                  key={item.key}
                  className="min-w-0 rounded-2xl p-3"
                  data-usage-key={item.key}
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold" style={{ color: 'var(--text)' }}>
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.locked ? (
                      <button
                        type="button"
                        onClick={() => openCheckout(activePlanIdForTier('pro'))}
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white cursor-pointer"
                        style={TIER_VISUAL.pro.btnStyle}
                      >
                        <Lock className="h-3 w-3" />
                        <span>Upgrade</span>
                      </button>
                    ) : (
                      <span
                        className="text-[13.5px] font-bold tabular-nums ltr-nums"
                        style={{
                          color: item.left === 0 ? 'var(--danger)' : 'var(--text)',
                        }}
                      >
                        {item.left === null ? 'Checking usage…' : `${formatNumber(item.left)} / ${formatNumber(item.limit)} left`}
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                    aria-hidden="true"
                    style={{ backgroundColor: 'var(--card)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pct}%`,
                        background: item.locked || item.left === null
                          ? 'var(--border)'
                          : item.left === 0 ? 'var(--danger)' : 'var(--accent)',
                      }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    {item.cadence}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>}

      </div>

      {isPendingVerification && (
        <div className="mb-6" data-testid="billing-pending-payment">
        <SettingsGroup label="Payment status" helperText={t('plans.pendingHelperText')}>
          <SettingsRow
            icon={<Clock />}
            label={t('plans.paymentPendingVerification')}
            subtitle={
              planStatus.pendingRequest
                ? `${planStatus.pendingRequest.planName} · ${formatPKR(planStatus.pendingRequest.amountPkr)}`
                : pendingProRequest
                  ? t('plans.amountSubmitted', {
                      amount: formatPKR(Number(pendingProRequest.amount || 0)),
                    })
                  : t('plans.awaitingManualVerification')
            }
            value={t('plans.pending')}
            chevron="none"
          />
          {(planStatus.pendingRequest?.tid || pendingProRequest?.TID) && (
            <SettingsRow
              label={t('plans.transactionId')}
              value={planStatus.pendingRequest?.tid || pendingProRequest?.TID || ''}
              chevron="none"
            />
          )}
          {planStatus.pendingRequest?.submittedFormatted && (
            <SettingsRow
              label={t('plans.submitted')}
              value={planStatus.pendingRequest.submittedFormatted}
              chevron="none"
            />
          )}
        </SettingsGroup>
        </div>
      )}

      {/* 2. KOBANS */}
      <SettingsGroup label="Kobans">
        <SettingsRow
          leadingElement={<KobanIcon size={24} decorative />}
          label={t('plans.kobansBalance')}
          subtitle={t('plans.kobansBalanceSub')}
          chevron="none"
          rightElement={
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-semibold tabular-nums ltr-nums"
              style={{
                backgroundColor: 'var(--koban-bg)',
                border: '1px solid var(--koban-border)',
                color: 'var(--koban)',
              }}
            >
              <KobanIcon size={15} decorative />
              {!balanceLoaded || kobanBalance === null ? (
                <span
                  className="inline-block h-3.5 w-12 animate-pulse rounded-full"
                  style={{ backgroundColor: 'var(--skeleton)' }}
                  aria-label={t('plans.loadingKobansBalance')}
                />
              ) : (
                <span>{formatNumber(kobanBalance)}</span>
              )}
            </span>
          }
        />
        <SettingsRow
          icon={<Palette />}
          label={t('settings.customizeKoban')}
          onClick={() => navigate('/settings/koban-icon')}
        />
      </SettingsGroup>

      </>}

      {/* 3. CHOOSE YOUR PLAN — hidden until plan is resolved so paid users never see Get Pro while loading */}
      {showPlans && (
        <section className="pricing-page mb-8 space-y-5 ny-billing-intro" id="billing-plan-options" data-testid="choose-your-plan-section">
          <div className="text-center space-y-1 pt-1">
            <h2 className="text-[22px] font-bold tracking-tight" style={{ color: 'var(--text)' }}>
              Choose your plan
            </h2>
            <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
              All prices in PKR. Select a billing cycle.
            </p>
          </div>

          {/* Monthly | Yearly segmented toggle */}
          <div
            role="tablist"
            aria-label={t('plans.billingCycle')}
            className="pricing-cycle mx-auto grid max-w-[440px] grid-cols-2 gap-1.5 rounded-full p-1.5"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
              boxShadow: 'var(--settings-card-shadow)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
              className="min-h-[42px] rounded-full px-3 sm:px-4 text-[13px] sm:text-[14px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              style={
                billingCycle === 'monthly'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }
                  : { backgroundColor: 'transparent', color: 'var(--text-muted)' }
              }
            >
              {t('plans.monthly')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={billingCycle === 'annual'}
              onClick={() => setBillingCycle('annual')}
              className="min-h-[42px] rounded-full px-2.5 sm:px-4 text-[13px] sm:text-[14px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              style={
                billingCycle === 'annual'
                  ? { backgroundColor: 'var(--accent)', color: 'var(--text-on-accent)' }
                  : { backgroundColor: 'transparent', color: 'var(--text-muted)' }
              }
            >
              <span>Yearly</span>
              {annualSavings && <span
                className="rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-bold leading-none whitespace-nowrap"
                style={{ backgroundColor: 'var(--success-bg)', color: 'var(--success)' }}
              >
                {annualSavings}
              </span>}
            </button>
          </div>

          <PlanPicker selected={visibleTier} setSelected={setSelectedTier} catalog={catalog} billingCycle={billingCycle} />
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 pt-2">
            {/* FREE PLAN CARD */}
            <div
              id="boardly-free-card"
              data-testid="boardly-free-card"
              className="price-card"
              data-visible={visibleTier === 'free'}
              style={{
                backgroundColor: 'var(--card)',
                border:
                  currentPersonalTier === 'free'
                    ? '2px solid var(--text)'
                    : '1.5px solid var(--border)',
                boxShadow: 'var(--settings-card-shadow)',
              }}
            >
              {currentPersonalTier === 'free' && (
                <span
                  className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold shadow-sm"
                  style={{
                    backgroundColor: 'var(--text)',
                    color: 'var(--card)',
                  }}
                >
                  Current plan
                </span>
              )}
              <div className="price-heading">
                <div className="price-icon"><BookOpen size={26} /></div>
                <div>
                  <h3>{basePlans.free.name}</h3>
                  <span>{basePlans.free.tagline}</span>
                </div>
              </div>
              <p className="price-description">{basePlans.free.description}</p>

              <div className="price-amount text-[14px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                PKR
                <strong
                  className="mx-1 text-[44px] font-bold tracking-tight"
                  style={{ color: 'var(--text)' }}
                >
                  0
                </strong>
                {billingCycle === 'annual' ? '/yr' : '/mo'}
              </div>
              <div className="mt-0.5 mb-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                No payment required
              </div>

              <button
                type="button"
                disabled
                className="mb-5 flex min-h-[48px] w-full items-center justify-center rounded-[14px] text-[15px] font-bold"
                style={{
                  backgroundColor: 'transparent',
                  border: '1.5px solid var(--border)',
                  color: 'var(--text)',
                  opacity: currentPlan === 'free' ? 0.9 : 0.65,
                }}
              >
                {currentPersonalTier === 'free' ? 'Current plan' : basePlans.free.ctaLabel}
              </button>

              <ul className="space-y-2 text-start">
                {basePlans.free.features.map((feat) => (
                  <li
                    key={feat}
                    className="flex items-start gap-3 py-1 text-[14.5px] leading-snug"
                    style={{ color: 'var(--text)' }}
                  >
                    <Check
                      className="mt-0.5 h-[18px] w-[18px] shrink-0"
                      style={{ color: TIER_VISUAL.free.checkColor }}
                      strokeWidth={2.8}
                    />
                    <span>{feat}</span>
                  </li>
                ))}
                {(basePlans.free.excluded || []).map((ex) => (
                  <li
                    key={ex}
                    className="flex items-start gap-3 py-1 text-[14.5px] leading-snug"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X
                      className="mt-0.5 h-[18px] w-[18px] shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                      strokeWidth={2.8}
                    />
                    <span>{ex}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* PRO, PLUS & MAX PLAN CARDS */}
            {paidTiers.map((tier) => {
              const planId = activePlanIdForTier(tier);
              const monthlyOption = catalog[`${tier}_monthly` as ProPlanId];
              const annualOption = catalog[`${tier}_annual` as ProPlanId];
              const activeOption = billingCycle === 'annual' ? annualOption : monthlyOption;
              const spec = BOARDLY_PLANS[tier];
              const visual = TIER_VISUAL[tier];
              const eligibility = evaluatePlanPurchaseEligibility(planStatus, planId, plansConfig);
              const isCurrentTier = currentPersonalTier === tier && !planStatus.isSuperAdmin;
              const isCurrentOrSuperAdminMax =
                isCurrentTier || (planStatus.isSuperAdmin && tier === 'max');
              const isIncludedInHigher =
                (currentPersonalTier === 'max' && tier !== 'max') ||
                (currentPersonalTier === 'plus' && tier === 'pro') ||
                (planStatus.isSuperAdmin && tier !== 'max');

              const topPillText = isCurrentOrSuperAdminMax
                ? spec.tag
                  ? `Current plan · ${spec.tag}`
                  : 'Current plan'
                : spec.tag || null;

              return (
                <div
                  key={tier}
                  id={`boardly-${tier}-card`}
                  data-testid={`boardly-${tier}-card`}
                  className="price-card"
                  data-visible={visibleTier === tier}
                  style={{
                    backgroundColor: 'var(--card)',
                    border: `${isCurrentOrSuperAdminMax ? '2px' : '1.5px'} solid ${visual.borderColor}`,
                    boxShadow: 'var(--settings-card-shadow)',
                  }}
                >
                  {topPillText && (
                    <span
                      className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-3.5 py-1 text-[12px] font-bold text-white shadow-sm"
                      style={{
                        background:
                          isCurrentOrSuperAdminMax && visual.btnStyle?.background
                            ? String(visual.btnStyle.background)
                            : 'var(--accent-hover)',
                      }}
                    >
                      {topPillText}
                    </span>
                  )}

                  <div className="price-heading">
                    <div className="price-icon"><PlanSeal tier={tier} size={52} /></div>
                    <div>
                      <h3>{spec.shortName}</h3>
                      <span>{spec.tagline}</span>
                    </div>
                  </div>
                  <p className="price-description">{spec.description}</p>

                  <div
                    className="price-amount flex flex-wrap items-baseline gap-x-1 text-[13.5px] sm:text-[14px] tabular-nums ltr-nums whitespace-nowrap"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>PKR</span>
                    <strong
                      className="text-[34px] sm:text-[42px] font-bold tracking-tight"
                      style={{ color: 'var(--text)' }}
                    >
                      {formatNumber(
                        billingCycle === 'annual'
                          ? annualOption.price_pkr
                          : monthlyOption.price_pkr
                      )}
                    </strong>
                    <span>{billingCycle === 'annual' ? '/yr' : '/mo'}</span>
                    <del className="ny-list-price" aria-label="Regular price">PKR {formatNumber((billingCycle === 'annual' ? annualOption : monthlyOption).sale_original_price_pkr ?? 0)}</del>
                  </div>

                  <div
                    className="mt-0.5 mb-3 px-1 text-[12px] sm:text-[13px] leading-relaxed tabular-nums ltr-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {billingCycle === 'annual'
                      ? `PKR ${formatNumber(monthlyOption.price_pkr)}/mo billed monthly · ${formatNumber(annualOption.price_kobans)} Kobans`
                      : `PKR ${formatNumber(annualOption.price_pkr)}/yr${annualPkrSavingsLabel(annualOption) ? ` (${annualPkrSavingsLabel(annualOption)})` : ''} · ${formatNumber(monthlyOption.price_kobans)} Kobans`}
                  </div>

                  {isIncludedInHigher ? (
                    <div
                      className="mb-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: visual.checkColor }} />
                      <span>
                        {planStatus.isSuperAdmin
                          ? t('plans.activeSuperadmin')
                          : `Included in ${BOARDLY_PLANS[currentPersonalTier].shortName}`}
                      </span>
                    </div>
                  ) : isCurrentTier ? (
                    <p className="mb-5 flex min-h-[48px] items-center justify-center rounded-[14px] border border-[var(--border)] px-3 text-sm font-semibold">
                      {activeTrial?.tier === tier ? `Trial ends ${expiryLabel}` : 'Current plan'}
                    </p>
                  ) : (
                    <div className="mb-5 space-y-1.5">
                      {hasTrialAction && (
                        <PlanTrialCardAction tier={tier} onSelect={setTrialTier} style={visual.btnStyle} checkOnly={showTrialRetry} checking={showTrialPending} />
                      )}
                      <button
                        type="button"
                        disabled={!isGuest && !eligibility.allowed}
                        onClick={() => openCheckout(planId)}
                        className={hasTrialAction
                          ? 'min-h-[44px] w-full rounded-[14px] text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-50'
                          : 'min-h-[48px] w-full rounded-[14px] px-3 text-[15px] font-bold text-white transition-opacity hover:opacity-95 disabled:opacity-50'}
                        style={hasTrialAction ? undefined : visual.btnStyle}
                      >
                        {hasTrialAction
                          ? `Buy ${spec.shortName} instead`
                          : currentPersonalTier === 'free' ? spec.ctaLabel : `Upgrade to ${spec.shortName}`}
                      </button>
                    </div>
                  )}

                  <ul className="space-y-1.5 text-start">
                    {activeOption.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-3 py-1 text-[14.5px] leading-snug"
                        style={{ color: 'var(--text)' }}
                      >
                        <Check
                          className="mt-0.5 h-[18px] w-[18px] shrink-0"
                          style={{ color: visual.checkColor }}
                          strokeWidth={2.8}
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Detailed comparison stays below the account overview and purchase controls. */}
      <section className="mb-6" data-testid="compare-plans-section">
        <details className="rounded-[24px] border border-[var(--border)] bg-[var(--card)]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-base font-bold text-[var(--text)] [&::-webkit-details-marker]:hidden">
            {t('plans.comparePlans')}
            <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </summary>
        <div
          className="overflow-hidden rounded-b-[24px]"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
        >
          {comparisonRows.map((row, idx) => (
            <div
              key={row.feature}
              className="px-5 py-4"
              style={
                idx < comparisonRows.length - 1
                  ? { borderBottom: '1px solid var(--border)' }
                  : undefined
              }
            >
              <div className="text-[15px] font-semibold" style={{ color: 'var(--text)' }}>
                {row.feature}
              </div>
              <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div
                  className="rounded-2xl px-3 py-2"
                  style={{
                    backgroundColor: 'var(--bg)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Free
                  </div>
                  <div className="mt-0.5 text-[13px] font-medium tabular-nums" style={{ color: 'var(--text)' }}>
                    {row.free}
                  </div>
                </div>

                <div
                  className="rounded-2xl px-3 py-2"
                  style={{
                    backgroundColor: 'var(--seal-pro-bg)',
                    border: '1px solid var(--seal-pro-border)',
                  }}
                >
                  <div className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--seal-pro-text)' }}>
                    <PlanSeal tier="pro" size={12} />
                    <span>Plus</span>
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                    {row.pro}
                  </div>
                </div>

                <div
                  className="rounded-2xl px-3 py-2"
                  style={{
                    backgroundColor: 'var(--seal-plus-bg)',
                    border: '1px solid var(--seal-plus-border)',
                  }}
                >
                  <div className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--seal-plus-text)' }}>
                    <PlanSeal tier="plus" size={12} />
                    <span>Pro</span>
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                    {row.plus}
                  </div>
                </div>

                <div
                  className="rounded-2xl px-3 py-2"
                  style={{
                    backgroundColor: 'var(--seal-max-bg)',
                    border: '1px solid var(--seal-max-border)',
                  }}
                >
                  <div className="text-[11px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--seal-max-text)' }}>
                    <PlanSeal tier="max" size={12} />
                    <span>Max</span>
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
                    {row.max}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        </details>
      </section>

      <section className="mb-6 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-4 sm:p-5" aria-labelledby="billing-payment-info">
        <h2 id="billing-payment-info" className="text-base font-bold text-[var(--text)]">Payment information</h2>
        <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {t('plans.refundPolicy')} {t('plans.manualVerificationNote')}{' '}
          <Link to="/terms" className="underline" style={{ color: 'var(--accent)' }}>
            {t('settings.termsOfService')}
          </Link>{' '}
          {t('common.and')}{' '}
          <Link to="/privacy" className="underline" style={{ color: 'var(--accent)' }}>
            {t('settings.privacyPolicy')}
          </Link>
          .
        </p>
      </section>

      {!isGuest && <>
      {/* Dedicated Pro / Plus / Max Checkout Sheet */}
      <ProCheckoutSheet
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        initialPlanId={selectedCheckoutPlan}
        uid={user?.uid}
        userEmail={user?.email || profile?.email}
        userName={displayName}
        kobanBalance={kobanBalance}
        balanceLoaded={balanceLoaded}
        currentProExpiresAt={rawExpiresAt}
        hasPendingProRequest={isPendingVerification || Boolean(pendingProRequest)}
        onOpenGetKobans={(needed) => {
          setCheckoutOpen(false);
          setGetKobansInitialAmount(needed);
          setGetKobansOpen(true);
        }}
        onSuccess={() => {
          void loadProRequests();
          void refreshWallet();
        }}
        onStartPracticing={() => navigate('/practice')}
      />

      {/* Get Kobans Modal */}
      <GetKobansModal
        isOpen={getKobansOpen}
        onClose={() => {
          setGetKobansOpen(false);
          setGetKobansInitialAmount(undefined);
        }}
        initialAmount={getKobansInitialAmount}
      />
      </>}
    </SettingsPage>
  );
}
